// NekoLog / services / importer.js
// Hexo 迁移：解析 _posts 的 Markdown（含 zip 解包与服务器目录扫描），
// 保留原始 front-matter 到 meta.hexo，并映射 Butterfly/Qexo 常用别名。

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { excerpt, iso, parseFrontmatter, slugify, toDate } from "../core/util.js";
import { convertHexoTags, hexoTagSummary } from "./hexo-tags.js";

const ALIAS_COVER = ["cover", "photo", "top_img", "banner", "image"];
// 说明性文件不得被当作文章导入（导出包里会带 NEKOLOG_EXPORT.md / README.md）
const SKIP_FILES = /(^|\/)(NEKOLOG_EXPORT|README|LICENSE|CHANGELOG|CONTRIBUTING)([.-][^/]*)?\.md$/i;
const isDoc = (name) => /\.(md|markdown)$/i.test(String(name || "")) && !SKIP_FILES.test(String(name || ""));
const ALIAS_STICKY = ["sticky", "topo", "pin"];

/**
 * @param {object} app
 * @param {{files?:Array<{name:string,data:Buffer}>, dir?:string, status?:string, rewriteAssets?:boolean, authorId?:string}} opt
 */
export async function importHexo(app, opt = {}) {
  const store = app.store;
  const log = [];
  let created = 0;
  let skipped = 0;
  let failed = 0;

  const docs = await collectDocuments(opt, log);
  const set = app.settings;
  const publicBase = String(set.get("storage.public_base") || "").replace(/\/+$/, "");

  for (const doc of docs) {
    try {
      const { data, body } = parseFrontmatter(doc.text);
      const title = String(data.title || doc.name.replace(/\.(md|markdown|txt)$/i, "")).trim() || "未命名";
      const slugSource = data.permalink || doc.permalinkGuess || slugFromPath(doc.rel) || data.id || title;
      const slug = String(slugSource)
        .replace(/^\/+|\/+$/g, "")
        .split("/")
        .pop()
        .trim() || slugify(title, "post");
      const relPath = String(doc.rel || "").replace(/\\/g, "/");
      const wantPage = data.layout === "page" || data.type === "page" || /^pages\//.test(relPath) || /\/index\.(md|markdown)$/i.test(relPath);
      const kind = wantPage ? "page" : "post";
      const existing = await store.posts.findOne({ slug, kind });
      if (existing && !opt.overwrite) {
        skipped++;
        log.push(`跳过（ slug 已存在 ）${doc.rel} → /${slug}/`);
        continue;
      }

      const date = data.date || data.created || doc.mtime || new Date();
      const updated = data.updated ? iso(data.updated) : iso(toDate(date));
      const tags = flatten(data.tags);
      const { flattenCategories } = await import("../core/models.js");
      const categories = flattenCategories(data.categories);
      const cover = ALIAS_COVER.map((k) => data[k]).find(Boolean) || "";
      let content = String(body || "").trim();
      const hexoTags = hexoTagSummary(content);
      if (hexoTags.length) {
        content = convertHexoTags(content).text;
        log.push(`   标签转换 ${doc.rel}: ${hexoTags.slice(0, 6).join(", ")}`);
      }
      if (opt.rewriteAssets && publicBase) content = rewriteAssets(content, publicBase);

      const meta = {
        hexo: set.bool("adv.hexo.keep_frontmatter") ? stripHeavy(data) : undefined,
        toc: data.toc,
        sticky: ALIAS_STICKY.map((k) => data[k]).find(Boolean) ? true : false,
        comments: data.comment,
        abbrlink: data.abbrlink,
        description: data.description || data.excerpt,
        password: data.password,
        lang: data.lang || data.language,
        source: doc.rel,
      };

      const id = existing?.id || randomId();
      const row = {
        kind,
        title: title.slice(0, 200),
        slug,
        content: content.slice(0, 4_000_000),
        summary: String(data.description || data.excerpt || excerpt(content, 160)).slice(0, 600),
        cover,
        status: existing ? existing.status : opt.status === "draft" ? "draft" : "publish",
        date: iso(date),
        updated_at: updated,
        author_id: opt.authorId || "",
        password: String(data.password || ""),
        allow_comment: data.comment === false ? 0 : 1,
        allow_ping: 0,
        featured: data.featured ? 1 : 0,
        sticky: meta.sticky ? 1 : 0,
        views: Number(data.views || 0),
        layout: data.layout || "",
        fmt: data.fmt === "html" || extname(doc.rel) === ".html" ? "html" : "markdown",
        color: data.color || "",
        lang: meta.lang || "",
        meta: JSON.stringify(meta),
      };

      if (existing) await store.posts.update(existing.id, row);
      else await store.posts.insert({ id, ...row });

      await setTerms(store, id, categories, "category");
      await setTerms(store, id, tags, "tag");
      created++;
      log.push(`✓ ${doc.rel} → ${kind}/${slug}${tags.length ? ` · ${tags.length} 标签` : ""}`);
    } catch (err) {
      failed++;
      log.push(`✕ ${doc.rel || doc.name}: ${String(err.message || err).slice(0, 140)}`);
    }
  }
  return { created, skipped, failed, total: docs.length, log: log.slice(0, 400) };
}

async function setTerms(store, postId, names, kind) {
  const { ensureTerm } = await import("../core/models.js");
  await store.db.query("DELETE FROM `nk_post_terms` WHERE `post_id` = ? AND `kind` = ?", [postId, kind]);
  for (const name of names) {
    const t = await ensureTerm(store, name, kind);
    if (t) await store.postTerms.insert({ id: randomId(12), post_id: postId, term_id: t.id, kind });
  }
}

async function collectDocuments(opt, log) {
  const docs = [];
  for (const f of opt.files || []) {
    if (/\.zip$/i.test(f.name)) {
      const entries = readZip(f.data);
      for (const e of entries) {
        if (!isDoc(e.name)) continue;
        if (SKIP_FILES.test(e.name)) { log.push(`跳过说明文件 ${e.name}`); continue; }
        docs.push({ rel: e.name, text: e.text, mtime: e.date });
      }
      continue;
    }
    if (!/\.(md|markdown|txt)$/i.test(f.name)) continue;
    if (SKIP_FILES.test(f.name)) {
      log.push(`跳过说明文件 ${f.name}`);
      continue;
    }
    docs.push({ rel: f.name, text: f.data.toString("utf8") });
  }
  if (opt.dir) {
    const root = resolve(opt.dir);
    if (!existsSync(root)) {
      log.push(`✕ 目录不存在：${root}`);
    } else {
      walk(root, root, docs, (p) => /\.(md|markdown)$/i.test(p));
      log.push(`扫描目录 ${root}：${docs.length} 个 Markdown`);
    }
  }
  return docs;

  function walk(dir, root, out, accept, depth = 0) {
    if (depth > 12) return;
    let entries = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      const p = join(dir, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if ([".git", "node_modules", "_data", "uploads"].includes(name)) continue;
        walk(p, root, out, accept, depth + 1);
      } else if (accept(p) && !SKIP_FILES.test(p)) {
        try {
          out.push({ rel: p.slice(root.length + 1), text: readFileSync(p, "utf8"), mtime: st.mtime, permalinkGuess: permalinkGuess(p, root) });
        } catch (e) {
          out.push({ rel: p.slice(root.length + 1), text: "", error: String(e.message) });
        }
      }
    }
  }
}
function permalinkGuess(p, root) {
  const rel = p.slice(root.length + 1);
  if (/(^|\/)index\.(md|markdown)$/i.test(rel)) return rel.replace(/\/index\.(md|markdown)$/i, "");
  return rel.replace(/\.(md|markdown)$/i, "");
}
const slugFromPath = (rel) => String(rel || "").replace(/\\/g, "/").replace(/^.*\//, "").replace(/\.(md|markdown|txt|html)$/i, "");

/** Butterfly 的 categories 可能是 [[a, b]]（父子），展平取每支的最后一级 + 全部上级 */
function flatten(v) {
  if (v === undefined || v === null) return [];
  const out = [];
  const push = (x) => {
    const s = String(x || "").trim();
    if (s && !out.includes(s)) out.push(s);
  };
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk);
    else push(node);
  };
  walk(v);
  return out.slice(0, 24);
}
function stripHeavy(data) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    const s = typeof v === "string" ? v : v;
    if (typeof s === "string" && s.length > 500) continue;
    out[k] = s;
  }
  return out;
}
function rewriteAssets(content, base) {
  return String(content)
    .replace(/(!\[[^\]]*\]\()\s*\/(images|uploads|img|css|js)\//g, `$1${base}/$2/`)
    .replace(/(src=")\/(images|uploads|img)\//g, `$1${base}/$2/`)
    .replace(/\{% (asset_(?:img|link|jflink))([^%]*)%\}/g, (m, tag, rest) => {
      const path = String(rest).trim().split(/\s+/)[0];
      return path ? `![image](${base}/${path.replace(/^\/+/, "")})` : m;
    });
}
function randomId(n = 16) {
  return randomBytes(n + 4).toString("base64url").replace(/[^a-zA-Z0-9]/g, "").slice(0, n) || Date.now().toString(36);
}

/* ---------------- ZIP 读取（store + deflate） ---------------- */
export function readZip(buf) {
  const out = [];
  const eocd = findEOCD(buf);
  if (!eocd) return out;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let cd = eocd.cdOffset;
  for (let i = 0; i < eocd.count; i++) {
    if (view.getUint32(cd, true) !== 0x02014b50) break;
    const method = view.getUint16(cd + 10, true);
    const dosTime = view.getUint32(cd + 12, true);
    const compSize = view.getUint32(cd + 20, true);
    const nameLen = view.getUint16(cd + 28, true);
    const extraLen = view.getUint16(cd + 30, true);
    const commentLen = view.getUint16(cd + 32, true);
    const localOff = view.getUint32(cd + 42, true);
    const name = buf.toString("utf8", cd + 46, cd + 46 + nameLen);
    cd += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith("/")) continue;
    const lhNameLen = view.getUint16(localOff + 26, true);
    const lhExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lhNameLen + lhExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    let text = "";
    try {
      const body = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
      if (!body) continue;
      text = body.toString("utf8");
    } catch {
      continue;
    }
    out.push({ name, text, date: dosToDate(dosTime) });
  }
  return out;
}
function findEOCD(buf) {
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      return { count: buf.readUInt16LE(i + 10), cdOffset: buf.readUInt32LE(i + 16) };
    }
  }
  return null;
}
function dosToDate(d) {
  const time = d & 0xffff;
  const date = (d >>> 16) & 0xffff;
  return new Date(Date.UTC(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, (time >> 11) & 31, (time >> 5) & 63, (time & 31) * 2));
}

/* ---------------- ZIP 写入（用于导出 Markdown 包） ---------------- */
export function writeZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const data = Buffer.from(e.text, "utf8");
    const crcData = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // store
    local.writeUInt32LE(crcData, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0, 8);
    head.writeUInt16LE(0, 10);
    head.writeUInt32LE(crcData, 16);
    head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(offset, 42);
    central.push(head, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cd, eocd]);
}
let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
