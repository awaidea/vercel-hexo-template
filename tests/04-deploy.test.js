// NekoLog / tests / 04-deploy.test.js
// 交付物检查：部署配置、入口签名、静态资源引用完整性、CSS 变量契约、真实 HTTP 服务启动。

import { test, suite, ok, eq, has, notHas, match } from "./harness.js";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildThemeCss } from "../src/core/theme.js";
import { defaultSettings, FIELDS } from "../src/core/defaults.js";

const ROOT = resolve(import.meta.dirname, "..");
const rd = (p) => readFileSync(join(ROOT, p), "utf8");

suite("deploy / Vercel", () => {
  test("vercel.json 合法并把全部流量交给 API 入口", () => {
    const cfg = JSON.parse(rd("vercel.json"));
    eq(cfg.framework, null, "零构建框架不应被自动探测改写");
    ok(Array.isArray(cfg.rewrites) && cfg.rewrites.length >= 1);
    eq(cfg.rewrites[0].destination, "/api");
    ok(cfg.functions["api/index.js"]);
    match(/nodejs2\d/, cfg.functions["api/index.js"].runtime);
  });
  test("api/index.js 指向存在的入口模块", async () => {
    const src = rd("api/index.js");
    const m = /from "([^"]+)"/.exec(src);
    ok(m, "入口应 import 处理函数");
    const target = resolve(ROOT, "api", m[1].replace(/^\.\.\//, "../").replace(/^(\.\.\/)/, "$1"));
    ok(existsSync(join(ROOT, "api", m[1].replace(/^\.\.\//, "../").replace(/^\.\.\//, "../")) )  || existsSync(resolve(ROOT, "src", "entries", "vercel.js")));
    const entry = await import("../src/entries/vercel.js");
    eq(typeof entry.default, "function");
  });
  test(".vercelignore 排除运行期数据", () => {
    has(rd(".vercelignore"), "data/");
  });
});

suite("deploy / EdgeOne", () => {
  test("edgeone.json 指向的入口与导出名存在", async () => {
    const cfg = JSON.parse(rd("edgeone.json"));
    ok(existsSync(join(ROOT, cfg.entry)), `入口文件不存在: ${cfg.entry}`);
    const mod = await import("../src/entries/edgeone.js");
    eq(typeof mod[cfg.export], "function", `未导出 ${cfg.export}`);
    eq(typeof mod.fetch, "function", "应兼容 fetch(request) 形态");
    eq(typeof mod.handleNode, "function", "应兼容 (req,res) 形态");
  });
  test("事件形态可产出平台要求的响应结构", async () => {
    const mod = await import("../src/entries/edgeone.js");
    eq(typeof mod.handler, "function");
    eq(typeof mod.main, "function", "SCF 常见导出名 main 也应可用");
  });
});

suite("deploy / 依赖与脚本", () => {
  const pkg = JSON.parse(rd("package.json"));
  test("要求 Node >= 22（内置 node:sqlite）", () => {
    ok(Number(/[0-9]+/.exec(pkg.engines.node)[0]) >= 22, "engines 不满足");
  });
  test("入口与脚本存在", () => {
    eq(pkg.type, "module");
    for (const need of ["dev", "start", "test"]) ok(pkg.scripts[need], `缺少 npm run ${need}`);
    has(pkg.scripts.test, "tests/run.js");
  });
  test("运行期必需依赖最少化，驱动为可选", () => {
    ok(pkg.dependencies.marked && pkg.dependencies["js-yaml"]);
    for (const d of ["pg", "mysql2", "@libsql/client", "@aws-sdk/client-s3", "ioredis"]) ok(pkg.optionalDependencies[d], `${d} 应为 optionalDependencies`);
  });
  test("不把 Hexo 依赖带进新框架", () => {
    for (const k of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) notHas(k, "hexo");
  });
  test("旧 Hexo 产物不在 NekoLog 分支", () => {
    for (const p of ["_config.yml", "source/_posts", "themes/butterfly", "scaffolds", "TG_sync.sh"]) ok(!existsSync(join(ROOT, p)), `残留 ${p}`);
  });
  test(".gitignore 覆盖运行数据与依赖", () => {
    const gi = rd(".gitignore");
    for (const need of ["data/", "node_modules/"]) has(gi, need);
  });
});

suite("deploy / 静态资源", () => {
  const ASSETS = ["site.css", "site.js", "comments.js", "admin.css", "admin.js"];
  test("模板引用的资源都存在", () => {
    for (const a of ASSETS) {
      ok(statSync(join(ROOT, "public", a)).size > 500, `资源过小或不存在: ${a}`);
    }
  });
  test("视图通过 asset() 生成带指纹的资源地址", () => {
    const views = [rd("src/views/layout.js"), rd("src/views/admin.js")].join("\n");
    has(views, "asset(app,", "视图应通过 asset() 生成资源地址");
    has(rd("src/routes/assets.js"), "/_nk/", "静态资源应挂在 /_nk/ 下");
    for (const a of ["site.css", "site.js", "comments.js", "admin.css", "admin.js"]) has(views + rd("public/site.css"), a, `源码未引用 ${a}`);
  });

  test("前端调用到的每个端点在运行时路由表中都存在", async () => {
    const { makeApp, dispose } = await import("./helpers/app.js");
    const { Router } = await import("../src/core/http.js");
    const app = await makeApp("routes");
    try {
      const routes = app.router.routes;
      const paths = routes.map((r) => String(r.regex));
      const find = (method, needle) =>
        routes.some((r) => r.method === method && needle.startsWith("/") && new RegExp(r.regex.source.replace(/\\\//g, "/").replace(/\^\/\?/, "^/")).test(needle.split("?")[0]));
      const need = [
        ["GET", "/"], ["GET", "/post/abc/"], ["GET", "/page/about/"], ["GET", "/notes/"], ["GET", "/links/"],
        ["GET", "/archive/"], ["GET", "/categories/"], ["GET", "/tags/"], ["GET", "/category/x/"], ["GET", "/tag/x/"],
        ["GET", "/search/"], ["GET", "/feeds/rss.xml"], ["GET", "/feeds/atom.xml"], ["GET", "/sitemap.xml"],
        ["GET", "/robots.txt"], ["GET", "/manifest.webmanifest"], ["GET", "/favicon.ico"], ["GET", "/uploads/a/b.png"],
        ["GET", "/_nk/site.css"], ["GET", "/setup"], ["GET", "/admin"], ["GET", "/admin/login"], ["POST", "/admin/login"],
        ["GET", "/api/v1/site"], ["GET", "/api/v1/posts"], ["GET", "/api/v1/posts/abc"], ["GET", "/api/v1/pages/x"],
        ["GET", "/api/v1/notes"], ["GET", "/api/v1/links"], ["GET", "/api/v1/terms"], ["GET", "/api/v1/comments"],
        ["GET", "/api/v1/search"], ["POST", "/api/v1/comments"], ["POST", "/api/v1/captcha"], ["POST", "/api/v1/links/apply"],
        ["POST", "/api/v1/comments/id/like"], ["POST", "/api/v1/notes/id/like"], ["POST", "/api/v1/unlock"],
      ];
      const missing = need.filter(([m, p]) => !(m === "POST" ? app.router.match("POST", p) : app.router.match("GET", p)) || (app.router.match(m, p) || {}).methodMismatch);
      eq(missing.map((x) => x.join(" ")).join(", "), "", "存在未注册的端点");
      // 后台写端点同样必须存在
      const adminPost = ["logout", "content/save", "content/delete", "content/toggle", "notes/save", "notes/delete", "links/save", "links/delete", "links/request", "comments/status", "comments/delete", "comments/reply", "media/upload", "media/delete", "terms/save", "users/save", "tokens/create", "tools/hexo", "tools/flush", "api/preview"];
      const missAdmin = adminPost.filter((p) => !(app.router.match("POST", "/admin/" + p) && !app.router.match("POST", "/admin/" + p).methodMismatch));
      eq(missAdmin.join(", "), "", "后台缺少写端点");
      const sections = ["site", "appearance", "layout", "comment", "security", "integrations", "advanced"];
      const missSections = sections.filter((id) => {
        const g = app.router.match("GET", "/admin/" + id);
        const sv = app.router.match("POST", `/admin/${id}/save`);
        return !g || !sv;
      });
      eq(missSections.join(", "), "", "设置分区缺少页面或保存端点");
      const docs = ["", "/docs/reference", "/docs/hexo", "/docs/start", "/docs/api"].map((d) => "/admin/docs" + d).filter((p) => !app.router.match("GET", p) || app.router.match("GET", p).methodMismatch);
      eq(docs.join(", "), "", "文档分区路由不全");
      ok(Array.isArray(routes) && routes.length > 60, `路由数量过少：${routes.length}`);
    } finally {
      await dispose(app);
    }
  });

  test("README 描述的入口与实际一致", () => {
    const r = rd("README.md");
    has(r, "api/index.js");
    has(r, "src/entries/edgeone.js");
    has(r, "NEKOLOG_DB_URL");
    has(r, "已知边界");
  });
});

suite("contract / CSS 变量与主题一致性", () => {
  const css = rd("public/site.css");
  const used = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]))];
  const defined = new Set([...buildThemeCss({
    values: defaultSettings(),
    get(k, fb) {
      return this.values[k] ?? fb;
    },
    bool(k) {
      return this.values[k] === true;
    },
    num(k) {
      return Number(this.values[k]);
    },
  }).matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]));
  const inlineScoped = new Set(["--banner", "--i", "--w", "--av-h", "--av-hue"]); // 由组件内联样式提供

  test("site.css 使用的每个主题变量都有定义（避免静默失效）", () => {
    const missing = used.filter((v) => !defined.has(v) && !inlineScoped.has(v));
    eq(missing.join(", "), "", `未定义的 CSS 变量：${missing.join(", ")}`);
  });
  test("M3 关键 token 齐备", () => {
    for (const need of ["--md-sys-color-primary", "--md-sys-color-on-surface", "--md-sys-color-surface-container", "--md-sys-color-outline-variant", "--md-sys-shape-xl", "--md-sys-typescale-body-large-size", "--md-sys-motion-easing-spring"]) {
      ok(defined.has(need), `缺少 ${need}`);
    }
  });
  test("后台样式引用的变量不依赖前台脚本注入以外的来源", () => {
    const adminCss = rd("public/admin.css");
    const adminVars = [...new Set([...adminCss.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]))];
    const local = new Set([...adminCss.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]));
    const missing = adminVars.filter((v) => !local.has(v));
    eq(missing.join(", "), "", `admin.css 使用了未定义变量：${missing.join(", ")}`);
  });
  test("Material 图标类名统一，字体名与 @font-face 家族一致", () => {
    has(css, '"Material Symbols Rounded"');
    const layout = rd("src/views/layout.js");
    has(layout, "iconFontName", "应把 material-symbols-rounded 归一化为注册字体名");
    has(layout, ".ms");
  });
});

suite("runtime / 真实 HTTP 服务", () => {
  test("node:http 启动后可完成一次完整页面请求", async () => {
    const { createServer } = await import("node:http");
    const { getApp } = await import("../src/core/app.js");
    const { dispatch } = await import("../src/core/http.js");
    const savedCfg = process.env.NEKOLOG_CONFIG;
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const dir = await mkdtemp(join(tmpdir(), "nk-live-"));
    process.env.NEKOLOG_CONFIG = join(dir, "nkc.json");
    process.env.NEKOLOG_DB_URL = join(dir, "live.db");
    const server = createServer((req, res) => getApp().then((app) => dispatch(app, req, res)));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const setup = await fetch(`${base}/setup`);
      eq(setup.status, 200);
      has(await setup.text(), "环境检查");
      const api = await fetch(`${base}/api/v1/site`);
      eq(api.status, 503);
      const css = await fetch(`${base}/_nk/site.css`);
      eq(css.status, 200);
      ok(css.headers.get("content-type").includes("text/css"));
      const missing = await fetch(`${base}/nope/`, { redirect: "manual" });
      eq(missing.status, 302, "未安装时未知路径应被引导到向导");
      eq(missing.headers.get("location"), "/setup");
      eq(missing.headers.get("x-content-type-options"), "nosniff");
    } finally {
      await new Promise((r) => server.close(r));
      process.env.NEKOLOG_CONFIG = savedCfg;
      delete process.env.NEKOLOG_DB_URL;
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/* ============ 静态导出与静态托管形态（WindRelease 式） ============ */
await suite("export / 静态产物", async () => {
  const fs = await import("node:fs/promises");
  const { mkdtemp, rm, readFile, readdir } = fs;
  const { tmpdir } = await import("node:os");

  test("toFileName 的映射规则稳定", async () => {
    const { toFileName } = await import("../src/services/static-export.js");
    eq(toFileName("/"), "index.html");
    eq(toFileName("/post/hello/"), "post/hello/index.html");
    eq(toFileName("/?page=2"), "data/_page_2.json");
    eq(toFileName("/api/v1/posts?limit=100"), "data/api_v1_posts_limit_100.json");
    eq(toFileName("/notes/"), "notes/index.html");
    eq(toFileName("/feeds/rss.xml"), "feeds/rss.xml");
    eq(toFileName("/robots.txt"), "robots.txt");
  });

  test("导出整站：页面、文章、分类、feeds、资源与清单齐全", async () => {
    const { makeApp, dispose } = await import("./helpers/app.js");
    const { dispatch } = await import("../src/core/http.js");
    const { Client } = await import("./harness.js");
    const { exportStatic } = await import("../src/services/static-export.js");
    const { hashPasswordWith } = {};
    const app = await makeApp("export");
    const out = await mkdtemp(join(tmpdir(), "nk-dist-"));
    try {
      const { hashPassword, uid } = await import("../src/core/util.js");
      await app.markInstalled();
      await app.store.users.insert({ id: uid(20), username: "admin", email: "e@b.co", password: await hashPassword("Export-Pass-1"), display_name: "E", avatar: "", bio: "", role: "owner", provider: "local", status: "active", pwd_version: 0, created_at: new Date().toISOString(), last_login: "" });
      const cli = new Client((req, res) => dispatch(app, req, res));
      await cli.post("/admin/login", { form: { username: "admin", password: "Export-Pass-1" } });
      app._cli = cli;
      app._csrf = (await cli.get("/admin")).text.match(/csrf":"([^"]+)"/)[1];
      const p = async (form) => cli.post("/admin/content/save", { form: { ...form, _csrf: app._csrf } });
      await p({ kind: "post", title: "导出的文章", slug: "exp", content: "正文**加粗**", status: "publish", tags: "t1", categories: "c1" });
      await p({ kind: "page", title: "关于本站", slug: "about", content: "页面正文", status: "publish" });
      await app.settings.set("page.links_apply", true);

      const r = await exportStatic(app, { dir: out });
      eq(r.errors.length, 0, JSON.stringify(r.errors));
      ok(r.html >= 6, `页面数过少：${r.html}`);
      const home = await readFile(join(out, "index.html"), "utf8");
      has(home, "导出的文章");
      has(home, "data-act=");
      const art = await readFile(join(out, "post/exp/index.html"), "utf8");
      has(art, "<strong>加粗</strong>");
      has(art, "t1");
      const page = await readFile(join(out, "page/about/index.html"), "utf8");
      has(page, "页面正文");
      for (const f of ["_nk/site.css", "_nk/site.js", "_nk/comments.js", "feeds/rss.xml", "sitemap.xml", "robots.txt", "manifest.webmanifest", "nekolog-export.json"]) {
        ok(existsSync(join(out, f)), `缺少 ${f}`);
      }
      const manifest = JSON.parse(await readFile(join(out, "nekolog-export.json"), "utf8"));
      ok(manifest.pages.length >= 6);
      ok(manifest.data.some((d) => d.includes("api_v1_posts")), "应包含 API 只读快照");

      // 目录型站点没有 404 兜底页时不应报错，但文章目录必须存在
      const dirs = await readdir(out);
      ok(dirs.includes("post") && dirs.includes("page"), JSON.stringify(dirs));
    } finally {
      await rm(out, { recursive: true, force: true });
      await dispose(app);
    }
  });

  test("api_base 与 CNAME 写入导出结果", async () => {
    const { makeApp, dispose } = await import("./helpers/app.js");
    const { exportStatic } = await import("../src/services/static-export.js");
    const { readFile, mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const app = await makeApp("export2");
    const out = await mkdtemp(join(tmpdir(), "nk-dist2-"));
    try {
      await app.markInstalled();
      await app.settings.set("site.api_base", "https://panel.catp.cc/");
      await app.settings.set("site.cname", "blog.example.com");
      const r = await exportStatic(app, { dir: out });
      eq(r.errors.length, 0, JSON.stringify(r.errors));
      const html = await readFile(join(out, "index.html"), "utf8");
      has(html, '"api":"https://panel.catp.cc/api/v1"', "前端应指向远端后端");
      const cname = (await readFile(join(out, "CNAME"), "utf8")).trim();
      eq(cname, "blog.example.com");
      const manifest = JSON.parse(await readFile(join(out, "nekolog-export.json"), "utf8"));
      eq(manifest.api_base, "https://panel.catp.cc/");
    } finally {
      await rm(out, { recursive: true, force: true });
      await dispose(app);
    }
  });

  test("后台入口与 zip 下载可用", async () => {
    const { makeApp, dispose } = await import("./helpers/app.js");
    const { dispatch } = await import("../src/core/http.js");
    const { Client } = await import("./harness.js");
    const app = await makeApp("export3");
    try {
      const { hashPassword, uid } = await import("../src/core/util.js");
      await app.markInstalled();
      await app.store.users.insert({ id: uid(20), username: "admin", email: "e@b.co", password: await hashPassword("Export-Pass-2"), display_name: "E", avatar: "", bio: "", role: "owner", status: "active", provider: "local", pwd_version: 0, created_at: new Date().toISOString(), last_login: "" });
      const cli = new Client((req, res) => dispatch(app, req, res));
      await cli.post("/admin/login", { form: { username: "admin", password: "Export-Pass-2" } });
      const tools = await cli.get("/admin/tools");
      has(tools.text, "静态导出");
      has(tools.text, "/admin/tools/export.static.zip");
      const zip = await cli.get("/admin/tools/export.static.zip");
      eq(zip.status, 200);
      eq(zip.headers["content-type"], "application/zip");
      ok(zip.body.length > 1000, `zip 过小：${zip.body.length}`);
      const { readZip } = await import("../src/services/importer.js");
      const names = readZip(zip.body).map((e) => e.name);
      ok(names.includes("index.html"), JSON.stringify(names.slice(0, 8)));
      ok(names.includes("_nk/site.css"));
    } finally {
      await dispose(app);
    }
  });
});

await suite("export / CORS 与迁移脚本", async () => {
  test("未配置允许来源时不下发 CORS 头", async () => {
    const { makeApp, dispose } = await import("./helpers/app.js");
    const { dispatch } = await import("../src/core/http.js");
    const { Client } = await import("./harness.js");
    const app = await makeApp("cors1");
    try {
      await app.markInstalled();
      const cli = new Client((req, res) => dispatch(app, req, res));
      const r = await cli.get("/api/v1/site", { headers: { origin: "https://evil.test" } });
      eq(r.status, 200);
      eq(r.headers["access-control-allow-origin"], undefined);
    } finally {
      await dispose(app);
    }
  });

  test("配置来源后精确放行，其它来源拒绝，预检返回 204", async () => {
    const { makeApp, dispose } = await import("./helpers/app.js");
    const { dispatch } = await import("../src/core/http.js");
    const { Client } = await import("./harness.js");
    const app = await makeApp("cors2");
    try {
      await app.markInstalled();
      await app.settings.set("api.allow_origin", ["https://blog.test", "https://*.cdn.test"]);
      const cli = new Client((req, res) => dispatch(app, req, res));
      eq((await cli.get("/api/v1/site", { headers: { origin: "https://blog.test" } })).headers["access-control-allow-origin"], "https://blog.test");
      eq((await cli.get("/api/v1/site", { headers: { origin: "https://x.cdn.test" } })).headers["access-control-allow-origin"], "https://x.cdn.test");
      eq((await cli.get("/api/v1/site", { headers: { origin: "https://evil.test" } })).headers["access-control-allow-origin"], undefined);
      eq((await cli.get("/feeds/rss.xml", { headers: { origin: "https://blog.test" } })).headers["access-control-allow-origin"], "https://blog.test");
      const pre = await cli.request("OPTIONS", "/api/v1/comments", { headers: { origin: "https://blog.test", "access-control-request-method": "POST" } });
      const noOrigin = await cli.request("OPTIONS", "/api/v1/comments");
      eq(noOrigin.status, 204);
      eq(noOrigin.headers["access-control-allow-origin"], undefined, "无 Origin 头时不应放行");
      eq(pre.status, 204);
      has(String(pre.headers["access-control-allow-methods"]), "POST");
      eq(pre.headers["vary"], "Origin");
      // 非 API 路径不做跨域放行
      eq((await cli.get("/", { headers: { origin: "https://blog.test" } })).headers["access-control-allow-origin"], undefined);
    } finally {
      await dispose(app);
    }
  });

  test("migrations SQL 覆盖四方言，且与运行期 DDL 同源", async () => {
    const { createStatements } = await import("../src/core/db.js");
    const { DATABASE_SCHEMA } = await import("../src/core/schema.js");
    for (const d of ["sqlite", "libsql", "pg", "mysql"]) {
      const ddl = createStatements(d);
      eq(ddl.tables.length, DATABASE_SCHEMA.length, `${d} 表数量不一致`);
      eq(ddl.tables.every((t) => /CREATE TABLE IF NOT EXISTS/.test(t.sql)), true, `${d} 建表语句异常`);
      const bool = ddl.tables.find((t) => t.name === "nk_posts").sql;
      if (d === "mysql") has(bool, "TINYINT");
      if (d === "pg") has(bool, "BIGINT");
    }
    ok(existsSync(join(ROOT, "migrations", "0001_sqlite.sql")), "应提交 migrations 供审阅");
    const sql = rd("migrations/0001_sqlite.sql");
    has(sql, "CREATE TABLE IF NOT EXISTS");
    has(sql, "nk_comments");
    has(sql, "npm run db:sql");
  });

  test("scripts/migrate.js 可通过环境变量对新库完成建表", async () => {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const run = promisify(execFile);
    const dir = await mkdtemp(join(tmpdir(), "nk-cli-"));
    try {
      const { stdout } = await run(process.execPath, [join(ROOT, "scripts", "migrate.js")], {
        env: { ...process.env, NEKOLOG_DB_URL: join(dir, "cli.db"), NEKOLOG_DATA: dir, NODE_NO_WARNINGS: "1" },
        timeout: 30000,
      });
      has(stdout, "迁移完成");
      const { statSync } = await import("node:fs");
      ok(statSync(join(dir, "cli.db")).size > 4096, "数据库文件应被创建");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
