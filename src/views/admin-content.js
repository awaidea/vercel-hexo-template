// NekoLog / views / admin-content.js
// 内容编辑界面：文章/页面编辑器、说说、友链、媒体库、评论审核、用户与令牌。

import { esc, escAttr, fmtDate } from "../core/util.js";

/* ---------------- 文章 / 页面编辑器 ---------------- */
export function editor({ app, post = {}, kind = "post", mediaPicker = [] }) {
  const v = (k, d = "") => escAttr(post?.[k] ?? d);
  const p = post || {};
  const meta = p.meta || {};
  const cats = (p.categories || []).map((x) => x.name).join(", ");
  const tags = (p.tags || []).map((x) => x.name).join(", ");
  const link = p.id ? app.postUrl({ ...p, kind: "post" }) : "";
  return `<form class="editor" method="post" action="" data-editor data-id="${v("id")}">
    <input type="hidden" name="kind" value="${esc(kind)}">
    <input type="hidden" name="_controls" value="allow_comment,allow_ping,sticky,featured">
    <div class="ed-main">
      <input class="ed-title" name="title" placeholder="标题" value="${v("title")}" required>
      <div class="ed-bar">
        <label class="inline">路径 <input name="slug" value="${v("slug")}" placeholder="留空自动取标题"></label>
        <label class="inline">状态
          <select name="status">${["publish", "draft", "hidden"].map((x) => `<option value="${x}" ${p.status === x ? "selected" : ""}>${{ publish: "发布", draft: "草稿", hidden: "隐藏" }[x]}</option>`).join("")}</select>
        </label>
        <label class="inline">日期 <input type="datetime-local" name="date" value="${v("date", "").slice(0, 16)}"></label>
        <span class="grow"></span>
        <button type="button" class="mini" data-act="preview">${icon("visibility")}预览</button>
      </div>
      <div class="md-tools">
        ${[
          ["bold", "加粗", "**文本**"],
          ["italic", "斜体", "*文本*"],
          ["title", "二级标题", "## 标题\n"],
          ["link", "链接", "[文字](https://)"],
          ["image", "图片", "![](https://)"],
          ["code", "行内代码", "`code`"],
          ["data_object", "代码块", "```js\n\n```"],
          ["format_quote", "引用", "> 引用"],
          ["list", "无序列表", "- 项目\n"],
          ["format_list_numbered", "有序列表", "1. 项目\n"],
          ["horizontal_rule", "分割线", "\n---\n"],
          ["more", "摘要分隔", "\n<!-- more -->\n"],
          ["table Chart", "表格", "\n| A | B |\n|---|---|\n| 1 | 2 |\n"],
        ]
          .map(([i, t, snippet]) => `<button type="button" class="tool" title="${escAttr(t)}" data-wrap="${escAttr(snippet)}">${icon(i)}</button>`)
          .join("")}
        <span class="grow"></span>
        <button type="button" class="tool" title="从媒体库插入" data-act="pick-image">${icon("perm_media")}</button>
        <span class="ed-count" data-count>0 字</span>
      </div>
      <textarea class="ed-content" name="content" placeholder="支持 Markdown 与 HTML（会经白名单清洗）">${esc(p.content || "")}</textarea>
      <div class="ed-preview" data-preview hidden></div>
    </div>
    <aside class="ed-side">
      <section><h3><i class="ms">tune</i>发布</h3>
        <label>摘要 <textarea name="summary" rows="3" placeholder="留空则取正文开头">${esc(p.summary || "")}</textarea></label>
        <label>分类 <input name="categories" value="${escAttr(cats)}" placeholder="逗号分隔"></label>
        <label>标签 <input name="tags" value="${escAttr(tags)}" placeholder="逗号分隔"></label>
        <label>封面 <input name="cover" value="${v("cover")}" placeholder="图片地址或从媒体库选择" data-field="cover"><button type="button" class="mini" data-act="pick-cover">${icon("add_a_photo")}</button></label>
        <label>强调色 <input name="color" type="color" value="${v("color", "#6750a4")}"></label>
        <label>访问密码 <input name="password" value="${v("password")}" placeholder="留空不设密码"></label>
      </section>
      <section><h3><i class="ms">toggle_on</i>行为</h3>
        ${switchOf("allow_comment", "允许评论", p.allow_comment)}
        ${switchOf("sticky", "首页置顶", meta.sticky || p.sticky)}
        ${switchOf("featured", "精选", p.featured)}
        ${switchOf("allow_ping", "接受 Pingback", p.allow_ping)}
      </section>
      <section><h3><i class="ms">code</i>高级</h3>
        <label>布局 <select name="layout"><option value="">默认</option>${["doc", "plain", "wide", "note", "photos"].map((x) => `<option ${p.layout === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label>格式 <select name="fmt"><option value="markdown" ${p.fmt !== "html" ? "selected" : ""}>Markdown</option><option value="html" ${p.fmt === "html" ? "selected" : ""}>HTML</option></select></label>
        <label>扩展 meta (JSON) <textarea name="meta" rows="4" placeholder='{"toc":true,"cover":"..."}'>${esc(JSON.stringify(meta, null, meta.__hexo_raw ? 0 : 1))}</textarea></label>
        ${p.id ? `<label>当前地址 <input readonly value="${escAttr(link)}"></label>` : ""}
      </section>
      <div class="ed-actions">
        ${p.id ? `<button type="button" class="ghost danger" data-act="delete" data-id="${v("id")}">${icon("delete")}删除</button>` : ""}
        <button type="submit" class="primary">${icon("save")}保存</button>
      </div>
    </aside>
    ${mediaPicker.length ? `<datalist id="media-list">${mediaPicker.map((m) => `<option value="${escAttr(m.public_url)}">${esc(m.name)}</option>`).join("")}</datalist>` : ""}
  </form>`;
}
const icon = (n) => `<i class="ms">${esc(n)}</i>`;
const switchOf = (name, label, on) =>
  `<label class="sw"><input type="checkbox" name="${name}" value="1" ${Number(on) || on === true ? "checked" : ""}><span>${esc(label)}</span></label>`;

/* ---------------- 说说编辑 ---------------- */
export function noteEditor({ app, note = null, notes = [] }) {
  const base = app.settings.get("security.admin_path") || "/admin";
  return `<div class="split">
    <form class="panel" method="post" action="${escAttr(base)}/notes/save" data-note-form>
      <input type="hidden" name="id" value="${escAttr(note?.id || "")}">
      <h2><i class="ms">chat_bubble</i>${note ? "编辑说说" : "发一条说说"}</h2>
      <label>内容 <textarea name="content" rows="5" placeholder="Markdown 可用" required>${esc(note?.content || "")}</textarea></label>
      <label>图片（每行一个地址） <textarea name="images" rows="3">${esc((note?.images || []).join("\n"))}</textarea></label>
      <div class="row3">
        <label>日期 <input type="datetime-local" name="date" value="${escAttr((note?.created_at || "").slice(0, 16))}"></label>
        <label>可见性 <select name="privacy">${[0, 1, 2].map((x) => `<option value="${x}" ${Number(note?.privacy) === x ? "selected" : ""}>${["公开", "私密", "仅登录"][x]}</option>`).join("")}</select></label>
        <label>心情 <input name="mood" value="${escAttr(note?.mood || "")}" placeholder="可选"></label>
      </div>
      <div class="row3">
        <label>天气 <input name="weather" value="${escAttr(note?.weather || "")}"></label>
        <label>位置 <input name="location" value="${escAttr(note?.location || "")}"></label>
        <label class="sw"><input type="checkbox" name="top" value="1" ${Number(note?.top) ? "checked" : ""}><span>置顶</span></label>
      </div>
      <div class="row"><button class="primary" type="submit">${icon("save")}保存</button>${note ? `<a class="ghost" href="${escAttr(base)}/notes">取消</a>` : ""}</div>
    </form>
    <section class="panel">
      <h2><i class="ms">stream</i>时间轴 <span class="count">${notes.length}</span></h2>
      <ul class="note-list">${notes
        .map(
          (n) => `<li class="${Number(n.privacy) ? "private" : ""}">
            <a href="${escAttr(`${base}/notes/${n.id}`)}">${esc(String(n.content || "").replace(/[#*>`]/g, "").slice(0, 90)) || "（空）"}</a>
            <span>${fmtDate(n.created_at, "MM-DD HH:mm")}${Number(n.privacy) ? " · " + ["", "私密", "仅登录"][Number(n.privacy)] : ""}</span>
          </li>`
        )
        .join("")}</ul>
    </section>
  </div>`;
}

/* ---------------- 友链 ---------------- */
export function linksAdmin({ app, links, requests }) {
  const base = app.settings.get("security.admin_path") || "/admin";
  return `<div class="split">
    <form class="panel" method="post" action="${escAttr(base)}/links/save">
      <input type="hidden" name="id" value="${escAttr("")}">
      <h2><i class="ms">handshake</i>新增友链</h2>
      <label>名称 <input name="name" required maxlength="40"></label>
      <label>地址 <input name="url" type="url" placeholder="https://" required></label>
      <label>Logo <input name="avatar" type="url" placeholder="https://"></label>
      <label>简介 <input name="description" maxlength="80"></label>
      <div class="row3">
        <label>分组 <input name="group_name" value="友情链接" maxlength="20"></label>
        <label>排序 <input name="sort" type="number" value="0"></label>
        <label>状态 <select name="status">${["active", "hidden", "pending", "broken"].map((x) => `<option>${x}</option>`).join("")}</select></label>
      </div>
      <button class="primary" type="submit">${icon("save")}保存</button>
    </form>
    <section class="panel">
      <h2><i class="ms">inbox</i>待审申请 <span class="count">${requests.length}</span></h2>
      ${requests.length ? `<table class="tbl"><tbody>${requests
          .map(
            (r) => `<tr><td><b>${esc(r.name)}</b><br><a class="mono" href="${escAttr(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a></td>
            <td class="time">${fmtDate(r.created_at, "MM-DD")}</td>
            <td class="acts">
              <button class="mini ok" data-action="req-accept" data-id="${escAttr(r.id)}">${icon("check")}通过</button>
              <button class="mini danger" data-action="req-reject" data-id="${escAttr(r.id)}">${icon("close")}拒绝</button>
            </td></tr>`
          )
          .join("")}</tbody></table>` : `<p class="empty">暂无待审申请</p>`}
    </section>
  </div>
  <section class="panel">
    <h2><i class="ms">list</i>全部友链</h2>
    <table class="tbl"><thead><tr><th>站点</th><th>分组</th><th>状态与主色</th><th>排序</th><th>操作</th></tr></thead><tbody>${links
      .map(
        (l) => `<tr><td>${l.avatar ? `<img class="fav" src="${escAttr(l.avatar)}" alt="">` : ""}<b>${esc(l.name)}</b><br><small class="mono">${esc(l.url)}</small></td>
        <td class="mono">${esc(l.group_name || "友情链接")}<br><small>${esc(l.description || "")}</small></td>
        <td><span class="st ${esc(l.status)}" data-status-of="${escAttr(l.id)}">${esc(l.status)}</span>
            <input type="color" value="${escAttr(l.color || "#6750a4")}" data-color="${escAttr(l.id)}" title="卡片主色"></td>
        <td><input class="num" type="number" value="${Number(l.sort) || 0}" data-sort="${escAttr(l.id)}"></td>
        <td class="acts">
          <button class="mini" data-edit="${escAttr(l.id)}">${icon("edit")}</button>
          <button class="mini danger" data-action="link-del" data-id="${escAttr(l.id)}" data-confirm="删除该友链？">${icon("delete")}</button>
        </td></tr>`
      )
      .join("")}</tbody></table>
    <form method="post" action="${escAttr(base)}/links/save" class="inline-form" data-edit-form hidden>
      <input type="hidden" name="id"><input name="name"><input name="url" type="url"><input name="avatar"><input name="description">
      <input name="group_name"><input name="sort" type="number"><select name="status">${["active", "hidden", "pending", "broken"].map((x) => `<option>${x}</option>`).join("")}</select>
      <input name="color" type="color"><button class="primary">更新</button>
    </form>
  </section>`;
}

/* ---------------- 评论审核 ---------------- */
export function commentsAdmin({ app, items, counts, filter }) {
  const base = app.settings.get("security.admin_path") || "/admin";
  const tabs = ["pending", "approved", "spam", "junk", "any"].map((k) => ({ k, label: { pending: "待审", approved: "已通过", spam: "垃圾", junk: "丢弃", any: "全部" }[k], n: counts[k] ?? 0 }));
  return `<div class="tabbar">${tabs
    .map((t) => `<a class="${filter === t.k ? "on" : ""}" href="${escAttr(base)}/comments?status=${t.k}">${esc(t.label)}<i>${t.n}</i></a>`)
    .join("")}</div>
  ${items.length ? `<ul class="cmt-admin">${items
    .map(
      (x) => `<li class="st-${esc(x.status)}">
        <div class="cmt-head"><b>${esc(x.author || "匿名")}</b><span class="mail">
        ${esc(x.email || "")}</span>${Number(x.score) ? `<span class="score">分 ${esc(x.score)}</span>` : ""}
        <span class="who">${esc(x.target_type)}</span>
        <time>${fmtDate(x.created_at, "YYYY-MM-DD HH:mm")}</time></div>
        <div class="cmt-body">${esc(String(x.content || "").slice(0, 600))}</div>
        ${x.reason ? `<p class="cmt-reason"><i class="ms">shield</i>${esc(x.reason)}</p>` : ""}
        <div class="cmt-meta"><span class="mono">${esc(x.ip || "")}</span><span class="mono">${esc(String(x.ua || "").slice(0, 60))}</span>
        <a class="mono" href="${escAttr(x.target_link || "#")}" target="_blank" rel="noopener">${esc(x.target_title || x.target_id)}</a></div>
        <div class="acts">
          ${x.status !== "approved" ? `<button class="mini ok" data-action="cm-approve" data-id="${escAttr(x.id)}">${icon("check")}通过</button>` : ""}
          ${x.status !== "pending" ? `<button class="mini" data-action="cm-pending" data-id="${escAttr(x.id)}">${icon("hourglass_top")}待审</button>` : ""}
          ${x.status !== "spam" ? `<button class="mini warn" data-action="cm-spam" data-id="${escAttr(x.id)}">${icon("block")}垃圾</button>` : ""}
          <button class="mini" data-action="cm-reply" data-id="${escAttr(x.id)}">${icon("reply")}回复</button>
          <button class="mini danger" data-action="cm-del" data-id="${escAttr(x.id)}" data-confirm="删除评论及其子回复？">${icon("delete")}</button>
        </div>
        <form class="reply-box" method="post" action="${escAttr(base)}/comments/reply" hidden>
          <input type="hidden" name="parent" value="${escAttr(x.id)}"><input type="hidden" name="target" value="${escAttr(x.target_id)}">
          <textarea name="content" rows="3" placeholder="以站长身份回复"></textarea><button class="primary sm">发送</button>
        </form>
      </li>`
    )
    .join("")}</ul>` : `<p class="empty">这一类下没有评论</p>`}`;
}

/* ---------------- 媒体库 ---------------- */
export function mediaAdmin({ app, items, storage }) {
  const base = app.settings.get("security.admin_path") || "/admin";
  return `<div class="media-top">
    <form method="post" action="${escAttr(base)}/media/upload" enctype="multipart/form-data" class="drop" data-drop>
      <input type="file" name="file" multiple accept="image/*,.pdf,.zip,.mp4,.webm" hidden>
      <div class="drop-inner"><i class="ms">cloud_upload</i><b>点击或拖拽上传</b><span>驱动：${esc(storage.driver)}${storage.error ? " · " + esc(storage.error) : ""} · 单文件上限见「集成」</span></div>
    </form>
  </div>
  ${items.length ? `<div class="media-grid">${items
    .map(
      (m) => `<figure data-id="${escAttr(m.id)}" data-url="${escAttr(m.public_url)}">
        ${String(m.mime || "").startsWith("image/") ? `<img src="${escAttr(m.public_url)}" alt="" loading="lazy">` : `<div class="doc"><i class="ms">description</i><span>${esc(m.ext)}</span></div>`}
        <figcaption><code>${esc(truncName(m.name))}</code><span>${kb(m.size)} · ${fmtDate(m.created_at, "MM-DD")}</span></figcaption>
        <div class="acts"><button class="mini" data-act="copy-url" data-url="${escAttr(m.public_url)}">${icon("content_copy")}</button>
        <button class="mini danger" data-action="media-del" data-id="${escAttr(m.id)}" data-confirm="删除该文件？">${icon("delete")}</button></div>
      </figure>`
    )
    .join("")}</div>` : `<p class="empty">媒体库为空</p>`}`;
}
const kb = (n) => (Number(n) > 1024 * 1024 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round((n || 0) / 1024)) + " KB");
const truncName = (n) => (String(n || "").length > 22 ? String(n).slice(0, 10) + "…" + String(n).slice(-9) : String(n || ""));

/* ---------------- 用户与令牌 ---------------- */
export function usersAdmin({ app, users, tokens }) {
  const base = app.settings.get("security.admin_path") || "/admin";
  return `<div class="split">
    <section class="panel"><h2><i class="ms">group</i>用户</h2>
      <table class="tbl"><tbody>${users
        .map(
          (u) => `<tr><td><b>${esc(u.display_name || u.username)}</b><br><small class="mono">${esc(u.username)} · ${esc(u.email || "")}</small></td>
          <td class="st">${esc(u.role)}</td><td class="time">${u.last_login ? fmtDate(u.last_login, "MM-DD HH:mm") : "从未登录"}</td>
          <td class="acts">${u.role !== "owner" ? `<button class="mini danger" data-action="user-del" data-id="${escAttr(u.id)}" data-confirm="删除用户？">${icon("delete")}</button>` : `<span class="mono">拥有者</span>`}</td></tr>`
        )
        .join("")}</tbody></table>
      <form method="post" action="${escAttr(base)}/users/save" class="form-grid">
        <label>登录名<input name="username" required></label>
        <label>昵称<input name="display_name"></label>
        <label>邮箱<input name="email" type="email"></label>
        <label>密码<input name="password" type="password" minlength="10" required></label>
        <label>角色<select name="role"><option>admin</option><option>editor</option><option>reader</option></select></label>
        <div><button class="primary">创建</button></div>
      </form>
    </section>
    <section class="panel"><h2><i class="ms">key</i>API 令牌</h2>
      <table class="tbl"><tbody>${tokens
        .map(
          (t) => `<tr><td><b>${esc(t.name)}</b><br><small class="mono">${esc(t.prefix)}…</small></td><td class="mono">${esc(t.scopes || "read")}</td>
          <td class="time">${t.last_used ? fmtDate(t.last_used, "MM-DD HH:mm") : "未使用"}</td>
          <td class="acts"><button class="mini danger" data-action="token-del" data-id="${escAttr(t.id)}" data-confirm="撤销该令牌？">${icon("delete")}</button></td></tr>`
        )
        .join("") || `<tr><td class="empty">尚无令牌</td></tr>`}</tbody></table>
      <form method="post" action="${escAttr(base)}/tokens/create" class="form-grid">
        <label>名称<input name="name" placeholder="例如：CI 只读" required></label>
        <label>作用域<select name="scopes"><option value="read">只读 read</option><option value="read,write">读写 read,write</option></select></label>
        <div><button class="primary">生成</button></div>
      </form>
      <p class="hint">令牌只显示一次，请立刻保存；调用方式 <code>Authorization: Bearer &lt;token&gt;</code>。</p>
    </section>
  </div>`;
}

/* ---------------- 工具 / 导入导出 ---------------- */
export function toolsAdmin({ app, summary }) {
  const base = app.settings.get("security.admin_path") || "/admin";
  return `<div class="split">
    <section class="panel"><h2><i class="ms">import_export</i>从 Hexo 迁移</h2>
      <p class="lead">兼容 Hexo / Butterfly / Qexo 的 <code>_posts</code> Markdown：front-matter 的 title / date / updated / tags / categories / cover / password / comment / sticky / topo 等别名会保留到 <code>meta.hexo</code>，链接形态可在「布局」中对齐原 permalink。</p>
      <form method="post" action="${escAttr(base)}/tools/hexo" enctype="multipart/form-data" class="form-grid">
        <label class="span3">上传 .md 文件（可多选）或包含 _posts 的 .zip<input type="file" name="files" multiple accept=".md,.markdown,.txt,.zip"></label>
        <label>或服务器目录绝对路径<span class="mono">例 /repo/source/_posts</span><input name="dir" placeholder="留空则使用上传文件"></label>
        <label>默认状态<select name="status"><option value="publish">直接发布</option><option value="draft">先存草稿</option></select></label>
        <label class="sw"><input type="checkbox" name="keep_asset" value="1" checked><span>重写站内绝对路径</span></label>
        <div class="span3"><button class="primary">${icon("publish")}开始导入</button></div>
      </form>
      ${summary ? `<div class="flash ok"><i class="ms">done_all</i>${esc(summary.message || "")}${summary.failed ? ` · 失败 ${summary.failed}` : ""}</div>` : ""}
      ${summary?.log?.length ? `<details><summary>导入明细（${summary.log.length}）</summary><ul class="mono small">${summary.log
          .slice(0, 200)
          .map((l) => `<li>${esc(l)}</li>`)
          .join("")}</ul></details>` : ""}
    </section>
    <section class="panel"><h2><i class="ms">download</i>导出与备份</h2>
      <ul class="kv">
        <li>全量 JSON<span><a class="chip" href="${escAttr(base)}/tools/export.json">下载</a></span></li>
        <li>Markdown（Hexo 兼容）<span><a class="chip" href="${escAttr(base)}/tools/export.md.zip">下载 .zip</a></span></li>
      </ul>
      <p class="hint">导出的 Markdown 会还原 front-matter（含迁移保留的 meta.hexo），可直接放回另一个 Hexo 站点。</p>
      <h2><i class="ms">public</i>静态导出（WindRelease 式：边缘静态 + 远端后端）</h2>
      <p class="hint">整站渲染为纯静态文件后可直接丢给 EdgeOne Pages / Vercel 静态托管或任意对象存储 + CDN；评论、搜索、点赞、友链申请仍由后端承担。分域时请先在「站点 → 后端 API 地址」填写后端地址，并在「集成 → API 允许的跨域来源」加前端域名。</p>
      <div class="inline-form">
        <form method="post" action="${escAttr(base)}/tools/export.static" class="inline"><input name="dir" placeholder="导出目录（默认 dist）" style="width:230px"><button class="mini"><i class="ms">folder_open</i>导出到目录</button></form>
        <a class="chip" href="${escAttr(base)}/tools/export.static.zip"><i class="ms">download</i>下载静态包 .zip</a>
        <span class="hint">当前 API 地址：${esc(app.settings.get("site.api_base") || "（同源）")} · CNAME：${esc(app.settings.get("site.cname") || "（未设置）")}</span>
      </div>
      <h2><i class="ms">build</i>维护</h2>
      <ul class="kv">
        <li>清理缓存<span><form method="post" action="${escAttr(base)}/tools/flush" class="inline"><button class="mini">执行</button></form></span></li>
        <li>重建索引<span><form method="post" action="${escAttr(base)}/tools/reindex" class="inline"><button class="mini">执行</button></form></span></li>
        <li>重新安装<span><a class="chip" href="/setup">打开向导</a></span></li>
      </ul>
    </section>
  </div>`;
}
