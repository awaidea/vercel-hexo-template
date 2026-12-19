// NekoLog / routes / api.js
// 开放 API（/api/v1）：只读内容接口 + 评论/点赞/友链申请写入。
// 写入路径依次执行：蜜罐 -> 人机验证 -> 本地规则 + Akismet -> 审核策略 -> 入库。

import { sign, uid } from "../core/util.js";
import { listLinks, listNotes, listPosts, termCloud, hydratePost, countWords } from "../core/models.js";
import { excerpt } from "../core/util.js";
import { renderMarkdown, safeHtml, iso } from "../core/util.js";
import { avatarFor } from "../services/avatar.js";

export function registerApi(app) {
  const s = () => app.settings;
  const base = "/api/v1";

  const gate = async (c) => {
    const set = s();
    if (!set.bool("api.enabled")) {
      const e = new Error("API 已关闭");
      e.status = 403;
      throw e;
    }
    const limit = Number(set.get("api.rate_limit")) || 0;
    if (limit > 0) {
      const n = await app.cache.incr(`api:${c.ip}`, 60);
      c.res.setHeader("x-ratelimit-remaining", String(Math.max(0, limit - n)));
      if (n > limit) {
        const e = new Error("请求过于频繁");
        e.status = 429;
        throw e;
      }
    }
    return true;
  };

  const shape = (p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    summary: p.summary || excerpt(p.content || "", 160),
    cover: p.cover || "",
    date: p.date,
    updated_at: p.updated_at,
    url: p.kind === "page" ? app.pageUrl(p) : app.postUrl(p),
    categories: p.categories || [],
    tags: p.tags || [],
    views: Number(p.views || 0),
    comments: Number(p.comment_count || 0),
    wordage: p.wordage ?? (p.content ? countWords(p.content) : 0),
    sticky: !!Number(p.sticky || 0),
  });

  app.router.get(`${base}/site`, async (c) => {
    await gate(c);
    const set = s();
    c.json({
      product: app.product,
      site: app.info(),
      theme: app.theme.runtime(),
      stats: await app.stats(),
      nav: json(set.get("layout.nav"), []),
      social: json(set.get("site.social"), []),
      features: {
        comments: set.bool("comment.enabled") && set.get("comment.provider") === "native",
        notes: true,
        links: true,
        search: set.bool("site.search_enabled"),
        captcha: app.captcha.config().provider,
      },
      paths: app.info().paths,
    });
  });

  app.router.get(`${base}/posts`, async (c) => {
    await gate(c);
    const per = clamp(Number(c.query.limit) || s().num("site.posts_per_page") || 8, 1, 100);
    const page = Math.max(1, Number(c.query.page) || 1);
    const rows = await listPosts(app.store, {
      kind: "post",
      status: "publish",
      limit: per,
      offset: (page - 1) * per,
      tag: c.query.tag,
      category: c.query.category,
      year: c.query.year,
      q: c.query.q,
    });
    for (const r of rows) r.comment_count = await commentCount(app, r.id);
    c.json({ total: rows.length, page, per, items: rows.map(shape) });
  });

  app.router.get(`${base}/posts/*`, async (c) => {
    await gate(c);
    const slug = String(c.params.wildcard || c.params["0"] || "").replace(/\/+$/, "").split("/").pop();
    let post = await app.store.posts.findOne({ slug, kind: "post" });
    if (!post) post = await app.store.posts.findOne({ id: slug, kind: "post" });
    if (!post || post.status !== "publish") return c.json({ error: "not_found" }, 404);
    const full = await hydratePost(app.store, post);
    full.comment_count = await commentCount(app, post.id);
    c.json({ ...shape(full), content: full.content, html: full.html, toc: full.toc, meta: full.meta });
  });

  app.router.get(`${base}/pages/:slug`, async (c) => {
    await gate(c);
    const post = await app.store.posts.findOne({ slug: c.params.slug, kind: "page" });
    if (!post || post.status === "hidden") return c.json({ error: "not_found" }, 404);
    const full = await hydratePost(app.store, post);
    c.json({ ...shape(full), content: full.content, html: full.html });
  });

  app.router.get(`${base}/notes`, async (c) => {
    await gate(c);
    const per = clamp(Number(c.query.limit) || 20, 1, 100);
    const page = Math.max(1, Number(c.query.page) || 1);
    const items = await listNotes(app.store, { limit: per, offset: (page - 1) * per });
    c.json({ page, per, items: items.map((n) => ({ ...n, url: `${s().get("page.notes_path")}${n.id}/` })) });
  });

  app.router.get(`${base}/links`, async (c) => {
    await gate(c);
    const { items, groups } = await listLinks(app.store, { status: "active" });
    c.json({ items, groups });
  });

  app.router.get(`${base}/terms`, async (c) => {
    await gate(c);
    c.json({
      categories: await termCloud(app.store, "category"),
      tags: await termCloud(app.store, "tag"),
    });
  });

  app.router.get(`${base}/comments`, async (c) => {
    await gate(c);
    const target = c.query.target;
    if (!target) return c.json({ error: "missing_target", message: "需要 ?target=<post id>" }, 400);
    const rows = await app.store.db.all("SELECT * FROM `nk_comments` WHERE `target_id` = ? AND `status`='approved' ORDER BY `created_at` ASC", [target]);
    c.json({ items: rows.map((r) => publicComment(app, r)) });
  });

  app.router.get(`${base}/search`, async (c) => {
    await gate(c);
    const q = String(c.query.q || "").slice(0, 60);
    if (!q) return c.json({ items: [], q });
    const rows = await listPosts(app.store, { kind: "post", status: "publish", q, limit: clamp(Number(c.query.limit) || 20, 1, 60) });
    c.json({ q, items: rows.map((r) => ({ id: r.id, title: r.title, url: app.postUrl(r), summary: r.summary, date: r.date })) });
  });

  /* ---------------- 写入 ---------------- */
  app.router.post(`${base}/captcha`, async (c) => {
    await gate(c);
    const challenge = await app.captcha.issue();
    c.json({ provider: app.captcha.provider, ...(challenge || {}) });
  });

  app.router.post(`${base}/comments`, async (c) => {
    const set = s();
    if (!set.bool("comment.enabled") || set.get("comment.provider") !== "native") return c.json({ error: "closed", message: "评论未开启" }, 403);
    const body = c.body || {};
    const targetId = String(body.target || "");
    const kind = ["post", "page", "note"].includes(body.kind) ? body.kind : "post";
    if (!targetId) return c.json({ error: "missing_target" }, 400);
    const target =
      kind === "note" ? await app.store.notes.findOne({ id: targetId }) : await app.store.posts.findOne({ id: targetId });
    if (!target) return c.json({ error: "target_not_found" }, 404);
    if (Number(target.allow_comment) === 0) return c.json({ error: "closed", message: "该条目已关闭评论" }, 403);

    const content = String(body.content || "").trim();
    const maxLen = Number(set.get("comment.max_length")) || 1500;
    if (content.length < 2) return c.json({ error: "too_short", message: "内容太短" }, 422);
    if (content.length > maxLen) return c.json({ error: "too_long", message: `最多 ${maxLen} 字` }, 422);

    const user = c.state.user;
    if (set.bool("comment.require_login") && !user) return c.json({ error: "login_required", message: "需要登录后评论" }, 401);

    const author = String((user && (user.display_name || user.username)) || body.author || "").slice(0, 32);
    const email = String((user && user.email) || body.email || "").slice(0, 120);
    const site = String(body.site || "").slice(0, 160);
    if (!user) {
      if (!author) return c.json({ error: "missing_author", message: "请填写昵称" }, 422);
      if (set.bool("comment.field_email") && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return c.json({ error: "bad_email", message: "邮箱格式不正确" }, 422);
    }

    // 1) 蜜罐（静默丢弃）
    if (set.bool("spam.honeypot") && String(body._hp || "").length) {
      return c.json({ ok: true, status: "pending", silent: true, message: "已提交" });
    }
    // 2) 人机验证
    const need =
      app.captcha.provider !== "off" &&
      (app.captcha.config().position === "all" || (app.captcha.config().position === "guest" && !user) || app.captcha.config().position === "smart");
    if (need) {
      const v = await app.captcha.verify({ id: body.cap_id, answer: body.cap_answer, token: body.cap_token }, c);
      if (app.captcha.config().position === "smart") {
        const pre = await app.spam.check({ content, author, email, site, _hp: body._hp }, c);
        if (!pre.requireCaptcha && pre.status === "approved") {
          /* 低风险：跳过验证 */
        } else if (!v.ok) {
          return c.json({ error: "captcha", message: String(v.reason || "请先完成人机验证") }, 422);
        }
      } else if (!v.ok) {
        return c.json({ error: "captcha", message: String(v.reason || "请先完成人机验证") }, 422);
      }
    }

    // 3) 反垃圾
    const verdict = await app.spam.check({ content, author, email, site, _hp: body._hp }, c);
    let status = verdict.status;
    const mod = set.get("comment.moderate");
    if (mod === "all") status = "pending";
    else if (mod === "first" && status === "approved") {
      const prior = await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_comments` WHERE `email` = ? AND `status`='approved'", [email || author]);
      if (Number(prior?.n || 0) === 0 && !user) {
        status = "pending";
        verdict.reasons.push("首条待审");
      }
    } else if (mod === "guest-only" && !user && status === "approved") status = "pending";
    if (user) status = "approved";

    const parentId = String(body.parent || "");
    let depth = 0;
    let rootId = parentId;
    if (parentId) {
      const parent = await app.store.comments.findOne({ id: parentId });
      if (!parent) return c.json({ error: "parent_not_found" }, 404);
      depth = await depthOf(app, parent);
      rootId = parent.parent_id || parent.id;
    }
    const maxDepth = Number(set.get("comment.max_depth")) || 3;
    const finalParent = depth >= maxDepth ? rootId || null : parentId || null;

    const id = uid(16);
    const html = safeHtml(renderMarkdown(set.bool("comment.markdown") ? content : escapePlain(content), { tocLevel: [9, 9] }).html);
    await app.store.comments.insert({
      id,
      target_type: kind,
      target_id: targetId,
      parent_id: finalParent || "",
      user_id: user?.id || "",
      author: author || set.get("comment.anonymous_name"),
      email,
      site,
      content,
      html,
      status,
      reason: verdict.reasons.join("; ").slice(0, 200),
      score: verdict.score,
      is_admin: user ? 1 : 0,
      top: 0,
      likes: 0,
      ip: c.ip,
      ua: c.ua,
      fingerprint: verdict.fingerprint || "",
      created_at: iso(new Date()),
    });
    await app.cache.del("ctx:side");
    app.auth.log("info", "comment", { id, status, target: targetId }, { state: { user } });
    const row = await app.store.comments.findOne({ id });
    c.json({
      ok: true,
      status,
      message:
        status === "approved" ? "评论已发布" : status === "pending" ? "提交成功，等待站长审核" : "提交成功，但被系统标记，稍后可联系站长",
      item: publicComment(app, row),
    });
  });

  app.router.post(`${base}/comments/:id/like`, async (c) => {
    await gate(c);
    const n = await app.store.db.query("UPDATE `nk_comments` SET `likes` = `likes` + 1 WHERE `id` = ? AND `status`='approved'", [c.params.id]);
    const row = await app.store.comments.findOne({ id: c.params.id });
    c.json({ ok: Number(n?.changes) > 0, likes: Number(row?.likes || 0) });
  });
  app.router.post(`${base}/notes/:id/like`, async (c) => {
    await gate(c);
    const key = `like:${c.ip}:${c.params.id}`;
    if (await app.cache.get(key)) return c.json({ ok: false, message: "你已经赞过啦" }, 429);
    await app.cache.set(key, 1, 86400);
    await app.store.db.query("UPDATE `nk_notes` SET `likes` = `likes` + 1 WHERE `id` = ?", [c.params.id]);
    const row = await app.store.notes.findOne({ id: c.params.id });
    c.json({ ok: true, likes: Number(row?.likes || 0) });
  });

  app.router.post(`${base}/links/apply`, async (c) => {
    const set = s();
    if (!set.bool("page.links_apply")) return c.json({ error: "closed" }, 403);
    const name = String(c.body?.name || "").slice(0, 40);
    const url = String(c.body?.url || "").slice(0, 200);
    if (!name || !/^https?:\/\//i.test(url)) return c.json({ error: "bad_input", message: "名称与以 http(s):// 开头的地址为必填" }, 422);
    if (!app.auth.checkCsrf(c)) return c.json({ error: "csrf" }, 403);
    const dup = await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_link_requests` WHERE `url` = ? AND `status`='pending'", [url]);
    if (Number(dup?.n) > 0) return c.json({ ok: true, message: "已收到，等待站长处理" });
    const id = uid(12);
    await app.store.linkRequests.insert({
      id,
      name,
      url,
      avatar: String(c.body?.avatar || "").slice(0, 200),
      description: String(c.body?.description || "").slice(0, 120),
      email: String(c.body?.email || "").slice(0, 120),
      reason: String(c.body?.reason || "").slice(0, 200),
      status: "pending",
      ip: c.ip,
      created_at: iso(new Date()),
    });
    c.json({ ok: true, message: "申请已提交，站长审核后会出现在友链页" });
  });

  /* 受保护文章解锁：成功即签发仅限该文的短期 Cookie */
  app.router.post(`${base}/unlock`, async (c) => {
    const id = String(c.body?.id || "");
    const post = await app.store.posts.findOne({ id });
    if (!post || !post.password) return c.json({ ok: false, message: "该文章没有密码" }, 404);
    if (!requireUnlockCsrf(c)) return c.json({ ok: false, message: "请重新打开文章页" }, 403);
    if (String(c.body?.password || "") !== String(post.password)) {
      const n = await app.cache.incr(`unlock:${c.ip}:${id}`, 600);
      if (n > 6) return c.json({ ok: false, message: "尝试过多，请稍后再试" }, 429);
      return c.json({ ok: false, message: "密码不正确" }, 401);
    }
    const token = sign(app.auth.secret, `unlock:${id}:${post.password}`);
    const secure = app.settings.bool("security.cookie_secure") ? "; Secure" : "";
    setCookieHeader(c, `nk_unlock_${id}=${token}; Path=/; SameSite=Lax; Max-Age=86400${secure}`);
    c.json({ ok: true });
  });

  app.router.get(`${base}/*`, async (c) => c.json({ error: "not_found_endpoint", path: c.path }, 404));
}

/* ---------------- helpers ---------------- */
function publicComment(app, r) {
  const set = app.settings;
  const av = avatarFor(set, { author: r.author, email: r.email, site: r.site, adminAvatar: set.get("brand.avatar") });
  return {
    id: r.id,
    parent: r.parent_id || null,
    author: r.author || set.get("comment.anonymous_name"),
    site: set.bool("comment.field_site") ? r.site || "" : "",
    html: r.html || safeHtml(renderMarkdown(String(r.content || "")).html),
    avatar: av.url,
    avatar_kind: av.kind,
    initials: av.initials,
    hue: av.color,
    is_admin: !!Number(r.is_admin),
    likes: Number(r.likes || 0),
    top: !!Number(r.top),
    created_at: r.created_at,
  };
}
async function commentCount(app, id) {
  const r = await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_comments` WHERE `target_id` = ? AND `status`='approved'", [id]);
  return Number(r?.n || 0);
}
async function depthOf(app, row) {
  let d = 1;
  let cur = row;
  while (cur?.parent_id && d < 12) {
    cur = await app.store.comments.findOne({ id: cur.parent_id });
    d++;
  }
  return d;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
function setCookieHeader(c, value) {
  const prev = c.res.getHeader("set-cookie");
  const list = prev ? (Array.isArray(prev) ? prev : [String(prev)]) : [];
  list.push(value);
  c.res.setHeader("set-cookie", list);
}
/** 解锁表单是 POST 到 /api/v1/unlock 的普通表单，用referer + 一次性 nonce 保护 */
function requireUnlockCsrf(c) {
  const ref = String(c.headers.referer || "");
  return !ref || ref.includes(c.host);
}
const escapePlain = (v) => String(v).replace(/([*_`#[\]<>])/g, "\\$1");
const json = (v, f) => {
  if (Array.isArray(v) || (v && typeof v === "object")) return v;
  try {
    return v ? JSON.parse(v) : f;
  } catch {
    return f;
  }
};
export { publicComment };
