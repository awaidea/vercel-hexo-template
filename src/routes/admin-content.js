// NekoLog / routes / admin-content.js
// 后台内容管理：文章/页面、说说、友链、评论、媒体。路径前缀取 security.admin_path。

import { boolInt, coerceList, countWords, listPosts, removePost, saveLink, saveNote, savePost } from "../core/models.js";
import { esc, escAttr, fmtDate, iso, renderMarkdown, safeHtml, uid } from "../core/util.js";
import { adminShell, table } from "../views/admin.js";
import { commentsAdmin, editor, linksAdmin, mediaAdmin, noteEditor } from "../views/admin-content.js";
import { icon } from "../views/icons.js";

export function registerContent(app, base) {
  const R = () => app.settings.get("security.admin_path") || "/admin";
  const alias = (path) => {
    // 端点同时注册在配置入口与 /admin 默认入口下，页面自身提交与前端 fetch 均可用
    if (path !== base && path.startsWith(base)) return [path, "/admin" + path.slice(base.length)];
    return [path];
  };
  const s = () => app.settings;
  const touch = async () => {
    await app.cache.del("ctx:side");
    await app.cache.del("ctx:stats");
  };
  const csrf = (c) => {
    if (!app.auth.checkCsrf(c)) {
      const e = new Error("CSRF 校验失败，请刷新页面重试");
      e.status = 403;
      throw e;
    }
  };

  /* ---------------- 文章 / 页面 ---------------- */
  app.router.get(`${base}/content`, { auth: true, session: true }, async (c) => {
    const kind = ["post", "page"].includes(c.query.type) ? c.query.type : "post";
    const status = c.query.status || "any";
    const rows = await listPosts(app.store, { kind, status: status === "any" ? "any" : status, limit: 200, order: "`date` DESC" });
    const body = `<div class="toolbar"><a class="primary btn" href="${escAttr(R())}/content/new?type=${kind}">${icon("add")}新建${kind === "page" ? "页面" : "文章"}</a>
      <div class="tabbar inline"><a class="${!c.query.status || c.query.status === "any" ? "on" : ""}" href="?type=${kind}">全部</a><a class="${c.query.status === "publish" ? "on" : ""}" href="?type=${kind}&status=publish">已发布</a><a class="${c.query.status === "draft" ? "on" : ""}" href="?type=${kind}&status=draft">草稿</a><a class="${c.query.status === "hidden" ? "on" : ""}" href="?type=${kind}&status=hidden">隐藏</a></div>
      <input class="search" placeholder="筛选标题" data-filter-row></div>
      ${table({
        app,
        rows,
        base: R(),
        cols: [
          { label: "标题", key: "title", render: (r) => `<a href="${escAttr(`${R()}/edit/${r.id}`)}"><b>${esc(r.title)}</b></a><br><small class="mono">/${escAttr(r.slug)}/ · ${Number(r.views) || 0} 浏览${Number(r.password) || r.password ? " · 🔒" : ""}</small>` },
          { label: "分类/标签", key: "t", render: (r) => `<span class="mono small">${esc((r.categories || []).map((x) => x.name).join(" / "))}</span><br><span class="mono small">${esc((r.tags || []).map((x) => `#${x.name}`).join(" "))}</span>` },
          { label: "状态", key: "status", render: (r) => `<span class="st ${esc(r.status)}" data-status="${escAttr(r.id)}">${esc(r.status)}</span>` },
          { label: "日期", key: "date", cls: "time", render: (r) => esc(fmtDate(r.date, "YYYY-MM-DD HH:mm")) },
          { label: "字数", key: "w", cls: "num", render: (r) => String(countWords(r.content || "")) },
        ],
        actions: [
          { id: "open", icon: "edit", label: "编辑", href: (r) => `${R()}/edit/${r.id}` },
          { id: "toggle", icon: "flip_to_front", label: "切换状态", cls: "warn" },
          { id: "del", icon: "delete", label: "删除", cls: "danger", confirm: "删除后不可恢复，继续？" },
        ],
        empty: "还没有内容，去「工具」导入 Hexo 或直接新建",
      })}`;
    c.html(adminShell({ c, app, title: kind === "page" ? "自定义页面" : "文章", section: "content", body, wide: true, tabs: tabs(app, kind) }));
  });

  app.router.get(`${base}/content/new`, { auth: true, session: true }, async (c) => {
    const kind = c.query.type === "page" ? "page" : "post";
    const media = await app.store.media.find({}, { limit: 60 });
    c.html(
      adminShell({
        c,
        app,
        title: kind === "page" ? "新建页面" : "新建文章",
        section: "content",
        body: editor({ app, kind, post: { kind, status: "draft", date: iso(new Date()), allow_comment: 1 }, mediaPicker: media }),
        wide: true,
      })
    );
  });

  app.router.get(`${base}/edit/:id`, { auth: true, session: true }, async (c) => {
    const post = await app.store.posts.findOne({ id: c.params.id });
    if (!post) return c.redirect(`${R()}/content`);
    const [media, terms] = await Promise.all([app.store.media.find({}, { limit: 60 }), termsOf(app, post.id)]);
    c.html(
      adminShell({
        c,
        app,
        title: `编辑：${post.title}`,
        section: "content",
        body: editor({ app, kind: post.kind, post: { ...post, ...terms, meta: jsonOr(post.meta) }, mediaPicker: media }),
        wide: true,
      })
    );
  });

  app.router.post(`${base}/edit/:id`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const input = formPost(c);
    const saved = await savePost(app.store, c.params.id, input, { authorId: c.state.user?.id });
    await touch();
    await app.auth.log("info", "post.update", { id: saved.id, slug: saved.slug }, c);
    c.html(JSON.stringify({ ok: true, id: saved.id, slug: saved.slug, url: saved.kind === "page" ? app.pagePath(saved) : app.postPath(saved) }), 200, "application/json");
  });

  app.router.post(`${base}/content/save`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const input = formPost(c);
    const saved = await savePost(app.store, input.id || null, input, { authorId: c.state.user?.id });
    await touch();
    await app.auth.log("info", input.id ? "post.update" : "post.create", { id: saved.id, slug: saved.slug, kind: saved.kind }, c);
    c.redirect(`${R()}/edit/${saved.id}`);
  });

  app.router.post(`${base}/content/delete`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const gone = await app.store.posts.findOne({ id: String(c.body.id || "") });
    await removePost(app.store, String(c.body.id || ""));
    await touch();
    await app.auth.log("warn", "post.delete", { id: gone?.id, slug: gone?.slug }, c);
    c.json({ ok: true });
  });
  app.router.post(`${base}/content/toggle`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const id = String(c.body.id || "");
    const row = await app.store.posts.findOne({ id });
    if (!row) return c.json({ ok: false }, 404);
    const order = ["draft", "publish", "hidden"];
    const next = order[(order.indexOf(row.status) + 1) % order.length];
    await app.store.posts.update(id, { status: next });
    await touch();
    c.json({ ok: true, status: next });
  });

  /* ---------------- 说说 ---------------- */
  app.router.get(`${base}/notes`, { auth: true, session: true }, async (c) => {
    const { listNotes } = await import("../core/models.js");
    const notes = await listNotes(app.store, { limit: 100, includePrivate: true });
    const current = c.query.id ? notes.find((n) => n.id === c.query.id) : null;
    c.html(adminShell({ c, app, title: "说说", section: "content", body: noteEditor({ app, note: current, notes }), wide: true }));
  });
  app.router.post(`${base}/notes/save`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const noteId = String(c.body.id || "");
    await saveNote(app.store, noteId || null, { ...c.body, images: coerceList(c.body.images) });
    await touch();
    await app.auth.log("info", noteId ? "note.update" : "note.create", { id: noteId || "new" }, c);

    c.redirect(`${R()}/notes`);
  });
  app.router.post(`${base}/notes/delete`, { auth: true, session: true }, async (c) => {
    csrf(c);
    await app.auth.log("warn", "note.delete", { id: String(c.body.id || "") }, c);
    await app.store.notes.remove(String(c.body.id || ""));
    await app.store.db.query("DELETE FROM `nk_comments` WHERE `target_type`='note' AND `target_id` = ?", [String(c.body.id || "")]);
    await touch();
    c.json({ ok: true });
  });

  /* ---------------- 友链 ---------------- */
  const linksPage = async (c, extra = {}) => {
    const { listLinks } = await import("../core/models.js");
    const [all, requests] = await Promise.all([
      listLinks(app.store, {}),
      app.store.linkRequests.find({ status: "pending" }, { limit: 100, sort: "created_at", dir: "desc" }),
    ]);
    return adminShell({ c, app, title: "友情链接", section: "content", body: linksAdmin({ c, app, links: all.items, requests, ...extra }), wide: true });
  };

  /** 表单参数 -> Qexo 客户端；token 传掩码表示沿用已保存的值 */
  const qexoFrom = async (c) => {
    const { Qexo, normalizeEndpoint } = await import("../services/qexo.js");
    const saved = String(app.settings.get("qexo.token") || "");
    const sent = String(c.body?.token ?? "").trim();
    return new Qexo({
      endpoint: normalizeEndpoint(String(c.body?.endpoint || app.settings.get("qexo.endpoint") || "")),
      token: !sent || /^•+$/.test(sent) ? saved : sent,
      cache: app.cache,
      cacheTtl: Number(c.body?.cache_secs ?? app.settings.get("qexo.cache_secs")) || 0,
    });
  };

  app.router.get(`${base}/links`, { auth: true, session: true }, async (c) => {
    c.html(await linksPage(c));
  });

  /* ---------------- Qexo 友链：连通性 / 预览差异 / 执行导入 ---------------- */
  app.router.post(`${base}/links/qexo/test`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const q = await qexoFrom(c);
    if (!q.configured) return c.html(await linksPage(c, { err: "请先填写 Qexo 端点" }), 400);
    const r = await q.ping();
    return r.ok
      ? c.html(await linksPage(c, { ok: `连接成功：${r.endpoint} · Qexo 侧 ${r.posts ?? "?"} 篇文章` }))
      : c.html(await linksPage(c, { err: `连接失败：${r.error}` }), 502);
  });

  app.router.post(`${base}/links/qexo/preview`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const q = await qexoFrom(c);
    if (!q.configured) return c.html(await linksPage(c, { err: "请先填写 Qexo 端点" }), 400);
    const includeHidden = String(c.body?.include_hidden) === "1" && Boolean(q.token);
    const r = await q.listFriends({ includeHidden, force: String(c.body?.force) === "1" });
    if (!r.friends.length) return c.html(await linksPage(c, { err: `拉取失败：${r.error || r.msg || "没有取到任何友链"}` }), 502);
    const { planImport } = await import("../services/link-sync.js");
    const plan = await planImport(app.store, r.friends, {
      mode: c.body?.mode === "merge" ? "merge" : "create",
      group: String(c.body?.group || app.settings.get("qexo.group_name") || "友情链接"),
      includeHidden,
      sort: String(c.body?.by_time) === "1",
    });
    return c.html(await linksPage(c, { preview: { ...plan, source: r.source, fetchedAt: r.fetchedAt, total: r.friends.length, includeHidden } }));
  });

  app.router.post(`${base}/links/qexo/apply`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const q = await qexoFrom(c);
    if (!q.configured) return c.html(await linksPage(c, { err: "请先填写 Qexo 端点" }), 400);
    const includeHidden = String(c.body?.include_hidden) === "1" && Boolean(q.token);
    const r = await q.listFriends({ includeHidden, force: true });
    if (!r.friends.length) return c.html(await linksPage(c, { err: `拉取失败：${r.error || "没有取到任何友链"}` }), 502);
    const { planImport, applyImport } = await import("../services/link-sync.js");
    const plan = await planImport(app.store, r.friends, {
      mode: c.body?.mode === "merge" ? "merge" : "create",
      group: String(c.body?.group || app.settings.get("qexo.group_name") || "友情链接"),
      includeHidden,
      sort: String(c.body?.by_time) === "1",
    });
    const done = await applyImport(app.store, plan);
    await touch();
    await app.auth.log("info", "links.qexo.import", { endpoint: q.endpoint, mode: plan.mode, created: done.created, updated: done.updated, skipped: done.skipped }, c);
    return c.html(
      await linksPage(c, {
        ok: `导入完成：新增 ${done.created} 条、更新 ${done.updated} 条、跳过 ${done.skipped} 条${done.failed ? `、失败 ${done.failed} 条` : ""}（源站共 ${r.friends.length} 条）`,
        lines: done.log,
      })
    );
  });
  app.router.post(`${base}/links/save`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const linkId = String(c.body.id || "");
    await saveLink(app.store, linkId || null, c.body);
    await touch();
    await app.auth.log("info", linkId ? "link.update" : "link.create", { id: linkId || "new", url: String(c.body.url || "") }, c);
    c.redirect(`${R()}/links`);
  });
  app.router.post(`${base}/links/delete`, { auth: true, session: true }, async (c) => {
    csrf(c);
    await app.store.links.remove(String(c.body.id || ""));
    await touch();
    await app.auth.log("warn", "link.delete", { id: String(c.body.id || "") }, c);
    c.json({ ok: true });
  });
  app.router.post(`${base}/links/request`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const id = String(c.body.id || "");
    const action = String(c.body.action || "accept");
    const req = await app.store.linkRequests.findOne({ id });
    if (!req) return c.json({ ok: false }, 404);
    if (action === "accept") {
      await saveLink(app.store, null, { name: req.name, url: req.url, avatar: req.avatar, description: req.description, status: "active" });
    }
    await app.store.linkRequests.update(id, { status: action === "accept" ? "approved" : "rejected" });
    await touch();
    c.json({ ok: true });
  });

  /* ---------------- 评论 ---------------- */
  app.router.get(`${base}/comments`, { auth: true, session: true }, async (c) => {
    const status = ["pending", "approved", "spam", "junk", "any"].includes(c.query.status) ? c.query.status : "pending";
    const where = status === "any" ? "" : "WHERE `status` = ?";
    const params = status === "any" ? [] : [status];
    const rows = await app.store.db.all(`SELECT * FROM \`nk_comments\` ${where} ORDER BY \`created_at\` DESC LIMIT 300`, params);
    const counts = {};
    for (const st of ["pending", "approved", "spam", "junk"]) {
      counts[st] = Number((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_comments` WHERE `status` = ?", [st]))?.n || 0);
    }
    counts.any = Number((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_comments`"))?.n || 0);
    const items = await Promise.all(
      rows.map(async (r) => ({
        ...r,
        target_title: (await app.store.posts.findOne({ id: r.target_id }))?.title || (await app.store.notes.findOne({ id: r.target_id }))?.content?.slice(0, 30) || r.target_id,
        target_link: await targetLink(app, r),
      }))
    );
    c.html(
      adminShell({
        c,
        app,
        title: "评论",
        section: "comment",
        body: commentsAdmin({ app, items, counts, filter: status }),
        wide: true,
      })
    );
  });
  app.router.post(`${base}/comments/status`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const ids = coerceList(c.body.ids || c.body.id).filter(Boolean);
    const status = ["pending", "approved", "spam", "junk"].includes(String(c.body.status)) ? String(c.body.status) : "approved";
    if (!ids.length) return c.json({ ok: false }, 400);
    await app.store.db.query(`UPDATE \`nk_comments\` SET \`status\` = ? WHERE \`id\` IN (${ids.map(() => "?").join(",")})`, [status, ...ids]);
    await touch();
    await app.auth.log("info", "comment.moderate", { status, count: ids.length }, c);
    c.json({ ok: true, count: ids.length });
  });
  app.router.post(`${base}/comments/delete`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const id = String(c.body.id || "");
    await app.store.db.query("DELETE FROM `nk_comments` WHERE `id` = ? OR `parent_id` = ?", [id, id]);
    await touch();
    await app.auth.log("warn", "comment.delete", { id }, c);
    c.json({ ok: true });
  });
  app.router.post(`${base}/comments/reply`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const parent = await app.store.comments.findOne({ id: String(c.body.parent || "") });
    if (!parent) return c.redirect(`${R()}/comments`);
    const content = String(c.body.content || "").trim();
    if (!content) return c.redirect(`${R()}/comments`);
    const user = c.state.user;
    await app.store.comments.insert({
      id: uid(16),
      target_type: parent.target_type,
      target_id: parent.target_id,
      parent_id: parent.id,
      user_id: user?.id || "",
      author: user?.display_name || user?.username || "站长",
      email: user?.email || "",
      site: "",
      content,
      html: safeHtml(renderMarkdown(content, { tocLevel: [9, 9] }).html),
      status: "approved",
      reason: "",
      score: 0,
      is_admin: 1,
      top: 0,
      likes: 0,
      ip: c.ip,
      ua: c.ua,
      fingerprint: "",
      created_at: iso(new Date()),
    });
    await touch();
    c.redirect(`${R()}/comments?status=approved`);
  });

  /* ---------------- 媒体 ---------------- */
  app.router.get(`${base}/media`, { auth: true, session: true }, async (c) => {
    const [items, storage] = await Promise.all([app.store.media.find({}, { limit: 240, sort: "created_at" }), app.storage.stats()]);
    c.html(adminShell({ c, app, title: "媒体库", section: "content", body: mediaAdmin({ app, items, storage }), wide: true }));
  });
  app.router.post(`${base}/media/upload`, { auth: true, session: true }, async (c) => {
    csrf(c);
    if (!c.files.length) return c.redirect(`${R()}/media`);
    const out = [];
    for (const f of c.files) {
      try {
        out.push(await app.storage.put(f));
      } catch (err) {
        await app.auth.log("warn", "media.fail", { name: f.filename, error: String(err.message) }, c);
      }
    }
    await app.auth.log("info", "media.upload", { count: out.length }, c);
    c.html(JSON.stringify({ ok: true, files: out }), 200, "application/json");
  });
  app.router.post(`${base}/media/delete`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const id = String(c.body.id || "");
    const row = await app.store.media.findOne({ id });
    await app.storage.remove(id);
    if (row?.object_key) app.purgeMedia?.(row.object_key);
    c.json({ ok: true });
  });

  /* ---------------- 后台内部 JSON 接口 ---------------- */
  app.router.get(`${base}/api/media`, { auth: true, session: true }, async (c) => {
    const items = await app.store.media.find({}, { limit: 400 });
    c.json({ items });
  });
  app.router.get(`${base}/api/links/:id`, { auth: true, session: true }, async (c) => {
    const row = await app.store.links.findOne({ id: c.params.id });
    c.json(row || {}, row ? 200 : 404);
  });
  app.router.post(`${base}/links/color`, { auth: true, session: true }, async (c) => {
    csrf(c);
    await app.store.links.update(String(c.body.id || ""), { color: String(c.body.color || "").slice(0, 24) });
    c.json({ ok: true });
  });
  app.router.post(`${base}/links/sort`, { auth: true, session: true }, async (c) => {
    csrf(c);
    await app.store.links.update(String(c.body.id || ""), { sort: Number(c.body.sort) || 0 });
    await touch();
    c.json({ ok: true });
  });
  app.router.post(`${base}/terms/delete`, { auth: true, session: true }, async (c) => {
    csrf(c);
    const id = String(c.body.id || "");
    await app.store.db.query("DELETE FROM `nk_post_terms` WHERE `term_id` = ?", [id]);
    await app.store.terms.remove(id);
    await touch();
    await app.auth.log("warn", "term.delete", { id }, c);
    c.json({ ok: true });
  });
}

/* 未使用的导入占位（保留 hydrate 能力给后续批量重导入） */

/* ---------------- 辅助 ---------------- */
function tabs(app, kind) {
  const base = app.settings.get("security.admin_path") || "/admin";
  return [
    { label: "文章", href: `${base}/content?type=post`, on: kind === "post" },
    { label: "页面", href: `${base}/content?type=page`, on: kind === "page" },
    { label: "分类标签", href: `${base}/terms` },
    { label: "说说", href: `${base}/notes` },
    { label: "友链", href: `${base}/links` },
    { label: "媒体库", href: `${base}/media` },
  ];
}
function formPost(c) {
  const b = c.body || {};
  let meta = b.meta ? jsonOr(b.meta) : {};
  if (typeof meta === "string") meta = {};
  // 复选框语义：表单用 _controls 声明包含哪些开关——声明了却没出现即"取消勾选"(0)；
  // 完全没声明（脚本 / 接口创建）则传 undefined，交给模型层默认值。
  const declared = new Set(String(b._controls || "").split(",").map((x) => x.trim()).filter(Boolean));
  const flag = (name) => {
    if (b[name] !== undefined) return boolInt(b[name]);
    if (declared.has(name)) return 0;
    return undefined;
  };
  const sticky = flag("sticky");
  return {
    ...b,
    kind: b.kind === "page" ? "page" : "post",
    status: ["publish", "draft", "hidden"].includes(b.status) ? b.status : "draft",
    date: b.date ? new Date(b.date).toISOString() : b.date,
    categories: coerceList(b.categories),
    tags: coerceList(b.tags),
    allow_comment: flag("allow_comment"),
    allow_ping: flag("allow_ping"),
    sticky,
    featured: flag("featured"),
    meta: JSON.stringify({ ...meta, sticky: sticky === 1 ? true : meta.sticky }),
    fmt: b.fmt === "html" ? "html" : "markdown",
  };
}
async function termsOf(app, postId) {
  const rows = await app.store.db.all(
    "SELECT t.`name`, t.`slug`, t.`kind` FROM `nk_post_terms` pt JOIN `nk_terms` t ON t.`id` = pt.`term_id` WHERE pt.`post_id` = ?",
    [postId]
  );
  return {
    categories: rows.filter((r) => r.kind === "category"),
    tags: rows.filter((r) => r.kind === "tag"),
  };
}
const jsonOr = (v) => {
  if (v && typeof v === "object") return v;
  try {
    return JSON.parse(String(v || "{}"));
  } catch {
    return {};
  }
};
async function targetLink(app, row) {
  if (row.target_type === "note") return `${app.settings.get("page.notes_path")}${row.target_id}`;
  const post = await app.store.posts.findOne({ id: row.target_id });
  if (!post) return "#";
  return post.kind === "page" ? app.pagePath(post) : app.postPath(post);
}
