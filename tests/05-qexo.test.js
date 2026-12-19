// NekoLog / tests / 05-qexo.test.js
// Qexo 友链接入测试：客户端解析、容错、缓存与负缓存；导入计划与幂等；
// 三种数据源模式（local / qexo / merge）与本地优先；后台端点的鉴权与 CSRF。
// 真实站点连通性测试默认跳过（CI 无外网），设 NEKOLOG_QEXO_LIVE=1 时执行。

import { test, suite, ok, eq, ne, has, notHas, match, Client } from "./harness.js";
import { makeApp, dispose, stubServer } from "./helpers/app.js";
import { dispatch } from "../src/core/http.js";
import { Qexo, normalizeEndpoint, mapQexoFriend, truthyStatus } from "../src/services/qexo.js";
import { planImport, applyImport, urlKey, resolveLinks } from "../src/services/link-sync.js";
import { saveLink, listLinks } from "../src/core/models.js";

const FRIENDS = [
  { name: "张三的博客", url: "https://zs.com", image: "https://zs.com/a.png", description: "写代码的", time: "1700000001.123" },
  { name: "李四", url: "http://ls.cn/x/", image: "//ls.cn/b.png", description: "", time: "1700000002" },
  { name: "", url: "wangwu.dev", image: "", description: "没有名字的站", time: "1700000003" },
  { name: "重复者", url: "https://zs.com/", image: "", description: "同 URL", time: "1700000004" },
];

async function fakeQexo(handler, extra = {}) {
  const stub = await stubServer(handler);
  return { stub, q: new Qexo({ endpoint: stub.url, timeout: 4000, ...extra }) };
}

/* ---------------- 客户端 ---------------- */
await suite("qexo / 客户端", () => {
  test("端点归一：允许粘贴接口地址、缺协议、多余斜杠", () => {
    eq(normalizeEndpoint("https://panel.catp.cc"), "https://panel.catp.cc");
    eq(normalizeEndpoint("panel.catp.cc/"), "https://panel.catp.cc");
    eq(normalizeEndpoint("https://panel.catp.cc/pub/friends"), "https://panel.catp.cc");
    eq(normalizeEndpoint("http://127.0.0.1:8787/pub/get_friends/"), "http://127.0.0.1:8787");
    eq(normalizeEndpoint(""), "");
    eq(normalizeEndpoint("   "), "");
  });

  test("字段映射：URL 补协议、头像补协议、无名时退回域名、time 转 ISO", () => {
    const m = mapQexoFriend({ url: "z.cn", image: "//i.cn/a.png", time: "1747063142.416" });
    eq(m.url, "https://z.cn/");
    eq(m.avatar, "https://i.cn/a.png");
    eq(m.name, "z.cn");
    eq(m.time, "1747063142.416");
    has(m.createdAt, "2025-");
    eq(m.visible, true);
  });

  test("status 兼容 true/false、字符串与中文", () => {
    eq(truthyStatus(true), true);
    eq(truthyStatus(false), false);
    eq(truthyStatus("隐藏"), false);
    eq(truthyStatus("显示"), true);
    eq(truthyStatus("0"), false);
    eq(truthyStatus(undefined), true);
    eq(mapQexoFriend({ name: "a", url: "https://a.dev", status: false }).visible, false);
  });

  test("公开端点走 /pub/friends；有 token 才允许请求 /pub/get_friends", async () => {
    const hits = [];
    const { stub, q } = await fakeQexo(({
      url }) => {
      hits.push(url);
      return { body: { status: true, data: FRIENDS } };
    });
    try {
      const r = await q.listFriends({ includeHidden: true });
      has(hits[0], "/pub/friends");
      eq(r.friends.length, 4);
      const q2 = new Qexo({ endpoint: stub.url, token: "TK", timeout: 4000 });
      await q2.listFriends({ includeHidden: true });
      has(hits[1], "/pub/get_friends");
      has(hits[1], "token=TK");
    } finally {
      await stub.close();
    }
  });

  test("鉴权失败返回可读原因，不会被当成空列表", async () => {
    const { stub, q } = await fakeQexo(() => ({ status: 403, body: { msg: "鉴权错误！", status: false } }));
    try {
      const r = await q.listFriends({ includeHidden: true });
      eq(r.ok, false);
      eq(r.friends.length, 0);
      has(r.error, "鉴权错误");
    } finally {
      await stub.close();
    }
  });

  test("非 JSON / 空 data / 超时 都有明确错误（不抛出未捕获异常）", async () => {
    const bad = await fakeQexo(() => ({ body: "<html>502</html>" }));
    try {
      const r = await bad.q.listFriends({});
      eq(r.ok, false);
      has(r.error, "不是 JSON");
    } finally {
      await bad.stub.close();
    }
    const empty = await fakeQexo(() => ({ body: { status: true, data: [] } }));
    try {
      const r = await empty.q.listFriends({});
      eq(r.friends.length, 0);
    } finally {
      await empty.stub.close();
    }
    const slow = await fakeQexo(() => undefined);
    try {
      const q = new Qexo({ endpoint: slow.stub.url, timeout: 400 });
      const r = await q.listFriends({});
      eq(r.ok, false);
      has(String(r.error), "无法访问");
    } finally {
      await slow.stub.close();
    }
    const dead = new Qexo({ endpoint: "http://127.0.0.1:1", timeout: 800 });
    const r2 = await dead.listFriends({});
    eq(r2.ok, false);
    has(r2.error, "无法访问");
  });

  test("ping() 报告站点状态；端点未配置时明确拒绝", async () => {
    const { stub, q } = await fakeQexo(() => ({ body: { status: true, data: { posts: "10", last: "1797602269" } } }));
    try {
      const r = await q.ping();
      eq(r.ok, true);
      eq(r.posts, "10");
    } finally {
      await stub.close();
    }
    const none = new Qexo({ endpoint: "" });
    eq(none.configured, false);
    eq((await none.listFriends()).ok, false);
    eq((await none.ping()).ok, false);
  });

  test("缓存命中不再打网络；force 与失败负缓存生效", async () => {
    let calls = 0;
    const { stub, q } = await fakeQexo(() => {
      calls++;
      return { body: { status: true, data: FRIENDS } };
    }, { cache: await makeCache(), cacheTtl: 60 });
    try {
      const a = await q.listFriends({});
      const b = await q.listFriends({});
      eq(calls, 1);
      eq(b.source, "qexo-cache");
      eq(b.friends.length, a.friends.length);
      const c = await q.listFriends({ force: true });
      eq(calls, 2);
      eq(c.source, "qexo-net");
    } finally {
      await stub.close();
    }

    let hits = 0;
    const down = await stubServer(() => {
      hits++;
      return { status: 500, body: "boom" };
    });
    const q2 = new Qexo({ endpoint: down.url, timeout: 2000, cache: await makeCache(), cacheTtl: 60 });
    try {
      await q2.listFriends({});
      await q2.listFriends({});
      const r3 = await q2.listFriends({});
      eq(hits, 1, "失败应被负缓存，不再反复请求");
      eq(r3.source, "qexo-negative-cache");
      ok(r3.error);
    } finally {
      await down.close();
    }
  });
});

/* ---------------- 同步计划 ---------------- */
await suite("qexo / 同步计划", () => {
  test("create 模式只新增，已存在条目标记跳过且不覆盖", async () => {
    const app = await makeApp("qexo-plan");
    try {
      await saveLink(app.store, null, { name: "张三的博客", url: "https://zs.com", description: "我自己写的简介", group_name: "老友", status: "active" });
      const plan = await planImport(app.store, FRIENDS.map(mapQexoFriend), { mode: "create", group: "新朋友" });
      eq(plan.stats.create, 2, JSON.stringify(plan.plan.map((x) => [x.action, x.incoming?.name])));
      // skip 含两类：本地已存在一条 + 源站内部同 URL 重复一条
      eq(plan.stats.skip, 2, JSON.stringify(plan.plan.map((x) => [x.action, x.reason])));
      const done = await applyImport(app.store, plan);
      eq(done.created, 2);
      eq(done.updated, 0);
      const kept = await app.store.links.findOne({ url: "https://zs.com" }) || (await listLinks(app.store, {})).items.find((x) => urlKey(x.url) === "zs.com");
      eq(kept.description, "我自己写的简介", "create 模式不得改动已有条目");
      eq(kept.group_name, "老友");
    } finally {
      await dispose(app);
    }
  });

  test("merge 模式覆盖源站字段，但保留本地分组/排序/颜色", async () => {
    const app = await makeApp("qexo-merge");
    try {
      await saveLink(app.store, null, { name: "张三的老名字", url: "https://zs.com", description: "旧", group_name: "我的分组", color: "#123456", sort: 5 });
      const plan = await planImport(app.store, FRIENDS.map(mapQexoFriend), { mode: "merge", group: "新朋友", sort: true });
      const upd = plan.plan.find((p) => p.action === "update");
      ok(upd, "应识别出需要更新的条目");
      has(upd.reason, "名称");
      const done = await applyImport(app.store, plan);
      eq(done.updated >= 1, true);
      const rows = (await listLinks(app.store, {})).items;
      const row = rows.find((x) => urlKey(x.url) === "zs.com");
      ok(row, "更新后仍应能在库里找到该条目");
      eq(row.name, "张三的博客");
      eq(row.group_name, "我的分组", "分组由站长决定，不被同步改写");
      eq(row.color, "#123456");
      eq(row.external_id, "1700000001.123");
      eq(row.sort, 5, "已有排序保持不变");
    } finally {
      await dispose(app);
    }
  });

  test("幂等：连续导入两次，第二次零变更", async () => {
    const app = await makeApp("qexo-idem");
    try {
      const friends = FRIENDS.map(mapQexoFriend);
      const first = await applyImport(app.store, await planImport(app.store, friends, { mode: "merge", group: "G" }));
      const second = await applyImport(app.store, await planImport(app.store, friends, { mode: "merge", group: "G" }));
      ok(first.created > 0);
      eq(second.created, 0);
      eq(second.updated, 0);
      eq(second.stats.unchanged >= 2, true, JSON.stringify(second.stats));
      eq(Number((await app.store.db.get("SELECT COUNT(*) AS n FROM nk_links")).n), first.created, "不应产生重复行");
    } finally {
      await dispose(app);
    }
  });

  test("数据内重复与脏数据：同 URL 只留一条，缺名缺址跳过", async () => {
    const app = await makeApp("qexo-dirty");
    try {
      const plan = await planImport(app.store, FRIENDS.map(mapQexoFriend), { mode: "create", group: "G" });
      eq(plan.plan.filter((x) => x.reason === "本次数据内重复").length, 1);
      eq(plan.plan.filter((x) => x.action === "skip").length, 1, "create 模式下无本地数据，仅重复项被跳过");
      eq(plan.plan.filter((p) => p.action === "create").every((p) => p.next.name && p.next.url), true);
      // 无名项已按域名兜底，不会丢条目
      ok(plan.plan.some((p) => p.incoming?.name === "wangwu.dev"));
    } finally {
      await dispose(app);
    }
  });

  test("隐藏项默认跳过，显式包含时以 hidden 落库", async () => {
    const app = await makeApp("qexo-hidden");
    try {
      const withHidden = [...FRIENDS.map(mapQexoFriend), { ...mapQexoFriend({ name: "隐藏站", url: "https://hid.dev", time: "1700000009" }), visible: false }];
      const a = await planImport(app.store, withHidden, { mode: "create", group: "G" });
      eq(a.stats.skip, 2, "隐藏项 + 源站内部重复各一条");
      eq(a.plan.filter((x) => x.reason === "源站标记为隐藏").length, 1);
      const b = await planImport(app.store, withHidden, { mode: "create", group: "G", includeHidden: true });
      const created = b.plan.filter((p) => p.action === "create").map((p) => p.next);
      const hidden = created.find((x) => x.name === "隐藏站");
      eq(hidden.status, "hidden");
    } finally {
      await dispose(app);
    }
  });

  test("urlKey 归一：协议/www/末尾斜杠大小写", () => {
    eq(urlKey("HTTPS://WWW.CatP.CC/"), urlKey("https://catp.cc"));
    eq(urlKey("catp.cc/blog/"), "catp.cc/blog");
    ne(urlKey("https://a.dev"), urlKey("https://b.dev"));
  });
});

/* ---------------- 运行时数据源 ---------------- */
await suite("qexo / 数据源模式", () => {
  async function seeded(values = {}) {
    const app = await makeApp(`qexo-src-${Object.keys(values)[0] || "x"}`);
    await app.markInstalled();
    for (const [k, v] of Object.entries(values)) await app.settings.set(k, v);
    await saveLink(app.store, null, { name: "本地站", url: "https://local.dev", group_name: "站长", status: "active" });
    await saveLink(app.store, null, { name: "远程站-本地改名", url: "https://zs.com", description: "本地简介", group_name: "站长", status: "active" });
    return app;
  }
  const remote = () => [
    mapQexoFriend({ name: "张三的博客", url: "https://zs.com", image: "https://zs.com/a.png", description: "源站简介", time: "1" }),
    mapQexoFriend({ name: "另一个", url: "https://other.dev", image: "", description: "", time: "2" }),
  ];

  test("local：完全忽略 Qexo，即使端点可用", async () => {
    const app = await seeded({ "page.links_source": "local" });
    const { stub, q } = await fakeQexo(() => ({ body: { status: true, data: FRIENDS } }));
    try {
      app.qexo = () => q;
      const r = await resolveLinks({ store: app.store, qexo: app.qexo(), settings: app.settings });
      eq(r.items.length, 2);
      eq(r.items.every((x) => x.origin === "local"), true);
      eq(r.degraded, false);
    } finally {
      await stub.close();
      await dispose(app);
    }
  });

  test("qexo：只用源站数据，源站地址覆盖本地同名项", async () => {
    const app = await seeded({ "page.links_source": "qexo" });
    const stub = await stubServer(() => ({ body: { status: true, data: remote().map((f) => ({ name: f.name, url: f.url, image: f.avatar, description: f.description, time: f.time })) } }));
    try {
      app.qexo = () => new Qexo({ endpoint: stub.url, timeout: 4000 });
      const r = await resolveLinks({ store: app.store, qexo: app.qexo(), settings: app.settings });
      eq(r.items.length, 2);
      eq(r.items.some((x) => urlKey(x.url) === "local.dev"), false, "本地条目不应混入");
      const zs = r.items.find((x) => urlKey(x.url) === "zs.com");
      ok(zs, "应包含源站条目");
      eq(zs.origin, "qexo");
      eq(r.items.every((x) => x.origin === "qexo"), true);
      eq(r.groups.length >= 1, true);
    } finally {
      await stub.close();
      await dispose(app);
    }
  });

  test("merge：本地字段优先、其余来自源站，且不会重复", async () => {
    const app = await seeded({ "page.links_source": "merge", "qexo.group_name": "朋友们" });
    const stub = await stubServer(() => ({ body: { status: true, data: remote().map((f) => ({ name: f.name, url: f.url, image: f.avatar, description: f.description, time: f.time })) } }));
    try {
      app.qexo = () => new Qexo({ endpoint: stub.url, timeout: 4000 });
      const r = await resolveLinks({ store: app.store, qexo: app.qexo(), settings: app.settings });
      eq(r.items.length, 3, JSON.stringify(r.items.map((x) => x.url)));
      const zs = r.items.find((x) => urlKey(x.url) === "zs.com");
      eq(zs.name, "远程站-本地改名", "同名条目应以本地名称为准");
      eq(zs.description, "本地简介");
      eq(zs.origin, "both");
      eq(r.items.filter((x) => urlKey(x.url) === "zs.com").length, 1, "合并不得产生重复卡片");
      eq(r.groups.map((g) => g.name).includes("站长"), true);
    } finally {
      await stub.close();
      await dispose(app);
    }
  });

  test("远程不可达时降级为本地并给出 note", async () => {
    const app = await seeded({ "page.links_source": "qexo", "qexo.endpoint": "http://127.0.0.1:1" });
    try {
      const r = await resolveLinks({ store: app.store, qexo: app.qexo(), settings: app.settings });
      eq(r.degraded, true);
      ok(r.note, "应带降级说明");
      eq(r.items.length, 2);
      eq(r.items.every((x) => x.origin === "local"), true);
      // 选了数据源却没填端点，同样降级而不是白屏
      const app2 = await makeApp("qexo-noend");
      await app2.settings.set("page.links_source", "merge");
      const r2 = await resolveLinks({ store: app2.store, qexo: app2.qexo(), settings: app2.settings });
      eq(r2.degraded, true);
      has(r2.note, "未填写");
      await dispose(app2);
    } finally {
      await dispose(app);
    }
  });
});

/* ---------------- 后台端点 ---------------- */
await suite("qexo / 后台", () => {
  async function adminCtx(tag) {
    const app = await makeApp(`qexo-admin-${tag}`);
    await app.markInstalled();
    const cli = new Client((req, res) => dispatch(app, req, res));
    app._cli = cli;
    const { hashPassword, uid } = await import("../src/core/util.js");
    await app.store.users.insert({ id: uid(20), username: "admin", email: "q@b.co", password: await hashPassword("Qexo-Pass-77"), display_name: "站长", avatar: "", bio: "", role: "owner", provider: "local", status: "active", pwd_version: 0, created_at: new Date().toISOString(), last_login: "" });
    await cli.post("/admin/login", { form: { username: "admin", password: "Qexo-Pass-77" } });
    const linksPage = await cli.get("/admin/links");
    app._csrf = (linksPage.text.match(/csrf":"([^"]+)"/) || [])[1] || "";
    ok(app._csrf, `应能取到 CSRF（页面状态 ${linksPage.status}）`);
    return { app, cli };
  }
  const form = (app, extra) => ({ _csrf: app._csrf, ...extra });

  test("面板出现在友链页，并显示当前数据源", async () => {
    const { app } = await adminCtx("panel");
    try {
      const page = await app._cli.get("/admin/links");
      has(page.text, "Qexo 友链同步");
      has(page.text, "/links/qexo/preview");
      has(page.text, "/links/qexo/apply");
      has(page.text, "来源：本地");
      notHas(page.text, "Qexo API Token\">", "密钥输入框不应回显明文");
    } finally {
      await dispose(app);
    }
  });

  test("未填端点报 400；CSRF 缺失报 403", async () => {
    const { app, cli } = await adminCtx("guard");
    try {
      const none = await cli.post("/admin/links/qexo/preview", { form: { _csrf: app._csrf || "", endpoint: "" } });
      eq(none.status, 400, none.text.slice(0, 120));
      has(none.text, "请先填写 Qexo 端点");
      const noCsrf = await cli.post("/admin/links/qexo/apply", { form: { endpoint: "https://panel.catp.cc" } });
      eq(noCsrf.status, 403);
    } finally {
      await dispose(app);
    }
  });

  test("预览只读不写库；导入才落库（真实走一遍 stub）", async () => {
    const { app, cli } = await adminCtx("flow");
    const stub = await stubServer(() => ({ body: { status: true, data: FRIENDS } }));
    try {
      const preview = await cli.post("/admin/links/qexo/preview", { form: form(app, { endpoint: stub.url, mode: "create", group: "站友" }) });
      eq(preview.status, 200);
      has(preview.text, "源站 4 条");
      eq(Number((await app.store.db.get("SELECT COUNT(*) AS n FROM nk_links")).n), 0, "预览阶段不得写库");

      const apply = await cli.post("/admin/links/qexo/apply", { form: form(app, { endpoint: stub.url, mode: "create", group: "站友" }) });
      eq(apply.status, 200);
      has(apply.text, "导入完成");
      const n = Number((await app.store.db.get("SELECT COUNT(*) AS n FROM nk_links")).n);
      eq(n, 3, JSON.stringify((await listLinks(app.store, {})).items.map((x) => x.name)));
      const act = await app.store.activity.find({ action: "links.qexo.import" }, {});
      eq(act.length, 1);
      has(act[0].detail, stub.url);

      const again = await cli.post("/admin/links/qexo/apply", { form: form(app, { endpoint: stub.url, mode: "merge", group: "站友" }) });
      has(again.text, "新增 0 条");
      eq(Number((await app.store.db.get("SELECT COUNT(*) AS n FROM nk_links")).n), 3);
    } finally {
      await stub.close();
      await dispose(app);
    }
  });

  test("token 传掩码表示沿用已保存值，不会被清空", async () => {
    const { app, cli } = await adminCtx("token");
    try {
      await app.settings.set("qexo.token", "SUPER-SECRET-T");
      let seen = "";
      const stub = await stubServer(({ url }) => {
        seen = url;
        return { body: { status: true, data: FRIENDS } };
      });
      try {
        await cli.post("/admin/links/qexo/preview", { form: form(app, { endpoint: stub.url, token: "", include_hidden: "1", mode: "merge" }) });
        has(seen, "token=SUPER-SECRET-T");
      } finally {
        await stub.close();
      }
    } finally {
      await dispose(app);
    }
  });

  test("前台不会拿到 token，设置里密钥保持脱敏", async () => {
    const { app, cli } = await adminCtx("secret");
    try {
      await cli.post("/admin/integrations/save", { form: form(app, { _fields: "qexo.token,qexo.endpoint", ["qexo.token"]: "LEAK-CHECK-9", ["qexo.endpoint"]: "https://panel.catp.cc" }) });
      eq(app.settings.get("qexo.token"), "LEAK-CHECK-9");
      const anon = new Client((req, res) => dispatch(app, req, res));
      for (const path of ["/admin/links", "/admin/integrations", "/api/v1/site", "/links/", "/"]) {
        const r = await anon.get(path);
        notHas(r.text, "LEAK-CHECK-9", `${path} 泄漏了 Qexo token`);
      }
      const admin = await cli.get("/admin/integrations");
      has(admin.text, "已设置，留空保持不变");
      notHas(admin.text, 'value="LEAK-CHECK-9"');
    } finally {
      await dispose(app);
    }
  });

  test("真实 Qexo（panel.catp.cc）连通性检查：默认跳过", async () => {
    if (!process.env.NEKOLOG_QEOX_LIVE && !process.env.NEKOLOG_QEXO_LIVE) {
      ok(true, "已跳过（设 NEKOLOG_QEXO_LIVE=1 执行）");
      return;
    }
    const q = new Qexo({ endpoint: normalizeEndpoint(process.env.NEKOLOG_QEXO_LIVE || "https://panel.catp.cc"), timeout: 12000 });
    const r = await q.listFriends({});
    eq(r.ok, true, r.error);
    ok(r.friends.length > 0, "应能取到友链");
    ok(r.friends.every((f) => /^https?:\/\//.test(f.url)), "URL 均已补协议");
  });
});

/* ---------------- 内存缓存工具 ---------------- */
async function makeCache() {
  const { Cache } = await import("../src/services/cache.js");
  return new Cache({ get: () => false, bool: () => false, num: () => 0, values: {} });
}
