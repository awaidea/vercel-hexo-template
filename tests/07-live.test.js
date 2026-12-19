// NekoLog / tests / 07-live.test.js
// 真实数据库端到端测试（可选）。
// CI 上没有外部数据库，因此默认跳过；本地/联调环境设置 NEKOLOG_DB_URL 即会执行（run.js 会把它快照给本组）：
//   NEKOLOG_DB_URL="postgres://user:***@ep-xxx-pooler.../neondb?sslmode=require" npm test
//
// 覆盖的点都是"只在真库上才会暴露"的问题：方言判定、TLS 翻译、建表 DDL 可执行性、
// 布尔/时间读写、UPSERT、索引列长度、子查询与 LIMIT/OFFSET 语法。

import { test, suite, ok, eq, ne, has, match } from "./harness.js";
import { Client } from "./harness.js";
import { dispatch } from "../src/core/http.js";

const live = String(globalThis.__NEKOLOG_LIVE_URL__ || process.env.NEKOLOG_DB_URL || "").trim();

await suite("live / " + (live ? "真实数据库" : "真实数据库（跳过）"), async () => {
  if (!live) {
    test("跳过：需要 NEKOLOG_DB_URL", () => {
      ok(true);
    });
    return;
  }

  let app = null;

  test("连接并按 URL 选择方言与 TLS", async () => {
    process.env.NEKOLOG_DB_URL = live;
    if (globalThis.__NEKOLOG_LIVE_DIALECT__) process.env.NEKOLOG_DB_DIALECT = globalThis.__NEKOLOG_LIVE_DIALECT__;
    const { createApp, dbConfigFromEnv } = await import("../src/core/app.js");
    const { dialectOf } = await import("../src/core/db.js");
    const { normalizePgUrl, needsTls, createStatements } = await import("../src/core/db.js");
    const cfg = dbConfigFromEnv();
    eq(dialectOf(live), cfg.dialect, "方言应能由连接串推出");
    if (cfg.dialect === "pg") {
      const n = normalizePgUrl(live);
      ne(n.url, live, "libpq 专有参数应被剔除");
      notHasCheck(n.url);
      ok(needsTls(n.url) || Boolean(n.sslmode), "托管 PG 需要 TLS");
      ok(createStatements("pg").tables.length >= 13);
    }
    app = await createApp({ db: cfg });
    ok(app.db.dialect === cfg.dialect);
  });

  function notHasCheck(url) {
    const u = String(url);
    if (u.includes("sslmode") || u.includes("channel_binding")) throw new Error("连接串仍含 pg 不识别的参数：" + u.replace(/:[^:@/]+@/, ":***@"));
  }

  test("迁移可重复执行（IF NOT EXISTS 生效）", async () => {
    const { migrate } = await import("../src/core/db.js");
    const a = await migrate(app.db);
    const b = await migrate(app.db);
    eq(b.tables.length, a.tables.length);
    ok(app.db.version >= 3, `schema 版本应 >= 3，实际 ${app.db.version}`);
  });

  test("文章全链路：写入 / 查询 / 过滤 / 分页 / 删除", async () => {
    const { savePost, listPosts, removePost, hydratePost, ensureTerm } = await import("../src/core/models.js");
    const stamp = Date.now();
    const term = await ensureTerm(app.store, `联调${stamp % 1000}`, "tag");
    ok(term && term.id);
    const p = await savePost(app.store, null, { kind: "post", title: `真实库测试 ${stamp}`, slug: `live-${stamp}`, content: "正文 <!-- more --> 更多", status: "publish", tags: term.name, categories: "联调" });
    ok(p.id);
    eq(Number(p.allow_comment), 1);
    const got = await app.store.posts.findOne({ id: p.id });
    eq(got.title, `真实库测试 ${stamp}`);
    match(/^\d{4}-\d{2}-\d{2}T/, got.date);
    const list = await listPosts(app.store, { kind: "post", status: "publish", limit: 5, offset: 0 });
    ok(Array.isArray(list) && list.length >= 1);
    const filtered = await listPosts(app.store, { kind: "post", status: "publish", tag: term.name });
    eq(filtered.length, 1, "标签联表查询应在真实库生效");
    const q = await listPosts(app.store, { kind: "post", status: "publish", q: String(stamp) });
    eq(q.length, 1, "大小写无关的 LIKE 检索应命中");
    const full = await hydratePost(app.store, got);
    has(full.html, "正文");
    await removePost(app.store, p.id);
    eq(await app.store.posts.findOne({ id: p.id }), null);
    const left = await app.store.db.get("SELECT COUNT(*) AS n FROM nk_post_terms WHERE post_id = ?", [p.id]);
    eq(Number(left.n), 0, "关联表应随主表清理");
    void list;
  });

  test("bool / int / 长文本 / 空串在真实库保持语义", async () => {
    const id = `b${Date.now()}`;
    await app.store.notes.insert({ id, content: "中文与 emoji 🎉 以及 '引号' 和 \\反斜杠", images: JSON.stringify(["https://a.dev/1.png"]), privacy: 0, mood: "", weather: "", location: "", top: 1, likes: 3, allow_comment: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    const row = await app.store.notes.findOne({ id });
    eq(row.content, "中文与 emoji 🎉 以及 '引号' 和 \\反斜杠");
    eq(Number(row.top), 1);
    eq(Number(row.allow_comment), 0);
    eq(Number(row.likes), 3);
    eq(row.mood, "", "空字符串不应变成 null 或 'null'");
    await app.store.notes.remove(id);
  });

  test("upsert 在真实库生效（设置读写覆盖）", async () => {
    const key = "site.title";
    await app.settings.set(key, `联调站 ${Date.now()}`);
    await app.settings.load();
    eq(typeof app.settings.get(key), "string");
    await app.settings.set("comment.interval", 42);
    await app.settings.load();
    eq(app.settings.num("comment.interval"), 42, "数值应原样回读");
    let rejected = false;
    try {
      await app.settings.set("nope.unknown_key", "1");
    } catch {
      rejected = true;
    }
    eq(rejected, true, "未知设置项必须被拒绝而不是静默写库");
  });

  test("统计与聚合查询可用（COUNT / SUM / SUBSTR / GROUP BY）", async () => {
    const { stats } = await import("../src/core/models.js");
    const st = await stats(app.store);
    for (const k of ["posts", "drafts", "pages", "categories", "tags", "notes", "links", "comments", "pending", "spam", "media", "views", "words"]) {
      ok(Number.isFinite(Number(st[k])), `${k} 应为数字，实际 ${st[k]}`);
    }
    const { archive } = await import("../src/core/models.js");
    const groups = await archive(app.store);
    ok(Array.isArray(groups));
    if (groups.length) match(/^\d{4}(-\d{2})?$/, groups[0].ym);
  });

  test("评论 + 唯一索引 + 事务外连续写入", async () => {
    const { savePost, removePost } = await import("../src/core/models.js");
    const p = await savePost(app.store, null, { kind: "post", title: "评论落库", slug: `live-cmt-${Date.now()}`, content: "内容", status: "publish" });
    const base = { target_type: "post", target_id: p.id, parent_id: "", user_id: "", site: "", html: "<p>x</p>", status: "approved", reason: "", score: 0, is_admin: 0, top: 0, likes: 0, ip: "1.1.1.1", ua: "test", fingerprint: "" };
    for (let i = 0; i < 5; i++) {
      await app.store.comments.insert({ id: `c${Date.now()}${i}`, author: `访客${i}`, email: `v${i}@live.dev`, content: `第 ${i} 条`, created_at: new Date(Date.now() + i).toISOString(), ...base });
    }
    const rows = await app.store.comments.find({ target_id: p.id }, { order: "`created_at` ASC" });
    eq(rows.length, 5);
    eq(rows[0].author, "访客0", "排序在真实库应稳定");
    const n = await app.store.db.get("SELECT COUNT(*) AS n FROM nk_comments WHERE status = ?", ["approved"]);
    ok(Number(n.n) >= 5);
    await app.store.db.query("DELETE FROM nk_comments WHERE target_id = ?", [p.id]);
    await removePost(app.store, p.id);
  });

  test("整站关键路径在真实库上渲染正常", async () => {
    const cli = new Client((req, res) => dispatch(app, req, res));
    for (const path of ["/", "/post/", "/archive/", "/categories/", "/tags/", "/notes/", "/links/", "/api/v1/site", "/api/v1/posts?limit=3", "/feeds/rss.xml", "/sitemap.xml"]) {
      const r = await cli.get(path);
      eq(r.status, path === "/sitemap.xml" ? 200 : 200, `${path} -> ${r.status}`);
      ok(r.text.length > 80, `${path} 响应过短`);
    }
    const anon = await cli.get("/admin");
    eq(anon.status, 302, "未登录访问后台应跳转");
  });

  test("清理测试数据", async () => {
    const rows = await app.store.db.all("SELECT id, slug FROM nk_posts WHERE slug LIKE 'live-%'");
    for (const r of rows) await (await import("../src/core/models.js")).removePost(app.store, r.id);
    const left = await app.store.db.get("SELECT COUNT(*) AS n FROM nk_posts WHERE slug LIKE 'live-%'");
    eq(Number(left.n), 0, "临时数据应清理干净");
    await app.store.db.query("DELETE FROM nk_terms WHERE name LIKE '联调%'");
    try {
      await app.db.close?.();
    } catch {
      /* 忽略 */
    }
  });
});
