// NekoLog / views / admin-settings.js
// 由 defaults.js 的 FIELDS 生成后台表单，并生成同款「设置参考」文档 —— 单一数据源，永不脱节。

import { FIELDS, SECTIONS, fieldsBySection } from "../core/defaults.js";
import { esc, escAttr } from "../core/util.js";
import { DOC_PAGES, docById } from "./docs.js";
import { renderMarkdown, safeHtml } from "../core/util.js";
import { icon } from "./icons.js";

const TYPE_LABEL = {
  text: "文本", textarea: "多行文本", markdown: "HTML / Markdown", url: "地址", color: "颜色",
  number: "数字", switch: "开关", select: "单选", multiselect: "多选", image: "图片（上传）",
  code: "代码", list: "逐行清单", json: "JSON", secret: "密钥",
};

/** 一个分区的设置表单 */
export function settingsForm({ app, section, values }) {
  const fields = fieldsBySection(section);
  const groups = new Map();
  for (const f of fields) {
    const g = groupName(f.key);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(f);
  }
  const base = app.settings.get("security.admin_path") || "/admin";
  const body = [...groups.entries()]
    .map(
      ([g, list]) => `<section class="panel"><h2>${icon(sectionIcon(section))}${esc(g)}</h2>
      <div class="form-grid">${list.map((f) => field(f, values[f.key])).join("")}</div></section>`
    )
    .join("");

  const included = fields.map((f) => f.key).join(",");
  return `<form method="post" action="${escAttr(base)}/${section}/save" data-settings-form>
    <input type="hidden" name="_fields" value="${escAttr(included)}">
    ${body}
    <div class="savebar"><span class="hint">改动即时写库；带 🔒 的项不会出现在任何公开接口。</span>
      <button class="danger ghost" type="reset">放弃</button>
      <button class="primary" type="submit">${icon("save")}保存设置</button></div>
  </form>`;
}
const sectionIcon = (id) => (SECTIONS.find((x) => x.id === id) || {}).icon || "tune";
function groupName(key) {
  const p = key.split(".")[0];
  return (
    {
      site: "基本信息", theme: "视觉与注入", brand: "品牌图片（需自行上传）", layout: "页面与导航",
      page: "路由与页面", comment: "评论策略", security: "账号与会话", captcha: "人机验证",
      spam: "反垃圾", db: "数据库", storage: "对象存储", redis: "缓存", api: "开放接口",
      ext: "外部服务", adv: "实验与迁移",
    }[p] || p
  );
}

function field(f, value) {
  const cur = value === undefined ? f.default : value;
  const id = `f-${f.key.replace(/\./g, "-")}`;
  const head = `<span class="fl">${esc(f.label)}${f.type === "secret" ? " 🔒" : ""}</span>`;
  const tip = f.help ? `<small class="fh">${esc(f.help)}</small>` : "";
  const wrap = (inner, cls = "") => `<label class="fld ${cls}" data-key="${escAttr(f.key)}" data-type="${esc(f.type)}">${head}${inner}${tip}</label>`;

  switch (f.type) {
    case "switch":
      return `<label class="sw"><input type="checkbox" name="${escAttr(f.key)}" value="1" ${truthy(cur) ? "checked" : ""}><span>${esc(f.label)}</span></label>${tip ? `<div class="below">${tip}</div>` : ""}`;
    case "select":
      return wrap(`<select name="${escAttr(f.key)}">${f.options.map((o) => `<option value="${escAttr(o)}" ${String(cur) === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`);
    case "multiselect":
      return wrap(`<div class="msel">${(f.options.length ? f.options : [""]).map(
        (o) => `<label class="chk"><input type="checkbox" name="${escAttr(f.key)}" value="${escAttr(o)}" ${(toArr(cur).includes(o) ? "checked" : "")}><span>${esc(o || "（无）")}</span></label>`
      ).join("")}</div>`);
    case "number":
      return wrap(`<input type="number" name="${escAttr(f.key)}" value="${escAttr(numVal(cur))}"${f.min !== undefined ? ` min="${f.min}"` : ""}${f.max !== undefined ? ` max="${f.max}"` : ""}${f.min === 0 && f.max <= 100 ? ' data-slider="1"' : ""}>`);
    case "color":
      return wrap(`<input type="color" name="${escAttr(f.key)}" value="${escAttr(cur || "#6750a4")}">`, "color");
    case "url":
      return wrap(`<input type="url" name="${escAttr(f.key)}" value="${escAttr(cur || "")}" placeholder="https://">`);
    case "secret":
      return wrap(`<input type="password" name="${escAttr(f.key)}" value="" placeholder="${cur ? "已设置，留空保持不变" : "未设置"}" autocomplete="off">`, "secret");
    case "image":
      return wrap(`<div class="imgpick"><input type="text" name="${escAttr(f.key)}" id="${esc(id)}" value="${escAttr(cur || "")}" placeholder="上传后自动填入，或粘贴外部地址">
        <button type="button" class="mini" data-pick="${escAttr(f.key)}">${icon("add_photo_alternate")}选择</button>
        <img class="prev" src="${escAttr(cur || "")}" alt="" ${cur ? "" : 'hidden'}></div>`);
    case "list":
      return wrap(`<textarea name="${escAttr(f.key)}" rows="4" placeholder="每行一个">${esc(toArr(cur).join("\n"))}</textarea>`);
    case "json":
      return wrap(`<textarea name="${escAttr(f.key)}" rows="6" class="mono" data-json>${esc(JSON.stringify(cur ?? [], null, 2))}</textarea>`);
    case "code":
      return wrap(`<textarea name="${escAttr(f.key)}" rows="6" class="mono code">${esc(cur || "")}</textarea>`);
    case "textarea":
    case "markdown":
      return wrap(`<textarea name="${escAttr(f.key)}" rows="${f.type === "markdown" ? 5 : 3}">${esc(cur || "")}</textarea>`);
    default:
      if (f.multiline) return wrap(`<textarea name="${escAttr(f.key)}" rows="2" class="mono">${esc(cur ?? "")}</textarea>`);
      return wrap(`<input type="text" name="${escAttr(f.key)}" value="${escAttr(cur ?? "")}">`);
  }
}
const truthy = (v) => v === true || v === 1 || v === "1" || v === "true" || v === "on";
const toArr = (v) => (Array.isArray(v) ? v : String(v ?? "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean));
const numVal = (v) => (v === "" || v === null || v === undefined ? "" : String(v));

/** 集成页：附环境自检卡片 */
export function integrationsPanel({ app, values, health }) {
  return `${settingsForm({ app, section: "integrations", values })}
  <section class="panel"><h2>${icon("monitor_heart")}连接自检</h2>
    <ul class="kv">
      <li>数据库<span class="${health.db.ok ? "pass" : "fail"}">${health.db.ok ? "✓" : "✕"} ${esc(health.db.detail)}</span></li>
      <li>对象存储<span class="${health.storage.ok ? "pass" : "fail"}">${health.storage.ok ? "✓" : "—"} ${esc(health.storage.detail)}</span></li>
      <li>环境变量<span class="${health.oss?.found ? "pass" : ""}">${esc(health.oss?.note || "未检测")}</span></li>
      <li>缓存<span class="${health.cache.ok ? "pass" : ""}">${esc(health.cache.detail)}</span></li>
      <li>人机验证<span>${esc(health.captcha.detail)}</span></li>
      <li>反垃圾<span>${esc(health.spam.detail)}</span></li>
    </ul>
    <form method="post" action="" class="inline-form"><input type="hidden" name="_act" value="health"><button class="mini">${icon("refresh")}重新自检</button></form>
  </section>`;
}

/* ---------------- 文档分区 ---------------- */
export function docsPage({ app, docId, focus = "" }) {
  const doc = docById(docId);
  const base = app.settings.get("security.admin_path") || "/admin";
  const nav = DOC_PAGES.map(
    (d) => `<a class="${d.id === doc.id ? "on" : ""}" href="${escAttr(base)}/docs/${d.id}">${icon(d.icon)}${esc(d.title)}</a>`
  ).join("");
  const manual = safeHtml(renderMarkdown(doc.md, { tocLevel: [2, 3] }).html);
  const sections = SECTIONS.filter((x) => ["dashboard", "content", "docs"].includes(x.id) === false)
    .map(
      (sec) => `<details ${focus === sec.id ? "open" : ""}><summary>${icon("list_alt")}${esc(sec.label)}<span>${fieldsBySection(sec.id).length} 项</span></summary>
      <table class="tbl"><thead><tr><th>键名</th><th>名称</th><th>类型</th><th>默认值</th><th>公开</th><th>说明</th></tr></thead><tbody>${fieldsBySection(
        sec.id
      )
        .map(
          (f) => `<tr><td class="mono">${esc(f.key)}</td><td>${esc(f.label)}</td><td class="mono">${esc(TYPE_LABEL[f.type] || f.type)}</td>
          <td class="mono small">${esc(short(f.default))}</td><td>${f.public ? "<span class='pass'>前台可见</span>" : "<span class='fail'>仅服务端</span>"}</td>
          <td class="help">${esc(f.help || "")}</td></tr>`
        )
        .join("")}</tbody></table></details>`
    )
    .join("");

  return `<div class="docs-grid">
    <nav class="docs-nav">${nav}<a class="${focus === "ref" ? "on" : ""}" href="${escAttr(base)}/docs/reference">${icon("description")}设置项参考</a></nav>
    <article class="docs-body">${manual}</article>
  </div>`;
}
export function docsReference({ app, values, focus = "" }) {
  const base = app.settings.get("security.admin_path") || "/admin";
  const nav = DOC_PAGES.map(
    (d) => `<a href="${escAttr(base)}/docs/${d.id}">${icon(d.icon)}${esc(d.title)}</a>`
  ).join("");
  const jump = SECTIONS.filter((x) => !["dashboard", "content", "docs"].includes(x.id)).map((x) => `<a class="chip" href="#s-${escAttr(x.id)}">${esc(x.label)}</a>`).join("");
  const blocks = SECTIONS.filter((x) => !["dashboard", "content", "docs"].includes(x.id))
    .map((sec) => `<section class="panel" id="s-${escAttr(sec.id)}"><h2>${icon(sec.icon)}${esc(sec.label)} <small>${esc(sec.desc)}</small></h2>
    <table class="tbl"><thead><tr><th>键名 / 名称</th><th>类型</th><th>当前值</th><th>默认值</th><th>可见性</th><th>说明</th></tr></thead><tbody>${fieldsBySection(
      sec.id
    )
      .map((f) => {
        const cur = values[f.key];
        return `<tr${focus === f.key ? ' class="hl"' : ""}><td class="mono">${esc(f.key)}<br><b class="zh">${esc(f.label)}</b></td>
        <td class="mono">${esc(TYPE_LABEL[f.type] || f.type)}${f.options?.length ? `<br><small>${esc(f.options.slice(0, 6).join(" | "))}</small>` : ""}</td>
        <td class="mono small">${f.type === "secret" ? (cur ? "已设置" : "未设置") : esc(short(cur))}</td>
        <td class="mono small">${esc(short(f.default))}</td>
        <td>${f.public ? "<span class='pass'>前台</span>" : "<span class='fail'>内部</span>"}</td>
        <td class="help">${esc(f.help || "")}</td></tr>`;
      })
      .join("")}</tbody></table></section>`)
    .join("");
  return `<div class="docs-grid">
    <nav class="docs-nav">${nav}<a class="on" href="${escAttr(base)}/docs/reference">${icon("description")}设置项参考</a></nav>
    <article class="docs-body"><h1>设置项参考（共 ${FIELDS.length} 项）</h1>
      <p class="lead">这份列表由程序从设置定义直接生成，永远与实际表单一致。带 🔒 的密钥类字段在任何公开接口与页面源码中都不会出现。</p>
      <div class="jump">${jump}</div>${blocks}</article>
  </div>`;
}
const short = (v) => {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "开" : "关";
  if (Array.isArray(v)) return v.length ? `[${v.length}] ${JSON.stringify(v).slice(0, 60)}` : "[]";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > 90 ? s.slice(0, 90) + "…" : s;
};
