// NekoLog / views/site.js
// 前台页面模板：首页 / 文章 / 自定义页面 / 说说 / 友链 / 归档 / 分类标签 / 搜索 / 错误页。

import { esc, escAttr, fmtDate, safeHtml } from "../core/util.js";
import { shell } from "./layout.js";
import {
  avatarTag,
  banner,
  chipRow,
  commentItem,
  commentSection,
  crumb,
  empty,
  icon,
  linkCard,
  noteCard,
  pager,
  postCard,
  postList,
  scrollProgress,
  sidebar,
  notice,
  statGroup,
} from "./components.js";

export const renderSite = {
  shell,
  notice,
  error: ({ status, message, c, app }) =>
    shell({
      c,
      app,
      title: `${status} · ${message}`,
      body: `<main class="nk-main" id="main"><div class="nk-error">
        <p class="code">${status}</p>
        <h1>${esc(message)}</h1>
        <p class="tip">${status === 404 ? "这条猫走丢了。检查一下地址，或者回首页看看。" : "服务器打了个盹，稍后再试。"}</p>
        <div class="acts"><a class="nk-btn filled" href="/">回首页</a><a class="nk-btn tonal" href="/archive/">找文章</a></div>
      </div></main>`,
    }),

  home: ({ c, app, posts, page, pages, stats, terms, notes, links, comments }) => {
    const s = app.settings;
    const pinned = (app.pinnedPosts || []).filter((p) => p.id !== (posts[0] || {}).id);
    const top = s.get("layout.banner");
    const showBanner = top === "all" || top === "home-only";
    const body = `<main class="nk-main" id="main">
      ${scrollProgress(app)}
      ${notice(app)}
      ${showBanner ? homeBanner(app, stats) : ""}
      <div class="nk-columns">
        <div class="nk-feed">
          ${pinned.length ? `<div class="nk-cards layout-list">${pinned.map((p, i) => postCard(app, p, { index: i })).join("")}</div>` : ""}
          ${postList(app, posts)}
          ${pager(app, { page, pages, link: (n) => (n <= 1 ? "/" : `/page/${n}/`) })}
        </div>
        ${sidebar(app, { stats, terms, friends: links, notes, comments, toc: [] })}
      </div>
    </main>`;
    return shell({
      c,
      app,
      title: page > 1 ? `${s.get("site.title")} · 第 ${page} 页` : `${s.get("site.title")} · ${s.get("site.subtitle")}`,
      desc: s.get("site.description"),
      canonical: page > 1 ? app.info().url + `/page/${page}/` : app.info().url + "/",
      body,
      jsonLd: webSiteLd(app),
    });
  },

  post: ({ c, app, post, prev, next, related, comments, stats, terms, links, notes }) => {
    const s = app.settings;
    const body = `<main class="nk-main" id="main">
      ${scrollProgress(app)}
      ${crumb([
        { label: "首页", url: "/" },
        ...(post.categories?.[0] ? [{ label: post.categories[0].name, url: app.termPath({ kind: "category", slug: post.categories[0].slug }) }] : []),
        { label: post.title },
      ])}
      <article class="nk-article" id="article">
        ${post.cover ? `<div class="nk-article-cover"><img src="${escAttr(post.cover)}" alt="" decoding="async"></div>` : ""}
        <header class="nk-article-head">
          <h1 class="nk-article-title">${esc(post.title)}</h1>
          ${metaRow(app, post, comments.length)}
          ${post.password && !post.unlocked ? "" : ""}
        </header>
        <div class="nk-article-body md-body">${post.html}</div>
        ${post.tags?.length ? `<div class="nk-article-tags">${post.tags
            .map((t) => `<a class="nk-chip" href="${escAttr(app.termPath({ kind: "tag", slug: t.slug }))}">${icon("sell")}${esc(t.name)}</a>`)
            .join("")}</div>` : ""}
        ${copyright(app, post)}
        ${shareRow(app, post)}
      </article>
      <nav class="nk-post-nav">
        ${prev ? `<a href="${escAttr(app.postPath(prev))}" class="prev">${icon("chevron_left")}<span><i>上一篇</i><b>${esc(prev.title)}</b></span></a>` : "<span></span>"}
        ${next ? `<a href="${escAttr(app.postPath(next))}" class="next"><span><i>下一篇</i><b>${esc(next.title)}</b></span>${icon("chevron_right")}</a>` : "<span></span>"}
      </nav>
      ${related?.length ? `<section class="nk-related"><h2 class="nk-sec-title">${icon("auto_awesome")}相关推荐</h2>
        <div class="nk-cards layout-grid">${related.map((p, i) => postCard(app, p, { index: i, showTerm: false })).join("")}</div></section>` : ""}
      ${commentSection(app, { target: post, comments, c })}
    </main>`;
    return shell({
      c,
      app,
      title: `${post.title} · ${s.get("site.title")}`,
      desc: post.summary,
      canonical: app.postUrl(post),
      body,
      jsonLd: articleLd(app, post),
      mount: "post",
    });
  },

  page: ({ c, app, post, comments, stats, terms, links, notes }) => {
    const s = app.settings;
    const body = `<main class="nk-main" id="main">
      ${scrollProgress(app)}
      <article class="nk-article is-page">
        <header class="nk-article-head"><h1 class="nk-article-title">${esc(post.title)}</h1></header>
        <div class="nk-article-body md-body">${post.html}</div>
      </article>
      ${commentSection(app, { target: { ...post, kind: "page" }, comments, c })}
    </main>`;
    return shell({ c, app, title: `${post.title} · ${s.get("site.title")}`, desc: post.summary, canonical: app.pageUrl(post), body, mount: "page" });
  },

  notes: ({ c, app, notes, months, stats, terms, links, comments }) => {
    const s = app.settings;
    const intro = s.get("page.notes_intro");
    const body = `<main class="nk-main nk-wide" id="main">
      ${banner(app, { title: "说说", subtitle: `${stats?.notes || notes.length} 条碎碎念`, stats: null })}
      ${intro ? `<div class="nk-prose md-body">${safeHtml(app.helpers.renderMarkdown(String(intro)).html)}</div>` : ""}
      <div class="nk-note-stream">
        ${notes.length ? notes.map((n, i) => (i && sameMonth(notes[i - 1], n) ? "" : `<div class="nk-note-month">${fmtDate(n.created_at, "YYYY 年 MM 月")}</div>`) + noteCard(app, n)).join("") : empty(app, "还没有说过任何话")}
      </div>
      ${pager(app, { page: Number(c.query.page) || 1, pages: Math.max(1, Math.ceil((stats?.notes || notes.length) / (s.num("site.notes_per_page") || 20))), link: (n) => `/notes/?page=${n}` })}
    </main>`;
    return shell({ c, app, title: `说说 · ${s.get("site.title")}`, body, mount: "notes" });
  },

  links: ({ c, app, groups, items, stats, terms, notes, comments, linkMeta = null }) => {
    const s = app.settings;
    const intro = s.get("page.links_intro");
    const style = s.get("page.links_page_style");
    const body = `<main class="nk-main nk-wide" id="main">
      ${banner(app, { title: "友链", subtitle: `${items.length} 位朋友`, stats: null })}
      ${linkMeta?.degraded && c.state?.isAdmin ? `<div class="nk-notice is-warning" data-notice>${icon("warning")}<div class="nk-notice-body">Qexo 数据源不可用，已回退本地友链。${esc(linkMeta.note || "")}</div></div>` : ""}
      ${intro ? `<div class="nk-prose md-body">${safeHtml(app.helpers.renderMarkdown(String(intro)).html)}</div>` : ""}
      ${groups
        .map(
          (g) => `<section class="nk-friend-group"><h2 class="nk-sec-title">${icon("group")}<span>${esc(g.name)}</span><i>${g.links.length}</i></h2>
          <div class="nk-friends layout-${esc(style)}">${g.links.map((l) => linkCard(app, l)).join("")}</div></section>`
        )
        .join("")}
      ${s.bool("page.links_apply") ? linkApplyForm(app) : ""}
    </main>`;
    return shell({ c, app, title: `友情链接 · ${s.get("site.title")}`, body, mount: "links" });
  },

  archive: ({ c, app, posts, groups, stats, terms, links, notes, mode, comments = [] }) => {
    const s = app.settings;
    const body = `<main class="nk-main nk-wide" id="main">
      ${banner(app, { title: "归档", subtitle: `共 ${stats?.posts || posts.length} 篇文章`, stats: null })}
      ${mode === "simple"
        ? `<ul class="nk-archive-list">${posts
            .map(
              (p) => `<li><time>${fmtDate(p.date, "MM-DD")}</time><a href="${escAttr(app.postPath(p))}">${esc(p.title)}</a></li>`
            )
            .join("")}</ul>`
        : groups
            .map(
              (g) => `<section class="nk-archive-year"><h2 class="nk-sec-title">${icon("calendar_month")}<span>${esc(g.year)}</span><i>${g.items.length}</i></h2>
              <div class="nk-archive-timeline">${g.items
                .map(
                  (p) => `<a class="nk-archive-item" href="${escAttr(app.postPath(p))}"><span class="dot"></span><time>${fmtDate(p.date, "MM-DD")}</time><b>${esc(p.title)}</b><i>${(p.tags || []).map((t) => t.name).join(" / ")}</i></a>`
                )
                .join("")}</div></section>`
            )
            .join("")}
    </main>`;
    return shell({ c, app, title: `归档 · ${s.get("site.title")}`, body, mount: "archive" });
  },

  term: ({ c, app, term, posts, page, pages, stats, terms, links, notes, kind, comments = [] }) => {
    const s = app.settings;
    const body = `<main class="nk-main" id="main">
      ${banner(app, { title: term.name, subtitle: term.description || `共 ${stats?.count ?? posts.length} 篇`, stats: null })}
      <div class="nk-columns">
        <div class="nk-feed">${postList(app, posts)}${pager(app, { page, pages, link: (n) => `${kind === "category" ? s.get("page.category_base") : s.get("page.tag_base")}${term.slug}/${n > 1 ? `page/${n}/` : ""}` })}</div>
        ${sidebar(app, { stats, terms, friends: links, notes, comments })}
      </div>
    </main>`;
    return shell({ c, app, title: `${term.name} · ${s.get("site.title")}`, body, mount: "term" });
  },

  termIndex: ({ c, app, kind, cloud, stats }) => {
    const s = app.settings;
    const isTag = kind === "tag";
    const body = `<main class="nk-main nk-wide" id="main">
      ${banner(app, { title: isTag ? "标签" : "分类", subtitle: isTag ? `${cloud.length} 个标签` : `${cloud.length} 个分类`, stats: null })}
      ${isTag
        ? `<div class="nk-tagcloud big">${cloud
            .map((t) => `<a href="${escAttr(app.termPath({ kind, slug: t.slug }))}" style="--w:${(0.86 + (t.count / Math.max(1, ...cloud.map((x) => x.count))) * 0.6).toFixed(2)}">${esc(t.name)}<sup>${t.count}</sup></a>`)
            .join("")}</div>`
        : `<div class="nk-cat-grid">${cloud
            .map(
              (t) => `<a class="nk-cat-card" href="${escAttr(app.termPath({ kind, slug: t.slug }))}">${icon("folder_open")}<b>${esc(t.name)}</b><span>${t.count} 篇</span></a>`
            )
            .join("")}</div>`}
    </main>`;
    return shell({ c, app, title: `${isTag ? "标签" : "分类"} · ${s.get("site.title")}`, body, mount: "term-index" });
  },

  search: ({ c, app, q, posts, took, stats, terms, links, notes, comments }) => {
    const s = app.settings;
    const body = `<main class="nk-main nk-wide" id="main">
      <section class="nk-search-head">
        <h1 class="nk-banner-title">搜索</h1>
        <form class="nk-search-form" method="get" action="${escAttr(s.get("page.search_path"))}">
          ${icon("search")}<input name="q" value="${escAttr(q)}" placeholder="输入关键词，回车搜索" autofocus><button class="nk-btn filled" type="submit">搜索</button>
        </form>
        ${q ? `<p class="nk-search-tip">找到 ${posts.length} 条结果，用时 ${took}ms</p>` : ""}
      </section>
      <div class="nk-cards layout-list">${posts.map((p, i) => postCard(app, p, { index: i, style: "split" })).join("")}</div>
      ${!q ? `<div class="nk-search-hint">${icon("tips_and_updates")}支持文章标题、摘要与正文的关键词匹配。</div>` : ""}
      ${!posts.length && q ? empty(app, "没有匹配的文章") : ""}
    </main>`;
    return shell({ c, app, title: `搜索 · ${s.get("site.title")}`, body, mount: "search" });
  },
};

const sameMonth = (a, b) => String(a.created_at).slice(0, 7) === String(b.created_at).slice(0, 7);
const hasSidebar = (app) => list(app.settings.get("layout.sidebar")).length > 0;
const list = (v) => (Array.isArray(v) ? v : String(v || "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean));

function homeBanner(app, stats) {
  const s = app.settings;
  return `<section class="nk-hero">
    ${s.get("brand.banner") ? `<img class="nk-hero-cover" src="${escAttr(s.get("brand.banner"))}" alt="">` : ""}
    <div class="nk-hero-in">
      <h1 class="nk-hero-title">${esc(s.get("site.title"))}</h1>
      <p class="nk-hero-sub" data-typing="${escAttr(s.get("site.subtitle"))}">${esc(s.get("site.subtitle"))}</p>
      ${statGroup(app, pickStats(app, stats))}
    </div>
  </section>`;
}
function pickStats(app, stats) {
  const want = list(app.settings.get("layout.banner_stats"));
  const out = {};
  for (const k of want) if (stats[k] !== undefined) out[k] = stats[k];
  return out;
}

function metaRow(app, post, commentCount) {
  const s = app.settings;
  const want = list(s.get("layout.post_meta"));
  const cells = [];
  for (const w of want) {
    if (w === "date") cells.push(`<span>${icon("calendar_month")}<time datetime="${escAttr(post.date)}">${fmtDate(post.date, "YYYY-MM-DD")}</time></span>`);
    if (w === "updated" && post.updated_at && post.updated_at !== post.date) cells.push(`<span>${icon("update")}${fmtDate(post.updated_at, "YYYY-MM-DD")}</span>`);
    if (w === "category" && post.categories?.length) cells.push(...post.categories.map((t) => `<a href="${escAttr(app.termPath({ kind: "category", slug: t.slug }))}">${icon("folder")}${esc(t.name)}</a>`));
    if (w === "author") cells.push(`<span>${icon("person")}<i class="nk-hide-sm">${esc(post.author_name || s.get("site.author") || s.get("site.title"))}</i></span>`);
    if (w === "views") cells.push(`<span>${icon("visibility")}<i class="nk-hide-sm">${Number(post.views) || 0}</i></span>`);
    if (w === "comments") cells.push(`<a href="#comments" aria-label="查看评论">${icon("mode_comment")}<i class="nk-hide-sm">${commentCount || 0}</i></a>`);
    if (w === "wordage") cells.push(`<span>${icon("text_snippet")}<i class="nk-hide-sm">${(post.wordage || 0).toLocaleString()} 字</i></span>`);
    if (w === "reading") cells.push(`<span>${icon("schedule")}<i class="nk-hide-sm">约 ${Math.max(1, Math.round((post.wordage || 0) / 350))} 分钟</i></span>`);
  }
  return `<div class="nk-article-meta">${cells.join("") || `<span>${icon("category")}${s.get("site.title")}</span>`}</div>`;
}

function copyright(app, post) {
  if (!app.settings.bool("layout.post_copyright")) return "";
  return `<div class="nk-copyright">
    <p><b>本文标题：</b>${esc(post.title)}</p>
    <p><b>本文地址：</b><code data-permalink>${esc(app.postUrl(post))}</code><button type="button" class="nk-btn ghost sm" data-act="copy" data-text="${escAttr(app.postUrl(post))}">${icon("link")}复制链接</button></p>
    <p><b>许可协议：</b>BY-NC-SA，转载请注明出处。</p>
  </div>`;
}
function shareRow(app, post) {
  const url = encodeURIComponent(app.postUrl(post));
  const title = encodeURIComponent(post.title);
  return `<div class="nk-share">
    <button type="button" class="nk-btn tonal sm" data-act="copy" data-text="${escAttr(app.postUrl(post))}">${icon("link")}复制链接</button>
    <a class="nk-btn tonal sm" target="_blank" rel="noopener nofollow" href="https://twitter.com/intent/tweet?url=${url}&text=${title}">${icon("chat")}分享</a>
    <button type="button" class="nk-btn tonal sm" data-act="reward">${icon("volunteer_activism")}打赏</button>
  </div>`;
}
function linkApplyForm(app) {
  return `<section class="nk-apply">
    <h2 class="nk-sec-title">${icon("add_circle")}申请友链</h2>
    <form class="nk-form-grid" data-link-apply>
      <label><span>站点名称 *</span><input name="name" maxlength="40" required></label>
      <label><span>站点地址 *</span><input name="url" type="url" placeholder="https://" required></label>
      <label><span>Logo / 头像</span><input name="avatar" type="url" placeholder="https://"></label>
      <label class="span2"><span>简介</span><input name="description" maxlength="80"></label>
      <label><span>联系邮箱</span><input name="email" type="email"></label>
      <input type="hidden" name="_csrf" value="">
      <div class="span2 nk-form-foot"><button class="nk-btn filled" type="submit">${icon("send")}提交申请</button><span class="nk-form-status" role="status"></span></div>
    </form>
  </section>`;
}

function webSiteLd(app) {
  const info = app.info();
  return { "@context": "https://schema.org", "@type": "WebSite", name: info.title, url: info.url, description: info.description };
}
function articleLd(app, post) {
  const info = app.info();
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.summary,
    image: post.cover || info.url + (app.settings.get("brand.og_image") || ""),
    datePublished: post.date,
    dateModified: post.updated_at,
    author: { "@type": "Person", name: app.settings.get("site.author") || info.title },
    publisher: { "@type": "Organization", name: info.title },
    mainEntityOfPage: app.postUrl(post),
  };
}
export default renderSite;
