// NekoLog / views / layout.js
// HTML 骨架：背景层（随机底图 + 遮罩）、导航、主内容、侧栏、页脚、脚本注入顺序。
// 站点图标类资源一律由用户配置，未设置时只输出文字，不生成任何占位图形。

import { esc, escAttr, safeHtml } from "../core/util.js";
import { icon, iconTag } from "./icons.js";

/** 静态资源 URL（带内容指纹，可安全长缓存） */
export function asset(app, name) {
  return app.assets ? app.assets.syncUrl(name) : `/_nk/${name}`;
}

/** 字体样式表不阻塞渲染：先 preload，到货后再升级为 stylesheet；
 *  脚本被禁用时用 noscript 兜底，保证字体仍然能生效。 */
function fontLinks(url) {
  const u = escAttr(url);
  return (
    `<link rel="preconnect" href="${escAttr(origin(url))}" crossorigin>` +
    `<link rel="preload" as="style" href="${u}" onload="this.onload=null;this.rel='stylesheet'">` +
    `<noscript><link rel="stylesheet" href="${u}"></noscript>`
  );
}

export function shell({ c, app, title, desc, canonical, body, extraHead = "", bodyClass = "", jsonLd = null, mount = "site" }) {
  if (c.state && !c.state.post) c.state.post = c.state?.post || null;
  const s = app.settings;
  const info = app.info();
  const host = info.url || `${c.protocol}://${c.host}`;
  const mode = s.get("theme.mode") || "auto";
  const sprite = spriteHref(app, s);
  const fontCdn = String(s.get("theme.font_cdn") || "").trim();
  const uiLib = s.get("theme.ui_lib") === "mdui" && app.assets?.has?.("mdui.js") ? "mdui" : "nekolog";
  const mduiClass = uiLib !== "mdui" ? "" : mode === "dark" ? " mdui-theme-dark" : mode === "auto" ? " mdui-theme-auto" : "";
  const social = json(s.get("site.social"), []);
  const flags = json(s.get("adv.feature_flags"), []);
  const runtime = {
    ...app.theme.runtime(),
    sprite,
    admin: s.get("security.admin_path") || "/admin",
    csrf: c.state?.csrf || "",
    api: String(s.get("site.api_base") || "").replace(/\/+$/, "") + "/api/v1",
    captcha: app.captcha.config(),
    comment: {
      enabled: s.bool("comment.enabled") && s.get("comment.provider") === "native",
      provider: s.get("comment.provider"),
      guest: s.bool("comment.guest") && !s.bool("comment.require_login"),
      requireLogin: s.bool("comment.require_login"),
      markdown: s.bool("comment.markdown"),
      fieldSite: s.bool("comment.field_site"),
      fieldEmail: s.bool("comment.field_email"),
      pinLabel: s.get("comment.pin_label"),
      maxLength: s.num("comment.max_length"),
      depth: s.num("comment.max_depth"),
    },
    user: c.state?.user ? { name: c.state.user.display_name || c.state.user.username, avatar: c.state.user.avatar || "" } : null,
    reward: { wechat: s.get("layout.reward_qr_wechat"), alipay: s.get("layout.reward_qr_alipay") },
    postInfo: c.state?.post ? { id: c.state.post.id, title: c.state.post.title, url: app.postUrl(c.state.post) } : null,
    flags,
  };

  const favicon = s.get("brand.favicon");
  const logo = s.get("brand.logo");
  const logoDark = s.get("brand.logo_dark") || logo;

  return `<!doctype html>
<html lang="${esc(info.language || "zh-CN")}" data-theme="${esc(mode === "auto" ? "" : mode)}"${mduiClass ? ` class="${mduiClass.trim()}"` : ""} data-nekolog="${esc(app.product.version)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="${esc(s.get("theme.seed"))}" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="${esc(s.get("theme.seed_dark") || s.get("theme.seed"))}" media="(prefers-color-scheme: dark)">
<title>${esc(title || info.title)}</title>
<meta name="description" content="${escAttr(desc || info.description || "")}">
${(json(s.get("site.keywords"), [])).length ? `<meta name="keywords" content="${escAttr(json(s.get("site.keywords"), []).join(", "))}">` : ""}
${canonical ? `<link rel="canonical" href="${escAttr(canonical)}">` : ""}
<link rel="alternative" type="application/rss+xml" title="${escAttr(info.title)}" href="${escAttr(host)}/feeds/rss.xml">
${favicon ? `<link rel="icon" href="${escAttr(favicon)}">` : `<link rel="icon" href="data:,">`}
${metaOg(c, app, { title, desc, canonical: canonical || host + c.path, image: s.get("brand.og_image") })}
${flags.includes("pwa") ? `<link rel="manifest" href="/manifest.webmanifest">` : ""}
${fontCdn ? fontLinks(fontCdn) : ""}
<link rel="preload" href="${escAttr(sprite)}" as="image" type="image/svg+xml">
<style id="nk-theme">${app.theme.css()}</style>
${uiLib === "mdui" ? `<link rel="stylesheet" href="${asset(app, "mdui.css")}">` : ""}
<link rel="stylesheet" href="${asset(app, "site.css")}">
${extraHead}
${String(s.get("theme.head_extra") || "").trim()}
${s.get("theme.custom_css") ? `<style id="nk-custom-css">${safeHtml(String(s.get("theme.custom_css")))}</style>` : ""}
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>` : ""}
<style>${iconVars(s)}</style>
</head>
<body class="${esc(bodyClass)}" data-mount="${esc(mount)}" data-bg-random="${s.bool("theme.bg_random") ? "1" : "0"}">
<a class="skip-link" href="#main">跳到主要内容</a>
<div class="nk-bg" aria-hidden="true"></div>
<div class="nk-bg-veil" aria-hidden="true"></div>
${sprite.length ? "" : ""}<div class="nk-shell">
${header(c, app, { logo, logoDark, favicon, social, info })}
<div class="nk-frame" id="app">
${body}
</div>
${footer(c, app)}
</div>
${s.get("layout.backtop") ? `<button class="nk-backtop" type="button" data-act="backtop" aria-label="返回顶部">${icon("keyboard_arrow_up")}</button>` : ""}
<script>window.NEKOLOG = ${JSON.stringify(runtime).replace(/</g, "\\u003c")};</script>
${uiLib === "mdui" ? `<script src="${asset(app, "mdui.js")}" type="module"></script>` : ""}
<script src="${asset(app, "site.js")}" defer></script>
${s.get("comment.enabled") ? `<script src="${asset(app, "comments.js")}" defer></script>` : ""}
${externalComments(s)}
${s.get("theme.custom_js") ? `<script data-source="custom">${safeJsForInline(String(s.get("theme.custom_js")))}</script>` : ""}
${progressive(flags, s)}
${s.get("ext.analytics") ? `<div data-inject="analytics">${safeHtml(String(s.get("ext.analytics")))}</div>` : ""}
</body>
</html>`;
}

/** 外部评论系统（Waline / Artalk / Twikoo / Giscus 等）注入点 */
function externalComments(s) {
  if (!s.bool("comment.enabled") || s.get("comment.provider") !== "external") return "";
  const css = String(s.get("comment.external_css") || "").trim();
  const js = String(s.get("comment.external_script") || "").trim();
  const init = String(s.get("comment.external_init") || "").trim();
  return [
    css ? `<link rel="stylesheet" href="${escAttr(css)}">` : "",
    js ? `<script src="${escAttr(js)}" defer></script>` : "",
    init ? `<script defer>window.addEventListener("load",()=>{try{${safeJsForInline(init)}}catch(err){console.warn("[nekolog] 外部评论初始化失败",err)}});</script>` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** 图标精灵地址（带内容指纹，可长缓存） */
export function spriteHref(app, s) {
  const custom = String(s.get("icon.sprite") || "").trim();
  if (custom && custom !== "/_nk/icons.svg") return custom;
  return app.assets ? app.assets.syncUrl("icons.svg") : "/_nk/icons.svg";
}

/** 图标外观变量：尺寸跟随字号，线宽/线帽/基线可调 */
export function iconVars(s) {
  const num = (k, d, min, max) => {
    const n = Number(s.get(k));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
  };
  const strength = num("icon.strength", 1.8, 1, 2.6);
  const scale = num("icon.scale", 100, 70, 160) / 100;
  const offset = num("icon.offset", -12, -30, 10) / 100;
  const caps = ["round", "square", "butt"].includes(s.get("icon.caps")) ? s.get("icon.caps") : "round";
  const fill = s.get("icon.fill") === "soft" ? ".14" : "0";
  return [
    ":root{",
    `--nk-icon-size:${scale.toFixed(3)}em;`,
    `--nk-icon-offset:${(offset * 100).toFixed(1)}%;`,
    `--nk-icon-stroke:${strength.toFixed(2)};`,
    `--nk-icon-cap:${caps};`,
    `--nk-icon-fill:${fill};`,
    "}",
    ".nk-ic .mk{fill:currentColor;fill-opacity:var(--nk-icon-fill);stroke:none}",
  ].join("");
}

/** sprite 里存在实心副本的图标名（用于 soft 填充） */

/** 渐进增强脚本：仅按开关注入，不加载即零成本 */
function progressive(flags, s) {
  const cdn = String(s.get("adv.cdn") || "https://cdn.jsdelivr.net/npm").replace(/\/+$/, "");
  const out = [];
  if (flags.includes("latex")) {
    out.push(`<link rel="stylesheet" href="${escAttr(cdn)}/katex@0.16.11/dist/katex.min.css">`);
    out.push(`<script defer src="${escAttr(cdn)}/katex@0.16.11/dist/katex.min.js"></script>`);
    out.push(`<script defer src="${escAttr(cdn)}/katex@0.16.11/dist/contrib/auto-render.min.js" onload="renderMathInElement(document.body,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}]});"></script>`);
  }
  if (flags.includes("mermaid")) {
    out.push(`<script defer src="${escAttr(cdn)}/mermaid@11/dist/mermaid.min.js" onload="mermaid.initialize({startOnLoad:true,theme:'neutral'});"></script>`);
  }
  if (flags.includes("view-transition")) {
    out.push(`<meta name="nekolog-view-transition" content="1">`);
  }
  return out.join("\n");
}

function origin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}
function json(v, fallback) {
  if (Array.isArray(v) || (v && typeof v === "object")) return v;
  if (typeof v === "string" && v.trim()) {
    try {
      return JSON.parse(v);
    } catch {
      return fallback;
    }
  }
  return fallback;
}
/** 自定义 JS 属于站长可信输入，仅做 </script> 终止防护 */
function safeJsForInline(code) {
  return String(code || "").replace(/<\/script/gi, "<\\/script");
}

function metaOg(c, app, { title, desc, canonical, image }) {
  const s = app.settings;
  return [
    `<meta property="og:site_name" content="${escAttr(s.get("site.title"))}">`,
    `<meta property="og:title" content="${escAttr(title)}">`,
    `<meta property="og:description" content="${escAttr(desc || s.get("site.description"))}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:url" content="${escAttr(canonical)}">`,
    image ? `<meta property="og:image" content="${escAttr(image)}">` : "",
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function header(c, app, { logo, logoDark, social, info }) {
  const s = app.settings;
  const navItems = json(s.get("layout.nav"), []);
  const list = navItems.length ? navItems : defaultNav(app);
  const style = s.get("layout.nav_style");
  const user = c.state?.user;
  return `<header class="nk-header nk-nav-${esc(style)}">
  <div class="nk-appbar" data-nav="${esc(style)}">
    <a class="nk-brand" href="/" aria-label="${escAttr(info.title)}">
      ${logo ? `<img class="nk-logo" src="${escAttr(logo)}" alt="" data-dark="${escAttr(logoDark)}">` : ""}
      <span class="nk-brand-text">${esc(info.title)}</span>
    </a>
    <nav class="nk-nav" aria-label="主导航">
      ${list
        .map(
          (n) =>
            `<a class="nk-nav-item${isCurrent(c, n.url) ? " is-active" : ""}" href="${escAttr(n.url)}"${n.target === "_blank" ? ' target="_blank" rel="noopener"' : ""}>${icon(n.icon || "folder_open")}<span>${esc(n.label)}</span></a>`
        )
        .join("")}
    </nav>
    <div class="nk-actions">
      ${s.bool("site.search_enabled") ? `<button class="nk-icon-btn" type="button" data-act="search" aria-label="搜索">${icon("search")}</button>` : ""}
      ${s.get("layout.dark_toggle") !== false ? `<button class="nk-icon-btn" type="button" data-act="theme" aria-label="切换深浅色" data-icon-theme>${icon("dark_mode")}</button>` : ""}
      ${user ? `<a class="nk-icon-btn" href="${esc(s.get("security.admin_path") || "/admin")}" aria-label="管理后台">${icon("tune")}</a>` : `<a class="nk-icon-btn" href="${esc(s.get("security.admin_path") || "/admin")}/login" aria-label="登录">${icon("person")}</a>`}
      ${social.length ? `<button class="nk-icon-btn" type="button" data-act="share-more" aria-label="更多">${icon("more_horiz")}</button>` : ""}
      <button class="nk-icon-btn nk-menu-btn" type="button" data-act="drawer" aria-label="菜单">${icon("menu")}</button>
    </div>
  </div>
  <div class="nk-drawer" hidden>
    <div class="nk-drawer-panel" role="dialog" aria-label="导航菜单">
      ${logo ? `<img class="nk-logo lg" src="${escAttr(logo)}" alt="">` : ""}
      <p class="nk-drawer-title">${esc(info.title)}</p>
      <nav>${list
        .map((n) => `<a class="nk-drawer-item${isCurrent(c, n.url) ? " is-active" : ""}" href="${escAttr(n.url)}">${icon(n.icon || "folder_open")}<span>${esc(n.label)}</span></a>`)
        .join("")}</nav>
      ${social.length ? `<div class="nk-drawer-social">${social
        .map((x) => `<a href="${escAttr(x.url)}" target="_blank" rel="noopener">${icon(x.icon || "link")}<span>${esc(x.name)}</span></a>`)
        .join("")}</div>` : ""}
    </div>
    <div class="nk-scrim" data-act="drawer-close"></div>
  </div>
</header>`;
}

function defaultNav(app) {
  const p = app.info().paths;
  return [
    { label: "首页", url: "/", icon: "home" },
    { label: "文章", url: p.post || "/post/", icon: "article" },
    { label: "归档", url: p.archive, icon: "calendar_month" },
    { label: "分类", url: p.categories, icon: "folder" },
    { label: "标签", url: p.tags, icon: "sell" },
    { label: "说说", url: p.notes, icon: "chat_bubble" },
    { label: "友链", url: p.links, icon: "handshake" },
  ];
}
function isCurrent(c, url) {
  const u = String(url || "/");
  if (u === "/") return c.path === "/";
  return c.path === u.replace(/\/+$/, "") || c.path.startsWith(u.endsWith("/") ? u : u + "/");
}

export function footer(c, app) {
  const s = app.settings;
  const info = app.info();
  const year = new Date().getUTCFullYear();
  const start = Number(s.get("site.start_year")) || year;
  const range = start < year ? `${start} – ${year}` : String(year);
  const custom = s.get("site.footer");
  const rendered = custom ? safeHtml(app.helpers.renderMarkdown(String(custom)).html) : "";
  const icp = s.get("site.icp");
  const police = s.get("site.police");
  return `<footer class="nk-footer">
  ${rendered ? `<div class="nk-footer-custom">${rendered}</div>` : ""}
  <div class="nk-footer-meta">
    <span>© ${range} ${esc(info.author)}</span>
    ${icp ? `<a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener nofollow">${esc(icp)}</a>` : ""}
    ${police ? `<span>${esc(police)}</span>` : ""}
    <span class="nk-powered">Powered by <a href="https://github.com/awaidea/vercel-hexo-template" target="_blank" rel="noopener">NekoLog</a></span>
  </div>
</footer>`;
}
