// NekoLog / views / components.js
// 可复用组件：横幅、卡片、分页、侧栏、说说、友链、评论区、Toast、空状态。

import { absUrl, esc, escAttr, fmtDate, fromNow, safeHtml, trunc } from "../core/util.js";
import { iconTag } from "./icons.js";

/** 内置图标（无字体依赖）；历史同名函数签名保持不变 */
export const icon = (name, cls = "", attrs = "") => iconTag(name, cls, attrs);

export function avatarTag(app, data, size = 40, cls = "") {
  const a = app.helpers.avatarFor(data);
  const style = `--av-h:${size}px;width:${size}px;height:${size}px;--av-hue:${a.color}`;
  if (a.url) {
    return `<span class="nk-avatar ${cls}" style="${style}" data-avatar="${escAttr(a.kind)}"><img src="${escAttr(a.url)}" width="${size}" height="${size}" alt="" loading="lazy" decoding="async"><span class="fb">${esc(a.initials)}</span></span>`;
  }
  return `<span class="nk-avatar is-initial ${cls}" style="${style}" data-avatar="initials"><span>${esc(a.initials)}</span></span>`;
}

/* ---------------- 页面横幅 ---------------- */
export function banner(app, { title, subtitle, meta = [], stats = null, cover = "" }) {
  const s = app.settings;
  const mode = s.get("layout.banner");
  if (mode === "off") return "";
  return `<section class="nk-banner${cover ? " has-cover" : ""}"${cover ? ` style="--banner:url('${escAttr(cover)}')"` : ""}>
    <div class="nk-banner-in">
      <h1 class="nk-banner-title">${esc(title)}</h1>
      ${subtitle ? `<p class="nk-banner-sub">${esc(subtitle)}</p>` : ""}
      ${meta.length ? `<div class="nk-banner-meta">${meta.map((m) => `<span>${m}</span>`).join("")}</div>` : ""}
      ${stats ? statGroup(app, stats) : ""}
    </div>
  </section>`;
}

export function statGroup(app, stats) {
  const labels = { posts: "文章", categories: "分类", tags: "标签", notes: "说说", words: "字数", created: "建站", updated: "更新", visits: "浏览" };
  const items = Object.entries(stats).filter(([k]) => labels[k]);
  if (!items.length) return "";
  return `<div class="nk-stats">${items
    .map(([k, v]) => `<div class="nk-stat"><b>${esc(v)}</b><span>${labels[k]}</span></div>`)
    .join("")}</div>`;
}

/* ---------------- 公告 ---------------- */
export function notice(app) {
  const raw = app.settings.get("site.notice");
  if (!raw) return "";
  const html = safeHtml(app.helpers.renderMarkdown(String(raw)).html);
  return `<div class="nk-notice is-${esc(app.settings.get("site.notice_level"))}" data-notice>
    ${icon("campaign", "nk-notice-icon")}
    <div class="nk-notice-body">${html}</div>
    <button class="nk-icon-btn sm" type="button" data-act="notice-close" aria-label="关闭公告">${icon("close")}</button>
  </div>`;
}

/* ---------------- 文章卡片 ---------------- */
export function postCard(app, post, { style, index = 0, showTerm = true } = {}) {
  const s = app.settings;
  const kind = style || s.get("layout.card_style");
  const url = app.postPath(post);
  const ratio = s.get("layout.card_cover") || "16:9";
  const cover = post.cover || "";
  const terms = [
    ...(post.categories || []).slice(0, 1).map((t) => ({ ...t, kind: "category" })),
    ...(post.tags || []).slice(0, 2).map((t) => ({ ...t, kind: "tag" })),
  ];
  const coverHtml = cover
    ? `<a class="nk-card-cover r-${ratio.replace(":", "-")}" href="${escAttr(url)}" tabindex="-1" aria-hidden="true">
        <img src="${escAttr(cover)}" alt="" loading="${index < 3 ? "eager" : "lazy"}" decoding="async">
      </a>`
    : `<div class="nk-card-cover is-plain r-${ratio.replace(":", "-")}" aria-hidden="true">${icon(articleIcon(post), "watermark")}</div>`;

  const head = `<div class="nk-card-head">
      <h2 class="nk-card-title"><a href="${escAttr(url)}">${esc(post.title)}</a></h2>
      ${post.sticky ? `<span class="nk-badge">${icon("push_pin")}置顶</span>` : ""}
    </div>`;
  const meta = `<div class="nk-card-meta">
      <time datetime="${escAttr(post.date)}">${fmtDate(post.date, dateFmt(post))}</time>
      ${Number(post.views) > 0 ? `<span>${icon("visibility")}<i>${esc(post.views)}</i></span>` : ""}
      ${Number(post.comment_count) > 0 ? `<span>${icon("mode_comment")}<i>${esc(post.comment_count)}</i></span>` : ""}
    </div>`;
  const chips = showTerm && terms.length ? `<div class="nk-chips">${terms
    .map((t) => `<a class="nk-chip" href="${escAttr(app.termPath({ ...t, kind: t.kind }))}">${icon(t.kind === "category" ? "folder" : "sell")}${esc(t.name)}</a>`)
    .join("")}</div>` : "";
  const summary = `<p class="nk-card-excerpt">${esc(trunc(post.excerpt || "", 150))}</p>`;

  if (kind === "overlay") {
    return `<article class="nk-card is-overlay" style="--i:${index}">
      ${coverHtml}
      <div class="nk-card-body">
        ${head}
        ${summary}
        ${chips}${meta}
      </div>
    </article>`;
  }
  if (kind === "plain") {
    return `<article class="nk-card is-plain-card" style="--i:${index}">
      ${head}${summary}${chips}${meta}
    </article>`;
  }
  return `<article class="nk-card is-split" style="--i:${index}">
    ${coverHtml}
    <div class="nk-card-body">${head}${summary}${chips}${meta}</div>
  </article>`;
}
const articleIcon = (post) => (post.cover ? "image" : (post.meta?.type === "quote" ? "format_quote" : "article"));
const dateFmt = (post) => (new Date(post.date).getUTCFullYear() < 2100 ? "YYYY-MM-DD" : "YYYY-MM-DD");

export function postList(app, posts, { style } = {}) {
  if (!posts.length) return empty(app);
  return `<div class="nk-cards layout-${esc(style || app.settings.get("layout.home"))}">${posts
    .map((p, i) => postCard(app, p, { style, index: i }))
    .join("")}</div>`;
}

export function empty(app, text = "这里还什么都没有") {
  return `<div class="nk-empty">${icon("cat_off")}<p>${esc(text)}</p></div>`;
}

/* ---------------- 分页 ---------------- */
export function pager(app, { page, pages, link }) {
  if (pages <= 1) return "";
  const win = [];
  for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) win.push(i);
  const btn = (n, label, disabled = false, cls = "") =>
    `<a class="nk-page${n === page ? " is-active" : ""}${disabled ? " is-disabled" : ""} ${cls}" ${disabled ? "aria-disabled=true tabindex=-1" : `href="${escAttr(label === n ? link(n) : link(n))}"`}>${
      Number.isNaN(Number(label)) ? icon(String(label)) : label
    }</a>`;
  return `<nav class="nk-pager" aria-label="分页">
    ${btn(page - 1, "chevron_left", page <= 1)}
    ${win[0] > 1 ? btn(1, 1) : ""}
    ${win[0] > 2 ? `<span class="nk-page-dots">…</span>` : ""}
    ${win.map((n) => btn(n, n)).join("")}
    ${win.at(-1) < pages - 1 ? `<span class="nk-page-dots">…</span>` : ""}
    ${win.at(-1) < pages ? btn(pages, pages) : ""}
    ${btn(page + 1, "chevron_right", page >= pages)}
  </nav>`;
}

/* ---------------- 说说 ---------------- */
export function noteCard(app, note, { admin = false } = {}) {
  const imgs = Array.isArray(note.images) ? note.images.filter(Boolean) : [];
  const canComment = app.settings.bool("comment.enabled") && app.settings.get("comment.provider") === "native" && app.settings.get("layout.note_comments") !== false && Number(note.allow_comment) !== 0;
  return `<article class="nk-note${note.top ? " is-top" : ""}${note.privacy ? " is-private" : ""}" data-id="${escAttr(note.id)}">
    <div class="nk-note-side">
      ${avatarTag(app, { author: app.settings.get("site.author"), email: app.settings.get("site.url") }, 42)}
      <time datetime="${escAttr(note.created_at)}">${fmtDate(note.created_at, "MM-DD")}</time>
    </div>
    <div class="nk-note-main">
      <div class="nk-note-text md-body">${safeHtml(app.helpers.renderMarkdown(note.content || "").html)}</div>
      ${imgs.length ? `<div class="nk-note-media" data-gallery>${imgs
        .map((src) => `<button class="nk-note-thumb" type="button" data-full="${escAttr(src)}"><img src="${escAttr(src)}" alt="" loading="lazy"></button>`)
        .join("")}</div>` : ""}
      <div class="nk-note-foot">
        ${note.mood ? `<span class="nk-note-tag">${icon("mood")}${esc(note.mood)}</span>` : ""}
        ${note.weather ? `<span class="nk-note-tag">${icon("weather")} ${esc(note.weather)}</span>` : ""}
        ${note.location ? `<span class="nk-note-tag">${icon("location_on")}${esc(note.location)}</span>` : ""}
        ${note.privacy ? `<span class="nk-note-tag">${icon("lock")}${note.privacy === 1 ? "私密" : "仅登录"}</span>` : ""}
        <span class="nk-note-actions">
          <button type="button" class="nk-note-like" data-act="like-note" data-id="${escAttr(note.id)}">${icon("favorite_border")}<i>${Number(note.likes) || 0}</i></button>
          ${canComment ? `<button type="button" data-act="note-reply" data-id="${escAttr(note.id)}">${icon("reply")}<i>${Number(note.comment_count) || 0}</i></button>` : ""}
          ${admin ? `<button type="button" data-act="note-admin" data-id="${escAttr(note.id)}">${icon("edit")}编辑</button>` : ""}
        </span>
      </div>
      ${canComment ? `<div class="nk-note-comments" data-note-comments="${escAttr(note.id)}" hidden></div>
        <template data-note-form="${escAttr(note.id)}">${commentForm(app, { id: note.id, kind: "note", allow_comment: 1 })}</template>` : ""}
    </div>
  </article>`;
}

/* ---------------- 友链 ---------------- */
export function linkCard(app, link) {
  const s = app.settings;
  const initial = String(link.name || "?").slice(0, 1);
  const av = link.avatar
    ? `<span class="nk-friend-av"><img src="${escAttr(link.avatar)}" alt="" loading="lazy"></span>`
    : `<span class="nk-friend-av is-initial" style="--av-hue:${hueFrom(link.name)}"><span>${esc(initial)}</span></span>`;
  return `<a class="nk-friend" href="${escAttr(link.url)}" target="_blank" rel="noopener ${link.status !== "active" ? "nofollow" : ""}" title="${escAttr(link.description || link.name)}">
    ${av}
    <span class="nk-friend-txt"><b>${esc(link.name)}</b><i>${esc(trunc(link.description || "", 34))}</i></span>
  </a>`;
}
function hueFrom(str) {
  let h = 0;
  for (const ch of String(str || "")) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

/* ---------------- 侧栏 ---------------- */
export function sidebar(app, ctx = {}) {
  const widgets = list(app.settings.get("layout.sidebar"));
  ctx.terms = ctx.terms || {};
  if (!widgets.length) return "";
  return `<aside class="nk-sidebar">${widgets
    .map((w) => {
      switch (w) {
        case "profile":
          return profileWidget(app);
        case "card-info":
          return infoWidget(app, ctx.stats || {});
        case "categories":
          return termsWidget(app, "category", ctx);
        case "tags":
          return termsWidget(app, "tag", ctx);
        case "toc":
          return ctx.toc && ctx.toc.length
            ? widget("article", "目录", `<nav class="nk-toc" data-toc>${ctx.toc
                .map((t) => `<a class="lv-${t.level}" href="#${escAttr(t.id)}">${esc(t.text)}</a>`)
                .join("")}</nav>`)
            : "";
        case "notice":
          return widget("campaign", "公告", safeHtml(app.helpers.renderMarkdown(String(app.settings.get("site.notice") || "暂无公告")).html));
        case "friends":
          return widget("handshake", "值得关注", `<div class="nk-mini-links">${(ctx.friends || [])
            .slice(0, 6)
            .map((f) => `<a href="${escAttr(f.url)}" target="_blank" rel="noopener nofollow">${esc(f.name)}</a>`)
            .join("")}</div>`);
        case "stream":
          return widget("bolt", "最新说说", `<div class="nk-mini-stream">${(ctx.notes || [])
            .slice(0, 4)
            .map((n) => `<p>${trunc(String(n.content).replace(/\s+/g, " "), 42)}</p>`)
            .join("")}</div>`);
        case "comments":
          return widget("chat_bubble", "最近评论", `<div class="nk-mini-comments">${(ctx.comments || [])
            .slice(0, 5)
            .map((x) => `<a href="${escAttr(x.link)}">${avatarTag(app, x, 26)}<span><b>${esc(x.author || "匿名")}</b><i>${trunc(x.content, 30)}</i></span></a>`)
            .join("") || "<p>还没有人评论</p>"}</div>`);
        default:
          return "";
      }
    })
    .filter(Boolean)
    .join("")}</aside>`;
}

const list = (v) => (Array.isArray(v) ? v : String(v || "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean));

function widget(h, title, body) {
  if (!body) return "";
  return `<section class="nk-widget"><h3 class="nk-widget-title">${icon(h)}<span>${esc(title)}</span></h3><div class="nk-widget-body">${body}</div></section>`;
}
function profileWidget(app) {
  const s = app.settings;
  const av = s.get("brand.avatar");
  const social = jsonOf(s.get("site.social"), []);
  return `<section class="nk-widget nk-profile">
    ${av ? `<img class="nk-profile-av" src="${escAttr(av)}" alt="">` : `<div class="nk-profile-av is-none">${icon("person")}</div>`}
    <p class="nk-profile-name">${esc(s.get("site.author") || s.get("site.title"))}</p>
    <p class="nk-profile-bio">${esc(s.get("site.subtitle"))}</p>
    ${social.length ? `<div class="nk-profile-social">${social
      .map((x) => `<a href="${escAttr(x.url)}" target="_blank" rel="noopener" title="${escAttr(x.name)}">${icon(x.icon || "link")}</a>`)
      .join("")}</div>` : ""}
  </section>`;
}
function infoWidget(app, stats) {
  const s = app.settings;
  const start = Number(s.get("site.start_year")) || new Date().getUTCFullYear();
  const days = Math.max(1, Math.round((Date.now() - Date.UTC(start, 0, 1)) / 86400000));
  const rows = [
    ["article", `${stats.posts ?? 0} 篇文章`],
    ["sell", `${stats.tags ?? 0} 个标签`],
    ["menu_book", `${(stats.words ?? 0).toLocaleString()} 字`],
    ["schedule", "已运行 " + days + " 天"],
  ];
  return widget("info", "站点信息", `<ul class="nk-info-list">${rows
    .map(([i, t]) => `<li>${icon(i)}<span>${esc(t)}</span></li>`)
    .join("")}</ul>`);
}
function termsWidget(app, kind, ctx) {
  const terms = (ctx.terms && ctx.terms[kind]) || [];
  if (!terms.length) return "";
  if (kind === "tag") {
    const max = Math.max(1, ...terms.map((t) => t.count));
    return widget("sell", "标签", `<div class="nk-tagcloud">${terms
      .slice(0, 40)
      .map((t) => `<a href="${escAttr(app.termPath({ kind: "tag", slug: t.slug }))}" style="--w:${(0.86 + (t.count / max) * 0.5).toFixed(2)}">${esc(t.name)}<sup>${t.count}</sup></a>`)
      .join("")}</div>`);
  }
  return widget("folder", "分类", `<ul class="nk-term-list">${terms
    .slice(0, 12)
    .map((t) => `<li><a href="${escAttr(app.termPath({ kind: "category", slug: t.slug }))}"><span>${esc(t.name)}</span><i>${t.count}</i></a></li>`)
    .join("")}</ul>`);
}
const jsonOf = (v, f) => {
  if (Array.isArray(v) || (v && typeof v === "object")) return v;
  try {
    return v ? JSON.parse(v) : f;
  } catch {
    return f;
  }
};

/* ---------------- 评论区 ---------------- */
export function commentSection(app, { target, comments, depth = 0, c }) {
  const s = app.settings;
  if (!s.bool("comment.enabled")) return "";
  if (target && Number(target.allow_comment) === 0) return "";
  if (s.get("comment.provider") !== "native") {
    return `<section class="nk-comments" id="comments"><h2 class="nk-sec-title">${icon("chat_bubble")}评论</h2>
      <div id="comment-mount" data-external="1"></div></section>`;
  }
  const closed = commentClosed(app, target);
  return `<section class="nk-comments" id="comments">
    <h2 class="nk-sec-title">${icon("chat_bubble")}<span>评论 <i>${comments.length}</i></span></h2>
    ${closed ? `<p class="nk-comments-closed">${icon("lock")} 该篇评论已关闭</p>` : commentForm(app, target, c)}
    <ol class="nk-comment-list" data-comment-list>
      ${comments.length ? comments.map((n) => commentItem(app, n, target, depth)).join("") : `<p class="nk-comment-none">还没有评论，来说两句吧</p>`}
    </ol>
    ${comments.length > 20 ? `<button class="nk-btn tonal" type="button" data-act="more-comments">${icon("expand_more")}查看更多评论</button>` : ""}
  </section>`;
}

function commentClosed(app, target) {
  const after = Number(app.settings.get("comment.close_after")) || 0;
  if (!after || !target?.date) return false;
  return (Date.now() - new Date(target.date).getTime()) / 86400000 > after;
}

export function commentForm(app, target, c) {
  const s = app.settings;
  const guest = s.bool("comment.guest") && !s.bool("comment.require_login");
    // 注意：小窗里的字段不能用 required —— 面板隐藏时 Chromium 会因“控件不可聚焦”
    // 直接吞掉 submit 事件（校验反馈给不到用户）。这里改用 aria-required +
    // comments.js 的 checkIdentity() 与服务端校验兜底。
  const cap = app.captcha.config();
  const needMail = s.bool("comment.field_email");
  const maxLen = Number(s.get("comment.max_length")) || 1500;
  const placeholder = s.bool("comment.markdown") ? "支持 Markdown：粗体、链接、代码块…" : "说点什么";
  // 评论框只留「头像 + 输入框」：昵称/邮箱/网站收进页内小窗（data-id-panel），
  // 点头像或点发送时弹出。字段仍在 form 内，payload()/校验逻辑不用改。
  return `<form class="nk-cform" data-comment-form data-target="${escAttr(target?.id || "")}" data-kind="${esc(target?.kind || "post")}" autocomplete="on">
    <div class="nk-cform-row">
      <button type="button" class="nk-cform-avatar" data-id-open title="填写昵称与邮箱" aria-label="填写昵称与邮箱">
        <span class="nk-cform-avatar-mark" data-avatar-mark>${icon("person")}</span>
      </button>
      <textarea class="nk-cform-input" name="content" rows="3" maxlength="${maxLen}" placeholder="${placeholder}" aria-label="评论内容" required></textarea>
    </div>
    ${guest ? `<div class="nk-cform-panel" data-id-panel hidden>
      <div class="nk-cform-dialog" role="dialog" aria-label="你的信息">
        <div class="nk-cform-dialog-head">
          <strong>你的信息</strong>
          <button type="button" class="nk-cform-x" data-id-close aria-label="关闭">${icon("close")}</button>
        </div>
        <p class="nk-cform-tip">昵称必填${needMail ? "，邮箱必填（用于头像与回复通知）" : "；邮箱选填，用于头像与回复通知"}${s.bool("comment.field_site") ? "，网站选填" : ""}。填好点「完成」，下次自动带入。</p>
        <label><span>昵称 *</span><input name="author" maxlength="32" placeholder="怎么称呼你" aria-required="true"></label>
        <label><span>邮箱${needMail ? " *" : ""}</span><input name="email" type="email" maxlength="120" placeholder="用于头像与回复通知"${needMail ? ' aria-required="true"' : ""}></label>
        ${s.bool("comment.field_site") ? `<label><span>网站</span><input name="site" type="url" maxlength="160" placeholder="https://（可选）"></label>` : ""}
        <label class="nk-remember"><input type="checkbox" name="remember" checked>${icon("check_small")}记住我</label>
        <button type="button" class="nk-btn filled" data-id-save>${icon("check")}完成</button>
      </div>
    </div>` : `<p class="nk-cform-login">请先<a href="${esc(s.get("security.admin_path") || "/admin")}/login?comment=1">登录</a>后评论</p>`}
    ${cap.provider === "local" ? captchaLocal(cap) : cap.provider !== "off" ? `<div class="nk-captcha" data-captcha="${esc(cap.provider)}" data-sitekey="${escAttr(cap.site_key)}" data-theme="${esc(cap.theme)}" data-size="${esc(cap.size)}"></div>` : ""}
    <input type="text" name="_hp" tabIndex="-1" autocomplete="off" aria-hidden="true" class="nk-hp">
    <input type="hidden" name="_csrf" value="${escAttr(c?.state?.csrf || "")}">
    <div class="nk-cform-foot">
      ${s.bool("comment.markdown") ? `<span class="nk-md-hint">${icon("data_object")}Markdown</span>` : ""}
      <button type="button" class="nk-cform-who" data-id-open>${icon("person")}<span data-who>填写昵称</span></button>
      <button class="nk-btn filled" type="submit">${icon("send")}发表评论</button>
    </div>
    <p class="nk-cform-status" role="status" aria-live="polite"></p>
  </form>`;
}
function captchaLocal(cap) {
  return `<div class="nk-captcha is-local" data-captcha="local">
    <div class="nk-captcha-img" data-cap-slot>${icon("refresh")}</div>
    <label><span>答案</span><input name="cap_answer" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="输入答案"></label>
    <button type="button" class="nk-icon-btn" data-act="cap-refresh" aria-label="换一题">${icon("refresh")}</button>
    <input type="hidden" name="cap_id" value="">
  </div>`;
}

export function commentItem(app, node, target, depth = 0) {
  const s = app.settings;
  const name = node.author || s.get("comment.anonymous_name");
  const av = avatarTag(app, { author: name, email: node.email, site: node.site, user: null }, depth ? 30 : 38);
  const badge = Number(node.is_admin) ? `<span class="nk-badge filled">${icon("verified")}${esc(s.get("comment.pin_label"))}</span>` : "";
  return `<li class="nk-comment lv-${Math.min(depth, 5)}${node.top ? " is-top" : ""}" data-id="${escAttr(node.id)}" id="c-${escAttr(node.id)}">
    <div class="nk-comment-row">
      ${av}
      <div class="nk-comment-main">
        <p class="nk-comment-head"><b>${esc(name)}</b>${badge}<span class="dot">·</span><time datetime="${escAttr(node.created_at)}" title="${escAttr(node.created_at)}">${fromNow(node.created_at)}</time></p>
        <div class="nk-comment-body md-body">${node.html || safeHtml(node.content || "")}</div>
        <div class="nk-comment-acts">
          <button type="button" data-act="reply" data-id="${escAttr(node.id)}" data-author="${escAttr(name)}">${icon("reply")}回复</button>
          <button type="button" data-act="like" data-id="${escAttr(node.id)}">${icon("favorite_border")}<i>${Number(node.likes) || 0}</i></button>
          <a class="nk-quote" href="#c-${escAttr(node.id)}" aria-label="定位到该条评论" title="定位到该条评论">${icon("link")}</a>
        </div>
        <div class="nk-reply-slot" data-slot="${escAttr(node.id)}"></div>
        ${node.children?.length ? `<ol class="nk-children">${node.children.map((ch) => commentItem(app, ch, target, depth + 1)).join("")}</ol>` : ""}
      </div>
    </div>
  </li>`;
}

/* ---------------- 杂项 ---------------- */
export function crumb(items) {
  return `<nav class="nk-crumb" aria-label="面包屑">${items
    .map((x, i) => (i === items.length - 1 ? `<span>${esc(x.label)}</span>` : `<a href="${escAttr(x.url)}">${esc(x.label)}</a>`))
    .join('${icon("chevron_right")}')}</nav>`;
}
export function chipRow(items) {
  return `<div class="nk-chips">${items
    .map((t) => `<a class="nk-chip" href="${escAttr(t.url)}">${esc(t.label)}<sup>${t.count ?? ""}</sup></a>`)
    .join("")}</div>`;
}
export const toast = () => `<div class="nk-toasts" data-toasts aria-live="polite"></div>`;
export function scrollProgress(app) {
  return app.settings.get("layout.scroll_progress") !== false ? `<div class="nk-progress" data-progress><i></i></div>` : "";
}
export function abs(app, path) {
  return absUrl(app.info().url, path);
}
