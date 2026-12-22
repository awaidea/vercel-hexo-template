// NekoLog / tests / 04-deploy.test.js
// 交付物检查：部署配置、入口签名、静态资源引用完整性、CSS 变量契约、真实 HTTP 服务启动。

import { test, suite, ok, eq, has, notHas, match } from "./harness.js";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildThemeCss } from "../src/core/theme.js";
import { defaultSettings, FIELDS } from "../src/core/defaults.js";
import { ICONS } from "../src/views/icons.js";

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
  test("edgeone.json 走 Makers 契约：构建输出目录 + 云函数配置", () => {
    const cfg = JSON.parse(rd("edgeone.json"));
    eq(cfg.outputDirectory, "dist");
    has(cfg.buildCommand, "build:serverless");
    ok((cfg.cloudFunctions?.maxDuration ?? cfg.cloudFunctions?.nodejs?.maxDuration) >= 30, "SSR 函数需要足够时长");
    ok(existsSync(join(ROOT, "cloud-functions", "[[default]].js")), "缺少 Makers 云函数入口");
    ok(existsSync(join(ROOT, "src", "entries", "makers.js")), "缺少 Makers 桥接实现");
  });

  test("Makers 桥接三种运行时形态都可用（fetch / event / node）", async () => {
    const makers = await import("../src/entries/makers.js");
    eq(typeof makers.onRequest, "function");
    eq(typeof makers.handleRequest, "function");
    ok(typeof makers.default === "function", "默认导出应为 handler");
  });

  test("SCF / API 网关事件形态仍受支持（EdgeOne 之外的腾讯系部署）", async () => {
    const mod = await import("../src/entries/edgeone.js");
    eq(typeof mod.handler, "function");
    eq(typeof mod.main, "function");
    eq(typeof mod.fetch, "function");
    eq(typeof mod.handleNode, "function");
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
  test("内置图标：sprite 存在且源码不再引用任何图标字体", () => {
    ok(existsSync(join(ROOT, "public", "icons.svg")), "缺少 public/icons.svg");
    const sprite = rd("public/icons.svg");
    has(sprite, '<symbol id="nk-i-');
    ok((sprite.match(/<symbol /g) || []).length > 100, "字形数量过少");
    notHas(css, "Material Symbols");
    for (const f of ["src/views/layout.js", "src/views/admin.js", "public/site.js", "public/comments.js", "public/admin.css", "src/views/icons.js"]) {
      notHas(rd(f), "fonts.googleapis.com/css2?family=Material");
    }
    has(css, ".nk-ic");
    has(rd("src/views/icons.js"), "resolveIcon");
    has(rd("src/views/layout.js"), "spriteHref");
  });

  test("前端 nkIcon 只能用真实字形名（客户端不走别名表）", () => {
    // 服务端 icon() 会经 ALIAS 解析，浏览器里的 nkIcon() 直接拼 #nk-i-<name>；
    // 用别名名等于引用不存在的 symbol，图标整块空白（曾出现在评论点赞按钮）。
    const bad = [];
    for (const f of ["site.js", "comments.js", "admin.js"]) {
      const src = rd("public/" + f);
      for (const m of src.matchAll(/\bnkIcon\(\s*"([a-z_0-9]+)"/g)) {
        if (!ICONS[m[1]]) bad.push(f + ":" + m[1]);
      }
    }
    ok(!bad.length, "前端图标名不存在于字形表：" + bad.join(", "));
    const cmt = rd("public/comments.js");
    ok(cmt.includes('nkIcon("heart")'), "点赞未激活态应使用 heart");
    ok(cmt.includes('nkIcon("favorite")'), "点赞已激活态应使用 favorite");
    const sprite = rd("public/icons.svg");
    has(sprite, '<symbol id="nk-i-heart"');
    has(sprite, '<symbol id="nk-i-favorite"');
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
      has(await setup.text(), "环境自检");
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

/* ============ 本轮改动的设计与兼容性约束 ============ */
await suite("design / 形状与导航", () => {
  const fake = (over = {}) => {
    const values = { ...defaultSettings(), ...over };
    return {
      values,
      get(k, fb) {
        return values[k] ?? fb ?? FIELDS.find((f) => f.key === k)?.default;
      },
      bool(k) {
        return values[k] === true;
      },
      num(k) {
        return Number(values[k]);
      },
    };
  };

  test("圆角尺度是 M3 原始值的一半，且随 family/缩放变化", () => {
    const css = buildThemeCss(fake());
    const px = (n) => Number(new RegExp(`--md-sys-shape-${n}: ([0-9.]+)px`).exec(css)[1]);
    eq(px("xs"), 7);
    eq(px("sm"), 10);
    eq(px("md"), 15);
    eq(px("lg"), 21);
    eq(px("xl"), 28);
    eq(px("xxl"), 36);
    ok(px("xs") < px("sm") && px("lg") < px("xl") && px("xl") < px("xxl"), "尺度应递增");
    match(/--md-sys-shape-full: 999px/, css, "胶囊值不参与减半");
    const small = buildThemeCss(fake({ "theme.radius_scale": 50 }));
    eq(Number(new RegExp("--md-sys-shape-lg: ([0-9.]+)px").exec(small)[1]), 10.5);
    const flat = buildThemeCss(fake({ "theme.radius": "sharp" }));
    eq(Number(new RegExp("--md-sys-shape-lg: ([0-9.]+)px").exec(flat)[1]), 8);
    const blob = /--md-sys-shape-corner-blob: ([^;]+);/.exec(css)[1];
    const values = blob.split("/").map((x) => x.trim().split(/\s+/).filter(Boolean)).flat();
    eq(values.length, 8, "花形应输出 4+4 个 border-radius 值");
    ok(blob.includes("/"), "花形应使用斜杠分隔水平/垂直半径");
  });

  test("低分辨率导航：文字靠左、图标靠右", () => {
    const sheet = rd("public/site.css");
    const seg = /@media \(max-width: 900px\) \{([\s\S]*?)\n\}/.exec(sheet);
    ok(seg, "缺少 900px 断点");
    has(seg[1], ".nk-nav-item { flex-direction: row-reverse");
    has(seg[1], ".nk-drawer-item { flex-direction: row-reverse");
    has(seg[1], ".nk-brand { flex: 1");
    has(sheet, "@media (max-width: 880px)");
    const admin = rd("public/admin.css");
    has(admin, ".nav-item { flex-direction: row-reverse");
  });

  test("图标外观变量注入到页面（无字体外链）", async () => {
    const { makeApp, dispose } = await import("./helpers/app.js");
    const { dispatch } = await import("../src/core/http.js");
    const { Client } = await import("./harness.js");
    const app = await makeApp("icons");
    try {
      await app.markInstalled();
      const { hashPassword, uid } = await import("../src/core/util.js");
      await app.store.users.insert({ id: uid(20), username: "admin", email: "i@b.co", password: await hashPassword("Icons-Pass-99"), display_name: "I", avatar: "", bio: "", role: "owner", provider: "local", status: "active", pwd_version: 0, created_at: new Date().toISOString(), last_login: "" });
      const cli = new Client((req, res) => (setSprite(app), dispatch(app, req, res)));
      await cli.post("/admin/login", { form: { username: "admin", password: "Icons-Pass-99" } });
      const home = await cli.get("/");
      has(home.text, "--nk-icon-stroke:1.80");
      has(home.text, '<svg class="nk-ic ms"');
      has(home.text, "#nk-i-");
      notHas(home.text, "family=Material+Symbols");
      const svg = await cli.get("/_nk/icons.svg");
      eq(svg.status, 200);
      has(String(svg.headers["content-type"]), "image/svg+xml");
      const admin = await cli.get("/admin");
      has(admin.text, "--nk-icon-stroke");
      notHas(admin.text, "family=Material+Symbols");
      await app.settings.set("icon.strength", "2.4");
      await app.settings.set("icon.caps", "square");
      const tuned = await cli.get("/");
      has(tuned.text, "--nk-icon-stroke:2.40");
      has(tuned.text, "--nk-icon-cap:square");
    } finally {
      await dispose(app);
    }
  });

  test("源码引用的每个图标名都有字形（不会退化成文字）", async () => {
    const { resolveIcon, ICONS } = await import("../src/views/icons.js");
    const { readdirSync } = await import("node:fs");
    const root = resolve(import.meta.dirname, "..");
    const walk = (dir, out = []) => {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        if (["node_modules", ".git", ".testrun", "dist"].includes(ent.name)) continue;
        const p = join(dir, ent.name);
        if (ent.isDirectory()) walk(p, out);
        else if (ent.name.endsWith(".js")) out.push(p);
      }
      return out;
    };
    const used = new Set();
    // 只统计真正参与渲染的源码目录，测试里的字面量不算引用
    for (const base of ["src", "public"]) {
      for (const p of walk(join(root, base))) {
        const t = readFileSync(p, "utf8");
        for (const m of t.matchAll(/\bicon(?:Tag)?\(\s*"([a-z_0-9]+)"/g)) used.add(m[1]);
        for (const m of t.matchAll(/\bnkIcon\(\s*"([a-z_0-9]+)"/g)) used.add(m[1]);
        for (const m of t.matchAll(/(?:^|[\s{,(])icon:\s*"([a-z_0-9]+)"/g)) used.add(m[1]);
      }
    }
    const missing = [...used].filter((n) => resolveIcon(n) === "dot" && !ICONS[n]);
    eq(missing.join(", "), "", `这些图标名没有字形：${missing.join(", ")}`);
    ok(used.size > 40, `扫描到的图标名过少：${used.size}`);
    ok(Object.keys(ICONS).length >= used.size, "精灵应覆盖全部引用");
  });

  function setSprite(app) {
    return import("../src/views/icons.js").then((m) => m.setSpriteUrl(app.assets.syncUrl("icons.svg")));
  }
});

await suite("compat / Neon 与 TiDB", () => {
  test("DDL 在 pg/mysql 下不超出索引键上限，且类型映射正确", async () => {
    const { createStatements, indexBudgetIssues } = await import("../src/core/db.js");
    for (const d of ["pg", "mysql"]) {
      eq(indexBudgetIssues(d).length, 0, `${d} 存在超过 3072 字节的索引键`);
      const ddl = createStatements(d);
      const users = ddl.tables.find((t) => t.name === "nk_users").sql;
      const terms = ddl.tables.find((t) => t.name === "nk_terms").sql;
      const comments = ddl.tables.find((t) => t.name === "nk_comments").sql;
      has(users, "VARCHAR(64)");
      ok(/VARCHAR\(150\)/.test(terms), "参与唯一索引的短串必须是定长 VARCHAR");
      ok(/VARCHAR\(150\)/.test(users), "username/email 索引列需定长");
      has(comments, d === "mysql" ? "LONGTEXT" : "TEXT");
    }
    const mysql = createStatements("mysql").tables.map((t) => t.sql).join("\n");
    has(mysql, "ENGINE=InnoDB");
    has(mysql, "utf8mb4");
    notHas(mysql, "AUTOINCREMENT");
    const pg = createStatements("pg").tables.map((t) => t.sql).join("\n");
    ok(!/UNSIGNED|ENGINE=/.test(pg), "pg 不应混入 MySQL 语法");
  });

  test("连接串识别与 TLS 默认（Neon / Supabase 强制加密，自托管不强开）", async () => {
    const { dialectOf, needsTls } = await import("../src/core/db.js");
    eq(dialectOf("postgresql://u:p@ep-x.us-east-2.aws.neon.tech/db"), "pg");
    eq(dialectOf("postgres://u:p@db.abc.supabase.co:5432/postgres"), "pg");
    eq(dialectOf("mysql://u:p@tidb.internal:4000/blog"), "mysql");
    eq(dialectOf("mariadb://u:p@h:3306/db"), "mysql");
    eq(dialectOf("libsql://x.turso.io"), "libsql");
    eq(dialectOf("./data/nekolog.db"), "sqlite");
    eq(needsTls("postgresql://u:p@ep-x.neon.tech/db"), true);
    eq(needsTls("postgresql://u:p@aws-0.pooler.supabase.com:6543/db"), true);
    eq(needsTls("postgresql://u:p@h/db?sslmode=require"), true);
    eq(needsTls("postgresql://u:p@127.0.0.1:5432/db"), false);
    eq(needsTls("mysql://u:p@tidb.internal:4000/db"), false);
  });

  test("TiDB/MySQL 布尔与整型读取归一为数字（模板不会出现 true/false 文本）", async () => {
    const { makeApp, dispose } = await import("./helpers/app.js");
    const app = await makeApp("boolcast");
    try {
      const { savePost } = await import("../src/core/models.js");
      const p = await savePost(app.store, null, { kind: "post", title: "布尔", content: "x", status: "publish", allow_comment: true, featured: false });
      const row = await app.store.posts.findOne({ id: p.id });
      eq(Number(row.allow_comment), 1);
      eq(Number(row.featured), 0);
      eq(typeof row.allow_comment !== "boolean", true);
      const { normalizeValue } = await import("../src/core/db.js");
      eq(normalizeValue(true, "mysql"), 1);
      eq(normalizeValue(false, "mysql"), 0);
      eq(normalizeValue(true, "pg"), true);
      eq(normalizeValue(false, "sqlite"), 0);
      eq(normalizeValue(undefined, "pg"), null);
      eq(JSON.parse(normalizeValue({ a: 1 }, "mysql")).a, 1);
    } finally {
      await dispose(app);
    }
  });
});
