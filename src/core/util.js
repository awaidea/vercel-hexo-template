// NekoLog / core / util.js
// 通用工具：转义、slug、时间、Markdown、frontmatter、HTML 白名单清洗、cookie、ID。

import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { marked } from "marked";
import yaml from "js-yaml";

/* ---------- 基础转义 ---------- */
export const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** 文本节点转义：保留已经是合法实体的部分（避免 &amp;#39; 这类二次转义） */
const ENTITY_RE = /&(?:#[0-9]{1,8}|#[xX][0-9a-fA-F]{1,8}|[A-Za-z][A-Za-z0-9]{1,31});/g;
export function escText(v) {
  const src = String(v ?? "");
  const holds = [];
  const shielded = src.replace(ENTITY_RE, (m) => {
    holds.push(m);
    return `\u0000E${holds.length - 1}\u0000`;
  });
  return escAttr(shielded).replace(/\u0000E(\d+)\u0000/g, (_, i) => holds[Number(i)]);
}

export const escAttr = (v) => esc(v).replace(/\n/g, " ");

/* ---------- ID / 随机 ---------- */
export const uid = (n = 12) => randomBytes(n).toString("base64url").slice(0, n);
export const hashOf = (v) => createHmac("sha256", String(v ?? "")).digest("hex").slice(0, 16);

/** 邮箱 -> md5（Gravatar 规范：小写去空格后取 md5） */
export const md5 = (v) => createHash("md5").update(String(v || "").trim().toLowerCase()).digest("hex");

export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}
export function verifyPassword(password, stored) {
  if (!stored) return false;
  const [algo, salt, digest] = String(stored).split("$");
  if (algo !== "scrypt" || !salt || !digest) return false;
  const a = Buffer.from(digest, "hex");
  const b = scryptSync(password, salt, a.length);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const sign = (secret, value) =>
  createHmac("sha256", secret).update(String(value)).digest("base64url");

export function safeEqual(a, b) {
  const ba = Buffer.from(String(a ?? ""));
  const bb = Buffer.from(String(b ?? ""));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/* ---------- slug ---------- */
export function slugify(str, fallback = "untitled") {
  const s = String(str || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_/\\]+/g, "-")
    .replace(/[^\p{Letter}\p{Number}-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
  return s || fallback;
}

/* ---------- 时间 ---------- */
export function toDate(v) {
  if (v instanceof Date) return v;
  if (typeof v === "number") return new Date(v);
  if (typeof v === "string") {
    const s = v.includes("T") ? v : v.replace(" ", "T");
    const d = new Date(s.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(s) ? s : s + "Z");
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }
  return new Date();
}
const pad = (n, w = 2) => String(n).padStart(w, "0");
export function fmtDate(v, pattern = "YYYY-MM-DD HH:mm") {
  const d = toDate(v);
  return pattern
    .replace(/YYYY/g, d.getUTCFullYear())
    .replace(/MM/g, pad(d.getUTCMonth() + 1))
    .replace(/DD/g, pad(d.getUTCDate()))
    .replace(/HH/g, pad(d.getUTCHours()))
    .replace(/mm/g, pad(d.getUTCMinutes()))
    .replace(/ss/g, pad(d.getUTCSeconds()));
}
export function fromNow(v) {
  const diff = Date.now() - toDate(v).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return fmtDate(v, "YYYY-MM-DD");
}
export const iso = (v) => toDate(v).toISOString();

/* ---------- 类型 coerce ---------- */
export function coerce(value, type) {
  switch (type) {
    case "number": {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    }
    case "boolean":
      return value === true || value === "true" || value === "1" || value === 1 || value === "on";
    case "json":
      if (typeof value !== "string") return value;
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    case "list":
      return Array.isArray(value)
        ? value
        : String(value ?? "")
            .split(/[\n,]/)
            .map((x) => x.trim())
            .filter(Boolean);
    default:
      return value == null ? "" : String(value);
  }
}

export function deepMerge(base, patch) {
  if (patch === undefined) return base;
  if (Array.isArray(base) || Array.isArray(patch)) return patch;
  if (!isObj(base) || !isObj(patch)) return patch;
  const out = { ...base };
  for (const k of Object.keys(patch)) out[k] = deepMerge(base[k], patch[k]);
  return out;
}
export const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

/* ---------- frontmatter ---------- */
export function parseFrontmatter(text) {
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
  if (!m) return { data: {}, body: src };
  let data = {};
  try {
    data = yaml.load(m[1]) || {};
  } catch {
    data = {};
    // YAML 解析失败时退回宽松的 key: value 逐行解析
    for (const line of m[1].split(/\r?\n/)) {
      const kv = /^([\w_-]+):\s*(.*)$/.exec(line);
      if (kv) data[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
    }
  }
  return { data: isObj(data) ? data : {}, body: src.slice(m[0].length) };
}

export function dumpFrontmatter(data) {
  return `---\n${yaml.dump(data, { lineWidth: -1, sortKeys: false }).trim()}\n---\n`;
}

/* ---------- Markdown ---------- */
marked.setOptions({ gfm: true, breaks: false, headerIds: false, mangle: false });

const slugCache = () => {
  const seen = new Set();
  return (heading) => {
    const raw = String(heading || "").replace(/<[^>]+>/g, "").trim();
    const base = slugify(raw, "section");
    let id = base;
    let i = 1;
    while (seen.has(id)) id = `${base}-${i++}`;
    seen.add(id);
    return id;
  };
};

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", middot: "·", copy: "©", reg: "®", trade: "™", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’" };
/** 仅用于把标题文本还原成可读字符串（算 slug 与目录显示） */
export function unescapeHtml(v) {
  return String(v ?? "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([A-Za-z][A-Za-z0-9]{1,31});/g, (m, k) => (NAMED[k] ?? m));
}

/** 渲染 Markdown -> 白名单清洗后的 HTML，同时产出目录（TOC） */
export function renderMarkdown(md, opts = {}) {
  const toc = [];
  const levelOf = opts.tocLevel ?? [1, 3];
  const raw = marked.parse(String(md ?? ""), { gfm: true });
  const html = applyCustomRules(raw, toc, levelOf);
  return { html: safeHtml(html), toc };
}

/** 统一加工：标题锚点 + TOC、图片懒加载、外链安全属性、代码块语言标记 */
function applyCustomRules(html, toc, levelOf) {
  const anchorize = slugCache();
  html = html.replace(/<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/g, (all, lv, attrs, inner) => {
    const text = unescapeHtml(String(inner).replace(/<[^>]+>/g, "")).trim();
    const id = anchorize(text);
    const level = Number(lv);
    if (level >= levelOf[0] && level <= levelOf[1]) toc.push({ id, text, level, children: [] });
    return `<h${level}${attrs || ""} id="${escAttr(id)}">${inner}</h${lv}>`;
  });
  html = html.replace(/<img\b([^>]*)>/g, (all, attrs) => {
    const src = /src="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const alt = /alt="([^"]*)"/.exec(attrs)?.[1] ?? "";
    if (!urlOk(src)) return "";
    return `<img src="${escAttr(src)}" alt="${escAttr(alt)}" loading="lazy" decoding="async" class="md-img">`;
  });
  html = html.replace(/<a\b([^>]*)>/g, (all, attrs) => {
    const href = /href="([^"]*)"/.exec(attrs)?.[1] ?? "";
    if (!urlOk(href)) return all.replace(/href="[^"]*"/, 'href="#"');
    const ext = /^https?:\/\//i.test(href);
    const rel = (attrs.match(/rel="([^"]*)"/) || [null, ""])[1];
    const next = new Set(rel.split(/\s+/).filter(Boolean));
    if (ext) { next.add("noopener"); next.add("noreferrer"); next.add("nofollow"); }
    let out = all;
    if (ext && !/target="/.test(out)) out = out.replace(/>$/, ' target="_blank">');
    if (next.size) out = /rel="/.test(out) ? out.replace(/rel="[^"]*"/, `rel="${[...next].join(" ")}"`) : out.replace(/>$/, ` rel="${[...next].join(" ")}">`);
    return out;
  });
  html = html.replace(/<pre><code(?:\s+class="language-([^"]*)")?>([\s\S]*?)<\/code><\/pre>/g, (all, lang, code) => {
    const language = String(lang || "text").split(":")[0].split(" ")[0] || "text";
    return `<pre class="code-block" data-lang="${escAttr(language)}"><code>${code}</code></pre>`;
  });
  return html;
}

/** 摘要：优先 <!-- more -->，其次前 n 字 */
export function excerpt(markdown, len = 140) {
  const src = String(markdown || "").replace(/^---[\s\S]*?---\r?\n?/, "");
  const cut = src.split(/<!--\s*more\s*-->/i)[0];
  const plain = cut
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > len ? plain.slice(0, len) + "…" : plain;
}

/* ---------- HTML 白名单清洗 ---------- */
const ALLOW_TAGS = new Set([
  "a", "abbr", "b", "blockquote", "br", "caption", "code", "col", "colgroup", "dd", "del", "details", "div", "dl",
  "dt", "em", "figcaption", "figure", "font", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "kbd",
  "li", "mark", "nav", "ol", "p", "pre", "q", "s", "samp", "section", "small", "span", "strong", "sub", "summary",
  "sup", "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "u", "ul", "var", "source", "video", "audio",
]);
const DROP_TAGS = new Set(["script", "style", "iframe", "object", "embed", "form", "input", "button", "meta", "link", "base", "svg", "math"]);
const GLOBAL_ATTRS = new Set(["title", "dir", "lang", "id", "class", "align", "colspan", "rowspan", "start", "reversed", "open", "loading", "decoding", "target", "rel", "alt", "width", "height", "type", "controls", "loop", "muted", "playsinline", "poster", "preload", "datetime", "cite"]);
const URL_TAGS = new Set(["a", "img", "source", "video", "audio"]);

function urlOk(u) {
  const s = String(u || "").trim();
  if (!s) return false;
  if (/^(data:image\/(png|jpe?g|webp|gif);base64,)/i.test(s)) return true;
  if (/^(https?:)?\/\//i.test(s) || s.startsWith("/") || s.startsWith("#") || /^mailto:/i.test(s)) return true;
  return /^[a-z0-9_@%+=:,./&?#-]+$/i.test(s) && !/^javascript:/i.test(s);
}

/**
 * 白名单 HTML 清洗（无第三方依赖）
 * - 丢弃 script/style/iframe/form 等标签及其内容
 * - 剥离 on* 事件、javascript: 等危险协议、越权 URL 属性
 * - 保留结构并自动闭合，保证前台渲染不产生 DOM 注入
 */
export function safeHtml(input) {
  const src = String(input ?? "").replace(/<!--[\s\S]*?-->/g, " ").replace(/<!\s*doctype[^>]*>/gi, " ");
  const voidTags = new Set(["br", "hr", "img", "source", "col", "wbr"]);
  const SAFE_REL = /^[a-z0-9 _-]+$/i;
  const re = /<(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  const stack = [];
  const out = [];
  let cursor = 0;
  let dropTag = null; // 当前处于哪个被丢弃标签内部
  let m;

  const pushText = (s) => {
    if (dropTag) return;
    if (s) out.push(escText(s));
  };

  while ((m = re.exec(src))) {
    pushText(src.slice(cursor, m.index));
    cursor = re.lastIndex;
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    const selfClose = /\/\s*$/.test(m[3]);

    if (DROP_TAGS.has(tag)) {
      if (closing && dropTag === tag) dropTag = null;
      else if (!closing && !dropTag) dropTag = tag;
      continue;
    }
    if (dropTag) continue;
    if (!ALLOW_TAGS.has(tag)) continue;

    if (closing) {
      const i = stack.lastIndexOf(tag);
      if (i < 0) continue;
      while (stack.length > i) out.push(`</${stack.pop()}>`);
      continue;
    }

    const kept = [];
    for (const [k, v] of parseAttrs(m[3])) {
      const key = k.toLowerCase();
      if (key.startsWith("on")) continue;
      if (key === "style") {
        const clean = cleanStyle(v);
        if (clean) kept.push(`style="${escAttr(clean)}"`);
        continue;
      }
      if (URL_TAGS.has(tag) && ["href", "src", "poster"].includes(key)) {
        if (urlOk(v)) kept.push(`${key}="${escAttr(v)}"`);
        continue;
      }
      if (key === "rel") {
        if (SAFE_REL.test(v)) kept.push(`rel="${escAttr(v)}"`);
        continue;
      }
      if (key === "target" && !/^_?(self|blank|parent|top)$/i.test(v.trim())) continue;
      if (/^(data-|aria-)[a-z0-9._-]+$/i.test(key)) {
        kept.push(`${key}="${escAttr(v)}"`);
        continue;
      }
      if (GLOBAL_ATTRS.has(key)) kept.push(`${key}="${escText(v)}"`);
    }
    if (tag === "a" && kept.some((x) => /^href="https?:/i.test(x)) && !kept.some((x) => x.startsWith("rel="))) {
      kept.push('rel="noopener noreferrer nofollow"');
    }
    const head = `<${tag}${kept.length ? " " + kept.join(" ") : ""}`;
    if (voidTags.has(tag) || selfClose) out.push(voidTags.has(tag) ? head + ">" : head + "></" + tag + ">");
    else {
      out.push(head + ">");
      stack.push(tag);
    }
  }
  pushText(src.slice(cursor));
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join("");
}

function parseAttrs(str) {
  const out = [];
  const re = /([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(String(str || "")))) {
    out.push([m[1], m[2] ?? m[3] ?? m[4] ?? ""]);
  }
  return out;
}
function cleanStyle(v) {
  return String(v || "")
    .replace(/-expression|url\s*\(|javascript:|behavior/gi, "")
    .replace(/[<>]/g, "")
    .trim();
}

/* ---------- 文件名 ---------- */
export function sanitizeFilename(name) {
  return (
    String(name || "file")
      .replace(/[\\/]/g, "_")
      .replace(/[^\p{Letter}\p{Number}._-]/gu, "_")
      .replace(/^\.{2,}/, "_")
      .slice(-140) || "file"
  );
}

/* ---------- cookie ---------- */
export function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
  }
  return out;
}

/* ---------- 杂项 ---------- */
export const trunc = (s, n) => (String(s || "").length > n ? String(s).slice(0, n) + "…" : String(s || ""));
export function paging(total, page, per) {
  const p = Math.max(1, Number(page) || 1);
  const tp = Math.max(1, Math.ceil(total / per));
  return { page: Math.min(p, tp), per, total, pages: tp, offset: (Math.min(p, tp) - 1) * per, hasPrev: p > 1, hasNext: p < tp };
}
export function absUrl(base, path) {
  const b = String(base || "").replace(/\/+$/, "");
  const p = String(path || "");
  if (/^https?:\/\//i.test(p)) return p;
  return `${b}/${p.replace(/^\/+/, "")}`;
}
export function guessMime(name) {
  const ext = String(name || "").split(".").pop()?.toLowerCase();
  return (
    {
      png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
      svg: "image/svg+xml", avif: "image/avif", ico: "image/x-icon", json: "application/json",
      txt: "text/plain; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
      mp4: "video/mp4", mp3: "audio/mpeg", wasm: "application/wasm",
    }[ext] || "application/octet-stream"
  );
}
