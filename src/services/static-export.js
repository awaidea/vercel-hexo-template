// NekoLog / services / static-export.js
// WindFlame 式部署形态：整站导出为纯静态文件（边缘托管 + CNAME），动态能力（评论/搜索/点赞/友链申请）
// 通过 site.api_base 指向已部署的 serverless 后端。
// 实现方式：不复制任何渲染逻辑，而是把路径列表喂给应用自身的路由（内部请求），保证导出结果与在线页面逐字节一致。

import { mkdir, writeFile, readFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { getApp } from "../core/app.js";
import { writeZip } from "./importer.js";

const ASSETS = ["site.css", "site.js", "comments.js", "mdui.css", "mdui.js", "admin-islands.js"];

/** 内部请求：借用真实 dispatch 管线渲染，避免导出器与路由实现漂移 */
async function render(app, path) {
  const { Readable } = await import("node:stream");
  const { dispatch } = await import("../core/http.js");
  const req = Object.assign(Readable.from([]), {
    method: "GET",
    url: path,
    headers: { host: (app.info().url || "https://nekolog.local").replace(/^https?:\/\//, "").replace(/\/.*$/, ""), "user-agent": "nekolog-export/1.0", "x-forwarded-for": "127.0.0.1" },
    socket: { remoteAddress: "127.0.0.1", encrypted: true },
  });
  const chunks = [];
  const res = {
    statusCode: 200,
    headers: {},
    writableEnded: false,
    headersSent: false,
    setHeader(k, v) {
      this.headers[String(k).toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
    },
    getHeader(k) {
      return this.headers[String(k).toLowerCase()];
    },
    writeHead(s, h = {}) {
      this.statusCode = s;
      for (const [k, v] of Object.entries(h)) this.setHeader(k, v);
      this.headersSent = true;
      return this;
    },
    write(c) {
      chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
      return true;
    },
    end(c) {
      if (c) this.write(c);
      this.writableEnded = true;
      return this;
    },
    on() {
      return this;
    },
  };
  await dispatch(app, req, res);
  return { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) };
}

/** 需要导出的全部路径 */
export async function collectPaths(app) {
  const set = app.settings;
  const store = app.store;
  const paths = ["/"];
  const per = set.num("site.posts_per_page") || 8;
  const totalPosts = Number((await store.db.get("SELECT COUNT(*) AS n FROM `nk_posts` WHERE `kind`='post' AND `status`='publish'"))?.n || 0);
  const pages = Math.max(1, Math.ceil(totalPosts / per));
  for (let p = 2; p <= pages; p++) paths.push(`/?page=${p}`);

  const posts = await store.db.all("SELECT `slug`,`date` FROM `nk_posts` WHERE `kind`='post' AND `status`='publish'");
  const prefix = String(set.get("page.post_prefix") || "/post/").replace(/\/+$/, "");
  const pattern = set.get("page.post_permalink") || "slug";
  for (const post of posts) {
    const d = new Date(post.date);
    const seg =
      pattern === "id"
        ? post.slug
        : pattern === "yyyy/mm/slug"
        ? `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${post.slug}`
        : pattern === "yyyy-mm/slug"
        ? `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}/${post.slug}`
        : post.slug;
    paths.push(`${prefix}/${seg}/`);
  }
  const statics = [
    set.get("page.archive_path"),
    set.get("page.categories_path"),
    set.get("page.tags_path"),
    set.get("page.notes_path"),
    set.get("page.links_path"),
  ];
  for (const s of statics) if (s) paths.push(s.startsWith("/") ? s : `/${s}`);

  const terms = await store.db.all("SELECT `slug`,`kind` FROM `nk_terms`");
  for (const t of terms) {
    paths.push(`${t.kind === "category" ? set.get("page.category_base") : set.get("page.tag_base")}${t.slug}/`);
  }
  const custom = await store.db.all("SELECT `slug` FROM `nk_posts` WHERE `kind`='page' AND `status`<>'hidden'");
  for (const c of custom) paths.push(`/page/${c.slug}/`);

  // 数据快照（供只读静态部署使用；搜索/评论仍走 api_base）
  paths.push("/feeds/rss.xml", "/feeds/atom.xml", "/sitemap.xml", "/robots.txt", "/manifest.webmanifest");
  paths.push("/api/v1/site", "/api/v1/posts?limit=100", "/api/v1/terms", "/api/v1/links", "/api/v1/notes?limit=100");
  return [...new Set(paths)];
}

/** 路径 → 文件（目录型 URL 落成 index.html，带查询串的和数据快照落成 JSON 文件） */
export function toFileName(path) {
  const clean = String(path).replace(/^\//, "");
  if (/\?/.test(clean) || /\.(json)$/.test(clean) || clean.startsWith("api/")) {
    return `data/${clean.replace(/\/+$/, "").replace(/[^\w.\-]/g, "_")}.json`;
  }
  if (/\.(xml|txt|webmanifest)$/.test(clean)) return clean;
  if (clean === "" || clean.endsWith("/")) return `${clean}index.html`;
  return `${clean}/index.html`;
}

/**
 * 导出静态站点
 * @param {object} app
 * @param {{dir?:string}} opt
 */
export async function exportStatic(app, opt = {}) {
  if (!(await app.installed())) {
    const e = new Error("站点尚未完成安装（/setup），无法导出静态内容");
    e.status = 409;
    throw e;
  }
  const outDir = resolve(opt.dir || process.env.NEKOLOG_EXPORT_DIR || "dist");
  const paths = await collectPaths(app);
  const files = [];
  const errors = [];

  const manifestSeen = new Set();
  const html = [];
  const data = [];
  const others = [];
  for (const path of paths) {
    const r = await render(app, path);
    if (r.status !== 200) {
      if (r.status >= 500) errors.push(`${path} → ${r.status}`);
      else if (r.status === 302 || r.status === 403) errors.push(`${path} → ${r.status}（重定向/受限，已跳过：${r.headers.location || "无"}）`);
      continue;
    }
    const name = toFileName(path);
    files.push({ name, buffer: r.body, mime: r.headers["content-type"] || "" });
    if (!manifestSeen.has(name)) manifestSeen.add(name), (name.endsWith(".html") ? html : name.startsWith("data/") ? data : others).push(name);
  }

  // 静态资源
  const publicRoot = app.assets?.root || resolve("public");
  for (const a of ASSETS) {
    const buf = await readFile(join(publicRoot, a)).catch(() => null);
    if (!buf) {
      // mdui 资源由 npm run ui 生成，未启用 UI 库时可以不存在
      if (!a.startsWith("mdui.") && a !== "admin-islands.js") errors.push(`缺少资源 ${a}`);
      continue;
    }
    files.push({ name: `_nk/${a}`, buffer: buf });
  }
  // 已上传的本地媒体（S3 模式由外链承担，不进包）
  const media = await app.store.db.all("SELECT `object_key`,`public_url`,`mime` FROM `nk_media` WHERE `storage`='local'").catch(() => []);
  for (const m of media) {
    const key = String(m.object_key || "").replace(/^\/+/, "");
    if (!key) continue;
    const buf = await app.storage.readLocal(key);
    if (buf) files.push({ name: `uploads/${key}`, buffer: buf });
  }

  const cname = String(app.settings.get("site.cname") || "").trim();
  if (cname) files.push({ name: "CNAME", buffer: Buffer.from(`${cname}\n`, "utf8") });

  // 导出清单，便于核对与二次部署
  const manifest = {
    product: app.product,
    exported_at: new Date().toISOString(),
    api_base: app.settings.get("site.api_base") || "",
    site_url: app.info().url,
    pages: html,
    data,
    assets: others,
    media: files.filter((f) => f.name.startsWith("uploads/")).map((f) => f.name),
    errors,
  };
  files.push({ name: "nekolog-export.json", buffer: Buffer.from(JSON.stringify(manifest, null, 2), "utf8") });

  await mkdir(outDir, { recursive: true });
  for (const f of files) {
    const target = join(outDir, f.name);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, f.buffer);
  }
  return { outDir, count: files.length, html: manifest.pages.length, data: manifest.data.length, errors, manifest };
}

/** 打成 zip（zip 条目本身就是二进制安全的 Buffer，直接转 latin1 交给 writeZip） */
export async function exportStaticZip(app) {
  const tmp = await mkTmp();
  const result = await exportStatic(app, { dir: tmp });
  const names = [
    ...result.manifest.pages,
    ...result.manifest.data,
    ...ASSETS.map((a) => `_nk/${a}`),
    "robots.txt",
    "sitemap.xml",
    "feeds/rss.xml",
    "feeds/atom.xml",
    "manifest.webmanifest",
    "nekolog-export.json",
    ...(String(app.settings.get("site.cname") || "").trim() ? ["CNAME"] : []),
  ];
  const entries = [];
  for (const name of [...new Set(names)]) {
    const buf = await readFile(join(tmp, name)).catch(() => null);
    if (buf) entries.push({ name, text: buf.toString("latin1") });
  }
  // 媒体文件（本地存储模式）一并装入
  for (const f of result.manifest.media || []) {
    const buf = await readFile(join(tmp, f)).catch(() => null);
    if (buf) entries.push({ name: f, text: buf.toString("latin1") });
  }
  await rm(tmp);
  return { zip: writeZip(entries), result };
}

async function mkTmp() {
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  return mkdtemp(join(tmpdir(), "nk-export-"));
}
async function rm(dir) {
  const { rm: remove } = await import("node:fs/promises");
  await remove(dir, { recursive: true, force: true }).catch(() => {});
}

export { getApp };
