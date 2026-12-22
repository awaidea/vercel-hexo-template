// NekoLog / routes / assets.js
// 静态资源：/_nk/* 前端资源（随版本变化）；/uploads/* 本地存储模式的媒体回源。

import { existsSync, statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { extname, join, resolve } from "node:path";
import { MIME } from "../core/http.js";

const HASH = new Map();
/* 无服务器产物里云函数读不到 public/ 目录（只读文件系统 + 静态资源不进函数包），
   此时必须以「构建期注入的资源指纹」作为版本，否则所有 ?v= 都退化成 0，
   而 /_nk/* 下发的是 max-age=31536000, immutable —— 改版后老访客会一年拿不到新样式。 */
const BUILD_ID = String(process.env.NEKOLOG_BUILD_ID || "").trim();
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
    let v = BUILD_ID || "0";
    try {
      const st = statSync(join(root, name));
      v = createHash("sha1").update(`${st.size}-${Math.round(st.mtimeMs)}`).digest("hex").slice(0, 10);
    } catch {
      v = BUILD_ID || "0";
    }
    STAMP.set(name, { v, at: Date.now() });
    return v;
  };
  app.assets = {
    root,
    stamp,
    has(name) {
      try {
        return existsSync(join(root, name));
      } catch {
        return false;
      }
    },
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

  // 媒体回源：本地驱动读磁盘，S3/私有桶由服务端取对象后转发（浏览器接触不到凭证与桶地址）
  const MEM = app.mediaCache || new Map();
  app.mediaCache = MEM;
  app.purgeMedia = (key) => {
    for (const k of [...MEM.keys()]) if (k.endsWith(`:${String(key || "").replace(/^\/+/, "")}`)) MEM.delete(k);
  };
  app.router.get("/uploads/:path*", async (c) => {
    const key = c.params.path || "";
    const cacheKey = `${app.storage.driver}:${key}`;
    let obj = MEM.get(cacheKey);
    if (!obj) {
      obj = await app.storage.fetchObject(key);
      if (obj && MEM.size < 40) MEM.set(cacheKey, obj);
    }
    if (!obj) return c.html(app.renderError(404, "文件不存在", c), 404);
    const ext = extname(key).toLowerCase();
    c.handled = true;
    c.res.writeHead(200, {
      "content-type": obj.mime || MIME[ext] || "application/octet-stream",
      "content-length": obj.buffer.length,
      "cache-control": obj.cache || "public, max-age=86400",
      "x-content-type-options": "nosniff",
    });
    c.res.end(obj.buffer);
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
