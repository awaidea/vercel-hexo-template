// NekoLog / routes / assets.js
// 静态资源：/_nk/* 前端资源（随版本变化）；/uploads/* 本地存储模式的媒体回源。

import { statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { extname, join, resolve } from "node:path";
import { MIME } from "../core/http.js";

const HASH = new Map();
/** 以 size+mtime 生成内容指纹：URL 随文件变化，可安全使用 immutable 长缓存 */
export async function assetVersion(name, root) {
  const key = `${name}@${root}`;
  try {
    const st = await stat(join(root, name));
    const v = createHash("sha1").update(`${st.size}-${Math.round(st.mtimeMs)}`).digest("hex").slice(0, 10);
    if (HASH.get(key) !== v) HASH.set(key, v);
    return v;
  } catch {
    return "0";
  }
}

export function registerAssets(app) {
  const root = resolve(process.env.NEKOLOG_PUBLIC || app.product.publicDir || "public");

  const STAMP = new Map();
  const stamp = (name) => {
    const hit = STAMP.get(name);
    if (hit && hit.at > Date.now() - 5000) return hit.v;
    let v = "0";
    try {
      const st = statSync(join(root, name));
      v = createHash("sha1").update(`${st.size}-${Math.round(st.mtimeMs)}`).digest("hex").slice(0, 10);
    } catch {
      v = "0";
    }
    STAMP.set(name, { v, at: Date.now() });
    return v;
  };
  app.assets = {
    root,
    stamp,
    syncUrl(name, base = "/_nk/") {
      return `${base}${name}?v=${stamp(name)}`;
    },
  };

  app.router.get("/_nk/:file", async (c) => {
    const sub = c.params.file || "";
    const target = safeJoin(root, sub, "public");
    if (!target) return c.text("not found", 404);
    const buf = await readFile(target).catch(() => null);
    if (!buf) return c.text("not found", 404);
    const ext = extname(target).toLowerCase();
    const immutable = c.query.v ? "public, max-age=31536000, immutable" : "public, max-age=300";
    c.handled = true;
    c.res.writeHead(200, {
      "content-type": ext === ".svg" ? "image/svg+xml; charset=utf-8" : MIME[ext] || "application/octet-stream",
      "content-length": buf.length,
      "cache-control": immutable,
      "x-content-type-options": "nosniff",
    });
    c.res.end(buf);
  });

  app.router.get("/uploads/:path*", async (c) => {
    const buf = await app.storage.readLocal(c.params.path || "");
    if (!buf) return c.html(app.renderError(404, "文件不存在", c), 404);
    const ext = extname(c.params.path).toLowerCase();
    c.handled = true;
    c.res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream", "content-length": buf.length, "cache-control": "public, max-age=31536000, immutable" });
    c.res.end(buf);
  });

  app.router.get("/favicon.ico", async (c) => {
    const fav = app.settings.get("brand.favicon");
    if (!fav) return c.text("", 204);
    if (/^https?:\/\//i.test(fav)) return c.redirect(fav, 302);
    if (fav.startsWith("/uploads/")) {
      const buf = await app.storage.readLocal(fav.replace("/uploads/", ""));
      if (!buf) return c.text("", 204);
      c.handled = true;
      c.res.writeHead(200, { "content-type": MIME[extname(fav)] || "image/x-icon", "content-length": buf.length, "cache-control": "public, max-age=86400" });
      return c.res.end(buf);
    }
    c.redirect(fav, 302);
  });
}

function safeJoin(root, sub, label) {
  const clean = String(sub || "").replace(/\.\./g, "").replace(/^\/+/, "");
  const abs = join(root, clean);
  if (!abs.startsWith(root)) return null;
  return abs;
}

export async function existsFile(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}
