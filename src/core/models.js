// NekoLog / core / models.js
// 领域仓储层：文章/页面、分类标签、说说、友链、评论、媒体、用户、令牌、审计。

import { Repo } from "./db.js";
import { esc, escAttr, excerpt, iso, renderMarkdown, slugify, toDate, uid } from "./util.js";
import { convertHexoTags } from "../services/hexo-tags.js";

export class Store {
  constructor(db) {
    this.db = db;
    this.posts = new Repo(db, "nk_posts");
    this.terms = new Repo(db, "nk_terms");
    this.postTerms = new Repo(db, "nk_post_terms");
    this.notes = new Repo(db, "nk_notes");
    this.links = new Repo(db, "nk_links");
    this.linkRequests = new Repo(db, "nk_link_requests");
    this.comments = new Repo(db, "nk_comments");
    this.media = new Repo(db, "nk_media");
    this.users = new Repo(db, "nk_users");
    this.tokens = new Repo(db, "nk_tokens");
    this.activity = new Repo(db, "nk_activity");
    this.meta = new Repo(db, "nk_meta", { idLen: 24 });
  }
}

/* ---------------- 文章 / 页面 ---------------- */
export const POST_FIELDS = [
  "kind", "title", "slug", "content", "summary", "cover", "status", "date", "updated_at", "author_id",
  "password", "allow_comment", "allow_ping", "featured", "sticky", "views", "layout", "fmt", "color", "lang", "meta",
];

export const boolInt = (v) => (v === true || v === 1 || v === "1" || v === "true" ? 1 : 0);

export function normalizePost(input = {}, { authorId = null } = {}) {
  const kind = input.kind === "page" ? "page" : "post";
  const date = input.date ? iso(input.date) : iso(new Date());
  const meta = typeof input.meta === "string" ? safeJson(input.meta) : input.meta || {};
  return {
    kind,
    title: String(input.title || "未命名").slice(0, 200),
    slug: slugify(input.slug || input.title || "", kind === "page" ? "page" : "post"),
    content: String(input.content || ""),
    summary: input.summary ? String(input.summary).slice(0, 600) : excerpt(input.content || "", 160),
    cover: input.cover || meta.cover || "",
    status: ["publish", "draft", "hidden"].includes(input.status) ? input.status : "draft",
    date,
    updated_at: iso(new Date()),
    author_id: input.author_id || authorId,
    password: input.password || "",
    allow_comment: input.allow_comment === undefined ? 1 : boolInt(input.allow_comment),
    allow_ping: input.allow_ping === undefined ? 0 : boolInt(input.allow_ping),
    featured: input.featured === undefined ? 0 : boolInt(input.featured),
    sticky: boolInt(meta.sticky ?? input.sticky ?? false),
    views: Number(input.views || 0) || 0,
    layout: input.layout || "",
    fmt: input.fmt === "html" ? "html" : "markdown",
    color: input.color || "",
    lang: input.lang || "",
    meta: JSON.stringify(meta),
  };
}
function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

export async function uniqueSlug(store, slug, exceptId, kind) {
  let candidate = slug || "post";
  for (let i = 0; i < 200; i++) {
    const row = await store.db.get("SELECT `id` FROM `nk_posts` WHERE `slug` = ? AND `id` <> ?", [candidate, exceptId || ""]);
    if (!row) return candidate;
    candidate = `${slug}-${i + 2}`;
  }
  return `${slug}-${uid(6)}`;
}

export async function savePost(store, id, input, opts = {}) {
  const row = normalizePost(input, opts);
  row.slug = await uniqueSlug(store, row.slug, id, row.kind);
  if (id) await store.posts.update(id, row);
  else id = await store.posts.insert({ id: uid(16), ...row });
  if (input.categories || input.tags) await setPostTerms(store, id, input);
  const post = await store.posts.findOne({ id });
  return hydratePost(store, post);
}

export async function hydratePost(store, post) {
  if (!post) return null;
  const terms = await termsOfPosts(store, [post.id]);
  const map = terms.get(post.id) || { categories: [], tags: [] };
  const meta = safeJson(post.meta);
  const source = post.fmt === "html" ? post.content : convertHexoTags(post.content).text;
  const body = post.fmt === "html" ? { html: source, toc: [] } : renderMarkdown(source, { tocLevel: meta.toc_level ?? [1, 3] });
  let html = body.html;
  if (html.includes("nekolog-flink")) html = await embedFlinks(store, html, post);
  return {
    ...post,
    categories: map.categories,
    tags: map.tags,
    html,
    toc: body.toc,
    html,
    meta,
    date_obj: toDate(post.date),
    comment_count: await store.db.get("SELECT COUNT(*) AS n FROM `nk_comments` WHERE `target_id` = ? AND `status` = ?", [post.id, "approved"]).then((r) => Number(r?.n || 0)),
  };
}

async function embedFlinks(store, html, post) {
  const links = await store.links.find({ status: "active" }, { sort: "sort", dir: "asc", limit: 300 });
  const grid = (group) =>
    `<div class="nk-friend-embed">` +
    links
      .filter((l) => !group || (l.group_name || "") === group)
      .map(
        (l) =>
          `<a class="nk-friend" href="${escAttr(l.url)}" target="_blank" rel="noopener nofollow"><span class="nk-friend-av">${
            l.avatar ? `<img src="${escAttr(l.avatar)}" alt="" loading="lazy">` : `<span>${esc(String(l.name || "?").slice(0, 1))}</span>`
          }</span><span class="nk-friend-txt"><b>${esc(l.name)}</b><i>${esc(l.description || "")}</i></span></a>`
      )
      .join("") +
    `</div>`;
  return html.replace(/<div class="nekolog-flink" data-group="([^"]*)"><\/div>/g, (_, g) => grid(g || ""));
}

const SELECT_POSTS = (where, params, order, limit, offset) => ({
  sql: `SELECT p.* FROM \`nk_posts\` p ${where ? "WHERE " + where : ""} ORDER BY ${order || "p.\`sticky\` DESC, p.\`date\` DESC"} LIMIT ${Number(limit) || 20}${offset ? ` OFFSET ${Number(offset)}` : ""}`,
  params,
});

/** 分类：Hexo 的多级数组按"全链"入库（父级与末级都会生成分类页），标签按扁平处理 */
export function flattenCategories(input) {
  const out = [];
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk);
    else {
      const s = String(node ?? "").trim();
      if (s && !out.includes(s)) out.push(s);
    }
  };
  walk(input);
  return out.slice(0, 30);
}

export async function listPosts(store, opts = {}) {
  const parts = [];
  const params = [];
  if (opts.kind) {
    parts.push("p.`kind` = ?");
    params.push(opts.kind);
  }
  if (opts.status) {
    parts.push(opts.status === "any" ? "p.`status` <> 'hidden'" : "p.`status` = ?");
    if (opts.status !== "any") params.push(opts.status);
  }
  if (opts.tag) {
    parts.push("EXISTS (SELECT 1 FROM `nk_post_terms` pt JOIN `nk_terms` t ON t.`id` = pt.`term_id` WHERE pt.`post_id` = p.`id` AND t.`kind` = 'tag' AND t.`slug` = ?)");
    params.push(opts.tag);
  }
  if (opts.category) {
    parts.push("EXISTS (SELECT 1 FROM `nk_post_terms` pt JOIN `nk_terms` t ON t.`id` = pt.`term_id` WHERE pt.`post_id` = p.`id` AND t.`kind` = 'category' AND t.`slug` = ?)");
    params.push(opts.category);
  }
  if (opts.year) {
    parts.push("SUBSTR(p.`date`, 1, 4) = ?");
    params.push(String(opts.year));
  }
  if (opts.month) {
    parts.push("SUBSTR(p.`date`, 1, 7) = ?");
    params.push(String(opts.month).length === 7 ? String(opts.month) : `${opts.year}-${String(opts.month).padStart(2, "0")}`);
  }
  if (opts.q) {
    parts.push("(LOWER(p.`title`) LIKE ? OR LOWER(p.`summary`) LIKE ? OR LOWER(p.`content`) LIKE ?)");
    const like = `%${String(opts.q).toLowerCase()}%`;
    params.push(like, like, like);
  }
  if (opts.ids) {
    parts.push(`p.\`id\` IN (${opts.ids.map(() => "?").join(",")})`);
    params.push(...opts.ids);
  }
  const where = parts.join(" AND ");
  const q = SELECT_POSTS(where, params, opts.order, opts.limit ?? 20, opts.offset ?? 0);
  const rows = await store.db.all(q.sql, q.params);
  const terms = await termsOfPosts(store, rows.map((r) => r.id));
  return rows.map((r) => ({
    ...r,
    categories: (terms.get(r.id) || {}).categories || [],
    tags: (terms.get(r.id) || {}).tags || [],
    meta: safeJson(r.meta),
    excerpt: r.summary || excerpt(r.content || "", 160),
  }));
}

export async function countPosts(store, opts = {}) {
  const base = await listPosts(store, { ...opts, limit: 100000, offset: 0 });
  return base.length;
}

/* ---------------- 分类 / 标签 ---------------- */
export async function ensureTerm(store, name, kind) {
  const clean = String(name || "").trim().slice(0, 60);
  if (!clean) return null;
  const slug = slugify(clean, kind === "tag" ? "tag" : "category");
  const found = await store.terms.findOne({ kind, slug });
  if (found) return found;
  const id = uid(12);
  await store.terms.insert({
    id,
    name: clean,
    slug,
    kind,
    description: "",
    color: "",
    parent: "",
    sort: Number((await store.db.get("SELECT COUNT(*) AS n FROM `nk_terms` WHERE `kind` = ?", [kind]))?.n || 0),
    created_at: iso(new Date()),
  });
  return store.terms.findOne({ id });
}

export async function setPostTerms(store, postId, { categories = [], tags = [] }) {
  await store.db.query("DELETE FROM `nk_post_terms` WHERE `post_id` = ?", [postId]);
  const attach = async (list, kind) => {
    for (const name of coerceList(list)) {
      const term = await ensureTerm(store, name, kind);
      if (!term) continue;
      await store.postTerms.insert({ id: uid(12), post_id: postId, term_id: term.id, kind });
    }
  };
  await attach(categories, "category");
  await attach(tags, "tag");
}

export const coerceList = (v) =>
  Array.isArray(v) ? v : String(v ?? "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);

export async function termsOfPosts(store, ids) {
  const map = new Map();
  if (!ids.length) return map;
  const ph = ids.map(() => "?").join(",");
  const rows = await store.db.all(
    `SELECT pt.\`post_id\` AS post_id, t.\`name\` AS name, t.\`slug\` AS slug, t.\`kind\` AS kind, t.\`color\` AS color
     FROM \`nk_post_terms\` pt JOIN \`nk_terms\` t ON t.\`id\` = pt.\`term_id\` WHERE pt.\`post_id\` IN (${ph})`,
    ids
  );
  for (const r of rows) {
    if (!map.has(r.post_id)) map.set(r.post_id, { categories: [], tags: [] });
    map.get(r.post_id)[r.kind === "category" ? "categories" : "tags"].push({ name: r.name, slug: r.slug, color: r.color });
  }
  return map;
}

export async function termCloud(store, kind) {
  const rows = await store.db.all(
    `SELECT t.\`id\`,t.\`name\`,t.\`slug\`,t.\`color\`,COUNT(pt.\`post_id\`) AS n
     FROM \`nk_terms\` t LEFT JOIN \`nk_post_terms\` pt ON pt.\`term_id\` = t.\`id\`
     WHERE t.\`kind\` = ? GROUP BY t.\`id\`,t.\`name\`,t.\`slug\`,t.\`color\` ORDER BY n DESC, t.\`name\` ASC`,
    [kind]
  );
  return rows.map((r) => ({ ...r, count: Number(r.n || 0) }));
}

export async function removePost(store, id) {
  await store.db.query("DELETE FROM `nk_post_terms` WHERE `post_id` = ?", [id]);
  await store.db.query("DELETE FROM `nk_comments` WHERE `target_id` = ?", [id]);
  return store.posts.remove(id);
}

/* ---------------- 说说 ---------------- */
export async function saveNote(store, id, input) {
  const row = {
    content: String(input.content || "").slice(0, 5000),
    images: JSON.stringify(coerceList(typeof input.images === "string" ? safeJson(input.images) || [] : input.images || []).filter(Boolean).slice(0, 9)),
    privacy: Number(input.privacy || 0),
    mood: input.mood || "",
    weather: input.weather || "",
    location: input.location || "",
    top: boolInt(input.top),
    allow_comment: boolInt(input.allow_comment ?? true),
    created_at: iso(input.date || new Date()),
    updated_at: iso(new Date()),
  };
  if (id) await store.notes.update(id, row);
  else id = await store.notes.insert({ id: uid(14), likes: 0, ...row });
  const note = await store.notes.findOne({ id });
  return { ...note, images: safeJson(note.images) || [], likes: Number(note.likes || 0) };
}
export async function listNotes(store, { limit = 20, offset = 0, includePrivate = false } = {}) {
  const where = includePrivate ? "" : "WHERE `privacy` = 0";
  const rows = await store.db.all(`SELECT * FROM \`nk_notes\` ${where} ORDER BY \`top\` DESC, \`created_at\` DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`);
  const withCounts = await Promise.all(
    rows.map(async (r) => {
      const n = await store.db.get("SELECT COUNT(*) AS n FROM `nk_comments` WHERE `target_id` = ? AND `status`='approved'", [r.id]);
      return { ...r, images: safeJson(r.images) || [], privacy: Number(r.privacy || 0), top: !!Number(r.top), comment_count: Number(n?.n || 0) };
    })
  );
  return withCounts;
}

/* ---------------- 友链 ---------------- */
export async function saveLink(store, id, input) {
  const row = {
    name: String(input.name || "").slice(0, 60),
    url: String(input.url || "").trim(),
    avatar: input.avatar || "",
    description: String(input.description || "").slice(0, 200),
    group_name: input.group_name || "友情链接",
    color: input.color || "",
    sort: Number(input.sort || 0) || 0,
    status: ["active", "hidden", "pending", "broken"].includes(input.status) ? input.status : "active",
    external_id: String(input.external_id || "").slice(0, 64),
    clicks: Number(input.clicks || 0) || 0,
    created_at: input.created_at || iso(new Date()),
  };
  if (id) await store.links.update(id, row);
  else id = await store.links.insert({ id: uid(12), clicks: 0, ...row });
  return store.links.findOne({ id });
}
export async function listLinks(store, { status = "active" } = {}) {
  const rows = await store.links.find(status ? { status } : {}, { sort: "sort", dir: "asc", limit: 500 });
  const grouped = new Map();
  for (const r of rows) {
    const g = r.group_name || "友情链接";
    if (!grouped.has(g)) grouped.set(g, []);
    grouped.get(g).push(r);
  }
  return { items: rows, groups: [...grouped.entries()].map(([name, links]) => ({ name, links })) };
}

/* ---------------- 评论 ---------------- */
export const COMMENT_PUBLIC_FIELDS = ["id", "target_type", "target_id", "parent_id", "author", "site", "html", "status", "is_admin", "top", "likes", "created_at", "avatar", "badge"];

export async function listComments(store, { target_type, target_id, status = "approved", limit = 200, offset = 0, order = "created_at ASC" } = {}) {
  const parts = [];
  const params = [];
  if (target_type) {
    parts.push("`target_type` = ?");
    params.push(target_type);
  }
  if (target_id) {
    parts.push("`target_id` = ?");
    params.push(target_id);
  }
  if (status && status !== "any") {
    parts.push("`status` = ?");
    params.push(status);
  }
  const where = parts.length ? "WHERE " + parts.join(" AND ") : "";
  const rows = await store.db.all(`SELECT * FROM \`nk_comments\` ${where} ORDER BY ${order} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`, params);
  return rows;
}

export async function commentTree(store, targetId, targetType = "post") {
  const rows = await listComments(store, { target_type: targetType, target_id: targetId, limit: 500 });
  const nodes = rows.map((r) => ({ ...r, children: [], likes: Number(r.likes || 0) }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const roots = [];
  for (const n of nodes) {
    const parent = n.parent_id && byId.get(n.parent_id);
    if (parent) parent.children.push(n);
    else roots.push(n);
  }
  const sortRec = (list) => {
    list.sort((a, b) => (a.top === b.top ? String(a.created_at).localeCompare(String(b.created_at)) : b.top - a.top));
    list.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return roots;
}

/* ---------------- 统计 ---------------- */
export async function stats(store) {
  // 首页 / 后台都要这套计数。原本是一条条串起来的 COUNT(*)（13 次往返），
  // 跨区域数据库上这能直接吃掉几秒首字节，因此合并为一条标量子查询；
  // 字数统计要扫描正文、语义上不能省，改为与计数并行。
  const METRICS = [
    ["posts", "SELECT COUNT(*) AS n FROM `nk_posts` WHERE `kind`='post' AND `status`='publish'"],
    ["drafts", "SELECT COUNT(*) AS n FROM `nk_posts` WHERE `kind`='post' AND `status`='draft'"],
    ["pages", "SELECT COUNT(*) AS n FROM `nk_posts` WHERE `kind`='page'"],
    ["categories", "SELECT COUNT(*) AS n FROM `nk_terms` WHERE `kind`='category'"],
    ["tags", "SELECT COUNT(*) AS n FROM `nk_terms` WHERE `kind`='tag'"],
    ["notes", "SELECT COUNT(*) AS n FROM `nk_notes`"],
    ["links", "SELECT COUNT(*) AS n FROM `nk_links` WHERE `status`='active'"],
    ["comments", "SELECT COUNT(*) AS n FROM `nk_comments`"],
    ["pending", "SELECT COUNT(*) AS n FROM `nk_comments` WHERE `status`='pending'"],
    ["spam", "SELECT COUNT(_)S n"],
    ["media", "SELECT COUNT(*) AS n FROM `nk_media`"],
    ["views", "SELECT COALESCE(SUM(`views`),0) AS n FROM `nk_posts`"],
  ];
  const out = {};
  const grab = async () => {
    const combined = "SELECT " + METRICS.map(([k, sql]) => `(${sql}) AS \`${k}\``).join(", ");
    const row = await store.db.get(combined);
    if (!row) throw new Error("stats: empty row");
    for (const [k] of METRICS) out[k] = Number(row[k] ?? 0) || 0;
  };
  const wordsJob = (async () => {
    const r = await store.db.all("SELECT `content` FROM `nk_posts` WHERE `status`='publish'");
    return (r || []).reduce((n, x) => n + countWords(x.content || ""), 0);
  })();
  try {
    await grab();
  } catch {
    // 方言差异兜底：退回逐条计数
    for (const [k, sql] of METRICS) {
      try {
        out[k] = Number((await store.db.get(sql))?.n || 0) || 0;
      } catch {
        out[k] = 0;
      }
    }
  }
  out.words = await wordsJob.catch(() => 0);
  return out;
}
export function countWords(md) {
  const text = String(md || "").replace(/```[\s\S]*?```/g, "").replace(/^---[\s\S]*?---/, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/<[^>]+>/g, "");
  const cjk = (text.match(/[\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g) || []).length;
  const latin = (text.match(/[A-Za-z0-9]+/g) || []).length;
  return cjk + latin;
}

export async function archive(store) {
  const rows = await store.db.all("SELECT SUBSTR(`date`,1,7) AS ym, COUNT(*) AS n FROM `nk_posts` WHERE `kind`='post' AND `status`='publish' GROUP BY SUBSTR(`date`,1,7) ORDER BY ym DESC");
  return rows.map((r) => ({ ym: r.ym, year: r.ym.slice(0, 4), month: r.ym, count: Number(r.n) }));
}
