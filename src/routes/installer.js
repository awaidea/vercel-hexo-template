// NekoLog / routes / installer.js
// 安装向导：环境检查 → 数据库 → 站点 → 管理员 → 完成。
// 写盘：data/nekolog.config.json（0600，已加入 .gitignore）；完成前后台除登录页外不可用。

import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { createDb, dialectOf, migrate } from "../core/db.js";

import { Store } from "../core/models.js";
import { hashPassword, uid } from "../core/util.js";
import { iso } from "../core/util.js";
import { oobePage } from "../views/oobe.js";
import { readConfigFile, writeConfigFile, configWritable, isServerless, dbConfigFromEnv } from "../core/app.js";

const DRAFT_KEY = "install_draft";
const DB_ENV_ORDER = ["NEKOLOG_DB_URL", "DATABASE_URL", "POSTGRES_URL", "PRISMA_DATABASE_URL", "SUPABASE_DB_URL", "TIDB_URL", "MYSQL_URL", "TURSO_DATABASE_URL"];

export function registerInstaller(app) {
  const setupToken = ensureSetupToken();

  /** 只报告“从哪个环境变量读到了库”，绝不显示口令 */
  const dbEnvSource = () => {
    for (const k of DB_ENV_ORDER) {
      const v = String(process.env[k] || "").trim();
      if (v) return { source: k, url: v };
    }
    const cfg = readConfigFile();
    if (cfg.db && (cfg.db.url || cfg.db.path)) return { source: "config", url: cfg.db.url || "", path: cfg.db.path };
    return { source: "" };
  };

  const viewEnv = async (target) => {
    const e = await envReport(target || app);
    e.token = setupToken;
    const src = dbEnvSource();
    let cfg = null;
    try {
      cfg = dbConfigFromEnv();
    } catch {
      cfg = null;
    }
    e.db = { ...(e.db || {}), ...src, dialect: cfg?.dialect || src.dialect || "", path: cfg?.path || src.path || "" };
    try {
      e.adminPath = (target || app).settings.get("security.admin_path") || "admin";
    } catch {
      e.adminPath = "admin";
    }
    return e;
  };

  /** 表单/环境预填值：环境变量优先，其次已存在的设置 */
  const model = () => {
    const g = (k, d = "") => {
      try {
        return app.settings.get(k) || d;
      } catch {
        return d;
      }
    };
    const db = dbEnvSource();
    const localOk = !db.source && configWritable() && !isServerless();
    return {
      "site.title": process.env.NEKOLOG_SITE_TITLE || g("site.title", ""),
      "site.subtitle": process.env.NEKOLOG_SITE_SUBTITLE || g("site.subtitle", ""),
      "site.url": process.env.NEKOLOG_SITE_URL || g("site.url", ""),
      "site.language": process.env.NEKOLOG_SITE_LANGUAGE || g("site.language", "zh-CN"),
      username: process.env.NEKOLOG_ADMIN_USERNAME || "",
      display_name: process.env.NEKOLOG_ADMIN_NAME || "",
      email: process.env.NEKOLOG_ADMIN_EMAIL || "",
      seed_demo: process.env.NEKOLOG_SEED_DEMO === "0" ? "0" : "1",
      localOnly: localOk,
      dbPath: resolve(process.env.NEKOLOG_DATA || resolve(process.cwd(), "data"), "nekolog.db"),
    };
  };

  /**
   * 已安装时的门禁：匿名一律 404（不暴露后台入口），登录者看到「已安装」页。
   * 返回值必须让调用方立刻 return，否则后续渲染会覆盖已经写出的状态码。
   */
  const notInstalled = async (c) => {
    if (!(await app.installed())) return false;
    if (!c.state.user) {
      c.html(app.renderError(404, "页面不存在", c), 404);
      return "closed";
    }
    return "done";
  };

  const show = async (c, step, extra = {}) => {
    const env = await viewEnv(extra.target || app);
    c.html(oobePage({ step, model: { ...model(), ...(extra.model || {}) }, env, error: extra.error || "", ok: extra.ok || "" }), extra.status || 200);
  };

  /* 校验并创建：表单提交与环境无人值守两条路共用 */
  async function runInstall(v) {
    const username = String(v.username || "").trim().toLowerCase();
    const email = String(v.email || "").trim();
    const password = String(v.password || "");
    const bad = (m) => Object.assign(new Error(m), { setup: true });
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) return bad("登录名需为 3-32 位小写字母、数字、点、下划线或短横线");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad("邮箱格式不正确");
    if (password.length < 10) return bad("密码至少 10 位");
    if (String(v.password2 ?? password) !== password) return bad("两次输入的密码不一致");
    if (password === "nekolog12345" || password.toLowerCase() === username || /^(.)\1{5,}$/.test(password)) return bad("密码过于简单，请更换");

    // 需要落本地库时，先把配置写到 config 文件再重建实例
    if (v.use_local) {
      const path = model().dbPath;
      writeConfigFile({ db: { dialect: "sqlite", url: "", path } });
      invalidate();
    }
    const target = await getAppNow();
    if (!target) return bad("数据库不可用：请检查平台环境变量里的连接串，或点「重新自检」");

    try {
      await target.migrate?.();
    } catch {
      /* 构造实例时已迁移，失败交由下面的写入报错 */
    }

    const store = target.store;
    const existing = await store.users.findOne({ username });
    const id = existing?.id || uid(20);
    if (existing) {
      await store.users.update(existing.id, { password: await hashPassword(password), email, role: "owner", status: "active" });
    } else {
      await store.users.insert({
        id,
        username,
        email,
        password: await hashPassword(password),
        display_name: String(v.display_name || username).slice(0, 40),
        avatar: "",
        bio: "",
        role: "owner",
        provider: "local",
        status: "active",
        pwd_version: 0,
        created_at: iso(new Date()),
        last_login: "",
      });
    }

    for (const [key, val] of [
      ["site.title", String(v["site.title"] || "").trim()],
      ["site.subtitle", String(v["site.subtitle"] || "").trim()],
      ["site.url", String(v["site.url"] || "").trim()],
      ["site.language", String(v["site.language"] || "zh-CN")],
      ["site.author", String(v.display_name || username)],
    ]) {
      if (val) await target.settings.set(key, val).catch(() => {});
    }
    if (!target.settings.get("security.session_secret")) await target.settings.set("security.session_secret", uid(48));

    const wantSeed = v.seed_form !== undefined ? String(v.seed_demo ?? "") === "1" : process.env.NEKOLOG_SEED_DEMO !== "0";
    if (wantSeed) await seedContent(target, { username, display_name: String(v.display_name || username), email });

    await target.markInstalled();
    writeConfigFile({ installed: true });
    seedGitignore();
    invalidate();
    const fresh = (await getAppNow()) || target;
    return { ok: true, target: fresh, id };
  }

  app.router.get("/setup", async (c) => {
    const gate = await notInstalled(c);
    if (gate === "done") return show(c, 3, { ok: "站点已安装。" });
    if (gate === "closed") return;

    // 无人值守：NEKOLOG_BOOTSTRAP=1 时不出现表单，直接用环境变量完成
    if (String(process.env.NEKOLOG_BOOTSTRAP || "") === "1") {
      const m = model();
      const r = await runInstall({
        ...m,
        password: process.env.NEKOLOG_ADMIN_PASSWORD || "",
        password2: process.env.NEKOLOG_ADMIN_PASSWORD || "",
        use_local: !dbEnvSource().source && m.localOnly,
      }).catch((err) => ({ err }));
      if (r && r.ok) {
        r.target.auth.issue(c.res, { id: r.id, role: "owner", pwd_version: 0 }, { host: c.host });
        return c.redirect(`/${String(process.env.NEKOLOG_ADMIN_PATH || r.target.settings.get("security.admin_path") || "admin").replace(/^[\/]+|[\/]+$/g, "")}?installed=1`, 302);
      }
      const msg = r && r.err ? String(r.err.message || r.err) : r && r.message ? String(r.message) : "环境变量不完整，无法无人值守完成";
      return show(c, 1, { error: `NEKOLOG_BOOTSTRAP=1 但安装未完成：${msg}` });
    }
    return show(c, 1);
  });

  app.router.post("/setup/recheck", async (c) => {
    const gate = await notInstalled(c);
    if (gate === "done") return show(c, 3);
    if (gate === "closed") return;
    if (String(c.body?.token || "") !== setupToken) return show(c, 1, { error: "安装令牌不匹配，请重新打开 /setup", status: 403 });
    const env = await viewEnv(app);
    const db = env.db || {};
    if (!db.source) return show(c, 1, { error: "仍未检测到数据库环境变量。请在平台设置 NEKOLOG_DB_URL（或选择本地 SQLite）后重新自检。", status: 400 });
    let cfg = null;
    try {
      cfg = dbConfigFromEnv();
    } catch {
      cfg = null;
    }
    const probe = cfg ? await tryConnect(cfg.dialect, cfg.url || cfg.path || "", cfg.authToken || "") : { ok: false, detail: "无法解析数据库配置" };
    if (!probe.ok) return show(c, 1, { error: `数据库连不上：${probe.detail}`, status: 400 });
    return show(c, 1, { ok: `${probe.detail} · 来源 ${db.source}` });
  });

  app.router.post("/setup/step2", async (c) => {
    const gate = await notInstalled(c);
    if (gate === "done") return show(c, 3);
    if (gate === "closed") return;
    if (String(c.body?.token || "") !== setupToken) return show(c, 1, { error: "安装令牌不匹配，请重新打开 /setup", status: 403 });
    const db = dbEnvSource();
    if (!db.source && !model().localOnly) return show(c, 1, { error: "缺少数据库配置：请设置 NEKOLOG_DB_URL 等环境变量，或返回上一步选择本地 SQLite。", status: 400 });
    return show(c, 2);
  });

  app.router.post("/setup/complete", async (c) => {
    const gate = await notInstalled(c);
    if (gate === "done") return show(c, 3);
    if (gate === "closed") return;
    if (String(c.body?.token || "") !== setupToken) return show(c, 1, { error: "安装令牌不匹配，请重新打开 /setup", status: 403 });

    const db = dbEnvSource();
    const useLocal = !db.source && model().localOnly && String(c.body?.use_local || "") === "1";
    if (!db.source && !useLocal) return show(c, 1, { error: "缺少数据库配置：OOBE 不接收连接串，请通过环境变量提供（NEKOLOG_DB_URL / POSTGRES_URL / TIDB_URL …），或选择本地 SQLite。", status: 400 });

    const r = await runInstall({ ...c.body, use_local: useLocal }).catch((err) => ({ err }));
    if (!r || !r.ok) {
      const msg = r && r.err ? String(r.err.message || r.err) : r && r.message ? String(r.message) : r && r.setup ? String(r) : "安装未完成";
      return show(c, 2, { error: msg, model: { ...(c.body || {}), seed_demo: String(c.body?.seed_demo ?? "") === "1" ? "1" : "0" }, status: 400 });
    }
    r.target.auth.issue(c.res, { id: r.id, role: "owner", pwd_version: 0 }, { host: c.host });
    return show(c, 3, { ok: "安装完成，已为你登录。", target: r.target });
  });
}

/* ---------------- 内部工具 ---------------- */
function ensureSetupToken() {
  const cfg = readConfigFile();
  if (cfg.setup_token) return cfg.setup_token;
  const t = uid(18);
  writeConfigFile({ setup_token: t });
  return t;
}
function nextStep() {
  const cfg = readConfigFile();
  const d = cfg[DRAFT_KEY] || {};
  if (!cfg.db) return 1;
  if (!d["site.title"]) return 3;
  return 4;
}
const clampStep = (n) => Math.min(5, Math.max(1, Number(n) || 1));
function siteDraft(app) {
  try {
    return {
      "site.title": app.settings.get("site.title"),
      "site.subtitle": app.settings.get("site.subtitle"),
      "site.url": app.settings.get("site.url"),
      "site.language": app.settings.get("site.language"),
      dialect: readConfigFile().db?.dialect || "sqlite",
    };
  } catch {
    return {};
  }
}
/** 下一个请求会按新配置重建应用实例 */
function invalidate() {
  globalThis.__NEKOLOG_STALE__ = true;
}
async function getAppNow() {
  const { getApp } = await import("../core/app.js");
  try {
    return await getApp();
  } catch (err) {
    console.error("[nekolog:setup] 重建应用失败", err);
    return null;
  }
}

async function tryConnect(dialect, url, token) {
  try {
    const cfg = { dialect: dialect || dialectOf(url), url, authToken: token || undefined, path: url || "./data/nekolog.db" };
    if (cfg.dialect === "sqlite" && !url) cfg.path = "./data/nekolog.db";
    if (cfg.dialect === "sqlite" && url) cfg.path = url;
    const db = await createDb(cfg);
    const m = await migrate(db);
    const ver = await db.get("SELECT 1 AS ok").catch(() => null);
    try {
      await db.close?.();
    } catch {
      /* 忽略关闭错误 */
    }
    if (!ver) throw new Error("无法执行查询");
    return { ok: true, detail: `${cfg.dialect} · ${m.tables.length} 张表就绪` };
  } catch (err) {
    return { ok: false, detail: String(err.message || err).slice(0, 220) };
  }
}

async function envReport(app) {
  const mods = ["pg", "mysql2", "@libsql/client", "@aws-sdk/client-s3", "ioredis", "node:sqlite", "node:fs"];
  const items = [];
  items.push({ name: "Node.js", value: process.version, ok: Number(process.versions.node.split(".")[0]) >= 22, hint: "需要 >= 22" });
  for (const m of mods) {
    let ok = false;
    try {
      await import(m);
      ok = true;
    } catch {
      ok = false;
    }
    items.push({ name: m, value: ok ? "已安装" : "未安装", ok: ok || !["pg", "mysql2", "@libsql/client", "@aws-sdk/client-s3", "ioredis"].includes(m), hint: "按需安装即可" });
  }
  let writable = true;
  try {
    const p = resolve(process.cwd(), "data", ".probe");
    writeFileSync(p, "ok");
    if (!existsSync(p)) writable = false;
  } catch {
    writable = false;
  }
  items.push({ name: "本地磁盘写入", value: writable ? "可写" : "只读（平台限制）", ok: true, hint: "只读环境请使用 S3 与服务端数据库" });
  items.push({ name: "NEKOLOG_DB_URL", value: process.env.NEKOLOG_DB_URL ? "已设置" : "未设置", ok: true });
  items.push({ name: "当前数据库", value: `${app?.cfg?.dialect || "?"} ${app?.cfg?.url || app?.cfg?.path || ""}`.trim(), ok: true });
  items.push({ name: "运行平台", value: process.env.VERCEL ? "Vercel" : process.env.TENCENT_CLOUD_SCF ? "EdgeOne Makers" : "Node / 容器", ok: true });
  return { items, writable };
}

function seedGitignore() {
  try {
    const p = resolve(process.cwd(), ".gitignore");
    const lines = existsSync(p) ? readFileSync(p, "utf8") : "";
    if (!lines.includes("data/")) appendFileSync(p, "\ndata/\nnode_modules/\n");
  } catch {
    /* ignore */
  }
}

async function seedContent(app, admin) {
  const set = app.settings;
  if (await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_posts`")) {
    const r = await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_posts`");
    if (Number(r?.n || 0) > 0) return;
  }
  const { uid: u2 } = await import("../core/util.js");
  const postId = u2(16);
  await app.store.posts.insert({
    id: postId,
    kind: "post",
    title: "NekoLog 已经跑起来了",
    slug: "nekolog-hello",
    content: [
      "欢迎使用 **NekoLog** —— 一套 Material You / M3 Expressive 语言的前后端一体化博客框架。",
      "",
      "## 你现在可以做什么",
      "",
      "- 在「外观」里换主题色、字体、背景图与玻璃质感",
      "- 在「工具 → Hexo 导入」把 `_posts` 目录整体搬过来（分类、标签、`<!-- more -->` 摘要都会保留）",
      "- 在「内容 → 页面」中建自定义页面，路径规则与 Hexo 一致",
      "- 在「评论」中调整审核策略、头像源与人机验证",
      "",
      "## 关于图标",
      "",
      "> 站点 Logo、favicon、头像这类品牌图**不会自动生成**。请在「外观 → 品牌图片」上传你自己的资源。",
      "",
      "```js",
      "console.log('meow~');",
      "```",
      "",
      "正文里的 `<!-- more -->` 之前的内容会自动成为卡片摘要。",
      "",
      "<!-- more -->",
      "",
      "这一段属于正文，不会出现在列表摘要里。",
    ].join("\n"),
    summary: "欢迎使用 NekoLog —— 一套 Material You / M3 Expressive 语言的前后端一体化博客框架。",
    cover: "",
    status: "publish",
    date: iso(new Date()),
    updated_at: iso(new Date()),
    author_id: admin.id || "",
    password: "",
    allow_comment: 1,
    allow_ping: 0,
    featured: 1,
    sticky: 0,
    views: 0,
    layout: "",
    fmt: "markdown",
    color: "",
    lang: "",
    meta: JSON.stringify({ seeded: true }),
  });
  await app.store.db.query("INSERT INTO `nk_post_terms` (`id`,`post_id`,`term_id`,`kind`) VALUES (?,?,?,?)", [
    u2(12), postId, (await ensure(app, "指南", "category")).id, "category",
  ]);
  await app.store.db.query("INSERT INTO `nk_post_terms` (`id`,`post_id`,`term_id`,`kind`) VALUES (?,?,?,?)", [
    u2(12), postId, (await ensure(app, "nekolog", "tag")).id, "tag",
  ]);
  const pageId = u2(16);
  await app.store.posts.insert({
    id: pageId,
    kind: "page",
    title: "关于",
    slug: "about",
    content: "## 关于本站\n\n这里是默认创建的自定义页面，路径为 `/about/`，你可以随意改写或删除。\n\n- 头像、站点图标请自行上传\n- 页面权限与评论开关在编辑器里",
    summary: "关于本站",
    cover: "",
    status: "publish",
    date: iso(new Date()),
    updated_at: iso(new Date()),
    author_id: "",
    password: "",
    allow_comment: 0,
    allow_ping: 0,
    featured: 0,
    sticky: 0,
    views: 0,
    layout: "",
    fmt: "markdown",
    color: "",
    lang: "",
    meta: "{}",
  });
  await app.store.notes.insert({
    id: u2(14),
    content: "NekoLog 装好了，第一条说说。",
    images: "[]",
    privacy: 0,
    mood: "",
    weather: "",
    location: "",
    top: 1,
    likes: 0,
    allow_comment: 1,
    created_at: iso(new Date()),
    updated_at: iso(new Date()),
  });
  if (!set.get("layout.nav") || !(normalizeArray(set.get("layout.nav")) || []).length) {
    await set.set("layout.nav", [
      { label: "首页", url: "/", icon: "home" },
      { label: "文章", url: "/post/", icon: "article" },
      { label: "归档", url: "/archive/", icon: "calendar_month" },
      { label: "分类", url: "/categories/", icon: "folder" },
      { label: "标签", url: "/tags/", icon: "sell" },
      { label: "说说", url: "/notes/", icon: "chat_bubble" },
      { label: "友链", url: "/links/", icon: "handshake" },
      { label: "关于", url: "/about/", icon: "info" },
    ]);
  }
  async function ensure(a, name, kind) {
    const { ensureTerm } = await import("../core/models.js");
    return ensureTerm(a.store, name, kind);
  }
}
const normalizeArray = (v) => {
  if (Array.isArray(v)) return v;
  try {
    return v ? JSON.parse(v) : [];
  } catch {
    return null;
  }
};
