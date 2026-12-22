// NekoLog / views / admin.js
// 后台外壳（Material 3 管理版式：导航 rail + 分区）、登录页、概览、通用列表与表格组件。

import { esc, escAttr, fmtDate, fromNow } from "../core/util.js";
import { SECTIONS } from "../core/defaults.js";
import { asset, spriteHref, iconVars } from "./layout.js";
import { icon } from "./icons.js";

export const ADMIN_CSS = "/_nk/admin.css";

export function adminShell({ c, app, title, section, body, wide = false, tabs = null, extraHead = "" }) {
  const uiLib = app.settings.get("theme.ui_lib") === "mdui" && app.assets?.has?.("mdui.js") ? "mdui" : "nekolog";
  const s = app.settings;
  const base = s.get("security.admin_path") || "/admin";
  const user = c.state.user || {};
  const nav = SECTIONS.map(
    (x) => `<a class="nav-item${section === x.id ? " on" : ""}" href="${escAttr(base)}/${x.id === "dashboard" ? "" : x.id}">
      ${icon(x.icon)}<span>${esc(x.label)}</span></a>`
  ).join("");
  return `<!doctype html><html lang="zh-CN"${uiLib === "mdui" ? ` class="${((app.settings.get("theme.mode") || "auto") === "dark" ? "mdui-theme-dark" : (app.settings.get("theme.mode") || "auto") === "auto" ? "mdui-theme-auto" : "mdui-theme-light")}"` : ""}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(title)} · 管理后台</title>
<link rel="icon" href="${escAttr(s.get("brand.favicon") || "data:,")}">
<style>${iconVars(s)}</style>
${uiLib === "mdui" ? `<link rel="stylesheet" href="${asset(app, "mdui.css")}">` : ""}
<link rel="stylesheet" href="${asset(app, "admin.css")}">
${extraHead}</head>
<script>window.__NK_SPRITE__="${spriteHref(app, s)}";</script>
<body data-admin="${esc(section)}">
<a class="skip" href="#main">跳到主内容</a>
<div class="a-wrap">
  <aside class="a-rail">
    <a class="a-brand" href="${escAttr(base)}"><span class="dot"></span>NekoLog</a>
    <nav class="a-nav">${nav}</nav>
    <div class="a-rail-foot">
      <span title="数据库 ${esc(s.get("db.dialect"))}">${esc(s.get("db.dialect"))}</span>
      <span>v${esc(app.product.version)}</span>
    </div>
  </aside>
  <div class="a-main">
    <header class="a-top">
      <div class="a-top-l">
        <h1>${esc(title)}</h1>
        ${tabs ? `<div class="a-tabs">${tabs.map((t) => `<a class="${t.on ? "on" : ""}" href="${escAttr(t.href)}">${esc(t.label)}${t.count !== undefined ? `<i>${t.count}</i>` : ""}</a>`).join("")}</div>` : ""}
      </div>
      <div class="a-top-r">
        <a class="ghost" href="/" target="_blank" rel="noopener">${icon("open_in_new")}查看站点</a>
        <span class="who">${esc(user.display_name || user.username || "")}</span>
        <form method="post" action="${escAttr(base)}/logout"><button class="ghost" type="submit">${icon("logout")}退出</button></form>
      </div>
    </header>
    <main class="a-body${wide ? " wide" : ""}" id="main">
      ${c.flash?.msg ? `<div class="flash ok">${icon("task_alt")}${esc(c.flash.msg)}</div>` : ""}
      ${c.flash?.err ? `<div class="flash err">${icon("error")}${esc(c.flash.err)}</div>` : ""}
      ${body}
    </main>
  </div>
</div>
<script>window.NK_ADMIN=${JSON.stringify({ base, csrf: c.state.csrf || "", api: "/api/v1", section, sprite: spriteHref(app, s) })};</script>
${uiLib === "mdui" ? `<script src="${asset(app, "mdui.js")}" type="module"></script>` : ""}
<script src="${asset(app, "admin.js")}" defer></script>
</body></html>`;
}

export function loginPage({ app, error = "", next = "", csrf = "" }) {
  const uiLib = app.settings.get("theme.ui_lib") === "mdui" && app.assets?.has?.("mdui.js") ? "mdui" : "nekolog";
  const s = app.settings;
  return `<!doctype html><html lang="zh-CN"${uiLib === "mdui" ? ` class="${((app.settings.get("theme.mode") || "auto") === "dark" ? "mdui-theme-dark" : (app.settings.get("theme.mode") || "auto") === "auto" ? "mdui-theme-auto" : "mdui-theme-light")}"` : ""}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>登录 · NekoLog</title>
<style>${iconVars(s)}</style>
${uiLib === "mdui" ? `<link rel="stylesheet" href="${asset(app, "mdui.css")}">` : ""}
<link rel="stylesheet" href="${asset(app, "admin.css")}"></head>
<body class="login">
<main class="login-card">
  <div class="login-mark"><span class="dot"></span>NekoLog</div>
  <p class="login-sub">${esc(s.get("site.title"))} 管理后台</p>
  ${error ? `<div class="flash err">${icon("error")}${esc(error)}</div>` : ""}
  <form method="post" action="">
    <input type="hidden" name="next" value="${escAttr(next)}">
    <label><span>登录名</span><input name="username" autocomplete="username" autofocus required></label>
    <label><span>密码</span><input name="password" type="password" autocomplete="current-password" required></label>
    <button class="primary" type="submit">登录</button>
  </form>
  <p class="login-foot"><a href="/">← 返回站点</a></p>
</main>
</body></html>`;
}

export function dashboard({ app, stats, pending, drafts, recent, activity, env }) {
  const base = app.settings.get("security.admin_path") || "/admin";
  const cards = [
    { k: "posts", label: "已发布文章", icon: "article", to: `${base}/content?type=post`, v: stats.posts },
    { k: "drafts", label: "草稿", icon: "edit_note", to: `${base}/content?type=post&status=draft`, v: drafts },
    { k: "comments", label: "待审评论", icon: "mark_chat_unread", to: `${base}/comments`, v: pending },
    { k: "notes", label: "说说", icon: "chat_bubble", to: `${base}/notes`, v: stats.notes },
    { k: "links", label: "友链", icon: "handshake", to: `${base}/links`, v: stats.links },
    { k: "media", label: "媒体文件", icon: "perm_media", to: `${base}/media`, v: stats.media },
    { k: "words", label: "全站字数", icon: "text_snippet", to: `${base}/content`, v: (stats.words || 0).toLocaleString() },
    { k: "views", label: "累计浏览", icon: "visibility", to: `${base}/content`, v: (stats.views || 0).toLocaleString() },
  ];
  return `
  <div class="grid stats">${cards
    .map((x) => `<a class="stat" href="${escAttr(x.to)}">${icon(x.icon)}<b>${esc(String(x.v ?? 0))}</b><span>${esc(x.label)}</span></a>`)
    .join("")}</div>
  <div class="two-col">
    <section class="panel">
      <h2>${icon("history")}最近更新的内容</h2>
      ${recent.length ? `<table class="tbl"><tbody>${recent
          .map(
            (p) => `<tr><td><a href="${escAttr(`${base}/edit/${p.id}`)}">${esc(p.title)}</a><em class="kind ${esc(p.kind)}">${p.kind === "page" ? "页面" : "文章"}</em></td>
            <td class="st ${esc(p.status)}">${esc(p.status)}</td><td class="time">${fromNow(p.updated_at)}</td></tr>`
          )
          .join("")}</tbody></table>` : `<p class="empty">还没有内容，先导入 Hexo 文章或新建一篇。</p>`}
    </section>
    <section class="panel">
      <h2>${icon("info")}运行环境</h2>
      <ul class="kv"><li>Node<span>${esc(env.node)}</span></li>
        <li>数据库<span>${esc(env.dialect)}${env.redis ? " · Redis 已连接" : " · 内存缓存"}</span></li>
        <li>存储<span>${esc(env.storage)}${env.storage === "local" ? "（Serverless 下建议 S3）" : ""}</span></li>
        <li>人机验证<span>${esc(env.captcha)}</span></li>
        <li>反垃圾<span>${env.akismet ? "Akismet 已启用" : "本地规则"}</span></li>
        <li>平台<span>${esc(env.platform)}</span></li></ul>
      ${env.warn ? `<p class="warn">${icon("warning")}${esc(env.warn)}</p>` : ""}
      <div class="links-row">
        <a class="chip" href="${escAttr(`${base}/appearance`)}">${icon("palette")}外观</a>
        <a class="chip" href="${escAttr(`${base}/tools`)}">${icon("import_export")}Hexo 导入</a>
        <a class="chip" href="${escAttr(`${base}/docs`)}">${icon("menu_book")}设置文档</a>
        <a class="chip" href="${escAttr(`${base}/integrations`)}">${icon("extensions")}集成</a>
      </div>
    </section>
  </div>
  <section class="panel">
    <h2>${icon("fact_check")}操作日志</h2>
    ${activity.length ? `<table class="tbl"><thead><tr><th>时间</th><th>级别</th><th>操作</th><th>详情</th><th>IP</th></tr></thead><tbody>${activity
      .map(
        (a) => `<tr><td class="time">${fmtDate(a.created_at, "MM-DD HH:mm")}</td><td class="lv ${esc(a.level)}">${esc(a.level)}</td><td>${esc(a.action)}</td><td class="mono">${esc(String(a.detail || "").slice(0, 90))}</td><td class="mono">${esc(a.ip || "")}</td></tr>`
      )
      .join("")}</tbody></table>` : `<p class="empty">暂无记录</p>`}
  </section>`;
}

/* ---------------- 通用表格 ---------------- */
export function table({ app, rows, cols, actions = [], base, empty: emptyText = "没有数据" }) {
  if (!rows.length) return `<p class="empty">${esc(emptyText)}</p>`;
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr>${cols
    .map((x) => `<th>${esc(x.label)}</th>`)
    .join("")}${actions.length ? "<th>操作</th>" : ""}</tr></thead><tbody>${rows
    .map(
      (r) => `<tr>${cols
        .map((x) => `<td class="${x.cls || ""}">${x.render ? x.render(r, app) : esc(String(r[x.key] ?? ""))}</td>`)
        .join("")}${
        actions.length
          ? `<td class="acts">${actions
              .map(
                (a) =>
                  `<button class="mini ${esc(a.cls || "")}" data-action="${esc(a.id)}" data-id="${escAttr(r.id)}" data-href="${escAttr(typeof a.href === "function" ? a.href(r) : a.href || "")}"${a.confirm ? ` data-confirm="${escAttr(a.confirm)}"` : ""}>${icon(a.icon)}${esc(a.label)}</button>`
              )
              .join("")}</td>`
          : ""
      }</tr>`
    )
    .join("")}</tbody></table></div>`;
}
export const cell = {
  title: (v) => `<b>${esc(v)}</b>`,
  date: (v) => fmtDate(v, "YYYY-MM-DD HH:mm"),
  status: (v) => `<span class="st ${esc(v)}">${esc(v)}</span>`,
  mono: (v) => `<code>${esc(String(v ?? ""))}</code>`,
};

export const renderAdmin = { adminShell, loginPage, dashboard, table, cell };
export default renderAdmin;
