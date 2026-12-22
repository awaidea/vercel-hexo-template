// NekoLog / routes / admin.js
// 后台主入口：登录/登出、概览、分区设置读写、文档、工具（导入导出）、用户与 API 令牌。
// 除 login/logout 外的所有分区路由都受服务端权限校验（路径混淆不代表权限）。

import { FIELDS, fieldsBySection } from "../core/defaults.js";
import { esc, escAttr, iso, uid } from "../core/util.js";
import { ensureTerm, termCloud } from "../core/models.js";
import { adminShell, dashboard, table } from "../views/admin.js";
import { docsPage, docsReference, integrationsPanel, settingsForm } from "../views/admin-settings.js";
import { usersAdmin } from "../views/admin-content.js";
import { importHexo } from "../services/importer.js";
import { registerContent } from "./admin-content.js";
import { registerAdminNext } from "./admin-next.js";
import { icon } from "../views/icons.js";

const SECTIONS_WITH_FORM = ["site", "appearance", "layout", "comment", "security", "integrations", "advanced"];
const TITLES = {
  site: "站点设置",
  appearance: "外观",
  layout: "布局与页面",
  comment: "评论",
  security: "安全",
  integrations: "集成",
  advanced: "高级",
};

export function registerAdmin(app) {
  const base = () => app.settings.get("security.admin_path") || "/admin";
  // 只在配置的入口下注册；改名后旧入口彻底消失（权限始终由服务端校验，改名只是路径混淆）
  registerContent(app, base());
  registerAdminNext(app);

  /* ---------------- 登录 / 登出 ---------------- */
  app.router.get(`${base()}/login`, async (c) => {
    const { loginPage } = await import("../views/admin.js");
    if (c.state.user) return c.redirect(base());
    c.html(loginPage({ app, next: c.query.next || "", csrf: c.state.csrf || "" }));
  });
  app.router.post(`${base()}/login`, async (c) => {
    const { loginPage } = await import("../views/admin.js");
    try {
      const user = await app.auth.attempt(c.body?.username, c.body?.password, c.ip);
      app.auth.issue(c.res, user, { host: c.host });
      await app.auth.log("info", "auth.login", { user: user.username }, c);
      const next = String(c.body?.next || base());
      c.redirect(next.startsWith("/") ? next : base());
    } catch (err) {
      c.html(loginPage({ app, error: String(err.message || "登录失败"), next: c.query.next || "" }), err.status || 401);
    }
  });
  app.router.post(`${base()}/logout`, async (c) => {
    app.auth.destroy(c.res);
    c.redirect("/");
  });

  /* ---------------- 概览 ---------------- */
  app.router.get(base(), { auth: true, session: true }, async (c) => {
    const [stats, recent, activity] = await Promise.all([
      app.stats(),
      app.store.db.all("SELECT `id`,`title`,`kind`,`status`,`date`,`updated_at` FROM `nk_posts` ORDER BY `updated_at` DESC LIMIT 8"),
      app.store.db.all("SELECT * FROM `nk_activity` ORDER BY `created_at` DESC LIMIT 12"),
    ]);
    const pending = Number((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_comments` WHERE `status`='pending'"))?.n || 0);
    const drafts = Number((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_posts` WHERE `status`='draft'"))?.n || 0);
    c.html(
      adminShell({
        c,
        app,
        title: "概览",
        section: "dashboard",
        body: dashboard({ app, stats, pending, drafts, recent, activity, env: await envBits(app) }),
        wide: true,
      })
    );
  });

  /* ---------------- 分区设置 ---------------- */
  for (const id of SECTIONS_WITH_FORM) {
    app.router.get(`${base()}/${id}`, { auth: true, session: true }, async (c) => {
      const values = app.settings.forAdmin();
      const body = id === "integrations" ? integrationsPanel({ app, values, health: await health(app) }) : settingsForm({ app, section: id, values });
      c.html(
        adminShell({
          c,
          app,
          title: TITLES[id],
          section: navFor(id),
          body: id === "appearance" ? `${appearanceQuick(app)}${body}` : body,
          wide: true,
        })
      );
    });

    app.router.post(`${base()}/${id}/save`, { auth: true, session: true }, async (c) => {
      if (!app.auth.checkCsrf(c)) return c.html(errPage(app, c, 403, "CSRF 校验失败"), 403);
      const patch = {};
      const declared = new Set(
        String(c.body?._fields || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
      );
      // 安全默认：表单未声明字段一律不动，避免部分提交把其它设置清空
      const only = declared.size ? fieldsBySection(id).filter((f) => declared.has(f.key)) : fieldsBySection(id);
      for (const f of only) {
        const raw = c.body?.[f.key];
        if (f.type === "secret" && (raw === "" || raw === undefined)) continue; // 留空 = 不修改
        if (f.type === "switch") {
          patch[f.key] = raw === "1" || raw === true;
          continue;
        }
        if (f.type === "multiselect") {
          patch[f.key] = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
          continue;
        }
        if (f.type === "json") {
          try {
            patch[f.key] = JSON.parse(String(raw || "[]"));
          } catch {
            return c.html(errPage(app, c, 400, `${f.label} 不是合法 JSON`), 400);
          }
          continue;
        }
        if (f.type === "list") {
          patch[f.key] = String(raw || "").split(/\n|,/).map((x) => x.trim()).filter(Boolean);
          continue;
        }
        if (raw === undefined) continue; // 文本类字段留空即置空，但未出现则跳过
        patch[f.key] = String(raw);
      }
      await app.settings.setMany(patch);
      await app.auth.log("info", "settings.save", { section: id, keys: Object.keys(patch).length }, c);
      if (id === "security" && patch["security.session_secret"]) app.auth.secret = String(patch["security.session_secret"]);
      c.redirect(`${base()}/${id}?saved=1`);
    });
  }

  /* ---------------- 文档分区（仅后台） ---------------- */
  app.router.get(`${base()}/docs`, { auth: true }, (c) => c.redirect(`${base()}/docs/reference`));
  app.router.get(`${base()}/docs/reference`, { auth: true, session: true }, async (c) => {
    c.html(adminShell({ c, app, title: "文档 · 设置项参考", section: "docs", body: docsReference({ app, values: app.settings.forAdmin() }), wide: true }));
  });
  app.router.get(`${base()}/docs/:id`, { auth: true, session: true }, async (c) => {
    c.html(adminShell({ c, app, title: "文档", section: "docs", body: docsPage({ app, docId: c.params.id }), wide: true }));
  });

  /* ---------------- 分类与标签 ---------------- */
  app.router.get(`${base()}/terms`, { auth: true, session: true }, async (c) => {
    const [cats, tags] = await Promise.all([termCloud(app.store, "category"), termCloud(app.store, "tag")]);
    c.html(
      adminShell({
        c,
        app,
        title: "分类与标签",
        section: "content",
        body: `<div class="split"><section class="panel"><h2>${icon("folder")}分类</h2>${termTable(app, cats, "category")}</section>
          <section class="panel"><h2>${icon("sell")}标签</h2>${termTable(app, tags, "tag")}</section></div>
          <section class="panel"><h2>${icon("add")}新建</h2>
          <form method="post" action="${escAttr(base())}/terms/save" class="form-grid">
            <label>名称<input name="name" required></label>
            <label>类型<select name="kind"><option value="category">分类</option><option value="tag">标签</option></select></label>
            <label>颜色<input name="color" type="color" value="#6750a4"></label>
            <div><button class="primary">创建</button></div></form></section>`,
        wide: true,
      })
    );
  });
  app.router.post(`${base()}/terms/save`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.html(errPage(app, c, 403, "CSRF 校验失败"), 403);
    await ensureTerm(app.store, String(c.body.name || ""), c.body.kind === "tag" ? "tag" : "category");
    await app.cache.del("ctx:side");
    c.redirect(`${base()}/terms`);
  });

  /* ---------------- 用户与令牌 ---------------- */
  app.router.get(`${base()}/users`, { auth: true, session: true }, async (c) => {
    const [users, tokens] = await Promise.all([app.store.users.find({}, { limit: 100, sort: "created_at" }), app.store.tokens.find({}, { limit: 100, sort: "created_at" })]);
    c.html(adminShell({ c, app, title: "用户与令牌", section: "security", body: usersAdmin({ app, users: users.map((u) => ({ ...u, password: "" })), tokens }), wide: true }));
  });
  app.router.post(`${base()}/users/save`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.html(errPage(app, c, 403, "CSRF 校验失败"), 403);
    const { hashPassword } = await import("../core/util.js");
    const username = String(c.body.username || "").trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) return c.redirect(`${base()}/users?err=name`);
    if (await app.store.users.findOne({ username })) return c.redirect(`${base()}/users?err=dup`);
    await app.store.users.insert({
      id: uid(20),
      username,
      email: String(c.body.email || ""),
      password: await hashPassword(String(c.body.password || "")),
      display_name: String(c.body.display_name || username),
      avatar: "",
      bio: "",
      role: ["admin", "editor", "reader"].includes(c.body.role) ? c.body.role : "reader",
      provider: "local",
      status: "active",
      pwd_version: 0,
      created_at: iso(new Date()),
      last_login: "",
    });
    await app.auth.log("info", "user.create", { username, role: c.body.role }, c);
    c.redirect(`${base()}/users`);
  });
  app.router.post(`${base()}/users/delete`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.json({ ok: false }, 403);
    const u = await app.store.users.findOne({ id: String(c.body.id || "") });
    if (!u || u.role === "owner") return c.json({ ok: false, message: "不能删除拥有者" }, 400);
    await app.store.users.remove(u.id);
    c.json({ ok: true });
  });
  app.router.post(`${base()}/tokens/create`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.html(errPage(app, c, 403, "CSRF 校验失败"), 403);
    const t = await app.auth.createToken(String(c.body.name || "token"), String(c.body.scopes || "read").split(","));
    c.html(
      adminShell({
        c,
        app,
        title: "用户与令牌",
        section: "security",
        body: `<section class="panel"><h2>${icon("vpn_key")}令牌已生成</h2>
          <p class="lead">这是唯一一次完整显示，请立即复制保存。</p>
          <pre class="token">${esc(t.plain)}</pre>
          <a class="chip" href="${escAttr(base())}/users">返回</a></section>`,
        wide: true,
      })
    );
  });
  app.router.post(`${base()}/tokens/delete`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.json({ ok: false }, 403);
    await app.store.tokens.remove(String(c.body.id || ""));
    c.json({ ok: true });
  });

  /* ---------------- 工具 ---------------- */
  app.router.get(`${base()}/tools`, { auth: true, session: true }, async (c) => {
    const { toolsAdmin } = await import("../views/admin-content.js");
    let summary = null;
    try {
      if (c.query.report) summary = JSON.parse(decodeURIComponent(c.query.report));
    } catch {
      summary = null;
    }
    c.html(adminShell({ c, app, title: "工具", section: "advanced", body: toolsAdmin({ app, summary }), wide: true }));
  });
  app.router.post(`${base()}/tools/hexo`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.html(errPage(app, c, 403, "CSRF 校验失败"), 403);
    const report = await importHexo(app, {
      files: (c.files || []).map((f) => ({ name: f.filename, data: f.data })),
      dir: String(c.body?.dir || "").trim(),
      status: c.body?.status === "draft" ? "draft" : "publish",
      rewriteAssets: c.body?.keep_asset !== undefined,
      authorId: c.state.user?.id,
    });
    await app.cache.del("ctx:side");
    await app.cache.del("ctx:stats");
    await app.auth.log("info", "import.hexo", { created: report.created, failed: report.failed }, c);
    const payload = encodeURIComponent(JSON.stringify({ message: `导入完成：新建 ${report.created} 篇，跳过 ${report.skipped || 0} 篇`, failed: report.failed, log: report.log }));
    c.redirect(`${base()}/tools?report=${payload}`);
  });
  app.router.get(`${base()}/tools/export.json`, { auth: true, session: true }, async (c) => {
    const buf = Buffer.from(JSON.stringify(await exportJson(app), null, 2), "utf8");
    c.handled = true;
    c.res.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "content-length": buf.length,
      "content-disposition": `attachment; filename="nekolog-backup-${Date.now()}.json"`,
    });
    c.res.end(buf);
  });
  app.router.get(`${base()}/tools/export.md.zip`, { auth: true, session: true }, async (c) => {
    const { buildMarkdownZip } = await import("../services/exporter.js");
    const buf = await buildMarkdownZip(app);
    c.handled = true;
    c.res.writeHead(200, {
      "content-type": "application/zip",
      "content-length": buf.length,
      "content-disposition": `attachment; filename="nekolog-hexo-${Date.now()}.zip"`,
    });
    c.res.end(buf);
  });
  app.router.get(`${base()}/tools/export.static.zip`, { auth: true, session: true }, async (c) => {
    const { exportStaticZip } = await import("../services/static-export.js");
    const { zip, result } = await exportStaticZip(app);
    await app.auth.log("info", "export.static", { files: result.count, errors: result.errors.length }, c);
    c.handled = true;
    c.res.writeHead(200, {
      "content-type": "application/zip",
      "content-length": zip.length,
      "content-disposition": `attachment; filename="nekolog-static-${Date.now()}.zip"`,
    });
    c.res.end(zip);
  });

  app.router.post(`${base()}/tools/export.static`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.redirect(`${base()}/tools`);
    const { exportStatic } = await import("../services/static-export.js");
    const dir = String(c.body?.dir || "").trim() || "dist";
    const r = await exportStatic(app, { dir });
    await app.auth.log("info", "export.static.dir", { dir: r.outDir, files: r.count }, c);
    const report = encodeURIComponent(JSON.stringify({ message: `静态站点已导出到 ${r.outDir}：${r.count} 个文件（页面 ${r.html}，数据 ${r.data}）`, failed: r.errors.length, log: r.errors }));
    c.redirect(`${base()}/tools?report=${report}`);
  });

  app.router.post(`${base()}/tools/flush`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.redirect(base());
    await app.cache.del("ctx:side");
    await app.cache.del("ctx:stats");
    c.redirect(`${base()}/tools`);
  });
  app.router.post(`${base()}/tools/reindex`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.redirect(base());
    const { excerpt } = await import("../core/util.js");
    const posts = await app.store.db.all("SELECT `id`,`content`,`summary` FROM `nk_posts`");
    for (const p of posts) await app.store.posts.update(p.id, { summary: p.summary || excerpt(p.content || "", 160) });
    await app.cache.del("ctx:side");
    c.redirect(`${base()}/tools`);
  });

  /* ---------------- 编辑器预览 ---------------- */
  app.router.post(`${base()}/api/preview`, { auth: true, session: true }, async (c) => {
    if (!app.auth.checkCsrf(c)) return c.json({ error: "csrf" }, 403);
    const { renderMarkdown, safeHtml } = await import("../core/util.js");
    const out = renderMarkdown(String(c.body?.content || ""), { tocLevel: [1, 3] });
    c.json({ html: safeHtml(out.html), toc: out.toc });
  });
}

/* ---------------- 辅助 ---------------- */
const navFor = (id) => (["site", "layout"].includes(id) ? "site" : ["comment"].includes(id) ? "comment" : ["security"].includes(id) ? "security" : ["integrations"].includes(id) ? "integrations" : ["advanced"].includes(id) ? "advanced" : "appearance");

function appearanceQuick(app) {
  const palettes = [
    ["紫藤", "#6750A4"], ["苔绿", "#3F6D4E"], ["海青", "#1F6E8C"], ["琥珀", "#B4690E"],
    ["樱粉", "#C2426B"], ["夜蓝", "#3A5A98"], ["砖红", "#A8442C"], ["石墨", "#4A4A55"],
  ];
  return `<section class="panel quick"><h2>${icon("palette")}快速取色</h2>
    <div class="swatches">${palettes
      .map(([n, hex]) => `<button type="button" class="sw" data-seed="${hex}" title="${n}"><i style="background:${hex}"></i><span>${n}</span></button>`)
      .join("")}</div>
    <p class="hint">点一下即写入并即时预览整站配色；细粒度控制在下方「视觉与注入」分组里。</p></section>`;
}

async function envBits(app) {
  const platform = process.env.VERCEL ? "Vercel" : process.env.TENCENT_CLOUD_SCF || process.env.SKY_ENV || process.env.IS_E2 ? "EdgeOne Makers" : "Node";
  const cache = await app.cache.info();
  const storage = await app.storage.stats();
  let warn = "";
  if (app.settings.get("storage.driver") === "local" && platform === "Vercel") warn = "本地存储在 Vercel 不持久，请改用 S3 兼容对象存储";
  return {
    node: process.version,
    dialect: app.db.dialect,
    redis: cache.driver === "redis",
    storage: storage.driver || "local",
    captcha: app.captcha.provider,
    akismet: app.settings.bool("spam.akismet"),
    platform,
    warn,
  };
}

async function health(app) {
  let dbOk = false;
  let dbDetail = "未知";
  try {
    dbOk = !!(await app.db.get("SELECT 1 AS ok"));
    dbDetail = `${app.db.dialect} · schema v${app.db.version}`;
  } catch (e) {
    dbDetail = String(e.message || e).slice(0, 120);
  }
  const st = await app.storage.stats();
  const cache = await app.cache.info();
  const { describeObjectStorage } = await import("../services/cloud-env.js");
  const oss = describeObjectStorage(process.env, app.settings);
  const cap = app.captcha.config();
  return {
    db: { ok: dbOk, detail: dbDetail },
    storage: st.error
      ? { ok: false, detail: `${st.driver}：${st.error}` }
      : { ok: true, detail: st.driver === "s3" ? `s3 · ${st.bucket || oss.values.bucket || "?"}` : `local · ${st.writable ? "可写" : "只读"}` },
    oss: { found: oss.found, note: oss.note },
    cache: { ok: cache.driver === "redis", detail: cache.driver === "redis" ? "redis 已连接" : "进程内内存缓存" },
    captcha: {
      ok: cap.provider !== "off",
      detail:
        cap.provider === "local"
          ? "本机 SVG 出题（零外部依赖）"
          : cap.provider === "off"
          ? "未启用"
          : `${cap.provider}${app.settings.get("captcha.verify_endpoint") ? " · 经代理校验" : app.settings.get("captcha.secret_key") ? "" : " · 缺 secret"}`,
    },
    spam: {
      ok: app.settings.bool("spam.akismet"),
      detail: `黑名单 ${((app.settings.get("spam.words") || []) + "").length ? (app.settings.get("spam.words") || []).length : 0} 词 · Akismet ${app.settings.bool("spam.akismet") ? "开" : "关"}`,
    },
  };
}

async function exportJson(app) {
  const tables = ["nk_settings", "nk_users", "nk_posts", "nk_terms", "nk_post_terms", "nk_notes", "nk_links", "nk_link_requests", "nk_comments", "nk_media", "nk_tokens"];
  const out = { product: app.product, exported_at: iso(new Date()), data: {} };
  for (const t of tables) out.data[t] = await app.store.db.all(`SELECT * FROM \`${t}\``).catch(() => []);
  out.data.nk_users = (out.data.nk_users || []).map((u) => ({ ...u, password: "" }));
  return out;
}

function termTable(app, rows, kind) {
  return table({
    app,
    rows,
    cols: [
      { label: "名称", key: "name", render: (r) => `<b>${esc(r.name)}</b> <small class="mono">/${esc(r.slug)}/</small>` },
      { label: "文章数", key: "count", cls: "num" },
      { label: "操作", key: "ops", render: (r) => `<button class="mini danger" data-action="term-del" data-id="${escAttr(r.id)}">${icon("delete")}</button>` },
    ],
    empty: kind === "tag" ? "还没有标签" : "还没有分类",
  });
}
function errPage(app, c, status, msg) {
  return app.renderError(status, msg, c);
}
export { FIELDS };
