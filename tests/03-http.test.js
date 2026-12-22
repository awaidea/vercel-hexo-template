// NekoLog / tests / 03-http.test.js
// 端到端 HTTP 测试：安装向导 → 登录/CSRF → 后台 CRUD → 前台渲染 → 开放 API → 安全边界。
// 全部走真实的 dispatch 管线（含路由守卫、body 解析、模板渲染），只是不发 socket。

import { test, suite, ok, eq, ne, has, notHas, match, Client, tinyPng } from "./harness.js";
import { join, dirname, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { FIELDS } from "../src/core/defaults.js";

const readAsset = (name) => readFileSync(resolve(import.meta.dirname, "..", "public", name), "utf8");
import { makeApp, dispose } from "./helpers/app.js";
import { dispatch } from "../src/core/http.js";

const ADMIN = { username: "admin", password: "Sup3r-Secret-Pw", email: "owner@nekolog.test" };

/** 建立已安装站点（固定实例，便于跨步骤共享会话与缓存） */
async function installed(tag = "http", values = {}) {
  const app = await makeApp(tag);
  const cli = new Client((req, res) => dispatch(app, req, res));
  app._cli = cli;
  // 前置：标记已安装 + 建管理员，避免每个用例重复走向导（向导本身另有专项测试）
  await app.markInstalled();
  const { hashPassword } = await import("../src/core/util.js");
  const uid = (await import("../src/core/util.js")).uid;
  const id = uid(20);
  await app.store.users.insert({
    id,
    username: ADMIN.username,
    email: ADMIN.email,
    password: await hashPassword(ADMIN.password),
    display_name: "站长",
    avatar: "",
    bio: "",
    role: "owner",
    provider: "local",
    status: "active",
    pwd_version: 0,
    created_at: new Date().toISOString(),
    last_login: "",
  });
  for (const [k, v] of Object.entries(values)) await app.settings.set(k, v);
  const r = await cli.post("/admin/login", { form: { username: ADMIN.username, password: ADMIN.password } });
  eq(r.status, 302, `管理员登录应成功，实际 ${r.status}`);
  const page = await cli.get("/admin");
  app._csrf = (page.text.match(/csrf":"([^"]+)"/) || [])[1] || "";
  ok(app._csrf, "后台页面应带 CSRF 令牌");
  return { app, cli, admin: { id } };
}

async function post(app, path, form) {
  const cli = app._cli;
  return cli.post(path, { form: { ...form, _csrf: app._csrf } });
}
/** 模拟浏览器表单提交：同 URL 的 POST（分区保存端点即 /admin/<section>/save） */
async function submitForm(app, path, form) {
  return app._cli.post(path, { form: { ...form, _csrf: app._csrf } });
}
async function createPost(app, over = {}) {
  const r = await submitForm(app, "/admin/content/save", {
    kind: "post",
    title: "测试文章",
    slug: "test-post",
    content: "正文内容",
    status: "publish",
    allow_comment: "1",
    categories: "技术",
    tags: "a,b",
    ...over,
  });
  const loc = r.location || "";
  const id = loc.split("/edit/")[1];
  return { r, id };
}

/* ================= 安装门禁与向导 ================= */
suite("http / 安装门禁", () => {
  test("未安装：前台跳转 /setup，API 返回 503", async () => {
    const app = await makeApp("gate");
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      const r = await cli.get("/");
      eq(r.status, 302);
      eq(r.location, "/setup");
      eq((await cli.get("/notes/")).location, "/setup");
      const api = await cli.get("/api/v1/site");
      eq(api.status, 503);
      eq(api.json.error, "not_installed");
      const setup = await cli.get("/setup");
      eq(setup.status, 200);
      has(setup.text, "环境自检", "OOBE 首屏应是环境自检");
      notHas(setup.text, 'name="url"', "OOBE 不应再提供连接串输入（数据库来自环境变量）");
      notHas(setup.text, 'name="dialect"', "OOBE 不应再提供方言选择");
      has(setup.text, "NEKOLOG_DB_URL", "OOBE 应告知用哪个环境变量提供连接串");
      ok((await cli.get("/_nk/site.css")).status === 200, "安装期也应能取到静态资源");
    } finally {
      await dispose(app);
    }
  });

  test("OOBE 全流程：环境自检 → 站点与管理员一次提交 → 播种", async () => {
    const app = await makeApp("oobe");
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      const first = await cli.get("/setup");
      eq(first.status, 200);
      const token = (first.text.match(/name="token" value="([^"]+)"/) || [])[1];
      ok(token, "OOBE 应带一次性安装令牌");

      eq((await cli.post("/setup/step2", { form: { token: "错误令牌" } })).status, 403, "令牌不符必须拒绝");
      const re = await cli.post("/setup/recheck", { form: { token } });
      eq(re.status, 400, "没有可用数据库时应拒绝继续");
      has(re.text, "NEKOLOG_DB_URL", "应指明该设置哪个环境变量");

      const step2 = await cli.post("/setup/step2", { form: { token } });
      eq(step2.status, 200);
      has(step2.text, 'name="site.title"');
      has(step2.text, 'name="seed_demo"', "示例内容开关应在 OOBE 内");

      const badMail = await cli.post("/setup/complete", { form: { token, username: "admin", email: "nope", password: "NekoLog2026!", password2: "NekoLog2026!", "site.title": "猫窝", use_local: "1" } });
      eq(badMail.status, 400, "邮箱非法应拒绝");
      const shortPw = await cli.post("/setup/complete", { form: { token, username: "admin", email: "a@b.co", password: "123456789", password2: "123456789", "site.title": "猫窝", use_local: "1" } });
      eq(shortPw.status, 400, "密码至少 10 位");
      const mismatch = await cli.post("/setup/complete", { form: { token, username: "admin", email: "a@b.co", password: "NekoLog2026!", password2: "NekoLog2027!", "site.title": "猫窝", use_local: "1" } });
      eq(mismatch.status, 400, "两次密码不一致应拒绝");

      const done = await cli.post("/setup/complete", {
        form: { token, username: "admin", display_name: "猫主", email: "a@b.co", password: "NekoLog2026!", password2: "NekoLog2026!", "site.title": "猫窝", "site.subtitle": "欢迎来到猫窝", "site.url": "https://cat.example", seed_form: "1", seed_demo: "1", use_local: "1" },
      });
      eq(done.status, 200, "一次提交即完成安装");
      has(done.text, "安装完成");
      const flag = await app.store.db.get("SELECT `mvalue` FROM `nk_meta` WHERE `mkey` = ?", ["installed"]);
      eq(flag?.mvalue, "1", "应在库中标记安装完成");

      const { getApp } = await import("../src/core/app.js");
      const fresh = await getApp();
      const cli2 = new Client((req, res) => dispatch(fresh, req, res));
      cli2.cookies = new Map(cli.cookies);
      app._fresh = fresh;
      const dash = await cli2.get("/admin");
      eq(dash.status, 200, `安装完成后应处于登录态（${dash.status} → ${dash.location || ""}）`);
      ok(await app.store.posts.findOne({ slug: "nekolog-hello" }), "应播种欢迎文章");
      ok(await app.store.posts.findOne({ slug: "about" }), "应播种关于页面");
      const nav = (app._fresh || app).settings.get("layout.nav");
      ok(Array.isArray(nav) && nav.length >= 5, "默认导航应被初始化");
      eq((fresh || app).settings.get("site.title"), "猫窝", "站点名称应来自 OOBE 提交");

      const anon = new Client((req, res) => dispatch(app, req, res));
      eq((await anon.get("/setup")).status, 404, "安装完成后 OOBE 应对匿名关闭");
      eq((await anon.get("/")).status, 200);
      const anonAdmin = await anon.get("/admin");
      eq(anonAdmin.status, 302);
      has(anonAdmin.location, "/admin/login");
    } finally {
      await dispose(app);
    }
  });

  test("OOBE 无人值守：NEKOLOG_BOOTSTRAP=1 全自动完成", async () => {
    const app = await makeApp("oobe-boot");
    const cli = new Client((req, res) => dispatch(app, req, res));
    const saved = { ...process.env };
    try {
      process.env.NEKOLOG_BOOTSTRAP = "1";
      process.env.NEKOLOG_SITE_TITLE = "静默猫窝";
      process.env.NEKOLOG_ADMIN_USERNAME = "silent";
      process.env.NEKOLOG_ADMIN_EMAIL = "s@b.co";
      process.env.NEKOLOG_ADMIN_PASSWORD = "Silent-Entry-2026";
      process.env.NEKOLOG_SEED_DEMO = "0";
      const r = await cli.get("/setup");
      eq(r.status, 302, "无人值守应直接跳转后台");
      has(r.location || "", "installed=1");
      eq(await app.installed(), true, "应已标记安装");
      const { getApp } = await import("../src/core/app.js");
      const fresh = await getApp();
      eq(await fresh.installed(), true, "应已安装");
      eq(fresh.settings.get("site.title"), "静默猫窝");
      const owner = await fresh.store.users.findOne({ username: "silent" });
      ok(owner && owner.role === "owner", "应按环境变量建 owner");
      eq(Number((await fresh.store.db.get("SELECT COUNT(*) AS n FROM `nk_posts`"))?.n || 0), 0, "SEED_DEMO=0 不应有示例内容");
    } finally {
      Object.keys(process.env).forEach((k) => { if (k.startsWith("NEKOLOG_") && !(k in saved)) delete process.env[k]; });
      Object.assign(process.env, saved);
      await dispose(app);
    }
  });

  test("OOBE 完成后配置里不落连接串与口令", async () => {
    const app = await makeApp("cfgfile");
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      const first = await cli.get("/setup");
      const token = (first.text.match(/name="token" value="([^"]+)"/) || [])[1];
      await cli.post("/setup/step2", { form: { token } });
      const done = await cli.post("/setup/complete", { form: { token, username: "admin", email: "a@b.co", password: "NekoLog2026!", password2: "NekoLog2026!", "site.title": "猫窝", seed_form: "1", seed_demo: "1", use_local: "1" } });
      eq(done.status, 200);
      const { readFileSync } = await import("node:fs");
      const raw = readFileSync(app._configPath, "utf8");
      const cfg = JSON.parse(raw);
      eq(cfg.installed, true, "安装标记应落盘");
      notHas(raw, "postgres://", "配置文件不得复制连接串");
      notHas(raw, "neondb_owner", "配置文件不得含数据库账号");
      notHas(raw, "NekoLog2026!", "配置文件不得含口令");
      notHas(raw, app.settings.get("security.session_secret") || "__none__", "配置文件不得含会话密钥");
    } finally {
      await dispose(app);
    }
  });
});

/* ================= 认证与会话 ================= */
suite("http / 链接与路由", () => {
  test("面包屑分隔符必须真正渲染成图标，不能漏出模板字面量", async () => {
    const { app } = await installed("crumb");
    try {
      await createPost(app, { slug: "crumb-post", title: "面包屑测试", categories: "测试分类" });
      const html = (await new Client((req, res) => dispatch(app, req, res)).get("/post/crumb-post/")).body.toString();
      const m = html.match(/<nav class="nk-crumb"[\s\S]*?<\/nav>/);
      ok(m, "文章页应渲染面包屑");
      ok(!m[0].includes("icon("), `面包屑漏出未插值的模板字面量：${m[0].slice(0, 120)}`);
      ok(m[0].includes("#nk-i-chevron_right"), "面包屑分隔符应渲染为 chevron_right 图标");
      ok(/首页[\s\S]*测试分类[\s\S]*面包屑测试/.test(m[0]), "面包屑层级应为 首页 / 分类 / 标题");
    } finally {
      await dispose(app);
    }
  });

  test("站内导航是根相对路径，只有对外元数据带站点域名", async () => {
    const { app } = await installed("paths", { "site.url": "https://blog.example.test" });
    await createPost(app);
    const home = (await app._cli.get("/")).body.toString();
    ok(!/href="https:\/\/blog\.example\.test\/(post|page|category|tag|note|links|archive)/.test(home), "首页导航被写成了绝对地址，换域名后会跳错");
    has(home, 'href="/post/test-post/"');
    has(home, '<link rel="canonical" href="https://blog.example.test/">');

    const post = (await app._cli.get("/post/test-post/")).body.toString();
    ok(!/href="https:\/\/blog\.example\.test\/(category|tag)\//.test(post), "分类/标签链接应是相对路径");
    has(post, '<link rel="canonical" href="https://blog.example.test/post/test-post/">');
    has(post, 'property="og:url" content="https://blog.example.test/post/test-post/"');
    await dispose(app);
  });
});

suite("http / 认证", () => {
  test("未登录访问后台 -> 跳转登录页并带 next", async () => {
    const { app, cli } = await installed("auth1");
    const anon = new Client((req, res) => dispatch(app, req, res));
    const r = await anon.get("/admin/content");
    eq(r.status, 302);
    has(r.location, "/admin/login?next=");
    has(r.location, encodeURIComponent("/admin/content"));
    void cli;
    await dispose(app);
  });

  test("口令错误 401；同 IP 连错达到阈值后 429", async () => {
    const { app } = await installed("auth2").then(async (x) => x);
    try {
      await app.settings.set("security.login_attempts", 3);
      const anon = new Client((req, res) => dispatch(app, req, res));
      const bad1 = await anon.post("/admin/login", { form: { username: "admin", password: "nope" }, ip: "98.1.1.1" });
      eq(bad1.status, 401);
      eq((await anon.post("/admin/login", { form: { username: "admin", password: "nope" }, ip: "98.1.1.1" })).status, 401);
      eq((await anon.post("/admin/login", { form: { username: "admin", password: "nope" }, ip: "98.1.1.1" })).status, 401);
      const locked = await anon.post("/admin/login", { form: { username: "admin", password: "nope" }, ip: "98.1.1.1" });
      eq(locked.status, 429, "超过阈值应锁定");
      const other = await anon.post("/admin/login", { form: { username: "admin", password: "nope" }, ip: "98.9.9.9" });
      eq(other.status, 401, "锁定应只对违规 IP 生效");
      const unknown = await anon.post("/admin/login", { form: { username: "nobody", password: "whatever123" }, ip: "98.2.2.2" });
      eq(unknown.status, 401);
    } finally {
      await dispose(app);
    }
  });

  test("退出登录后会话立即失效", async () => {
    const { app, cli } = await installed("auth3");
    try {
      eq(cli.cookies.has("nk_session"), true);
      await cli.post("/admin/logout", { form: {} });
      eq(cli.cookies.has("nk_session"), false, "应清除会话 Cookie");
      eq((await cli.get("/admin")).status, 302);
    } finally {
      await dispose(app);
    }
  });

  test("改密后旧会话失效（pwd_version 递增）", async () => {
    const { app, cli } = await installed("auth4");
    try {
      const id = (await app.store.users.findOne({ username: "admin" })).id;
      await app.store.users.update(id, { password: "x", pwd_version: 1 });
      eq((await cli.get("/admin")).status, 302, "旧 Cookie 应不再被信任");
    } finally {
      await dispose(app);
    }
  });

  test("伪造 Cookie 不被接受（签名校验）", async () => {
    const { app } = await installed("auth5");
    try {
      const forged = new Client((req, res) => dispatch(app, req, res));
      forged.cookies.set("nk_session", "eyJ1aWQiOiJ4Iiwicm9sZSI6Im93bmVyIiwiZXhwIjo5OTk5OTk5OTk5OTk5fQ.deadbeef");
      const r = await forged.get("/admin");
      eq(r.status, 302, "未签名的会话必须无效");
    } finally {
      await dispose(app);
    }
  });

  test("后台路径改名后，路由随重启（新实例）生效", async () => {
    const { app } = await installed("auth6");
    const dbPath = app.cfg.path;
    const cfgPath = app._configPath;
    try {
      eq((await app._cli.get("/admin")).status, 200);
      await app.settings.set("security.admin_path", "/console");
      try {
        await app.db.close();
      } catch {
        /* 忽略 */
      }
      const { createApp } = await import("../src/core/app.js");
      process.env.NEKOLOG_DATA = join(dirname(dbPath), "data");
      process.env.NEKOLOG_CONFIG = cfgPath;
      const app2 = await createApp({ db: { dialect: "sqlite", path: dbPath } });
      try {
        const cli2 = new Client((req, res) => dispatch(app2, req, res));
        const login = await cli2.post("/console/login", { form: { username: ADMIN.username, password: ADMIN.password } });
        eq(login.status, 302);
        eq((await cli2.get("/console")).status, 200, "新路径应可用");
        eq((await cli2.get("/admin")).status, 404, "旧路径不再暴露");
        eq((await cli2.get("/admin/content")).status, 404);
      } finally {
        try {
          await app2.db.close();
        } catch {
          /* 忽略 */
        }
      }
    } finally {
      await dispose(app);
    }
  });
});

/* ================= 内容管理 ================= */
suite("http / 内容", () => {
  test("新建文章 → 前台可访问 → 分页 → 切换状态 → 删除", async () => {
    const { app, cli } = await installed("content1", { "site.posts_per_page": 2 });
    try {
      const { id } = await createPost(app, { title: "第一篇", slug: "one", content: "内容一<!-- more -->更多", tags: "t1", categories: "c1" });
      ok(id, "保存后应返回编辑地址");
      const page = await cli.get("/post/one/");
      eq(page.status, 200);
      has(page.text, "第一篇");
      has(page.text, "内容一");
      has(page.text, "更多", "详情页应包含 more 之后的正文");
      const cards = await cli.get("/");
      has(cards.text, "第一篇");
      notHas(cards.text, "更多", "列表卡片摘要不得包含 more 之后的内容");
      const api = await cli.get("/api/v1/posts?limit=10");
      notHas(api.json.items[0].summary, "更多");
      const jsonList = await cli.get("/api/v1/posts?limit=10");
      eq(jsonList.json.items.length, 1, "应只包含已发布文章");
      eq(jsonList.json.items[0].categories[0].name, "c1");

      const first = await submitForm(app, "/admin/content/toggle", { id });
      eq(first.status, 200);
      eq((await app.store.posts.findOne({ id })).status, "hidden", "publish → hidden");
      eq((await cli.get("/post/one/")).status, 404, "隐藏文章不可访问");
      await submitForm(app, "/admin/content/toggle", { id });
      eq((await app.store.posts.findOne({ id })).status, "draft", "hidden → draft");
      eq((await cli.get("/post/one/")).status, 404, "草稿不可访问");
      await submitForm(app, "/admin/content/toggle", { id });
      eq((await app.store.posts.findOne({ id })).status, "publish", "draft → publish 回到发布");

      eq((await submitForm(app, "/admin/content/delete", { id })).status, 200);
      eq((await app.store.posts.findOne({ id })), null);
      eq((await cli.get("/post/one/")).status, 404);
    } finally {
      await dispose(app);
    }
  });

  test("slug 冲突自动加后缀，且支持修改 slug", async () => {
    const { app } = await installed("content2");
    try {
      const a = await createPost(app, { title: "重复", slug: "dup" });
      const b = await createPost(app, { title: "重复标题", slug: "dup", id: undefined });
      const p1 = await app.store.posts.findOne({ id: a.id });
      const p2 = await app.store.posts.findOne({ id: b.id });
      ne(p1.slug, p2.slug);
      await submitForm(app, "/admin/content/save", { id: b.id, kind: "post", title: "重复标题", slug: "dup-2", status: "publish", content: "x" });
      eq((await app.store.posts.findOne({ id: b.id })).slug, "dup-2");
      const again = await submitForm(app, "/admin/content/save", { id: a.id, kind: "post", title: "重复", slug: "dup-2", status: "publish", content: "x" });
      eq(again.status, 302);
      ne((await app.store.posts.findOne({ id: a.id })).slug, "dup-2", "已被占用时应自动改名");
    } finally {
      await dispose(app);
    }
  });

  test("自定义页面：/page/slug/ 与顶级 /slug/ 均可访问", async () => {
    const { app, cli } = await installed("content3");
    try {
      await submitForm(app, "/admin/content/save", { kind: "page", title: "留言板", slug: "guestbook", status: "publish", content: "## 留言" });
      const viaPage = await cli.get("/page/guestbook/");
      eq(viaPage.status, 200, viaPage.text.slice(0, 100));
      const top = await cli.get("/guestbook/");
      eq(top.status, 200);
      has(top.text, "留言板");
      has(top.text, "<h2");
    } finally {
      await dispose(app);
    }
  });

  test("分类与标签页渲染、云端统计、删除", async () => {
    const { app, cli } = await installed("content4");
    try {
      await createPost(app, { slug: "p1", title: "标签测试甲", tags: "next,hexo", categories: "建站" });
      await createPost(app, { slug: "p2", title: "标签测试乙", content: "x", tags: "hexo", categories: "建站", status: "publish" });
      const cat = await cli.get("/category/%E5%BB%BA%E7%AB%99/");
      eq(cat.status, 200);
      has(cat.text, "标签测试甲");
      has(cat.text, "标签测试乙");
      const tag = await cli.get("/tag/hexo/");
      eq(tag.status, 200);
      const terms = await cli.get("/api/v1/terms");
      eq(terms.json.categories[0].count, 2);
      eq(terms.json.tags.find((t) => t.slug === "hexo").count, 2);
      eq((await cli.get("/tag/next/")).status, 200);
      const tid = (await app.store.terms.findOne({ kind: "tag", slug: "next" })).id;
      eq((await submitForm(app, "/admin/terms/delete", { id: tid })).status, 200);
      eq((await cli.get("/tag/next/")).status, 404);
    } finally {
      await dispose(app);
    }
  });

  test("复选框语义：编辑器取消勾选才算关闭，接口创建默认允许评论", async () => {
    const { app, cli, postId } = await (async () => {
      const ctx = await installed("checkbox");
      const { id } = await createPost(ctx.app, { slug: "cb", content: "正文", status: "publish" });
      ctx.postId = id;
      return { ...ctx, postId: id };
    })();
    try {
      const created = await app.store.posts.findOne({ id: postId });
      eq(Number(created.allow_comment), 1, "表单未包含该控件时应保持默认允许评论");
      const noCap = new Client((req, res) => dispatch(app, req, res));
      eq((await noCap.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "猫", email: "m@b.co", content: "默认应可评论" } })).json.ok, true);
      const editor = { _controls: "allow_comment,allow_ping,sticky,featured", id: postId, kind: "post", title: created.title, slug: created.slug, content: created.content, status: "publish" };
      await submitForm(app, "/admin/content/save", { ...editor, allow_comment: "1" });
      eq(Number((await app.store.posts.findOne({ id: postId })).allow_comment), 1);
      await submitForm(app, "/admin/content/save", { ...editor });
      eq(Number((await app.store.posts.findOne({ id: postId })).allow_comment), 0, "编辑器提交但未勾选复选框应视为关闭");
    } finally {
      await dispose(app);
    }
  });

  test("存在友链时归档页仍正常（ctx 键位不得互相覆盖）", async () => {
    const { app, cli } = await installed("archive-ctx");
    try {
      await submitForm(app, "/admin/content/save", { kind: "post", _controls: "allow_comment", title: "归档检查", slug: "arch", content: "正文", status: "publish" });
      await submitForm(app, "/admin/links/save", { name: "友链甲", url: "https://a.test", status: "active" });
      await submitForm(app, "/admin/links/save", { name: "友链乙", url: "https://b.test", status: "active", group_name: "前辈" });
      for (const mode of ["timeline", "yearly", "simple"]) {
        await submitForm(app, "/admin/layout/save", { _fields: "layout.archive_mode", "layout.archive_mode": mode });
        const r = await cli.get("/archive/");
        eq(r.status, 200, `归档形态 ${mode} 应可渲染`);
        has(r.text, "归档检查");
      }
      const links = await cli.get("/links/");
      has(links.text, "友链甲");
      has(links.text, "前辈");
    } finally {
      await dispose(app);
    }
  });

  test("说说：创建、隐私过滤、点赞与重复点赞", async () => {
    const { app, cli } = await installed("content5");
    try {
      await submitForm(app, "/admin/notes/save", { content: "公开说说", images: "https://i/a.png\nhttps://i/b.png", privacy: "0", top: "1" });
      await submitForm(app, "/admin/notes/save", { content: "私密说说", privacy: "1" });
      const pub = await cli.get("/api/v1/notes");
      eq(pub.json.items.length, 1);
      eq(pub.json.items[0].images.length, 2);
      const anon = new Client((req, res) => dispatch(app, req, res));
      const anonPage = await anon.get("/notes/");
      has(anonPage.text, "公开说说");
      notHas(anonPage.text, "私密说说", "私密说说不应对匿名可见");
      const adminPage = await cli.get("/notes/");
      has(adminPage.text, "私密说说", "管理员应能在页面上核对私密内容");
      eq((await submitForm(app, "/admin/notes/save", { content: "仅登录", privacy: "2" })).status, 302);
      const after = await anon.get("/notes/");
      notHas(after.text, "仅登录", "登录可见的说说不应出现在匿名页面");
      const id = pub.json.items[0].id;
      eq((await cli.post(`/api/v1/notes/${id}/like`)).json.likes, 1);
      eq((await cli.post(`/api/v1/notes/${id}/like`)).status, 429, "同 IP 不应重复点赞");
      const del = await submitForm(app, "/admin/notes/delete", { id });
      eq(del.status, 200);
    } finally {
      await dispose(app);
    }
  });

  test("友链：后台维护 + 前台申请 + 审核通过入池", async () => {
    const { app, cli } = await installed("content6", { "page.links_apply": true });
    try {
      await submitForm(app, "/admin/links/save", { name: "猫窝", url: "https://cat.test", group_name: "朋友", status: "active", sort: "1" });
      const page = await cli.get("/links/");
      eq(page.status, 200);
      has(page.text, "猫窝");
      has(page.text, "朋友");
      const anon = new Client((req, res) => dispatch(app, req, res));
      const apply = await anon.post("/api/v1/links/apply", { json: { name: "邻居", url: "https://n.test", avatar: "https://n.test/a.png" } });
      eq(apply.json.ok, true, JSON.stringify(apply.json));
      const dup = await anon.post("/api/v1/links/apply", { json: { name: "邻居", url: "https://n.test" } });
      eq(dup.json.ok, true, "重复申请应幂等");
      const req = await app.store.linkRequests.findOne({ url: "https://n.test" });
      eq(req.status, "pending");
      await submitForm(app, "/admin/links/request", { id: req.id, action: "accept" });
      eq((await app.store.linkRequests.findOne({ id: req.id })).status, "approved");
      eq((await app.store.links.findOne({ url: "https://n.test" })) !== null, true);
      const bad = await anon.post("/api/v1/links/apply", { json: { name: "x", url: "javascript:alert(1)" } });
      eq(bad.status, 422);
    } finally {
      await dispose(app);
    }
  });

  test("预览接口渲染 Markdown 且不泄内容到前台", async () => {
    const { app, cli } = await installed("preview");
    try {
      const r = await cli.request("POST", "/admin/api/preview", { json: { content: "# 标题\n\n<script>alert(1)</script>正文", _csrf: app._csrf } });
      eq(r.status, 200, r.text.slice(0, 120));
      has(r.json.html, "<h1");
      notHas(r.json.html, "script");
      eq(r.json.toc.length, 1);
    } finally {
      await dispose(app);
    }
  });
});

/* ================= 评论 ================= */
suite("http / 评论", () => {
  async function withPost(values) {
    const ctx = await installed("comment", { "spam.dup_seconds": 0, "comment.interval": 0, "captcha.provider": "off", ...values });
    const { id } = await createPost(ctx.app, { kind: "post", slug: "cp", title: "评论试验", content: "可评论的正文", tags: "x", categories: "y", status: "publish" });
    ctx.postId = id;
    // 游客评论必须用未登录客户端（登录态会自动通过审核）
    ctx.guest = new Client((req, res) => dispatch(ctx.app, req, res));
    return ctx;
  }

  test("游客留言：通过审核并出现在列表与 RSS 之外", async () => {
    const { app, cli, guest, postId } = await withPost({ "comment.moderate": "none" });
    try {
      const r = await guest.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "路人", email: "a@b.co", site: "https://x.dev", content: "说得很好！" } });
      eq(r.status, 200, r.text.slice(0, 160));
      eq(r.json.status, "approved");
      has(r.json.item.html, "说得很好");
      has(r.json.item.avatar, "gravatar", "游客留言应解析出头像");
      const page = await cli.get("/post/cp/");
      has(page.text, "说得很好");
      has(page.text, "路人");
      // 邮箱不得出现在页面源码里
      notHas(page.text, "a@b.co", "邮箱不应外泄");
      const list = await cli.get(`/api/v1/comments?target=${postId}`);
      eq(list.json.items.length, 1);
    } finally {
      await dispose(app);
    }
  });

  test("校验：内容过短、缺昵称、非法邮箱、超长", async () => {
    const { app, guest, postId } = await withPost({ "comment.max_length": 20 });
    try {
      const base = { target: postId, kind: "post" };
      eq((await guest.post("/api/v1/comments", { json: { ...base, author: "a", email: "a@b.co", content: "" } })).status, 422);
      eq((await guest.post("/api/v1/comments", { json: { ...base, author: "", email: "a@b.co", content: "正常内容长度足够" } })).status, 422);
      eq((await guest.post("/api/v1/comments", { json: { ...base, author: "a", email: "bad-email", content: "正常内容长度足够" } })).status, 422);
      eq((await guest.post("/api/v1/comments", { json: { ...base, author: "a", email: "a@b.co", content: "十个字十个字十个字十个字十个字十个字十个字" } })).status, 422);
      eq((await guest.post("/api/v1/comments", { json: { ...base, author: "a", email: "a@b.co" } })).status, 422);
      eq((await guest.post("/api/v1/comments", { json: { target: "不存在", author: "a", email: "a@b.co", content: "内容足够长" } })).status, 404);
    } finally {
      await dispose(app);
    }
  });

  test("XSS 载荷在存储与渲染两道都被清洗", async () => {
    const { app, cli, guest, postId } = await withPost({ "comment.moderate": "none" });
    try {
      const payload = '正常 <script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">点</a>';
      const r = await guest.post("/api/v1/comments", { json: { target: postId, author: "攻", email: "a@b.co", content: payload + " 足够长度以通过校验" } });
      eq(r.json.status, "approved");
      notHas(r.json.item.html, "<script");
      notHas(r.json.item.html, "onerror");
      match(/href="/, r.json.item.html);
      const raw = await app.store.comments.findOne({ id: r.json.item.id });
      notHas(raw.html, "alert(1)");
      const page = await cli.get("/post/cp/");
      notHas(page.text, "<script>alert(1)</script>");
    } finally {
      await dispose(app);
    }
  });

  test("嵌套与深度上限扁平化", async () => {
    const { app, guest, cli, postId } = await withPost({ "comment.moderate": "none", "comment.max_depth": 2 });
    try {
      const a = await guest.post("/api/v1/comments", { json: { target: postId, author: "A", email: "a@b.co", content: "第一层内容足够长" } });
      const b = await guest.post("/api/v1/comments", { json: { target: postId, author: "B", email: "b@b.co", content: "第二层内容足够长", parent: a.json.item.id } });
      const c = await guest.post("/api/v1/comments", { json: { target: postId, author: "C", email: "c@b.co", content: "第三层内容足够长", parent: b.json.item.id } });
      eq(c.status, 200);
      const rowC = await app.store.comments.findOne({ id: c.json.item.id });
      eq(rowC.parent_id, a.json.item.id, "超过 max_depth 应挂到更浅的父节点");
      const bogus = await cli.post("/api/v1/comments", { json: { target: postId, author: "D", email: "d@b.co", content: "父不存在的情况", parent: "nope" } });
      eq(bogus.status, 404);
    } finally {
      await dispose(app);
    }
  });

  test("先审后发：first 策略下访客首条待审", async () => {
    const { app, cli, postId } = await withPost({ "comment.moderate": "first" });
    const anon = new Client((req, res) => dispatch(app, req, res));
    try {
      const r1 = await anon.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "新访客", email: "new@b.co", content: "第一条应该待审" } });
      eq(r1.json.status, "pending");
      await submitForm(app, "/admin/comments/status", { id: r1.json.item.id, status: "approved" });
      const r2 = await anon.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "新访客", email: "new@b.co", content: "第二条应该直接通过" } });
      eq(r2.json.status, "approved");
      const pending = await anon.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "另一个", email: "oth@b.co", content: "待审的第三条内容" } });
      eq(pending.json.status, "pending");
      const page = await anon.get("/post/cp/");
      notHas(page.text, "待审的第三条内容", "未审核评论不得公开");
      const adminPage = await cli.get("/admin/comments?status=pending");
      has(adminPage.text, "待审的第三条内容");
    } finally {
      await dispose(app);
    }
  });

  test("反垃圾命中进入 spam/junk，且站长可复核原因", async () => {
    const { app, cli, postId } = await withPost({ "spam.words": ["*博彩*"], "spam.honeypot": true, "comment.moderate": "none" });
    try {
      const anon = new Client((req, res) => dispatch(app, req, res));
      const spam = await anon.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "卖", email: "s@b.co", content: "线上博彩平台注册送现金" } });
      eq(spam.json.ok, true, JSON.stringify(spam.json));
      ok(["spam", "junk", "pending"].includes(spam.json.status), spam.json.status);
      const row = await app.store.comments.findOne({ id: spam.json.item.id });
      has(row.reason, "关键词");
      ok(row.score > 0, `应记录风险分：${JSON.stringify({ s: row.score, r: row.reason })}`);
      const hp = await anon.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "机器人", email: "bot@b.co", content: "蜜罐测试内容足够长度", _hp: "filled" } });
      eq(hp.status, 200, "蜜罐命中应静默受理而不是报错");
      eq(hp.json.message, "已提交");
      const hpRow = await app.store.comments.findOne({ target_id: postId, author: "机器人" });
      eq(hpRow, null, "蜜罐评论不得入库");
      await submitForm(app, "/admin/comments/status", { id: spam.json.item.id, status: "approved" });
      eq((await app.store.comments.findOne({ id: spam.json.item.id })).status, "approved");
      const del = await submitForm(app, "/admin/comments/delete", { id: spam.json.item.id });
      eq(del.json.ok, true);
    } finally {
      await dispose(app);
    }
  });

  test("本机人机验证未通过时拒绝评论", async () => {
    const { app, cli, postId } = await withPost({ "captcha.provider": "local", "captcha.position": "all", "comment.moderate": "none" });
    try {
      const anon = new Client((req, res) => dispatch(app, req, res));
      const noCap = await anon.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "无验证", email: "n@b.co", content: "没有任何验证答案的内容" } });
      eq(noCap.json.error, "captcha");
      const ch = await anon.post("/api/v1/captcha");
      eq(ch.status, 200);
      has(ch.text, "<svg");
      const answer = await app.cache.get(`cap:${ch.json.id}`);
      const wrong = await anon.post("/api/v1/comments", { json: { target: postId, author: "错答案", email: "w@b.co", content: "带验证但答案错误的内容", cap_id: ch.json.id, cap_answer: "不可能对" } });
      eq(wrong.json.error, "captcha");
      const ch2 = await anon.post("/api/v1/captcha");
      const a2 = await app.cache.get(`cap:${ch2.json.id}`);
      const good = await anon.post("/api/v1/comments", { json: { target: postId, author: "对答案", email: "g@b.co", content: "带正确验证答案的评论内容", cap_id: ch2.json.id, cap_answer: String(a2.a) } });
      eq(good.json.ok, true, JSON.stringify(good.json));
    } finally {
      await dispose(app);
    }
  });

  test("站长回复自动通过并标记管理员", async () => {
    const { app, cli, guest: anonCli, postId } = await withPost({ "comment.moderate": "guest-only" });
    try {
      const g = await anonCli.post("/api/v1/comments", { json: { target: postId, author: "访客", email: "v@b.co", content: "访客内容应待审" } });
      eq(g.json.status, "pending", JSON.stringify(g.json));
      const parent = g.json.item.id;
      await submitForm(app, "/admin/comments/reply", { target: postId, parent, content: "站长的回复" });
      const rows = await app.store.comments.find({ target_id: postId }, {});
      const admin = rows.find((r) => r.author === "站长");
      eq(admin.status, "approved");
      eq(Number(admin.is_admin), 1);
      const page = await cli.get("/post/cp/");
      has(page.text, "站长的回复");
      has(page.text, "博主");
    } finally {
      await dispose(app);
    }
  });

  test("评论可关闭：全站开关 / 单篇开关 / 过期自动关闭", async () => {
    const { app, cli, postId } = await withPost({ "comment.moderate": "none" });
    const anon = new Client((req, res) => dispatch(app, req, res));
    try {
      await app.settings.set("comment.enabled", false);
      eq((await anon.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "a", email: "a@b.co", content: "关闭后不应成功" } })).status, 403);
      await app.settings.set("comment.enabled", true);
      await app.store.posts.update(postId, { allow_comment: 0 });
      eq((await anon.post("/api/v1/comments", { json: { target: postId, kind: "post", author: "a", email: "a@b.co", content: "单篇关闭后不应成功" } })).status, 403);
      await app.store.posts.update(postId, { allow_comment: 1, date: "2020-01-01T00:00:00.000Z" });
      await app.settings.set("comment.close_after", 1);
      const page = await cli.get("/post/cp/");
      has(page.text, "该篇评论已关闭");
    } finally {
      await dispose(app);
    }
  });

  test("外部评论系统：注入挂载容器而非本机评论区", async () => {
    const { app, cli, guest, postId } = await withPost({ "comment.provider": "external", "comment.external_script": "https://cdn.test/waline.js", "comment.external_css": "https://cdn.test/waline.css", "comment.external_init": "NekoLogComments.mountExternal({ el: '#comment-mount' })" });
    try {
      const page = await cli.get("/post/cp/");
      has(page.text, 'id="comment-mount"');
      has(page.text, "cdn.test/waline.js");
      has(page.text, "cdn.test/waline.css");
      notHas(page.text, "data-comment-form");
      eq((await guest.post("/api/v1/comments", { json: { target: postId, author: "a", email: "a@b.co", content: "外部模式下本机接口应关闭" } })).status, 403);
    } finally {
      await dispose(app);
    }
  });
});

/* ================= 媒体上传 ================= */
suite("http / 媒体", () => {
  async function upload(app, files) {
    return app._cli.request("POST", app.settings.get("security.admin_path") + "/media/upload", { files });
  }
  test("multipart 上传（真实表单编码 + CSRF）→ 回读 → 删除", async () => {
    const { app, cli } = await installed("media");
    try {
      const page = await cli.get("/admin/media");
      eq(page.status, 200);
      const r = await cli.request("POST", "/admin/media/upload", {
        headers: { "x-csrf-token": app._csrf },
        multipart: { _csrf: app._csrf, note: "测试" },
        files: [
          { field: "file", filename: "photo.png", type: "image/png", data: tinyPng() },
          { field: "file", filename: "\u5e26\u7a7a\u683c \u4e0e\u4e2d\u6587.png", type: "image/png", data: tinyPng() },
        ],
      });
      eq(r.json ? r.status : `status=${r.status} body=${r.text.slice(0, 200)}`, 200);
      eq(r.json.files.length, 2, JSON.stringify(r.json).slice(0, 200));
      has(r.json.files[0].url, "/uploads/");
      const back = await cli.get(r.json.files[0].url);
      eq(back.status, 200);
      eq(back.body.length, tinyPng().length);
      has(String(back.headers["content-type"]), "image/png");
      const list = await cli.get("/admin/media");
      has(list.text, "photo");
      const del = await submitForm(app, "/admin/media/delete", { id: r.json.files[0].id });
      eq(del.json.ok, true);
      eq((await cli.get(r.json.files[0].url)).status, 404);
    } finally {
      await dispose(app);
    }
  });

  test("上传拒绝伪装类型与超限，并记入审计", async () => {
    const { app, cli } = await installed("media2", { "storage.max_mb": 1 });
    try {
      const r = await cli.request("POST", "/admin/media/upload", {
        headers: { "x-csrf-token": app._csrf },
        multipart: { _csrf: app._csrf },
        files: [
          { field: "file", filename: "webshell.php", type: "image/php", data: Buffer.from("<?php system($_GET[c]);") },
          { field: "file", filename: "big.png", type: "image/png", data: Buffer.alloc(2 * 1024 * 1024) },
        ],
      });
      eq(r.status, 200);
      eq(r.json.files.length, 0);
      eq(Number((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_media`")).n), 0);
      const log = await app.store.activity.find({ action: "media.fail" }, {});
      ok(log.length >= 1, "失败应记入审计日志");
    } finally {
      await dispose(app);
    }
  });

  test("对象存储模式由服务端代理回源，删除后缓存即时失效", async () => {
    const { app, cli } = await installed("media-s3");
    try {
      // 模拟 S3 驱动：不触达真实桶，只验证代理层契约
      await app.settings.set("storage.driver", "s3");
      const calls = [];
      app.storage.fetchObject = async (key) => {
        calls.push(key);
        if (String(key).includes("gone")) return null;
        if (key.includes("..")) return null;
        return { buffer: Buffer.from("obj:" + String(key)), mime: "image/png", cache: "private, max-age=60" };
      };
      const r = await cli.get("/uploads/2026/01/a.png");
      eq(r.status, 200);
      eq(r.headers["content-type"], "image/png");
      eq(r.headers["cache-control"], "private, max-age=60");
      eq(r.text, "obj:2026/01/a.png");
      eq(calls.length, 1, "首次应回源");
      await cli.get("/uploads/2026/01/a.png");
      eq(calls.length, 1, "第二次应命中缓存");

      app.purgeMedia("2026/01/a.png");
      await cli.get("/uploads/2026/01/a.png");
      eq(calls.length, 2, "purge 后必须重新回源");

      eq((await cli.get("/uploads/gone.png")).status, 404);
      eq((await cli.get("/uploads/..%2f..%2fetc%2fpasswd")).status, 404);
      eq((await cli.get("/uploads/%2e%2e/%2e%2e/etc/passwd")).status, 404);
    } finally {
      await dispose(app);
    }
  });

  test("路径穿越：/uploads/../../etc/passwd 与 /_nk/../package.json", async () => {
    const { app, cli } = await installed("media3");
    try {
      eq((await cli.get("/uploads/../../../etc/passwd")).status, 404);
      eq((await cli.get("/uploads/%2e%2e%2f%2e%2e%2fetc/passwd")).status, 404);
      const r = await cli.get("/_nk/../package.json");
      ok(r.status === 404 || !r.text.includes('"nekolog"'), "静态目录不得逃逸");
      eq((await cli.get("/favicon.ico")).status, 204, "未设置站点图标应空响应而非 500");
    } finally {
      await dispose(app);
    }
  });
});

/* ================= 设置 ================= */
suite("http / 设置", () => {
  test("开关与数值类型正确落库；partial 提交不清空其它项", async () => {
    const { app } = await installed("set1");
    try {
      await app.settings.set("theme.seed", "#123456");
      await submitForm(app, "/admin/appearance/save", { _fields: "theme.bg_opacity,theme.glass", "theme.bg_opacity": "37", "theme.glass": "strong" });
      eq(app.settings.get("theme.bg_opacity"), 37, "number 应被强制转型");
      eq(app.settings.get("theme.glass"), "strong");
      eq(app.settings.get("theme.seed"), "#123456", "本次未提交的字段不得被清空");
      const off = await submitForm(app, "/admin/appearance/save", { _fields: "theme.bg_random", "theme.bg_random": "" });
      eq(off.status, 302);
      eq(app.settings.get("theme.bg_random"), false, "声明了但缺失的开关视为关闭");
    } finally {
      await dispose(app);
    }
  });

  test("非法 JSON / 非法值不会破坏设置", async () => {
    const { app } = await installed("set2");
    try {
      const r = await submitForm(app, "/admin/layout/save", { _fields: "layout.nav", "layout.nav": "{坏掉的 JSON" });
      eq(r.status, 400);
      has(r.text, "合法");
      await submitForm(app, "/admin/layout/save", { _fields: "site.posts_per_page" });
      const r2 = await submitForm(app, "/admin/appearance/save", { _fields: "theme.content_width", "theme.content_width": "abc" });
      eq(r2.status, 302);
      const css = app.theme.css();
      notHas(css, "NaN");
    } finally {
      await dispose(app);
    }
  });

  test("密钥保存后不在任何公开出口出现，且留空表示不变", async () => {
    const { app, cli } = await installed("set3");
    try {
      await submitForm(app, "/admin/security/save", { _fields: "spam.akismet_key,captcha.secret_key", "spam.akismet_key": "AK-MAGIC-VALUE", "captcha.secret_key": "CS-MAGIC-VALUE" });
      eq(app.settings.get("spam.akismet_key"), "AK-MAGIC-VALUE");
      await submitForm(app, "/admin/security/save", { _fields: "spam.akismet_key", "spam.akismet_key": "" });
      eq(app.settings.get("spam.akismet_key"), "AK-MAGIC-VALUE", "密钥留空应保持原值");

      const anon = new Client((req, res) => dispatch(app, req, res));
      for (const path of ["/", "/post/one/", "/api/v1/site", "/admin/login"]) {
        const r = await anon.get(path);
        notHas(r.text, "AK-MAGIC-VALUE", `${path} 泄漏了 Akismet key`);
        notHas(r.text, "CS-MAGIC-VALUE", `${path} 泄漏了验证 secret`);
      }
      const adminPage = await cli.get("/admin/security");
      notHas(adminPage.text, "AK-MAGIC-VALUE", "后台也不应回显完整密钥");
      has(adminPage.text, "已设置，留空保持不变");
    } finally {
      await dispose(app);
    }
  });

  test("自定义 CSS/JS 注入生效（站长可信输入）", async () => {
    const { app, cli } = await installed("set4");
    try {
      await submitForm(app, "/admin/advanced/save", {
        _fields: "theme.custom_css,theme.custom_js,theme.head_extra",
        "theme.custom_css": ".nk-card{outline:3px dashed red}",
        "theme.custom_js": "console.log('nekolog-custom-js')",
        "theme.head_extra": "<meta name=\"verify\" content=\"v1\">",
      });
      const page = await cli.get("/");
      has(page.text, "outline:3px dashed red");
      has(page.text, "console.log('nekolog-custom-js')");
      has(page.text, 'name="verify"');
    } finally {
      await dispose(app);
    }
  });

  test("路径设置改变站点路由（对齐 Hexo permalink）", async () => {
    const { app, cli } = await installed("set5", { "page.post_permalink": "yyyy/mm/slug", "page.post_prefix": "/blog/" });
    try {
      await createPost(app, { slug: "deep", content: "内容", status: "publish" });
      const d = new Date();
      const path = `/blog/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/deep/`;
      eq((await cli.get(path)).status, 200, `应可通过 ${path} 访问`);
      const api = await cli.get("/api/v1/posts?limit=5");
      const found = api.json.items.find((x) => x.slug === "deep");
      has(found.url, path.replace(/\/$/, ""));
    } finally {
      await dispose(app);
    }
  });

  test("首页公告/页脚支持 HTML+Markdown 并套用主题", async () => {
    const { app, cli } = await installed("set6", {
      "site.notice": "维护 <b>公告</b>：<a href=\"https://x.test\">详情</a><script>alert(1)</script>",
      "site.notice_level": "warning",
      "site.footer": "© 2026 [NekoLog](https://nekolog.test) <br> 自定义",
    });
    try {
      const page = await cli.get("/");
      has(page.text, "维护 <b>公告</b>");
      has(page.text, "is-warning");
      notHas(page.text, "<script>alert(1)</script>");
      has(page.text, 'href="https://nekolog.test"');
      has(page.text, "自定义");
    } finally {
      await dispose(app);
    }
  });

  test("未上传品牌图标时不得出现自动生成的图片", async () => {
    const { app, cli } = await installed("brand");
    try {
      const page = await cli.get("/");
      notHas(page.text, "data:image");
      notHas(page.text, "brand/logo");
      ok(page.text.includes('class="nk-profile-av is-none"') || page.text.includes("nk-brand-text"));
      await submitForm(app, "/admin/appearance/save", { _fields: "brand.logo", "brand.logo": "https://cdn.me/logo.svg" });
      const after = await cli.get("/");
      has(after.text, "logo.svg");
    } finally {
      await dispose(app);
    }
  });

  test("edge-cache：只有匿名公开页进边缘缓存", async () => {
    const { app } = await installed("cdn1", { "adv.feature_flags": ["edge-cache"] });
    try {
      const pub = () => new Client((req, res) => dispatch(app, req, res));
      const home = await pub().get("/");
      has(String(home.headers["cache-control"] || ""), "s-maxage", "匿名首页应可边缘缓存");
      has(String(home.headers["vary"] || ""), "Cookie", "缓存必须按 Cookie 变体");
      const withCookie = new Client((req, res) => dispatch(app, req, res));
      withCookie.cookies.set(nkSessionCookie(), "fake");
      notHas(String((await withCookie.get("/")).headers["cache-control"] || ""), "s-maxage", "带会话 Cookie 的响应不能进共享缓存");
      for (const p of ["/admin", "/api/v1/posts", "/setup"]) {
        notHas(String((await pub().get(p)).headers["cache-control"] || ""), "s-maxage", `${p} 不应被边缘缓存`);
      }
      // robots.txt 必须可缓存：否则爬虫要等函数冷启动，抓取超时会被判定为「无效」
      const robots = await pub().get("/robots.txt");
      has(String(robots.headers["cache-control"] || ""), "s-maxage", "robots.txt 应允许边缘缓存");
      has((await pub().get("/robots.txt")).text.endsWith("\n"), true, "robots.txt 应以换行结尾");
    } finally {
      await dispose(app);
    }
  });

  test("edge-cache：无服务器环境默认开启，本地默认关闭", async () => {
    const { app } = await installed("cdn2");
    const pub = () => new Client((req, res) => dispatch(app, req, res));
    const saved = process.env.EO_MAKERS;
    try {
      delete process.env.EO_MAKERS;
      notHas(String((await pub().get("/")).headers["cache-control"] || ""), "s-maxage", "本地开发不应缓存 HTML");
      process.env.EO_MAKERS = "1";
      has(String((await pub().get("/")).headers["cache-control"] || ""), "s-maxage", "Makers/Vercel 应默认把匿名页交给边缘缓存");
    } finally {
      if (saved === undefined) delete process.env.EO_MAKERS;
      else process.env.EO_MAKERS = saved;
      await dispose(app);
    }
  });

  const nkSessionCookie = () => "nk_session";

});

/* ================= 开放 API ================= */
suite("http / API", () => {
  test("列表过滤：标签 / 分类 / 年份 / 关键词 / 分页边界", async () => {
    const { app, cli } = await installed("api1");
    try {
      await createPost(app, { slug: "a1", title: "Redis 实践", tags: "db,cache", categories: "后端", status: "publish" });
      await createPost(app, { slug: "a2", title: "Nginx 调优", tags: "ops", categories: "运维", status: "publish" });
      await createPost(app, { slug: "a3", title: "Redis 高级", tags: "db", categories: "后端", status: "publish" });
      eq((await cli.get("/api/v1/posts?limit=2")).json.items.length, 2);
      eq((await cli.get("/api/v1/posts?tag=db")).json.items.length, 2);
      eq((await cli.get("/api/v1/posts?category=运维")).json.items.length, 1);
      eq((await cli.get("/api/v1/posts?q=redis")).json.items.length, 2);
      eq((await cli.get(`/api/v1/posts?year=${new Date().getUTCFullYear()}`)).json.items.length, 3);
      ok((await cli.get("/api/v1/posts?page=999")).json.items.length >= 0);
      eq((await cli.get("/api/v1/posts/a1")).json.title, "Redis 实践");
      eq((await cli.get("/api/v1/posts/no-such")).status, 404);
      const full = await cli.get("/api/v1/posts/a1");
      has(full.text, '"html"');
      ok(full.json.wordage > 0, "应统计字数");
      ok(Array.isArray(full.json.tags));
    } finally {
      await dispose(app);
    }
  });

  test("隐藏文章对匿名不可见，草稿同样不可见", async () => {
    const { app, cli } = await installed("api2");
    try {
      await createPost(app, { slug: "secret", title: "隐藏", status: "hidden" });
      await createPost(app, { slug: "drafty", title: "草稿", status: "draft" });
      eq((await cli.get("/post/secret/")).status, 404);
      eq((await cli.get("/api/v1/posts/secret")).status, 404);
      eq((await cli.get("/api/v1/posts?q=隐藏")).json.items.length, 0);
    } finally {
      await dispose(app);
    }
  });

  test("文章访问密码：错误拒绝、正确解锁", async () => {
    const { app } = await installed("api3", { "security.cookie_secure": false });
    try {
      await createPost(app, { slug: "lock", title: "加密", content: "秘密正文", status: "publish", password: "hunter2" });
      const anon = new Client((req, res) => dispatch(app, req, res));
      const locked = await anon.get("/post/lock/");
      eq(locked.status, 401);
      notHas(locked.text, "秘密正文", "锁页不得泄漏正文");
      eq((await anon.post("/api/v1/unlock", { json: { id: (await app.store.posts.findOne({ slug: "lock" })).id, password: "错" } })).status, 401);
      const okRes = await anon.post("/api/v1/unlock", { json: { id: (await app.store.posts.findOne({ slug: "lock" })).id, password: "hunter2" } });
      eq(okRes.json.ok, true);
      const seen = await anon.get("/post/lock/");
      eq(seen.status, 200);
      has(seen.text, "秘密正文");
      const admin = app._cli;
      has((await admin.get("/post/lock/")).text, "秘密正文", "管理员无需密码");
    } finally {
      await dispose(app);
    }
  });

  test("令牌鉴权：只读令牌不能改内容，失效令牌被拒", async () => {
    const { app, cli } = await installed("api4");
    try {
      const created = await submitForm(app, "/admin/tokens/create", { name: "只读", scopes: "read" });
      has(created.text, "令牌已生成");
      const token = created.text.match(/nlk_[A-Za-z0-9_-]+/)[0];
      const row = await app.store.tokens.findOne({});
      const bearer = new Client((req, res) => dispatch(app, req, res));
      const list = await bearer.get("/api/v1/posts", { headers: { authorization: `Bearer ${token}` } });
      eq(list.status, 200);
      const adminViaToken = await bearer.get("/admin/content", { headers: { authorization: `Bearer ${token}` } });
      ok(adminViaToken.status === 302 || adminViaToken.status === 403, "令牌不得进入后台 HTML 区域");
      if (adminViaToken.status === 302) has(adminViaToken.location, "/admin/login");
      notHas(adminViaToken.text, "新建文章");
      const write = await submitForm(app, "/admin/tokens/create", { name: "读写", scopes: "read,write" });
      const wtok = write.text.match(/nlk_[A-Za-z0-9_-]+/)[0];
      const b2 = new Client((req, res) => dispatch(app, req, res));
      eq((await b2.get("/api/v1/posts", { headers: { authorization: `Bearer ${wtok}` } })).status, 200);
      // 不存在的令牌
      eq((await b2.get("/api/v1/posts", { headers: { authorization: "Bearer nlk_not-a-real-token" } })).status, 200, "只读端点无需令牌；带错令牌也不应 500");
      await app.store.tokens.update(row.id, { enabled: 0 });
      const after = await submitForm(app, "/admin/tokens/delete", { id: row.id });
      eq(after.json.ok, true);
      void cli;
    } finally {
      await dispose(app);
    }
  });

  test("速率限制与关闭开关", async () => {
    const { app, cli } = await installed("api5", { "api.rate_limit": 3 });
    try {
      const cli2 = new Client((req, res) => dispatch(app, req, res));
      cli2.ip = "77.0.0.1";
      for (let i = 0; i < 3; i++) eq((await cli2.get("/api/v1/terms", { ip: "77.0.0.1" })).status, 200);
      const limited = await cli2.get("/api/v1/terms", { ip: "77.0.0.1" });
      eq(limited.status, 429);
      await app.settings.set("api.enabled", false);
      eq((await cli.get("/api/v1/terms", { ip: "77.9.9.9" })).status, 403);
      await app.settings.set("api.enabled", true);
    } finally {
      await dispose(app);
    }
  });

  test("订阅源与元文件内容健全", async () => {
    const { app, cli } = await installed("feed");
    try {
      await createPost(app, { slug: "f1", title: "订阅测试", content: "段落 <b>粗</b> & &amp;", status: "publish", tags: "rss" });
      const rss = await cli.get("/feeds/rss.xml");
      eq(rss.status, 200);
      has(rss.headers["content-type"], "xml");
      has(rss.text, "<rss");
      has(rss.text, "订阅测试");
      has(rss.text, "<![CDATA[");
      notHas(rss.text, "<script");
      const atom = await cli.get("/feeds/atom.xml");
      has(atom.text, "<feed");
      const sm = await cli.get("/sitemap.xml");
      ok((sm.text.match(/<url>/g) || []).length >= 3, "sitemap 应包含文章/分类/标签");
      has(sm.text, "<loc>");
      const robots = await cli.get("/robots.txt");
      has(robots.text, "Disallow: /admin");
      const man = await cli.get("/manifest.webmanifest");
      eq(man.json.name, app.settings.get("site.title"));
    } finally {
      await dispose(app);
    }
  });

  test("搜索：空输入与无结果都不报错", async () => {
    const { app, cli } = await installed("search");
    try {
      eq((await cli.get("/search/")).status, 200);
      eq((await cli.get("/search/?q=zzzz不存在")).status, 200);
      const empty = await cli.get("/api/v1/search");
      eq(empty.status, 200);
      eq(empty.json.items.length, 0);
      eq((await cli.get("/api/v1/comments")).status, 400);
      const long = await cli.get(`/search/?q=${"很长的查询".repeat(30)}`);
      eq(long.status, 200);
    } finally {
      await dispose(app);
    }
  });
});

function articleBody(html) {
  const m = /<div class="nk-article-body md-body">([\s\S]*?)<\/div>\s*(?:<div class="nk-article-tags"|<div class="nk-copyright")/.exec(String(html || ""));
  return m ? m[1] : String(html || "");
}

/* ================= 安全与协议边界 ================= */
suite("http / 安全", () => {
  test("CSRF：匿名评论可提交，跨站登录态写操作被拒", async () => {
    const { app, cli } = await installed("csrf", { "comment.moderate": "none", "captcha.provider": "off" });
    try {
      const { id } = await createPost(app, { slug: "cs", content: "可评论" });
      const anon = new Client((req, res) => dispatch(app, req, res));
      eq((await anon.post("/api/v1/comments", { json: { target: id, author: "外部访客", email: "e@b.co", content: "没有 CSRF 也应能评论" } })).json.ok, true);
      const noCsrf = await cli.post("/admin/content/save", { form: { kind: "post", title: "x", content: "y" } });
      eq(noCsrf.status, 403, "登录态写操作必须带 CSRF");
      const badCsrf = await cli.post("/admin/content/save", { form: { kind: "post", title: "x", content: "y", _csrf: "forged" } });
      eq(badCsrf.status, 403);
    } finally {
      await dispose(app);
    }
  });

  test("POST body 边界：超大体积 413、非法 JSON 400、空 body 不崩", async () => {
    const { app, cli } = await installed("body");
    try {
      const big = await cli.post("/admin/content/save", { raw: "x".repeat(13 * 1024 * 1024), headers: { "content-type": "text/plain" } });
      eq(big.status, 413);
      eq((await cli.post("/api/v1/comments", { raw: "{坏json", headers: { "content-type": "application/json" } })).status, 400);
      eq((await cli.post("/api/v1/comments", { json: {} })).status, 400);
    } finally {
      await dispose(app);
    }
  });

  test("方法不允许与未知端点", async () => {
    const { app, cli } = await installed("method");
    try {
      eq((await cli.request("DELETE", "/")).status, 405);
      eq((await cli.get("/api/v1/nope")).status, 404);
      eq((await cli.get("/api/v1/not-existing-endpoint")).status, 404);
      eq((await cli.get("/totally/unknown/")).status, 404);
      const html404 = await cli.get("/no/such/page/", { headers: { accept: "text/html" } });
      eq(html404.status, 404);
      has(html404.text, "页面不存在");
    } finally {
      await dispose(app);
    }
  });

  test("安全响应头齐全", async () => {
    const { app, cli } = await installed("headers");
    try {
      const r = await cli.get("/");
      eq(r.headers["x-content-type-options"], "nosniff");
      eq(r.headers["x-frame-options"], "SAMEORIGIN");
      has(String(r.headers["referrer-policy"]), "strict-origin");
      has(String(r.headers["content-security-policy"]), "default-src 'self'");
      const custom = await post(app, "/admin/security/save", { _fields: "security.csp", "security.csp": "default-src 'none'" });
      eq(custom.status, 302);
      eq((await cli.get("/")).headers["content-security-policy"], "default-src 'none'");
      const admin = await cli.get("/admin");
      has(String(admin.headers["x-robots-tag"]), "noindex");
    } finally {
      await dispose(app);
    }
  });

  test("注入类输入按字面处理：SQL 片段 / 脚本 / 超长标题", async () => {
    const { app, cli } = await installed("inject");
    try {
      const weird = "'; DROP TABLE nk_posts; --";
      const { id } = await createPost(app, { slug: "sql", title: weird, content: weird });
      ok(id);
      eq((await app.store.posts.findOne({ id })).title, weird);
      const page = await cli.get("/post/sql/");
      const body = articleBody(page.text);
      has(page.text, "&#39;", "标题中的单引号应被转义");
      has(body, "DROP TABLE", "文本本身仍以字面呈现");
      notHas(body, "<script");
      const long = await createPost(app, { slug: "long", title: "标".repeat(5000), content: "x" });
      ok((await app.store.posts.findOne({ id: long.id })).title.length <= 200);
      eq((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_posts`")).n >= 2, true, "表未被删除");
    } finally {
      await dispose(app);
    }
  });

  test("XSS 经文章正文（作者可信但仍走白名单）", async () => {
    const { app, cli } = await installed("xss");
    try {
      await createPost(app, {
        slug: "xss",
        content: '<div onclick="evil()">文本</div>\n\n<object data="/e"></object>\n\n<iframe src="https://evil.test"></iframe>\n\n<a href="data:text/html,<script>1</script>">d</a>',
      });
      const page = await cli.get("/post/xss/");
      const body = articleBody(page.text);
      ok(body.length > 20, "应能定位到正文容器");
      notHas(body, "onclick");
      notHas(body, "<iframe");
      notHas(body, "<object");
      notHas(body, 'href="data:text/html');
    } finally {
      await dispose(app);
    }
  });

  test("IP 溯源使用转发头（限流按真实客户端）", async () => {
    const { app } = await installed("ip");
    try {
      await app.settings.set("api.rate_limit", 2);
      const a = new Client((req, res) => dispatch(app, req, res));
      eq((await a.get("/api/v1/terms", { ip: "1.2.3.4" })).status, 200);
      eq((await a.get("/api/v1/terms", { ip: "1.2.3.4" })).status, 200);
      eq((await a.get("/api/v1/terms", { ip: "1.2.3.4" })).status, 429);
      eq((await a.get("/api/v1/terms", { ip: "5.6.7.8" })).status, 200, "不同客户端不应互相影响");
    } finally {
      await dispose(app);
    }
  });

  test("活动日志覆盖关键动作", async () => {
    const { app, cli } = await installed("audit");
    try {
      await createPost(app, { slug: "audit-post", title: "审计" });
      await submitForm(app, "/admin/site/save", { _fields: "site.subtitle", "site.subtitle": "审计过的站点" });
      const acts = await app.store.activity.find({}, { order: "`created_at` DESC" });
      const seen = acts.map((a) => a.action);
      has(seen.join(","), "post.create");
      has(seen.join(","), "settings.save");
      has(seen.join(","), "auth.login");
      ok(acts.every((a) => a.level !== "error"), "不应有错误级日志");
      const created = acts.find((a) => a.action === "post.create");
      eq(created.actor, "admin", "审计应记录操作者");
      ok(created.created_at, "审计应带时间");
      match(/audit-post/, JSON.stringify(created));
    } finally {
      await dispose(app);
    }
  });
});

/* ================= 第二方言实测 ================= */
suite("http / libsql 方言", () => {
  test("libsql 客户端可完成迁移与 CRUD（同一套 SQL）", async () => {
    let client = null;
    try {
      const mod = await import("@libsql/client");
      client = mod.createClient ? mod : null;
    } catch {
      client = null;
    }
    if (!client) {
      ok(true, "未安装 @libsql/client，跳过（安装 optionalDependencies 后会执行）");
      return;
    }
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = await mkdtemp(join(tmpdir(), "nk-libsql-"));
    const { createApp } = await import("../src/core/app.js");
    const { hashPassword, uid } = await import("../src/core/util.js");
    const app = await createApp({ db: { dialect: "libsql", url: `file:${join(dir, "t.db")}` } });
    try {
      eq(app.db.dialect, "libsql");
      ok(app.db.version >= 1);
      await app.markInstalled();
      await app.store.users.insert({ id: uid(20), username: "admin", email: "l@b.co", password: await hashPassword("libsql-password"), display_name: "L", avatar: "", bio: "", role: "owner", provider: "local", status: "active", pwd_version: 0, created_at: new Date().toISOString(), last_login: "" });
      const cli = new Client((req, res) => dispatch(app, req, res));
      eq((await cli.post("/admin/login", { form: { username: "admin", password: "libsql-password" } })).status, 302);
      app._cli = cli;
      app._csrf = ((await cli.get("/admin")).text.match(/csrf":"([^"]+)"/) || [])[1];
      const { savePost, listPosts, stats } = await import("../src/core/models.js");
      const p = await savePost(app.store, null, { kind: "post", title: "libsql 测试", content: "abc", status: "publish", tags: "lib" });
      eq(p.slug, "libsql-测试");
      eq((await listPosts(app.store, { kind: "post", status: "publish" })).length, 1);
      eq((await stats(app.store)).posts, 1);
      eq((await submitForm(app, "/admin/content/save", { kind: "post", title: "第二篇", slug: "two", content: "x", status: "publish" })).status, 302);
      await app.settings.set("site.title", "libsql 站点");
      const again = await app.store.db.get("SELECT * FROM `nk_settings` WHERE `skey` = ?", ["site.title"]);
      eq(JSON.parse(again.svalue), "libsql 站点");
      await app.store.notes.insert({ id: "n1", content: "libsql 说说", images: "[]", privacy: 0, top: 0, likes: 0, allow_comment: 1, created_at: new Date().toISOString() });
      eq((await app.store.notes.findOne({ id: "n1" })).content, "libsql 说说");
      const home = await cli.get("/");
      eq(home.status, 200);
      has(home.text, "第二篇");
      eq((await cli.get("/post/two/")).status, 200);
      const del = await submitForm(app, "/admin/content/delete", { id: p.id });
      eq(del.json.ok, true);
    } finally {
      try {
        await app.db.close?.();
      } catch {
        /* 忽略 */
      }
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/* ================= 需求交付断言 ================= */
suite("http / 交付断言", () => {
  test("后台文档覆盖全部设置项，且不出现在前台", async () => {
    const { app, cli } = await installed("docs");
    try {
      const ref = await cli.get("/admin/docs/reference");
      eq(ref.status, 200);
      const rows = (ref.text.match(/<tr[^>]*>/g) || []).length - (ref.text.match(/<thead>/g) || []).length;
      ok(rows >= FIELDS.length, `文档表格应至少包含 ${FIELDS.length} 个设置项，实际 ${rows}`);
      for (const key of ["theme.seed", "comment.gravatar_base", "captcha.provider", "storage.endpoint", "db.dialect", "page.post_permalink"]) {
        has(ref.text, key, `文档缺少 ${key}`);
      }
      for (const [id, title] of [["start", "上手与部署"], ["data", "数据库与存储"], ["comment", "评论、身份与头像"], ["security", "人机验证与反垃圾"], ["hexo", "从 Hexo 迁移"], ["api", "开放 API"], ["theme", "主题与自定义"]]) {
        const one = await cli.get(`/admin/docs/${id}`);
        eq(one.status, 200, `/admin/docs/${id} 应可访问`);
        has(one.text, title);
        has(one.text, "noindex,nofollow", "文档页必须禁止索引");
        if (id === "start") has(one.text, "Vercel");
        if (id === "hexo") has(one.text, "abbrlink");
      }

      const anon = new Client((req, res) => dispatch(app, req, res));
      const home = await anon.get("/");
      notHas(home.text, "设置项参考", "文档分区不得出现在前台");
      notHas(home.text, "部署到 Vercel");
      notHas(home.text, "storage.akismet");
      eq((await anon.get("/docs/")).status, 404, "前台不应存在文档路由");
      eq((await anon.get("/admin/docs/reference")).status, 302, "文档需登录");
    } finally {
      await dispose(app);
    }
  });

  test("界面语言影响 html lang 与站点 meta", async () => {
    const { app, cli } = await installed("i18n", { "site.language": "en" });
    try {
      const home = await cli.get("/");
      has(home.text, '<html lang="en"');
      await app.settings.set("site.language", "zh-CN");
      has((await cli.get("/")).text, '<html lang="zh-CN"');
    } finally {
      await dispose(app);
    }
  });

  test("屏幕尺寸优先：窄屏样式与断点写在同一文件（回归哨兵）", () => {
    const css = readAsset("site.css");
    for (const bp of ["@media (max-width: 1080px)", "@media (max-width: 880px)", "@media (max-width: 640px)"]) has(css, bp);
    has(css, "@media (prefers-reduced-motion: reduce)");
    has(css, "@media print");
  });

  test("连续渲染 120 次首页无明显退化", async () => {
    const { app, cli } = await installed("perf");
    try {
      await createPost(app, { slug: "p1", title: "压测一" });
      await createPost(app, { slug: "p2", title: "压测二" });
      const t0 = Date.now();
      for (let i = 0; i < 120; i++) {
        const r = await cli.get("/");
        if (r.status !== 200) throw new Error(`第 ${i} 次请求返回 ${r.status}`);
      }
      const ms = Date.now() - t0;
      ok(ms < 20000, `120 次渲染耗时 ${ms}ms`);
      console.log(`      （120 次首页渲染：${ms}ms，均 ${(ms / 120).toFixed(1)}ms）`);
    } finally {
      await dispose(app);
    }
  });
});


suite("http / 空白安装", () => {
  test("向导取消示例内容：装完是空站，但仍标记已安装且能登录", async () => {
    const app = await makeApp("blank-wizard");
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      const first = await cli.get("/setup");
      const token = (first.body.toString().match(/name="token" value="([^"]+)"/) || [])[1];
      const pw = "NekoBlank-2026";
      const step2 = await cli.post("/setup/step2", { form: { token } });
      has(step2.text, 'name="seed_form"', "OOBE 表单应带示例内容标记字段");
      has(step2.text, 'name="seed_demo"', "checkbox 应随表单提交");
      notHas(step2.text, 'name="url"', "OOBE 不得再收集连接串");
      const done = await cli.post("/setup/complete", {
        form: { token, username: "owner", display_name: "站长", email: "o@b.co", password: pw, password2: pw, "site.title": "空白站", seed_form: "1", seed_demo: "0", use_local: "1" },
      });
      eq(done.status, 200, "安装应完成");
      const flag = await app.store.db.get("SELECT `mvalue` FROM `nk_meta` WHERE `mkey` = ?", ["installed"]);
      eq(flag?.mvalue, "1", "应标记已安装");
      const cnt = async (t) => Number((await app.store.db.get(`SELECT COUNT(*) AS n FROM \`${t}\``))?.n || 0);
      eq(await cnt("nk_posts"), 0, "不应写入示例文章");
      eq(await cnt("nk_terms"), 0, "不应写入示例分类/标签");
      eq(await cnt("nk_notes"), 0, "不应写入示例说说");
      eq(await cnt("nk_users"), 1, "只应存在管理员一个账号");
      const login = new Client((req, res) => dispatch(app, req, res));
      eq((await login.post("/admin/login", { form: { username: "owner", email: "owner", password: pw } })).status, 302, "新管理员应能登录");
    } finally {
      await dispose(app);
    }
  });

  test("环境变量 NEKOLOG_SEED_DEMO=0 时，非浏览器安装也跳过示例内容", async () => {
    const app = await makeApp("blank-env");
    const cli = new Client((req, res) => dispatch(app, req, res));
    const saved = process.env.NEKOLOG_SEED_DEMO;
    process.env.NEKOLOG_SEED_DEMO = "0";
    try {
      const token = ((await cli.get("/setup")).body.toString().match(/name="token" value="([^"]+)"/) || [])[1];
      await cli.post("/setup/step2", { form: { token } });
      const pw = "Silent-Install-2026";
      const done = await cli.post("/setup/complete", { form: { token, username: "silent", display_name: "站长", email: "s@b.co", password: pw, password2: pw, "site.title": "静默装站", seed_form: "0", use_local: "1" } });
      eq(done.status, 200);
      eq(Number((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_posts`"))?.n || 0), 0, "env 关闭后不应有示例文章");
    } finally {
      if (saved === undefined) delete process.env.NEKOLOG_SEED_DEMO;
      else process.env.NEKOLOG_SEED_DEMO = saved;
      await dispose(app);
    }
  });
});

suite("http / OOBE 自检面板", () => {
  test("面板应显示环境变量给的方言与掩码串，且不泄露口令", async () => {
    const app = await makeApp("oobe-panel");
    const cli = new Client((req, res) => dispatch(app, req, res));
    const saved = { ...process.env };
    try {
      // 只改环境变量，不重建实例：面板读取的是配置解析结果，不应真的连库
      process.env.NEKOLOG_DB_URL = "postgres://neo_user:S3cr3t-Pw@ep-x.pooler.us-east-2.aws.neon.tech/db?sslmode=require";
      const page = await cli.get("/setup");
      has(page.text, "环境自检");
      has(page.text, "pg", "应显示识别到的方言");
      has(page.text, "NEKOLOG_DB_URL", "应说明来源变量");
      notHas(page.text, "S3cr3t-Pw", "面板绝不得渲染口令");
      notHas(page.text, "neo_user:", "用户名也应掩码");
      has(page.text, "***", "掩码占位应存在");
    } finally {
      Object.keys(process.env).forEach((k) => { if (k.startsWith("NEKOLOG_") && !(k in saved)) delete process.env[k]; });
      Object.assign(process.env, saved);
      globalThis.__NEKOLOG_STALE__ = true;
      await dispose(app);
    }
  });
});

suite("http / UI 组件库开关", () => {
  test("默认 nekolog：页面与主题 CSS 都不应出现 mdui", async () => {
    const { app, cli } = await installed("uilib-off");
    try {
      const page = await cli.get("/");
      notHas(page.text, "mdui.css", "默认不应加载 mdui 样式");
      notHas(page.text, "mdui.js", "默认不应加载 mdui 脚本");
      notHas(app.theme.css(), "--mdui-color-", "默认主题不应产出 mdui 变量");
    } finally {
      await dispose(app);
    }
  });

  test("切到 mdui：自托管资源、主题令牌与浮层兜底同时生效", async () => {
    const { app, cli } = await installed("uilib-on");
    try {
      await app.settings.set("theme.ui_lib", "mdui");
      await app.settings.set("theme.seed", "#0061A4");
      const page = await cli.get("/");
      has(page.text, "/_nk/mdui.css?v=", "应加载自托管 mdui 样式（带指纹）");
      has(page.text, 'src="/_nk/mdui.js?v=', "应加载自托管 mdui 脚本");
      has(page.text, 'type="module"', "mdui 是 ESM，需以 module 加载");
      has(page.text, 'class="mdui-theme-auto"', "auto 模式应给出 mdui 主题类");
      notHas(page.text, "unpkg.com", "不得引用任何 mdui CDN");
      const css = app.theme.css();
      match(/--mdui-color-primary-[a-z]+: *\d+,\d+,\d+;/, css, "颜色令牌应为 r,g,b 三元组");
      has(css, "--mdui-shape-corner-large:", "形状令牌应桥接");
      has(css, "mdui-dialog:not(:defined)", "浮层组件应有未定义兜底");
      const dark = await cli.get("/? nk=1");
      void dark;
      await app.settings.set("theme.mode", "dark");
      const p2 = await cli.get("/");
      has(p2.text, 'class="mdui-theme-dark"', "暗色模式应切换 mdui 主题类");
    } finally {
      await dispose(app);
    }
  });
});
