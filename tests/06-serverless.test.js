// NekoLog / tests / 06-serverless.test.js
// 无服务器形态测试：Makers 的 onRequest(context)->Response 桥接、
// Vercel 的 (req,res) 入口、产物组装、配置契约与环境变量优先级。
// 这些用例不调用真实平台，只用平台规定的调用形状驱动同一份应用代码，
// 因此"本地通过 == 上线后的行为"，而不是靠部署去试错。

import { Readable } from "node:stream";
import { test, suite, ok, eq, ne, has, notHas, match, Client } from "./harness.js";
import { dispatch } from "../src/core/http.js";
import { mkdtemp, rm, readFile, readdir, stat, writeFile, chmod, mkdir } from "node:fs/promises";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "..");

/* ---------------- 环境隔离工具 ---------------- */
async function isolated(fn) {
  const dir = await mkdtemp(join(tmpdir(), "nk-sv-"));
  const saved = { ...process.env };
  process.env.NEKOLOG_DB_URL = join(dir, "sv.db");
  process.env.NEKOLOG_DB_DIALECT = "sqlite";
  process.env.NEKOLOG_DATA = dir;
  process.env.NEKOLOG_CONFIG = join(dir, "cfg.json");
  delete process.env.VERCEL;
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  try {
    return await fn(dir);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    globalThis.__NEKOLOG_STALE__ = true;
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function boot() {
  const { getApp } = await import("../src/core/app.js");
  const app = await getApp();
  const { hashPassword, uid } = await import("../src/core/util.js");
  if (!(await app.installed())) {
    await app.markInstalled();
    if (!(await app.store.users.findOne({ username: "admin" }))) {
      await app.store.users.insert({ id: uid(20), username: "admin", email: "s@v.dev", password: await hashPassword("Serverless-Pw-1"), display_name: "站长", avatar: "", bio: "", role: "owner", provider: "local", status: "active", pwd_version: 0, created_at: new Date().toISOString(), last_login: "" });
    }
    const { savePost } = await import("../src/core/models.js");
    if (!app.seeded) {
      await savePost(app.store, null, { kind: "post", title: "无服务器测试", slug: "sv-post", content: "函数里的正文", status: "publish", tags: "sv", categories: "部署" });
      app.seeded = true;
    }
  }
  return app;
}

/* ---------------- Makers ---------------- */
await suite("serverless / EdgeOne Makers", () => {
  test("入口文件符合平台约定：cloud-functions/[[default]].js 导出 onRequest 与 default", async () => {
    const p = join(ROOT, "cloud-functions", "[[default]].js");
    ok(existsSync(p), "缺少 cloud-functions/[[default]].js");
    const src = readFileSync(p, "utf8");
    has(src, "onRequest");
    has(src, "export default");
    has(src, "../src/entries/makers.js");
    const mod = await import("../src/entries/makers.js");
    for (const h of ["onRequest", "onRequestGet", "onRequestPost", "onRequestPut", "onRequestPatch", "onRequestDelete", "onRequestHead", "onRequestOptions"]) {
      eq(typeof mod[h], "function", `未导出 ${h}`);
    }
    eq(typeof mod.default, "function");
  });

  test("GET 首页：onRequest(context) 返回 Response，含 SSR 正文与资源指纹", async () => {
    await isolated(async () => {
      await boot();
      const mod = await import("../src/entries/makers.js");
      const res = await mod.onRequest({
        request: new Request("https://blog.demo/"),
        params: {},
        env: {},
        clientIp: "203.0.113.7",
        uuid: "EO-TEST-1",
      });
      ok(res instanceof Response, "必须返回 Response 对象");
      eq(res.status, 200);
      has(res.headers.get("content-type"), "text/html");
      const html = await res.text();
      has(html, "无服务器测试");
      has(html, "/_nk/site.css?v=");
      has(html, "/_nk/icons.svg?v=");
      notHas(html, "googleapis.com/css2?family=Material");
    });
  });

  test("动态路由与查询串：文章页、分页、404", async () => {
    await isolated(async () => {
      await boot();
      const mod = await import("../src/entries/makers.js");
      const hit = async (path) => mod.onRequest({ request: new Request(`https://blog.demo${path}`), params: {}, env: {}, clientIp: "203.0.113.7" });
      const post = await hit("/post/sv-post/");
      eq(post.status, 200);
      has(await post.clone().text(), "函数里的正文");
      const missing = await hit("/no-such-page/");
      eq(missing.status, 404);
      has(jsonish(await missing.text()), "页面不存在");
    });
  });

  test("POST 评论：请求体跨桥接不丢失，JSON 响应可用（含二进制安全的 body）", async () => {
    await isolated(async () => {
      const app = await boot();
      await app.settings.set("comment.provider", "native");
      await app.settings.set("comment.enabled", true);
      await app.settings.set("captcha.provider", "off");
      await app.settings.set("comment.moderate", "none");
      const { savePost } = await import("../src/core/models.js");
      const p = await savePost(app.store, null, { kind: "post", title: "可评论", slug: "sv-cmt", content: "正文", status: "publish" });
      const mod = await import("../src/entries/makers.js");
      const res = await mod.onRequest({
        request: new Request("https://blog.demo/api/v1/comments", {
          method: "POST",
          headers: { "content-type": "application/json", cookie: "x=1" },
          body: JSON.stringify({ target: p.id, kind: "post", author: "函数访客", email: "fn@demo.dev", content: "从云函数提交的评论" }),
        }),
        params: {},
        env: {},
        clientIp: "198.51.100.9",
      });
      eq(res.status, 200);
      const data = await res.json();
      eq(data.ok, true, JSON.stringify(data));
      eq(data.item.author, "函数访客");
      // 限流按 context.clientIp 生效，而不是函数实例的 IP
      const rows = await app.store.db.all("SELECT ip FROM nk_comments WHERE target_id = ?", [p.id]);
      eq(rows.some((r) => r.ip === "198.51.100.9"), true, JSON.stringify(rows));
    });
  });

  test("写操作会下发 Set-Cookie（多值头桥接正确）", async () => {
    await isolated(async () => {
      await boot();
      const mod = await import("../src/entries/makers.js");
      const res = await mod.onRequest({
        request: new Request("https://blog.demo/admin/login", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: "username=admin&password=Serverless-Pw-1",
        }),
        params: {},
        env: {},
        clientIp: "203.0.113.8",
      });
      eq(res.status, 302);
      eq(res.headers.get("location"), "/admin");
      const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      ok(cookies.length >= 2, `应同时下发会话与 CSRF Cookie，实际 ${cookies.length}`);
      ok(cookies.some((x) => x.startsWith("nk_session=")), JSON.stringify(cookies));
      ok(cookies.every((x) => !/;\s*Secure/i.test(x)), "HTTP 环境不应强设 Secure");
    });
  });

  test("静态资源兜底路由仍在函数里可用（本地/容器与平台都成立）", async () => {
    await isolated(async () => {
      await boot();
      const mod = await import("../src/entries/makers.js");
      for (const f of ["site.css", "site.js", "comments.js", "admin.css", "admin.js", "icons.svg"]) {
        const r = await mod.onRequest({ request: new Request(`https://blog.demo/_nk/${f}`), params: {}, env: {}, clientIp: "203.0.113.1" });
        eq(r.status, 200, f);
        const body = await r.arrayBuffer();
        ok(body.byteLength > 500, `${f} 内容过短`);
      }
    });
  });

  test("平台 env 注入兜底：只在 context.env 提供时也能读到", async () => {
    await isolated(async () => {
      const mod = await import("../src/entries/makers.js");
      const injected = mod.absorbEnv({ env: { NEKOLOG_EXTRA_FLAG: "yes", NEKOLOG_DB_URL: "postgresql://x/y" } });
      eq(process.env.NEKOLOG_EXTRA_FLAG, "yes");
      ok(injected.includes("NEKOLOG_EXTRA_FLAG"));
      // 不得覆盖平台已经注入的同名变量
      expectNotOverride();
      function expectNotOverride() {
        const before = process.env.NEKOLOG_EXTRA_FLAG;
        mod.absorbEnv({ env: { NEKOLOG_EXTRA_FLAG: "changed" } });
        eq(process.env.NEKOLOG_EXTRA_FLAG, before);
      }
      delete process.env.NEKOLOG_EXTRA_FLAG;
    });
  });
});


/* ---------------- Vercel ---------------- */
await suite("serverless / Vercel", () => {
  test("入口与配置符合 Vercel 无服务器约定", () => {
    const cfg = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));
    eq(cfg.framework, null, "零构建框架不应被自动探测");
    eq(cfg.outputDirectory, "dist");
    has(cfg.buildCommand, "build:serverless");
    ok(cfg.functions["api/index.js"]);
    eq(cfg.functions["api/index.js"].runtime, "nodejs22.x");
    ok(cfg.functions["api/index.js"].maxDuration >= 15, "冷启动 + 首次查询需要余量");
    ok(cfg.rewrites.some((r) => r.source.includes("!_nk")), "静态资源应绕过函数");
    const entry = readFileSync(join(ROOT, "api", "index.js"), "utf8");
    has(entry, "../src/entries/vercel.js");
    const mod = readFileSync(join(ROOT, "src", "entries", "vercel.js"), "utf8");
    has(mod, "export default async function handler");
    has(mod, "(req, res)");
  });

  test("(req, res) 形态可完成一次 SSR 请求", async () => {
    await isolated(async () => {
      await boot();
      const handler = (await import("../src/entries/vercel.js")).default;
      const { Readable } = await import("node:stream");
      const chunks = [];
      const req = Object.assign(Readable.from([]), {
        method: "GET",
        url: "/post/sv-post/",
        headers: { host: "blog.vercel.app", "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.5", "user-agent": "vercel-test" },
        socket: { remoteAddress: "203.0.113.5", encrypted: true },
      });
      const res = fakeRes();
      await handler(req, res);
      eq(res.statusCode, 200);
      has(res.getHeader("content-type"), "text/html");
      const html = Buffer.concat(res.chunks).toString("utf8");
      has(html, "函数里的正文");
      has(html, "https://blog.vercel.app");
    });
  });

  test("无数据库配置时快速失败并给出可操作提示（不退回 SQLite）", async () => {
    const dir = await mkdtemp(join(tmpdir(), "nk-sv2-"));
    const saved = { ...process.env };
    try {
      for (const k of ["NEKOLOG_DB_URL", "DATABASE_URL", "POSTGRES_URL", "TIDB_URL", "MYSQL_URL", "TURSO_DATABASE_URL", "NEKOLOG_DB_DIALECT"]) delete process.env[k];
      process.env.VERCEL = "1";
      process.env.NEKOLOG_CONFIG = join(dir, "none.json");
      process.env.NEKOLOG_DATA = dir;
      const { dbConfigFromEnv, isServerless } = await import("../src/core/app.js");
      eq(isServerless(), true);
      let err = null;
      try {
        dbConfigFromEnv();
      } catch (e) {
        err = e;
      }
      ok(err, "应抛出配置缺失错误而不是静默建库");
      eq(err.code, "db_not_configured");
      eq(err.status, 503);
      // 平台标准变量可直接使用
      process.env.POSTGRES_URL = "postgresql://u:p@ep-x.us-east-2.aws.neon.tech/db";
      const cfg = dbConfigFromEnv();
      eq(cfg.dialect, "pg");
      has(cfg.url, "neon.tech");
      process.env.DATABASE_URL = "mysql://u:p@tidb.internal:4000/blog";
      delete process.env.POSTGRES_URL;
      eq(dbConfigFromEnv().dialect, "mysql");
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
      globalThis.__NEKOLOG_STALE__ = true;
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/* ---------------- 构建产物 ---------------- */
await suite("serverless / 产物", () => {
  test("build-serverless 生成完整可部署目录", async () => {
    const out = await mkdtemp(join(tmpdir(), "nk-dist-"));
    try {
      await run(process.execPath, [join(ROOT, "scripts", "build-serverless.js")], { env: { ...process.env, NEKOLOG_OUTPUT_DIR: out }, timeout: 60000 });
      for (const f of ["_nk/site.css", "_nk/site.js", "_nk/comments.js", "_nk/admin.css", "_nk/admin.js", "_nk/icons.svg", "package.json", "edgeone.json"]) {
        ok(existsSync(join(out, f)), `缺少 ${f}`);
      }
      // 官方模板布局：函数在项目根，静态输出里只有资源
      ok(existsSync(join(out, "_nk")), "缺少静态目录");
      for (const f of ["cloud-functions/[[default]].js", "cloud-functions/index.js"]) {
        ok(existsSync(join(ROOT, f)), `仓库根缺少 ${f}`);
      }
      const files = await flatten(out);
      // 关键：产物里不得有源码目录，否则"直接上传"会连源码一起静态暴露
      ok(!files.some((f) => f.startsWith("src/")), "产物不应包含 src/");
      // 反向锁死：部署上传的就是 dist，缺函数入口会让平台表现成全站 404，
      // 而构建仍然是 0 退出码。因此函数入口必须无条件出现在产物里。
      ok(files.includes("cloud-functions/[[default]].js"), "产物必须含 catch-all 函数入口");
      ok(files.includes("cloud-functions/index.js"), "产物必须含根路径函数入口");
      ok(!files.some((f) => /\/(core|services|views|routes)\//.test(f)), "不应出现源码子目录");
      const bundled = await readFile(join(ROOT, ".build-functions", "[[default]].js"), "utf8").catch(() => "");
      has(bundled, "NekoLog cloud function bundle");
      ok(bundled.length > 100000, `bundle 过小：${bundled.length}`);
      ok(!/^import\s+"\.\//m.test(bundled), "bundle 内不应残留相对 import");
      const pkg = JSON.parse(await readFile(join(out, "package.json"), "utf8"));
      eq(pkg.type, "module");
      ok(!pkg.devDependencies, "不应携带 devDependencies");
      ok(pkg.dependencies.marked && pkg.dependencies["js-yaml"]);
      ok(files.length >= 8, `产物文件过少：${files.length}`);
      ok(!files.some((f) => f.startsWith("node_modules/")), "默认不打包依赖树");
      ok(!files.some((f) => f.startsWith("tests/")), "不应把测试打进产物");
      ok(!files.some((f) => f.includes("data/nekolog")), "不应把数据库带进产物");
      // bundle 后函数入口自包含：不应残留指向源码目录的相对 import
      for (const relEntry of [".build-functions/[[default]].js", ".build-functions/index.js"]) {
        const text = await readFile(join(out, relEntry), "utf8").catch(() => readFile(join(ROOT, relEntry), "utf8"));
        const rel = [...text.matchAll(/from\s+"(\.[^"]+)"/g)].map((m) => m[1]);
        eq(rel.filter((r) => !r.startsWith("node:")).join(","), "", "入口不应引用相对源码路径");
      }
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  test("NEKOLOG_INLINE_FUNCTIONS=1 时产物内联单文件函数（直接上传模式）", async () => {
    const out = await mkdtemp(join(tmpdir(), "nk-dist4-"));
    try {
      await run(process.execPath, [join(ROOT, "scripts", "build-serverless.js")], {
        env: { ...process.env, NEKOLOG_OUTPUT_DIR: out, NEKOLOG_INLINE_FUNCTIONS: "1" },
        timeout: 120000,
      });
      ok(existsSync(join(out, "cloud-functions", "[[default]].js")), "应内联函数入口");
      ok(existsSync(join(out, "cloud-functions", "index.js")), "应内联根路径入口");
      const files = await flatten(out);
      ok(!files.some((f) => f.startsWith("cloud-functions/lib/") || f.startsWith("src/")), "内联模式也不得带源码");
      const bundle = await readFile(join(out, "cloud-functions", "[[default]].js"), "utf8");
      ok(bundle.length > 100000, "bundle 应自包含应用代码");
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  test("--with-deps 会带上运行期依赖", async () => {
    const out = await mkdtemp(join(tmpdir(), "nk-dist2-"));
    try {
      await run(process.execPath, [join(ROOT, "scripts", "build-serverless.js"), "--with-deps"], { env: { ...process.env, NEKOLOG_OUTPUT_DIR: out }, timeout: 120000 });
      ok(existsSync(join(out, "node_modules", "marked")), "应复制 marked");
      ok(existsSync(join(out, "node_modules", "js-yaml")), "应复制 js-yaml");
      ok(!existsSync(join(out, "node_modules", "edgeone")), "devDependency 不得进入产物");
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  test("edgeone.json 只使用文档中的字段", () => {
    const cfg = JSON.parse(readFileSync(join(ROOT, "edgeone.json"), "utf8"));
    const allowed = new Set(["$schema", "name", "buildCommand", "installCommand", "outputDirectory", "nodeVersion", "buildMachine", "redirects", "rewrites", "headers", "cloudFunctions", "schedules", "agents"]);
    for (const k of Object.keys(cfg)) ok(allowed.has(k), `未知字段 ${k}`);
    ok(["14.21.3", "16.20.2", "18.20.4", "20.18.0", "22.11.0", "22.17.1", "22.21.1", "24.5.0", "24.11.0"].includes(cfg.nodeVersion), `nodeVersion 不在推荐列表：${cfg.nodeVersion}`);
    // 新版字段：regions / maxDuration / externalNodeModules 位于 cloudFunctions 顶层
    const cf = cfg.cloudFunctions || {};
    for (const k of Object.keys(cf)) ok(["regions", "maxDuration", "externalNodeModules", "mainlandRegions", "overseasRegions", "nodejs", "python", "go"].includes(k), `cloudFunctions 未知字段 ${k}`);
    const externals = cf.externalNodeModules || cf.nodejs?.externalNodeModules || [];
    ok(Array.isArray(externals) && externals.length, "应声明需要外置的依赖");
    for (const dep of ["@libsql/client", "pg", "mysql2", "marked", "js-yaml"]) ok(externals.includes(dep), `${dep} 必须 external，否则动态 import 会被打包破坏`);
    ok(Number(cf.maxDuration ?? cf.nodejs?.maxDuration ?? 0) >= 30, "maxDuration 至少 30 秒");
    const regions = cf.regions || {};
    ok(Array.isArray(regions.mainland) && regions.mainland.length === 1, "regions.mainland 需为长度 1 的数组");
    ok(Array.isArray(regions.overseas) && regions.overseas.length === 1, "regions.overseas 需为长度 1 的数组");
    for (const h of cfg.headers || []) {
      ok(String(h.source).startsWith("/"), "header source 需以 / 开头");
      for (const item of h.headers || []) ok(item.value === String(item.value) && !/[\u4e00-\u9fa5]/.test(item.value), "header value 不支持中文");
    }
  });

  test("产物目录不含运行期数据与本机配置", async () => {
    const out = await mkdtemp(join(tmpdir(), "nk-dist3-"));
    try {
      await run(process.execPath, [join(ROOT, "scripts", "build-serverless.js")], { env: { ...process.env, NEKOLOG_OUTPUT_DIR: out }, timeout: 60000 });
      const files = await flatten(out);
      ok(!files.some((f) => f.startsWith("public/")), "不应原样搬运 public 目录");
      // 静态资源：site/comments/admin 的 css+js、图标精灵，外加自托管的 mdui 两份
      const nks = files.filter((f) => f.startsWith("_nk/")).map((f) => f.split("/")[1]).sort();
      eq(nks.join(","), "admin-islands.js,admin.css,admin.js,comments.js,icons.svg,mdui.css,mdui.js,site.css,site.js", "静态资源清单不符");
      ok(!files.includes("server.js"), "入口是函数而非监听端口");
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});

/* ---------------- 工具 ---------------- */
function fakeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    chunks: [],
    writableEnded: false,
    headersSent: false,
    setHeader(k, v) {
      res.headers[String(k).toLowerCase()] = Array.isArray(v) ? v.join(", ") : v;
    },
    getHeader(k) {
      return res.headers[String(k).toLowerCase()];
    },
    writeHead(code, headers = {}) {
      res.statusCode = code;
      for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
      res.headersSent = true;
      return res;
    },
    write(c) {
      res.chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
      return true;
    },
    end(c) {
      if (c) res.write(c);
      res.writableEnded = true;
      return res;
    },
    on() {},
    once() {},
  };
  return res;
}

function jsonish(text) {
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return String(text);
  }
}

async function flatten(dir, base = dir, acc = []) {
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) await flatten(p, base, acc);
    else acc.push(p.slice(base.length + 1).split("\\").join("/"));
  }
  return acc;
}await suite("serverless / 只读文件系统", async () => {
});

/* ---------------- Vercel ---------------- */

await suite("serverless / 只读文件系统", async () => {
  test("配置写盘失败不得中断安装，安装标记落数据库", async () => {
    const dir = await mkdtemp(join(tmpdir(), "nk-ro-"));
    const ro = join(dir, "ro");
    await mkdir(ro, { recursive: true });
    await chmod(ro, 0o500);
    const { Client } = await import("./harness.js");
    const { chmodSync, rmSync } = await import("node:fs");
    const saved = { ...process.env };
    try {
      process.env.NEKOLOG_CONFIG = join(ro, "cfg.json");
      process.env.NEKOLOG_DATA = dir;
      process.env.NEKOLOG_DB_URL = join(dir, "ro.db");
      process.env.NEKOLOG_DB_DIALECT = "sqlite";
      process.env.NEKOLOG_DB_TOKEN = "";
      globalThis.__NEKOLOG_STALE__ = true;
      delete globalThis.__NEKOLOG_CFG_WRITABLE__;
      delete globalThis.__NEKOLOG_CFG_ERROR__;

      const { createApp, configWritable } = await import("../src/core/app.js");
      const app = await createApp();
      eq(configWritable(), false, "应识别出配置文件不可写");

      const cli = new Client((req, res) => dispatch(app, req, res));
      // 只读文件系统：连接串来自环境变量，OOBE 必须能走完且不写配置文件
      const panel = await cli.get("/setup");
      eq(panel.status, 200);
      has(panel.text, "环境自检");
      has(panel.text, "只读", "自检面板应指出配置写盘只读");
      has(panel.text, "NEKOLOG_DB_URL", "应说明连接串来自环境变量");
      const token = (panel.text.match(/name="token" value="([^"]+)"/) || [])[1];
      ok(token, "OOBE 应带安装令牌");

      const step2 = await cli.post("/setup/step2", { form: { token } });
      eq(step2.status, 200, `应进入站点与管理员一步（${step2.status}）`);
      notHas(step2.text, 'name="url"', "只读环境也不得要求填写连接串");

      const done = await cli.post("/setup/complete", {
        form: { token, username: "owner", email: "owner@catp.cc", display_name: "站长", password: "Readonly-Pass-2026", password2: "Readonly-Pass-2026", "site.title": "只读站", seed_form: "1", seed_demo: "0" },
      });
      eq(done.status, 200, `完成安装应成功（${done.status}）`);
      has(done.text, "安装完成");

      const flag = await app.store.db.get("SELECT `mvalue` FROM `nk_meta` WHERE `mkey` = ?", ["installed"]);
      eq(flag?.mvalue, "1", "安装标记必须落数据库而非配置文件");
      eq(existsSync(join(ro, "cfg.json")), false, "只读目录不应出现被部分写入的配置文件");
    } finally {
      try {
        chmodSync(ro, 0o700);
      } catch {
        /* 忽略 */
      }
      rmSync(dir, { recursive: true, force: true });
      for (const k of ["NEKOLOG_CONFIG", "NEKOLOG_DATA", "NEKOLOG_DB_URL", "NEKOLOG_DB_DIALECT", "NEKOLOG_DB_TOKEN"]) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      globalThis.__NEKOLOG_STALE__ = true;
      delete globalThis.__NEKOLOG_CFG_WRITABLE__;
      delete globalThis.__NEKOLOG_CFG_ERROR__;
    }
  });
});

test("边缘缓存判定：getHeader('set-cookie') 返回空数组时仍应可缓存", async () => {
  const { getApp } = await import("../src/core/app.js");
  const { dispatch } = await import("../src/core/http.js");
  const prev = process.env.EO_MAKERS;
  process.env.EO_MAKERS = "1";
  const app = await getApp({ db: { dialect: "sqlite", path: ":memory:" } });
  try {
    await app.markInstalled();
    const res = {
      statusCode: 0,
      _h: {},
      cookies: [],
      setHeader(k, v) {
        this._h[k.toLowerCase()] = v;
      },
      // 平台桥接层的行为：未设置时也返回空数组
      getHeader(k) {
        return this._h[k.toLowerCase()] ?? (k.toLowerCase() === "set-cookie" ? [] : undefined);
      },
      writeHead(st, h = {}) {
        this.statusCode = st;
        for (const [k, v] of Object.entries(h)) this._h[k.toLowerCase()] = v;
      },
      end() {},
    };
    const req = Object.assign(Readable.from([]), { method: "GET", url: "/", headers: { host: "example.test" }, socket: { remoteAddress: "1.2.3.4" } });
    await dispatch(app, req, res);
    ok(String(res._h["cache-control"] || "").includes("s-maxage"), "匿名 GET 首页应带边缘缓存头");
    ok(typeof res._h.vary === "string" && res._h.vary.includes("Cookie"), "缓存头应按 Cookie 变化");
  } finally {
    if (prev === undefined) delete process.env.EO_MAKERS;
    else process.env.EO_MAKERS = prev;
    await app.db?.close?.();
  }
});

test("资源指纹：读不到 public/ 时也必须随构建内容变化（immutable 缓存才安全）", () => {
  const src = readFileSync(join(ROOT, "scripts", "build-serverless.js"), "utf8");
  const assets = readFileSync(join(ROOT, "src", "routes", "assets.js"), "utf8");
  ok(src.includes('define: { "process.env.NEKOLOG_BUILD_ID"'), "构建脚本未注入资源指纹");
  ok(src.includes("nh.digest"), "未按静态资源内容计算指纹");
  ok(assets.includes("BUILD_ID || \"0\""), "assets 未回退到构建期指纹");
});

suite("installer / 无人值守 OOBE", () => {
  test("NEKOLOG_BOOTSTRAP=1 用环境变量完成安装；密码不合规则整体拒绝", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const boot = async (pw) => {
      const dir = await mkdtemp(join(tmpdir(), "nk-boot-"));
      const db = join(dir, "s.db");
      const saved = { ...process.env };
      Object.assign(process.env, {
        NEKOLOG_DATA: dir,
        NEKOLOG_CONFIG: join(dir, "cfg.json"),
        NEKOLOG_DB_URL: db,
        NEKOLOG_DB_DIALECT: "sqlite",
        NEKOLOG_BOOTSTRAP: "1",
        NEKOLOG_SITE_TITLE: "开箱测试",
        NEKOLOG_ADMIN_USERNAME: "catp",
        NEKOLOG_ADMIN_EMAIL: "i@catp.cc",
        NEKOLOG_ADMIN_PASSWORD: pw,
        NEKOLOG_SEED_DEMO: "0",
      });
      globalThis.__NEKOLOG_STALE__ = true;
      const { createApp } = await import("../src/core/app.js");
      const app = await createApp({ db: { dialect: "sqlite", path: db } });
      const cli = new Client((req, res) => dispatch(app, req, res));
      const r = await cli.get("/setup");
      const { getApp } = await import("../src/core/app.js");
      const fresh = await getApp();
      const out = { status: r.status, location: r.location || "", installed: await fresh.installed(), msg: (r.text.match(/NEKOLOG_BOOTSTRAP=1 但安装未完成：([^<]+)/) || [])[1] || "", title: fresh.settings.get("site.title") };
      await fresh.db.close?.();
      for (const k of Object.keys(process.env)) if (k.startsWith("NEKOLOG_")) delete process.env[k];
      Object.assign(process.env, saved);
      globalThis.__NEKOLOG_STALE__ = true;
      await rm(dir, { recursive: true, force: true });
      return out;
    };
    const weak = await boot("dhy110819");
    eq(weak.status, 200, "不合规则不应跳转");
    eq(weak.installed, false, "被拒绝时不得标记已安装");
    has(weak.msg, "至少 10 位", "应说明原因");
    const okRun = await boot("dhy110819-Neo");
    eq(okRun.status, 302, "合规应一键完成并跳转后台");
    has(okRun.location, "installed=1");
    eq(okRun.installed, true);
    eq(okRun.title, "开箱测试", "站点名应来自环境变量");
  });
});
