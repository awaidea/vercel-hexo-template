// NekoLog / routes / installer.js
// 安装向导：环境检查 → 数据库 → 站点 → 管理员 → 完成。
// 写盘：data/nekolog.config.json（0600，已加入 .gitignore）；完成前后台除登录页外不可用。

import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { createDb, dialectOf, migrate } from "../core/db.js";

import { Store } from "../core/models.js";
import { hashPassword, uid } from "../core/util.js";
import { iso } from "../core/util.js";
import { installPage } from "../views/installer.js";
import { readConfigFile, writeConfigFile, configWritable, isServerless } from "../core/app.js";

const DRAFT_KEY = "install_draft";

export function registerInstaller(app) {
  const setupToken = ensureSetupToken();
  const draft = () => readConfigFile()[DRAFT_KEY] || {};
  const saveDraft = (patch) => writeConfigFile({ [DRAFT_KEY]: { ...draft(), ...patch } });
  const clearDraft = () => writeConfigFile({ [DRAFT_KEY]: undefined });

  app.router.get("/setup", async (c) => {
    const installed = await app.installed();
    if (installed && !c.state.user) return c.html(app.renderError(404, "页面不存在", c), 404);
    const step = Number(c.query.step) || (installed ? 5 : nextStep(app));
    c.html(
      installPage({
        step: clampStep(step),
        app,
        data: { ...draft(), ...siteDraft(app) },
        env: await envReport(app),
        token: setupToken,
        ro: !configWritable(),
      })
    );
  });

  app.router.post("/setup", async (c) => {
    const installed = await app.installed();
    if (installed && !c.state.user) return c.html(app.renderError(404, "页面不存在", c), 404);
    if (String(c.body?.token || "") !== setupToken && !c.state.user) {
      return c.html(installPage({ step: 1, app, env: await envReport(app), token: setupToken, error: "安装令牌不匹配，请重新打开 /setup", data: draft() }), 403);
    }
    const action = String(c.body?.action || "next");

    /* 步骤 1 -> 2 */
    if (action === "next") return c.redirect("/setup?step=2", 302);
    if (action === "site") return c.redirect("/setup?step=3", 302);
    if (action === "admin") return c.redirect("/setup?step=4", 302);

    /* 步骤 2：数据库 */
    const dialect = String(c.body.dialect || "sqlite");
    const url = String(c.body.url || "").trim();
    const dbToken = String(c.body.token_db || "").trim();
    if (action === "test") {
      const r = await tryConnect(dialect, url, dbToken);
      saveDraft({ dialect, url, token_db: dbToken });
      // 只读文件系统（Vercel / Makers）：连接串只能来自环境变量，写盘会静默失败
      if (!configWritable()) {
        const note = isServerless()
          ? "当前运行环境的文件系统只读，配置无法落盘：请把连接串写到平台环境变量 NEKOLOG_DB_URL（Neon 可复用自动注入的 POSTGRES_URL）。"
          : `配置文件不可写（${globalThis.__NEKOLOG_CFG_ERROR__ || "EACCES"}）：请改用环境变量 NEKOLOG_DB_URL，或给 ${process.env.NEKOLOG_CONFIG || "data/nekolog.config.json"} 写权限。`;
        return c.html(
          installPage({
            step: 2,
            app,
            data: { ...draft(), dialect, url },
            env: await envReport(app),
            token: setupToken,
            ...(r.ok ? { ok: `${r.detail}；${note}` } : { error: `连接失败：${r.detail}` }),
          }),
          r.ok ? 200 : 400
        );
      }
      return c.html(
        installPage({
          step: 2,
          app,
          data: { ...draft(), dialect, url },
          env: await envReport(app),
          token: setupToken,
          ...(r.ok ? { ok: `连接成功：${r.detail}` } : { error: `连接失败：${r.detail}` }),
        }),
        r.ok ? 200 : 400
      );
    }
    if (dialect !== "sqlite" && !url) {
      return c.html(installPage({ step: 2, app, data: { ...draft(), dialect }, error: "该方言需要填写连接串", token: setupToken, env: await envReport(app) }), 400);
    }
    const probe = await tryConnect(dialect, url, dbToken);
    if (!probe.ok) {
      return c.html(installPage({ step: 2, app, data: { ...draft(), dialect, url }, error: `连接失败：${probe.detail}`, token: setupToken, env: await envReport(app) }), 400);
    }
    saveDraft({ dialect, url, token_db: dbToken });
    writeConfigFile({ db: { dialect, url: dialect === "sqlite" ? "" : url, path: dialect === "sqlite" ? url || "./data/nekolog.db" : "" } });
    invalidate();
    return c.redirect("/setup?step=3", 302);
  });

  /* 步骤 3：站点信息 */
  app.router.post("/setup/site", async (c) => {
    const patch = {};
    for (const key of ["site.title", "site.subtitle", "site.url", "site.language", "site.timezone"]) {
      if (c.body?.[key] !== undefined) patch[key] = c.body[key];
    }
    if (!String(patch["site.title"] || "").trim()) {
      return c.html(installPage({ step: 3, app, data: { ...draft(), ...patch }, error: "站点名称不能为空", token: setupToken, env: await envReport(app) }), 400);
    }
    saveDraft(patch);
    const fresh = await getAppNow();
    if (!fresh) return c.html(installPage({ step: 3, app, data: draft(), error: "请先在上一步完成数据库配置", token: setupToken, env: await envReport(app) }), 400);
    for (const [k, v] of Object.entries(patch)) await fresh.settings.set(k, v).catch(() => {});
    return c.redirect("/setup?step=4", 302);
  });

  /* 步骤 4：管理员 + 收尾 */
  app.router.post("/setup/admin", async (c) => {
    const username = String(c.body?.username || "").trim().toLowerCase();
    const email = String(c.body?.email || "").trim();
    const password = String(c.body?.password || "");
    const password2 = String(c.body?.password2 || "");
    const fail = async (msg, step = 4) =>
      c.html(installPage({ step, app, data: { ...draft(), username, email, display_name: c.body?.display_name }, error: msg, token: setupToken, env: await envReport(app) }), 400);

    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) return fail("登录名需为 3-32 位小写字母、数字、点、下划线或短横线");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("邮箱格式不正确");
    if (password.length < 10) return fail("密码至少 10 位");
    if (password !== password2) return fail("两次输入的密码不一致");
    if (password === "nekolog12345" || password.toLowerCase() === username) return fail("密码过于简单，请更换");

    const target = await getAppNow();
    if (!target) return fail("数据库尚未初始化，请返回上一步", 2);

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
        display_name: String(c.body?.display_name || username).slice(0, 40),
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
    if (!target.settings.get("security.session_secret")) {
      await target.settings.set("security.session_secret", uid(48));
    }
    if (!target.settings.get("site.author")) await target.settings.set("site.author", String(c.body?.display_name || username));
    if (!target.settings.get("site.url") && draft()["site.url"]) await target.settings.set("site.url", draft()["site.url"]);

    // 示例内容可选：空白站点用 seed_demo=0（或环境变量 NEKOLOG_SEED_DEMO=0）跳过，
    // 否则装完就会出现三篇演示文章、示例分类与说说。
    // 未勾选的 checkbox 不会出现在提交数据里，因此用 seed_form 标记区分
    // 「表单里被取消勾选」与「非浏览器调用（走 env 默认）」。
    const wantSeed = c.body?.seed_form !== undefined
      ? String(c.body.seed_demo ?? "") === "1"
      : process.env.NEKOLOG_SEED_DEMO !== "0";
    if (wantSeed) {
      await seedContent(target, { username, display_name: String(c.body?.display_name || username), email });
    }
    await target.markInstalled();
    writeConfigFile({ installed: true, [DRAFT_KEY]: undefined });
    seedGitignore();
    invalidate();

    const done = (await getAppNow()) || app;
    if (done.auth) done.auth.issue(c.res, { id, role: "owner", pwd_version: 0 }, { host: c.host });
    c.html(
      installPage({
        step: 5,
        app: done || app,
        data: { title: (done || app).settings.get("site.title"), dialect: readConfigFile().db?.dialect || "sqlite", admin_path: (done || app).settings.get("security.admin_path") },
        env: await envReport(done || app),
        token: setupToken,
        ok: "安装完成，已为你登录。",
      })
    );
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
