// NekoLog / core / app.js
// 应用装配：db -> migrate -> settings -> services -> routes。
// Serverless（Vercel / EdgeOne）下按配置签名复用实例，避免每次函数调用重建连接池。

import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { Router, dispatch } from "./http.js";
import { createDb, dialectOf, migrate } from "./db.js";
import { Settings, siteInfo } from "./settings.js";
import { Store } from "./models.js";
import { Auth } from "./auth.js";
import { buildThemeCss, themeRoles, themeRuntimeConfig, shapeOf } from "./theme.js";
import { PRODUCT } from "./defaults.js";

import { Cache } from "../services/cache.js";
import { Storage } from "../services/storage.js";
import { Captcha } from "../services/captcha.js";
import { Spam } from "../services/spam.js";
import { avatarFor, displayName, gravatarUrl } from "../services/avatar.js";
import { Qexo } from "../services/qexo.js";

import { registerPublic } from "../routes/public.js";
import { registerApi } from "../routes/api.js";
import { registerAdmin } from "../routes/admin.js";
import { registerInstaller } from "../routes/installer.js";
import { registerAssets } from "../routes/assets.js";
import { renderSite } from "../views/site.js";
import { setSpriteUrl } from "../views/icons.js";
import { renderAdmin } from "../views/admin.js";
import { errorHtml } from "./http.js";
import { esc, iso, renderMarkdown, safeHtml } from "./util.js";

const require = createRequire(import.meta.url);
const CACHE = new Map();
let warnedSqlite = false;

export function configFile() {
  return resolve(process.env.NEKOLOG_CONFIG || join(process.cwd(), "data", "nekolog.config.json"));
}
export function readConfigFile() {
  try {
    if (!existsSync(configFile())) return {};
    return JSON.parse(readFileSync(configFile(), "utf8"));
  } catch {
    return {};
  }
}
export function writeConfigFile(patch) {
  const next = { ...readConfigFile(), ...patch };
  try {
    writeFileSync(configFile(), JSON.stringify(next, null, 2), { mode: 0o600 });
    globalThis.__NEKOLOG_CFG_WRITABLE__ = true;
  } catch (err) {
    // Vercel / Makers 的函数文件系统只读：写盘失败不能中断安装，
    // 此时数据库等配置只能来自环境变量，需在向导里明确告知。
    globalThis.__NEKOLOG_CFG_WRITABLE__ = false;
    globalThis.__NEKOLOG_CFG_ERROR__ = String(err.code || err.message || err).slice(0, 80);
  }
  ensureGitignore();
  return next;
}

/** 配置文件是否可写（只读文件系统上为 false） */
export function configWritable() {
  if (globalThis.__NEKOLOG_CFG_WRITABLE__ !== undefined) return globalThis.__NEKOLOG_CFG_WRITABLE__;
  try {
    const p = configFile();
    writeFileSync(p + ".probe", "1");
    unlinkSync(p + ".probe");
    globalThis.__NEKOLOG_CFG_WRITABLE__ = true;
    return true;
  } catch {
    globalThis.__NEKOLOG_CFG_WRITABLE__ = false;
    return false;
  }
}
function ensureGitignore() {
  const p = resolve(process.cwd(), ".gitignore");
  const want = ["node_modules/", "data/", ".vercel/", "public/uploads/"];
  try {
    const cur = existsSync(p) ? readFileSync(p, "utf8") : "";
    const missing = want.filter((w) => !cur.includes(w));
    if (missing.length) writeFileSync(p, cur + (cur.endsWith("\n") || !cur ? "" : "\n") + missing.join("\n") + "\n");
  } catch {
    /* 只读文件系统忽略 */
  }
}

// 各平台注入数据库连接串时使用的环境变量名（按优先级），免去手写 NEKOLOG_DB_URL 这一步：
// Vercel 的 Neon 集成会注入 POSTGRES_URL / DATABASE_URL；Supabase、Neon 控制台也用同名变量
const DB_URL_ENVS = ["NEKOLOG_DB_URL", "DATABASE_URL", "POSTGRES_URL", "PRISMA_DATABASE_URL", "SUPABASE_DB_URL", "TIDB_URL", "MYSQL_URL", "TURSO_DATABASE_URL"];
const DB_TOKEN_ENVS = ["NEKOLOG_DB_TOKEN", "TURSO_AUTH_TOKEN", "DATABASE_AUTH_TOKEN"];

/** 是否运行在无持久磁盘的 Serverless 环境（此时 SQLite / 本地上传都不可用） */
export function isServerless() {
  return Boolean(
    process.env.VERCEL ||
    process.env.CLOUDFLARE_ENV ||
    process.env.EO_RUNTIME ||
    // EO_MAKERS 是 EdgeOne Makers 云函数实际注入的标记（沙箱实测：process.env 里有 EO_MAKERS，
    // 没有 EO_RUNTIME/MAKERS_RUNTIME），漏掉它会让只读环境静默退回 SQLite 并报 node:sqlite 缺失
    process.env.EO_MAKERS ||
    process.env.MAKERS_RUNTIME ||
    process.env.AWS_LAMBDA_FUNCTION_VERSION
  );
}

export function dbConfigFromEnv() {
  for (const key of DB_URL_ENVS) {
    const url = String(process.env[key] || "").trim();
    if (!url) continue;
    const token = DB_TOKEN_ENVS.map((k) => process.env[k]).find((v) => String(v || "").trim());
    const dialect = process.env.NEKOLOG_DB_DIALECT || dialectOf(url);
    return { dialect, url: dialect === "libsql" && !/^http|^libsql/.test(url) ? url : url, authToken: token || undefined };
  }
  const cfg = readConfigFile();
  if (cfg.db && (cfg.db.url || cfg.db.path)) {
    return { dialect: cfg.db.dialect || dialectOf(cfg.db.url), url: cfg.db.url || "", path: cfg.db.path || "", authToken: cfg.db.token_db || undefined };
  }
  // 无持久磁盘时不要退到 SQLite：会静默丢数据，直接把问题暴露出来
  if (isServerless()) {
    const err = new Error("缺少数据库配置：请设置 NEKOLOG_DB_URL（或 POSTGRES_URL / DATABASE_URL / TIDB_DB 别名）");
    err.code = "db_not_configured";
    err.status = 503;
    throw err;
  }
  return { dialect: "sqlite", url: "", path: "./data/nekolog.db" };
}

/** 仅在明确对外的场景给根相对路径补站点基址 */
function siteAbs(app, path) {
  const base = String(app.settings.get("site.url") || "").replace(/\/+$/, "");
  const p = String(path || "/");
  return !base ? p : p.startsWith("/") ? `${base}${p}` : `${base}/${p}`;
}

export async function createApp(opts = {}) {
  const cfg = opts.db || dbConfigFromEnv();
  if (cfg.dialect === "sqlite" && !warnedSqlite) {
    warnedSqlite = true;
    try {
      await import("node:sqlite");
    } catch {
      console.warn("[nekolog] 当前 Node 未提供 node:sqlite，请使用 Node >= 22 或改用 libsql/postgres/mysql");
    }
  }
  const db = await createDb(cfg);
  await migrate(db);
  const settings = new Settings(db);
  await settings.load();

  const cache = new Cache(settings);
  await cache.init().catch(() => ({}));
  const store = new Store(db);
  const auth = new Auth({ db, store, settings, cache });
  await auth.ensureSecret();
  const storage = new Storage(settings, store);
  const captcha = new Captcha(settings, cache);
  const spam = new Spam(settings, cache);

  const app = {
    product: PRODUCT,
    cfg,
    db,
    store,
    settings,
    cache,
    auth,
    storage,
    captcha,
    spam,
    router: new Router(),
    guards: [attachUser],
    views: renderSite,
    adminViews: renderAdmin,
    theme: {
      css: () => buildThemeCss(settings),
      roles: () => themeRoles(settings),
      runtime: () => themeRuntimeConfig(settings),
    },
    info: () => siteInfo(settings),
    uiShape: () => {
      // 供 MUI 主题读取真实圆角数值（我们对外暴露的是带尺度的 CSS 字符串）
      const scale = Math.min(2, Math.max(0.4, (Number(settings.get("theme.radius_scale")) || 100) / 100));
      const base = shapeOf(settings.get("theme.radius"));
      const out = {};
      for (const [k, v] of Object.entries(base)) out[k] = k === "full" ? v : v * 0.5 * scale;
      return out;
    },
    /** 站内导航一律用“根相对路径”：站点可能挂在子路径、换域名或使用预览域名，
        把 site.url 拼进 href 会让所有链接跳到配置里那个域名。对外用途（canonical /
        og / rss / sitemap / 分享 / 订阅）才使用 postUrl 这类绝对地址。 */
    postPath(post) {
      const pattern = settings.get("page.post_permalink") || "slug";
      const d = new Date(post.date);
      const seg =
        pattern === "id"
          ? post.id
          : pattern === "yyyy/mm/slug"
          ? `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${post.slug}`
          : pattern === "yyyy-mm/slug"
          ? `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}/${post.slug}`
          : post.slug;
      return `${String(settings.get("page.post_prefix") || "/post/").replace(/([^/])$/, "$1/")}${seg}/`;
    },
    pagePath(page) {
      return `/page/${page.slug}/`;
    },
    termPath(term) {
      const root = term.kind === "category" ? settings.get("page.category_base") : settings.get("page.tag_base");
      return `${root}${term.slug}/`;
    },
    postUrl(post) {
      return siteAbs(app, app.postPath(post));
    },
    pageUrl(page) {
      return siteAbs(app, app.pagePath(page));
    },
    termUrl(term) {
      return siteAbs(app, app.termPath(term));
    },
    installed: async () => {
      // 只缓存"已安装"这一事实：从未安装变为已安装后，同实例的下一个请求即可感知
      if (app._installed === true) return true;
      const row = await db.get("SELECT `mvalue` FROM `nk_meta` WHERE `mkey` = ?", ["installed"]).catch(() => null);
      app._installed = row?.mvalue === "1";
      return app._installed;
    },
    async markInstalled() {
      app._installed = true;
      await db.upsert("nk_meta", { mkey: "installed", mvalue: "1" }, "mkey");
    },
    /** 未完成安装时，除向导与静态资源外一律引导至 /setup */
    async installGate(c) {
      const open =
        c.path === "/setup" ||
        c.path.startsWith("/setup/") ||
        c.path.startsWith("/_nk/") ||
        c.path === "/favicon.ico" ||
        c.path === "/robots.txt";
      if (open) return false;
      if (await app.installed()) return false;
      if (c.path.startsWith("/api/")) {
        c.json({ error: "not_installed", message: "NekoLog 尚未完成安装" }, 503);
        return true;
      }
      c.redirect("/setup");
      return true;
    },
    /** Qexo 客户端：每次按当前设置构造，改端点/token 不需要重启 */
    qexo: () =>
      new Qexo({
        endpoint: settings.get("qexo.endpoint"),
        token: settings.get("qexo.token"),
        cache,
        cacheTtl: settings.num("qexo.cache_secs"),
      }),
    helpers: { esc, iso, renderMarkdown, safeHtml, avatarFor: (d) => avatarFor(settings, d), displayName: (d) => displayName(settings, d), gravatar: (email, size) => gravatarUrl(settings, email, size) },
    renderError(status, message, c) {
      if (!app.views?.error) return errorHtml(status, message);
      return app.views.error({ status, message, c: c || {}, app });
    },
  };

  registerAssets(app);
  // 图标精灵 URL 需在注册静态资源之后设置（视图与模板都通过它生成 <use href>）
  setSpriteUrl(app.assets.syncUrl("icons.svg"));
  registerInstaller(app);
  registerApi(app);
  registerAdmin(app);
  registerPublic(app);
  return app;
}

/**
 * 进程内复用（Serverless 冷启动后多次调用共享连接）。
 * 配置签名变化（安装向导切换了数据库）时自动重建实例。
 */
/** 数据库配置的稳定签名：JSON.stringify 会丢掉值为 undefined 的键，
 *  于是「有无 token」的字段顺序差异会让签名漂移，导致每个请求都重建连接池
 *  （实测 Makers 上每请求 +2.3 秒，等于每次重新 TCP+TLS 握手到数据库）。 */
export function configSig(cfg = {}) {
  return Object.keys(cfg)
    .sort()
    .map((k) => `${k}\u0000${cfg[k] === undefined || cfg[k] === null ? "" : String(cfg[k])}`)
    .join("\u0001");
}

export async function getApp(opts = {}) {
  const cfg = opts.db || dbConfigFromEnv();
  const sig = configSig(cfg);
  const hit = CACHE.get("current");
  const stale = Boolean(globalThis.__NEKOLOG_STALE__);
  if (globalThis.__NEKOLOG_STALE__) globalThis.__NEKOLOG_STALE__ = false;
  if (hit && hit.sig === sig && !stale) return hit.app;
  if (hit?.app) {
    try {
      await hit.app.db?.close?.();
    } catch {
      /* 关闭旧连接失败不阻塞重建 */
    }
  }
  const app = await createApp({ ...opts, db: cfg });
  CACHE.set("current", { sig, app });
  return app;
}

async function attachUser(c) {
  c.state.user = await c.app.auth.user(c);
  c.state.csrf = c.app.auth.csrfToken(c);
  c.state.isAdmin = c.app.auth.canAdmin(c);
}
/** 前台可访问但需要登录（非管理员）的路径守卫 */
export function requireUser(c) {
  if (!c.state.user) {
    const err = new Error("需要登录");
    err.status = 403;
    throw err;
  }
  return c.state.user;
}

export { dialectOf };
