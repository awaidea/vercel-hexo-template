// NekoLog / routes / public.js
// 前台路由：首页 / 文章 / 自定义页面 / 说说 / 友链 / 归档 / 分类标签 / 搜索 / 订阅源。
// 路径前缀全部来自设置项，迁移 Hexo 时可对齐 permalink 保持旧链接不变。

import { absUrl, fmtDate, iso, renderMarkdown, safeHtml, sign } from "../core/util.js";
import { archive, countWords, hydratePost, listNotes, listPosts, termCloud } from "../core/models.js";

/** 友链数据：按设置走本地 / Qexo / 合并（远程不可达时自动降级为本地） */
async function linkData(c) {
  const { resolveLinks } = await import("../services/link-sync.js");
  try {
    return await resolveLinks({ store: c.app.store, qexo: c.app.qexo(), settings: c.app.settings });
  } catch (err) {
    console.warn("[nekolog] 友链数据源异常，回退本地：", String(err.message || err).slice(0, 120));
    const { listLinks } = await import("../core/models.js");
    const local = await listLinks(c.app.store, { status: "active" });
    return { ...local, degraded: true, note: "数据源异常，已回退本地" };
  }
}
import { renderSite } from "../views/site.js";

export function registerPublic(app) {
  const V = renderSite;
  const s = () => app.settings;

  const loadSide = async (force = false) => {
    const key = "ctx:side";
    if (!force) {
      const hit = await app.cache.get(key);
      if (hit) return hit;
    }
    const [stats, cats, tags, links, notes, comments, posts] = await Promise.all([
      app.stats(),
      termCloud(app.store, "category"),
      termCloud(app.store, "tag"),
      localLinks(),
      listNotes(app.store, { limit: 6 }),
      app.store.db.all("SELECT * FROM `nk_comments` WHERE `status`='approved' ORDER BY `created_at` DESC LIMIT 5"),
      app.store.db.all("SELECT `slug`,`title` FROM `nk_posts` WHERE `status`='publish' ORDER BY `date` DESC LIMIT 1"),
    ]);
    const ctx = {
      stats: { ...stats, created: stats.created, updated: stats.updated },
      terms: { category: cats, tag: tags },
      links: links.items,
      groups: links.groups,
      // linkMeta 由 withLinks() 按当前数据源覆盖，这里先占位保证模板不炸
      notes,
      comments: comments.map((x) => ({ ...x, author: x.author || "匿名" })),
      sidePosts: posts,
    };
    ctx.comments = ctx.comments.map((x) => ({ ...x, link: linkFor(app, x) }));
    await app.cache.set(key, ctx, 60);
    return ctx;
  };

  /** 用当前数据源（本地 / Qexo / 合并）覆盖友链上下文；自身带缓存 TTL */
  const withLinks = async (c, ctx) => {
    const data = await linkData(c);
    return { ...ctx, links: data.items, items: data.items, groups: data.groups, linkMeta: data };
  };

  app.stats = async () => {
    const hit = await app.cache.get("ctx:stats");
    if (hit) return hit;
    const base = await statsOf(app);
    const posts = await app.store.db.all("SELECT `date` FROM `nk_posts` WHERE `kind`='post' AND `status`='publish' ORDER BY `date` ASC");
    const value = {
      ...base,
      created: posts.length ? fmtDate(posts[0].date, "YYYY-MM-DD") : "-",
      updated: posts.length ? fmtDate(posts.at(-1).date, "YYYY-MM-DD") : "-",
    };
    await app.cache.set("ctx:stats", value, 60);
    return value;
  };

  // 通用上下文里只放本地友链（可安全缓存）；远端数据由 withLinks() 按自身 TTL 覆盖
  const localLinks = async () => {
    const { listLinks } = await import("../core/models.js");
    return listLinks(app.store, { status: "active" });
  };

  const linkFor = (a, row) => {
    const target = row.target_type === "note" ? `${a.settings.get("page.notes_path")}${row.target_id}` : null;
    if (target) return `${target}#c-${row.id}`;
    const post = a.store.posts.cache?.get?.(row.target_id) || null;
    return post ? `${a.postUrl(post)}#c-${post.id}` : `/#c-${row.id}`;
  };

  app.router.get("/", async (c) => {
    const set = s();
    const per = set.num("site.posts_per_page") || 8;
    const page = Math.max(1, Number(c.params.page || c.query.page) || 1);
    const [ctx, posts, pinned] = await Promise.all([
      loadSide(),
      listPosts(app.store, { kind: "post", status: "publish", limit: per, offset: (page - 1) * per }),
      listPosts(app.store, { kind: "post", status: "publish", limit: 3, order: "p.`sticky` DESC, p.`date` DESC" }),
    ]);
    const total = ctx.stats.posts;
    const pages = Math.max(1, Math.ceil(total / per));
    if (page > pages) return redirect404(c, app);
    app.pinnedPosts = set.get("layout.pinned_note") ? pinned.filter((p) => Number(p.sticky)) : [];
    c.html(V.home({ ...(await withLinks(c, ctx)), c, app, posts, page, pages }));
  });


  // 文章列表（类 Hexo index_generator 的第二入口）：复用首页形态并带分页
  app.router.get("/post/", async (c) => {
    const set = s();
    const per = set.num("site.posts_per_page") || 8;
    const page = Math.max(1, Number(c.query.page) || 1);
    const [ctx, posts] = await Promise.all([loadSide(), listPosts(app.store, { kind: "post", status: "publish", limit: per, offset: (page - 1) * per })]);
    const pages = Math.max(1, Math.ceil(ctx.stats.posts / per));
    if (page > pages) return redirect404(c, app);
    app.pinnedPosts = [];
    c.html(V.home({ ...(await withLinks(c, ctx)), c, app, posts, page, pages }));
  });

  const showPost = async (c) => {
    const path = c.path.replace(/^\/+/, "").replace(/\/+$/, "");
    const slugPart = path.replace(/^[^/]+\//, "").replace(/^(post|blog|article)\//, "");
    let post = await app.store.posts.findOne({ slug: slugPart, kind: "post" });
    if (!post) {
      const tail = slugPart.split("/").pop();
      post = await app.store.posts.findOne({ slug: tail, kind: "post" });
    }
    if (!post || post.status === "hidden" || !["publish"].includes(post.status)) return redirect404(c, app);
    const full = await hydratePost(app.store, post);
    c.state.post = full;
    if (full.password && !c.state.isAdmin && !unlocked(c, app, full)) return lockedPage(c, app, full);
    full.unlocked = true;
    await app.store.db.query("UPDATE `nk_posts` SET `views` = `views` + 1 WHERE `id` = ?", [post.id]);
    full.views = Number(post.views || 0) + 1;
    full.wordage = countWords(post.content);
    full.author_name = (await app.store.users.findOne({ id: post.author_id }))?.display_name || "";
    const [ctx, prev, next, related, comments] = await Promise.all([
      loadSide(),
      app.store.db.all("SELECT * FROM `nk_posts` WHERE `kind`='post' AND `status`='publish' AND `date` < ? ORDER BY `date` DESC LIMIT 1", [post.date]),
      app.store.db.all("SELECT * FROM `nk_posts` WHERE `kind`='post' AND `status`='publish' AND `date` > ? ORDER BY `date` ASC LIMIT 1", [post.date]),
      relatedPosts(app, post),
      commentList(app, post.id, c),
    ]);
    c.html(
      V.post({
        c,
        app,
        post: full,
        prev: prev[0] || null,
        next: next[0] || null,
        related: related.map((r) => ({ ...r, excerpt: r.summary })),
        comments,
        toc: full.toc,
      })
    );
  };
  // 文章路径前缀可配置（对齐 Hexo permalink），同时保留 /post/ 作为默认入口
  const custom = String(app.settings.get("page.post_prefix") || "/post/").replace(/\/+$/, "");
  const prefixes = ["/post"];
  if (/^\/[\w-]+$/.test(custom) && !prefixes.includes(custom)) prefixes.push(custom);
  for (const pre of prefixes) app.router.get(`${pre}/*`, showPost);

  app.router.get("/p/:slug/", async (c) => c.redirect(`/page/${c.params.slug}/`, 301));
  app.router.get("/page/:slug/", async (c) => {
    // /page/2/ 这类分页地址交给首页处理，避免与名为 2 的页面冲突
    if (/^\d+$/.test(c.params.slug)) return c.redirect(`/?page=${c.params.slug}`);
    const post = await app.store.posts.findOne({ slug: c.params.slug, kind: "page" });
    if (!post || post.status === "hidden") return redirect404(c, app);
    const full = await hydratePost(app.store, post);
    const [ctx, comments] = await Promise.all([loadSide(), commentList(app, post.id, c, "page")]);
    c.html(V.page({ ...ctx, c, app, post: full, comments }));
  });

  app.router.get("/notes/", async (c) => {
    const set = s();
    const per = set.num("site.notes_per_page") || 20;
    const page = Math.max(1, Number(c.query.page) || 1);
    const [ctx, notes] = await Promise.all([
      loadSide(),
      listNotes(app.store, { limit: per, offset: (page - 1) * per, includePrivate: c.state.isAdmin }),
    ]);
    c.html(V.notes({ ...ctx, c, app, notes, months: [] }));
  });

  app.router.get("/notes/:id/", async (c) => {
    const note = await app.store.notes.findOne({ id: c.params.id });
    if (!note) return redirect404(c, app);
    c.redirect(`${s().get("page.notes_path")}`);
  });

  app.router.get("/links/", async (c) => {
    const ctx = await loadSide();
    c.html(V.links({ ...(await withLinks(c, ctx)), c, app }));
  });

  app.router.get("/archive/", async (c) => {
    const mode = s().get("layout.archive_mode");
    const grouped = await archive(app.store);
    const posts = await listPosts(app.store, { kind: "post", status: "publish", limit: 2000 });
    const ctx = await loadSide();
    if (mode === "yearly") {
      const map = new Map();
      for (const y of grouped) {
        if (!map.has(y.year)) map.set(y.year, []);
      }
      for (const p of posts) {
        const y = String(p.date).slice(0, 4);
        if (!map.has(y)) map.set(y, []);
        map.get(y).push(p);
      }
      posts.length = 0;
      for (const [year, items] of [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]))) posts.push(...items);
    }
    // 注意顺序：ctx 里带有友链分组 groups，必须让归档分组覆盖它
    c.html(V.archive({ ...ctx, c, app, posts, mode, groups: groupByYear(posts) }));
  });

  app.router.get("/categories/", async (c) => {
    const ctx = await loadSide();
    c.html(V.termIndex({ c, app, kind: "category", cloud: ctx.terms.category, stats: ctx.stats }));
  });
  app.router.get("/tags/", async (c) => {
    const ctx = await loadSide();
    c.html(V.termIndex({ c, app, kind: "tag", cloud: ctx.terms.tag, stats: ctx.stats }));
  });

  const termView = async (c, kind) => {
    const slug = decodeURIComponent(c.params.slug || "");
    const term = await app.store.terms.findOne({ kind, slug });
    if (!term) return redirect404(c, app);
    const set = s();
    const per = set.num("site.posts_per_page") || 8;
    const page = Math.max(1, Number(c.params.page || c.query.page) || 1);
    const where = kind === "category" ? { category: slug } : { tag: slug };
    const [ctx, posts, all] = await Promise.all([
      loadSide(),
      listPosts(app.store, { kind: "post", status: "publish", limit: per, offset: (page - 1) * per, ...where }),
      listPosts(app.store, { kind: "post", status: "publish", limit: 5000, ...where }),
    ]);
    const pages = Math.max(1, Math.ceil(all.length / per));
    c.html(V.term({ ...ctx, c, app, term, posts, page, pages, kind, stats: { ...ctx.stats, count: all.length } }));
  };
  const baseCat = () => String(s().get("page.category_base") || "/category/").replace(/\/+$/, "");
  const baseTag = () => String(s().get("page.tag_base") || "/tag/").replace(/\/+$/, "");
  app.router.get(`${baseCat()}/:slug/`, (c) => termView(c, "category"));
  app.router.get(`${baseTag()}/:slug/`, (c) => termView(c, "tag"));

  app.router.get("/search/", async (c) => {
    const q = String(c.query.q || "").slice(0, 60);
    const t0 = Date.now();
    const posts = q ? await listPosts(app.store, { kind: "post", status: "publish", q, limit: 40 }) : [];
    c.html(V.search({ c, app, q, posts, took: Date.now() - t0 }));
  });

  const ROBOTS_CACHE = "public, max-age=600, s-maxage=600, stale-while-revalidate=3600";

/* ---------------- 订阅源与元文件 ---------------- */
  app.router.get("/robots.txt", async (c) => {
    const body = String(s().get("site.robot") || "User-agent: *\nAllow: /").trimEnd();
    // robots.txt 无 Cookie、无隐私，给它长缓存：否则爬虫每次都要等函数冷启动，
    // Lighthouse / 搜索引擎抓取容易超时并判定为「robots.txt 无效」。
    c.text(`${body}\n`, 200, "text/plain; charset=utf-8", { "cache-control": ROBOTS_CACHE });
  });
  app.router.get("/feeds/rss.xml", async (c) => {
    if (!s().bool("site.rss_enabled")) return redirect404(c, app);
    const posts = await listPosts(app.store, { kind: "post", status: "publish", limit: 20 });
    c.xml(rss(app, posts, "RSS"));
  });
  app.router.get("/feeds/atom.xml", async (c) => {
    if (!s().bool("site.rss_enabled")) return redirect404(c, app);
    const posts = await listPosts(app.store, { kind: "post", status: "publish", limit: 20 });
    c.xml(atom(app, posts));
  });
  app.router.get("/sitemap.xml", async (c) => {
    if (!s().bool("site.sitemap_enabled")) return redirect404(c, app);
    const [posts, pages, cats, tags] = await Promise.all([
      listPosts(app.store, { kind: "post", status: "publish", limit: 5000 }),
      listPosts(app.store, { kind: "page", status: "publish", limit: 200 }),
      termCloud(app.store, "category"),
      termCloud(app.store, "tag"),
    ]);
    c.xml(sitemap(app, posts, pages, cats, tags));
  });
  app.router.get("/manifest.webmanifest", async (c) => {
    const set = s();
    c.json({
      name: set.get("site.title"),
      short_name: set.get("site.title"),
      description: set.get("site.description"),
      start_url: "/",
      display: "minimal-ui",
      background_color: "#ffffff",
      theme_color: set.get("theme.seed"),
      icons: set.get("brand.favicon") ? [{ src: set.get("brand.favicon"), sizes: "any" }] : [],
    });
  });

  /* ---------------- 兜底解析：路径设置即时生效，无需重启 ---------------- */
  app.router.get("/*", async (c) => {
    const set = s();
    const raw = String(c.params.wildcard || "").replace(/^\/+|\/+$/g, "");
    const segs = raw.split("/").filter(Boolean);
    const first = segs[0] || "";
    const tail = segs.at(-1) || "";
    const norm = (v) => String(v || "").replace(/^\/+|\/+$/g, "").toLowerCase();
    const bases = {
      post: norm(set.get("page.post_prefix")),
      category: norm(set.get("page.category_base")),
      tag: norm(set.get("page.tag_base")),
      archive: norm(set.get("page.archive_path")),
      notes: norm(set.get("page.notes_path")),
      links: norm(set.get("page.links_path")),
      categories: norm(set.get("page.categories_path")),
      tags: norm(set.get("page.tags_path")),
      search: norm(set.get("page.search_path")),
    };
    if (bases.category && first === bases.category) return termView(c, "category");
    if (bases.tag && first === bases.tag) return termView(c, "tag");
    if (bases.archive && first === bases.archive) return c.redirect("/" + bases.archive + "/");
    if (bases.notes && first === bases.notes) return c.redirect("/" + bases.notes + "/");
    if (bases.links && first === bases.links) return c.redirect("/" + bases.links + "/");
    if (bases.search && first === bases.search) return c.redirect("/" + bases.search + "/" + (c.url.search || ""));

    const post = await app.store.posts.findOne({ slug: tail, kind: "post" });
    if (post && ["publish"].includes(post.status)) return showPost(c);
    const page = await app.store.posts.findOne({ slug: tail, kind: "page" });
    if (page && page.status !== "hidden") {
      const full = await hydratePost(app.store, page);
      const [ctx, comments] = await Promise.all([loadSide(), commentList(app, page.id, c, "page")]);
      return c.html(V.page({ c, app, post: full, comments, ...ctx }));
    }
    return redirect404(c, app);
  });

  /* ---------------- 顶级自定义页面（类 Hexo：/about/ 等） ---------------- */
  app.router.get("/:slug/", async (c) => {
    const post = await app.store.posts.findOne({ slug: c.params.slug, kind: "page" });
    if (!post || post.status === "hidden") return redirect404(c, app);
    const full = await hydratePost(app.store, post);
    const [ctx, comments] = await Promise.all([loadSide(), commentList(app, post.id, c, "page")]);
    c.html(V.page({ ...ctx, c, app, post: full, comments }));
  });
}

/* ---------------- 辅助 ---------------- */
function unlocked(c, app, post) {
  const got = String(c.cookies[`nk_unlock_${post.id}`] || "");
  return !!got && got === sign(app.auth.secret, `unlock:${post.id}:${post.password}`);
}

function redirect404(c, app) {
  c.html(app.renderError(404, "页面不存在", c), 404);
}
function lockedPage(c, app, post) {
  c.html(lockedHtml(app, post), 401);
}
function lockedHtml(app, post) {
  const title = String(post.title || "").replace(/[<>&"]/g, "");
  const css = app.theme.css();
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>受保护的文章 · ${title}</title><style>${css}</style>
<link rel="stylesheet" href="${app.assets ? app.assets.syncUrl("site.css") : "/_nk/site.css"}">
<style>body{display:grid;place-items:center;min-height:100vh}form{width:min(92vw,420px);padding:30px;border-radius:28px;background:var(--md-sys-color-surface-container-high);border:1px solid var(--md-sys-color-outline-variant)}h1{margin:0 0 8px;font-size:22px}p{margin:0;color:var(--md-sys-color-on-surface-variant);font-size:14px}input{width:100%;margin:18px 0;padding:13px 16px;border-radius:14px;border:1px solid var(--md-sys-color-outline);background:var(--md-sys-color-surface);color:inherit;font:inherit}button{width:100%;padding:13px;border:0;border-radius:999px;background:var(--md-sys-color-primary);color:var(--md-sys-color-on-primary);font-weight:700;font:inherit}#msg{min-height:20px;color:var(--md-sys-color-error);font-size:13px}</style>
</head><body><form id="f"><h1>需要访问密码</h1><p>《${title}》受密码保护。</p>
<input id="pw" type="password" name="password" placeholder="访问密码" autocomplete="off" autofocus><button type="submit">进入</button><p id="msg"></p></form>
<script>
const f=document.getElementById('f'),m=document.getElementById('msg');
f.addEventListener('submit',async(e)=>{e.preventDefault();m.textContent='';try{
const r=await fetch('/api/v1/unlock',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:${JSON.stringify(post.id)},password:document.getElementById('pw').value})});
const d=await r.json();if(d.ok)location.reload();else m.textContent=d.message||'密码不正确';}catch(err){m.textContent='网络异常';}});
</script></body></html>`;
}async function relatedPosts(app, post) {
  const terms = await app.store.db.all(
    "SELECT `term_id` FROM `nk_post_terms` WHERE `post_id` = ? AND `kind`='tag'",
    [post.id]
  );
  if (!terms.length) return [];
  const ids = terms.map((t) => t.term_id);
  const rows = await app.store.db.all(
    `SELECT p.*, COUNT(pt.term_id) AS n FROM \`nk_posts\` p
     JOIN \`nk_post_terms\` pt ON pt.post_id = p.\`id\`
     WHERE p.\`kind\`='post' AND p.\`status\`='publish' AND p.\`id\` <> ? AND pt.\`term_id\` IN (${ids.map(() => "?").join(",")})
     GROUP BY p.\`id\` ORDER BY n DESC, p.\`date\` DESC LIMIT 4`,
    [post.id, ...ids]
  );
  return rows;
}
async function commentList(app, targetId, c, kind = "post") {
  if (!app.settings.bool("comment.enabled") || app.settings.get("comment.provider") !== "native") return [];
  const rows = await app.store.db.all("SELECT * FROM `nk_comments` WHERE `target_id` = ? AND (`status`='approved' OR (? = 1 AND `status`='pending'))", [targetId, c.state.isAdmin ? 1 : 0]);
  const nodes = rows.map((r) => ({ ...r, children: [], likes: Number(r.likes || 0), html: safeHtml(renderMarkdown(r.content || "", { tocLevel: [9, 9] }).html) }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const roots = [];
  for (const n of nodes) {
    const p = n.parent_id && byId.get(n.parent_id);
    if (p) p.children.push(n);
    else roots.push(n);
  }
  roots.sort((a, b) => (b.top - a.top) || String(a.created_at).localeCompare(String(b.created_at)));
  return roots;
}
function groupByYear(posts) {
  const map = new Map();
  for (const p of posts) {
    const y = String(p.date).slice(0, 4);
    if (!map.has(y)) map.set(y, []);
    map.get(y).push(p);
  }
  return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([year, items]) => ({ year, items }));
}

const xesc = (v) => String(v ?? "").replace(/[<>&'"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[ch]);
function rss(app, posts, label) {
  const info = app.info();
  const items = posts
    .map((p) => {
      const link = app.postUrl(p);
      const body = safeHtml(renderMarkdown(p.content || "").html).slice(0, 8000);
      return `<item><title>${xesc(p.title)}</title><link>${xesc(link)}</link><guid isPermaLink="true">${xesc(link)}</guid>
      <pubDate>${new Date(p.date).toUTCString()}</pubDate><description>${xesc(p.summary || "")}</description>
      <content:encoded><![CDATA[${body}]]></content:encoded>
      ${(p.tags || []).map((t) => `<category>${xesc(t.name)}</category>`).join("")}</item>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>${xesc(info.title)}</title><link>${xesc(info.url || "")}</link><description>${xesc(info.description)}</description>
<language>${xesc(info.language)}</language><lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
<atom:link href="${xesc(info.url)}/feeds/rss.xml" rel="self" type="application/rss+xml"/>${items}</channel></rss>`;
}
function atom(app, posts) {
  const info = app.info();
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>${xesc(info.title)}</title>
<link href="${xesc(info.url)}/feeds/atom.xml" rel="self"/><link href="${xesc(info.url)}/"/>
<id>${xesc(info.url)}/</id><updated>${iso(new Date())}</updated>
${posts.map((p) => `<entry><title>${xesc(p.title)}</title><link href="${xesc(app.postUrl(p))}"/><id>${xesc(app.postUrl(p))}</id><updated>${iso(p.updated_at || p.date)}</updated><summary>${xesc(p.summary || "")}</summary></entry>`).join("")}</feed>`;
}
function sitemap(app, posts, pages, cats, tags) {
  const urls = [
    { loc: app.info().url + "/", pri: "1.0" },
    ...posts.map((p) => ({ loc: app.postUrl(p), pri: "0.8", lastmod: p.updated_at || p.date })),
    ...pages.map((p) => ({ loc: app.pageUrl(p), pri: "0.5", lastmod: p.updated_at })),
    ...cats.map((t) => ({ loc: app.termUrl({ kind: "category", slug: t.slug }), pri: "0.3" })),
    ...tags.map((t) => ({ loc: app.termUrl({ kind: "tag", slug: t.slug }), pri: "0.2" })),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls
    .map((u) => {
      const loc = String(u.loc || "").startsWith("http") ? u.loc : absUrl(app.info().url, u.loc);
      const lastmod = u.lastmod ? `<lastmod>${iso(u.lastmod).slice(0, 10)}</lastmod>` : "";
      const pri = u.pri ? `<priority>${u.pri}</priority>` : "";
      return `<url><loc>${xesc(loc)}</loc>${lastmod}${pri}</url>`;
    })
    .join("")}</urlset>`;
}

export { commentList };

async function statsOf(app) {
  const { stats } = await import("../core/models.js");
  return stats(app.store);
}
