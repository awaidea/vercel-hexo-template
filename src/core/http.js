// NekoLog / core / http.js
// 零依赖微框架：路由表、请求上下文、body 解析（json / urlencoded / multipart）、静态资源。

import { parseCookies, safeHtml, sanitizeFilename } from "./util.js";

/** 无服务器环境判定（每次读环境，便于测试与运行时注入） */
function onServerless() {
  return Boolean(
    process.env.VERCEL ||
    process.env.CLOUDFLARE_ENV ||
    process.env.EO_RUNTIME ||
    process.env.EO_MAKERS ||
    process.env.MAKERS_RUNTIME ||
    process.env.AWS_LAMBDA_FUNCTION_VERSION
  );
}

const MAX_BODY = Number(process.env.NEKOLOG_MAX_BODY || 12 * 1024 * 1024); // 12MB，覆盖图片上传

/* ---------------- 路由 ---------------- */
export class Router {
  constructor() {
    this.routes = [];
  }
  /** path 支持 /post/:slug 形式；method 支持 * */
  add(method, path, handler, opts = {}) {
    // 允许两种写法：add(m, path, handler, opts) 与 add(m, path, opts, handler)
    if (typeof handler !== "function") {
      const carried = opts;
      opts = { ...(handler || {}) };
      handler = typeof carried === "function" ? carried : opts.handler;
    }
    if (typeof handler !== "function") throw new Error(`路由 ${method} ${path} 缺少处理函数`);
    const keys = [];
    const pattern = String(path)
      .replace(/\/+$/, "")
      .split("/")
      .filter((s) => s !== "")
      .map((seg) => {
        if (seg.startsWith(":") && seg.endsWith("*")) {
          // /uploads/:path* —— 允许多段通配（对象存储按年/月分目录时也需要）
          keys.push(seg.slice(1, -1));
          return "(?:/)?(.*)";
        }
        if (seg.startsWith(":")) {
          keys.push(seg.slice(1));
          return "([^/]+)";
        }
        if (seg === "*") {
          keys.push("wildcard");
          return "(.*)";
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("/");
    this.routes.push({ method: method.toUpperCase(), regex: new RegExp(`^/?${pattern}/?$`), keys, handler, opts });
    return this;
  }
  get(p, h, o) {
    return this.add("GET", p, h, o);
  }
  post(p, h, o) { return this.add("POST", p, h, o); }
  put(p, h, o) { return this.add("PUT", p, h, o); }
  patch(p, h, o) { return this.add("PATCH", p, h, o); }
  delete(p, h, o) { return this.add("DELETE", p, h, o); }
  match(method, pathname) {
    let pathExists = false;
    for (const r of this.routes) {
      const m = r.regex.exec(pathname);
      if (!m) continue;
      pathExists = true;
      if (r.method !== "*" && r.method !== method.toUpperCase()) continue;
      const params = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1] ?? "")));
      return { route: r, params };
    }
    return pathExists ? { methodMismatch: true } : null;
  }
}

/* ---------------- 上下文 ---------------- */
export function makeContext(req, res, url, params, ctx = {}) {
  const cookies = parseCookies(req.headers.cookie);
  const c = {
    req,
    res,
    url,
    method: (req.method || "GET").toUpperCase(),
    path: decodeURIComponent(url.pathname || "/"),
    query: Object.fromEntries(url.searchParams.entries()),
    params,
    cookies,
    headers: req.headers,
    ip: clientIp(req),
    ua: String(req.headers["user-agent"] || "").slice(0, 300),
    host: String(req.headers.host || "localhost"),
    protocol: String(req.headers["x-forwarded-proto"] || (req.socket?.encrypted ? "https" : "http")),
    body: null,
    files: [],
    state: {},
    log: (...a) => console.log("[nekolog]", ...a),
    ...ctx,
  };
  c.siteUrl = () => c.site?.site_url || `${c.protocol}://${c.host}`;
  return c;
}

export function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || req.headers["cf-connecting-ip"];
  if (fwd) return String(fwd).split(",")[0].trim();
  return req.socket?.remoteAddress || "0.0.0.0";
}

/** 响应是否已下发 Cookie。注意：云函数桥接层的 getHeader("set-cookie") 会返回空数组，
 *  而 `[]` 是真值 —— 直接判真会把所有页面误判为“带 Cookie”，导致边缘缓存永不生效。 */
function hasSetCookie(c) {
  try {
    const raw = typeof c.res?.getHeader === "function" ? c.res.getHeader("set-cookie") : c?.headers?.["set-cookie"];
    if (!raw) return false;
    const list = Array.isArray(raw) ? raw : [raw];
    return list.some((v) => String(v || "").trim().length > 0);
  } catch {
    return true;
  }
}

/** 匿名公开页才允许进共享缓存：带会话 Cookie 的请求一律排除 */
function htmlCacheHeaders(c, status = 200) {
  try {
    if (!c?.state?.edgeCache || status !== 200) return {};
    if (hasSetCookie(c)) return {}; // 已经下发 Cookie（登录态 / CSRF）就不能进共享缓存
    return { "cache-control": HTML_CACHE, vary: "Cookie" };
  } catch {
    return {};
  }
}

/* ---------------- 响应 ---------------- */
export function sendHtml(c, html, status = 200) {
  const buf = Buffer.from(html, "utf8");
  c.res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "content-length": buf.length,
    "x-content-type-options": "nosniff",
    "x-nekolog": "NekoLog",
    ...htmlCacheHeaders(c, status),
  });
  c.res.end(buf);
}
export function sendJson(c, data, status = 200) {
  const buf = Buffer.from(JSON.stringify(data), "utf8");
  c.res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": buf.length });
  c.res.end(buf);
}
export function sendText(c, text, status = 200, type = "text/plain; charset=utf-8") {
  const buf = Buffer.from(String(text), "utf8");
  c.res.writeHead(status, { "content-type": type, "content-length": buf.length });
  c.res.end(buf);
}
export function redirect(c, to, status = 302) {
  c.res.writeHead(status, { location: to, "content-type": "text/plain; charset=utf-8" });
  c.res.end();
}
export function notFound(c, app) {
  if (wantsJson(c)) return sendJson(c, { error: "not_found", path: c.path }, 404);
  const html = app?.renderError ? app.renderError(404, "页面不存在", c) : errorHtml(404, "页面不存在");
  sendHtml(c, html, 404);
}
export const wantsJson = (c) =>
  c.path.startsWith("/api/") ||
  String(c.headers.accept || "").includes("application/json") === true && c.path !== "/" ||
  c.headers["x-nekolog-json"] === "1";

/* ---------------- body 读取 ---------------- */
export async function readBody(req) {
  if (req._nk_body) return req._nk_body;
  const chunks = [];
  let size = 0;
  for await (const ch of req) {
    size += ch.length;
    if (size > MAX_BODY) {
      const err = new Error("payload_too_large");
      err.status = 413;
      throw err;
    }
    chunks.push(ch);
  }
  req._nk_body = Buffer.concat(chunks);
  return req._nk_body;
}

export async function parseBody(c) {
  if (c.body) return c;
  if (["GET", "HEAD", "DELETE"].includes(c.method)) {
    c.body = {};
    return c;
  }
  const raw = await readBody(c.req);
  const type = String(c.headers["content-type"] || "").split(";")[0].trim();
  c.rawBody = raw;
  if (!raw.length) {
    c.body = {};
    return c;
  }
  if (type === "application/json") {
    try {
      c.body = JSON.parse(raw.toString("utf8"));
    } catch {
      const err = new Error("invalid_json");
      err.status = 400;
      throw err;
    }
  } else if (type === "multipart/form-data") {
    const { fields, files } = parseMultipart(raw, String(c.headers["content-type"] || ""));
    c.body = fields;
    c.files = files;
  } else if (type === "application/x-www-form-urlencoded") {
    c.body = Object.fromEntries(new URLSearchParams(raw.toString("utf8")).entries());
  } else if (type === "application/octet-stream") {
    c.body = {};
    c.files = [{ field: "file", filename: c.query.filename || "upload.bin", type: "application/octet-stream", data: raw }];
  } else {
    c.body = {};
  }
  return c;
}

/**
 * 紧凑 multipart/form-data 解析器（无外部依赖）
 * 支持多个同名文件字段；文本字段进入 body，文件进入 files。
 */
export function parseMultipart(buffer, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || "");
  const boundary = m ? (m[1] || m[2]).trim() : null;
  const fields = {};
  const files = [];
  if (!boundary) return { fields, files };

  const delim = Buffer.from(`--${boundary}`);
  let start = buffer.indexOf(delim);
  if (start < 0) return { fields, files };
  start += delim.length;

  while (start < buffer.length) {
    if (buffer.slice(start, start + 2).toString() === "--") break;
    if (buffer[start] === 13) start += 2; // 跳过 CRLF
    const headEnd = buffer.indexOf("\r\n\r\n", start);
    if (headEnd < 0) break;
    const head = buffer.slice(start, headEnd).toString("utf8");
    const next = buffer.indexOf(delim, headEnd);
    if (next < 0) break;
    let data = buffer.slice(headEnd + 4, next);
    if (data.slice(-2).toString() === "\r\n") data = data.slice(0, -2);

    const nameM = /name="([^"]*)"/i.exec(head);
    const fileM = /filename="([^"]*)"/i.exec(head);
    const typeM = /content-type:\s*([^\r\n;]+)/i.exec(head);
    const field = nameM ? nameM[1] : "value";
    if (fileM && fileM[1]) {
      files.push({
        field,
        filename: sanitizeFilename(fileM[1]),
        type: (typeM ? typeM[1] : "application/octet-stream").trim(),
        data,
        size: data.length,
      });
    } else if (fileM) {
      // 用户未选择文件时浏览器仍会提交空字段
      if (!fields[field]) fields[field] = "";
    } else {
      const value = data.toString("utf8");
      if (field.endsWith("[]")) {
        const key = field.slice(0, -2);
        (fields[key] = fields[key] || []).push(value);
      } else if (fields[field] !== undefined) {
        fields[field] = Array.isArray(fields[field]) ? [...fields[field], value] : [fields[field], value];
      } else {
        fields[field] = value;
      }
    }
    start = next + delim.length;
  }
  return { fields, files };
}


/* ---------------- 静态资源 ---------------- */
export const MIME = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".mp4": "video/mp4",
  ".webmanifest": "application/manifest+json",
};

export function serveBuffer(c, buf, mime, { cache = "no-cache", download = null, extra = {} } = {}) {
  const headers = { "content-type": mime, "content-length": buf.length, "cache-control": cache, ...extra };
  if (download) headers["content-disposition"] = `attachment; filename="${encodeURIComponent(download)}"`;
  c.res.writeHead(200, headers);
  c.res.end(buf);
}

/* ---------------- 错误页 ---------------- */
export function errorHtml(status, message, detail) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${status} · ${safeHtml(message)}</title>
<style>
:root{color-scheme:dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#101014;color:#e6e6ea}
.card{padding:40px 44px;border-radius:28px;background:#1a1a20;border:1px solid #2a2a34;max-width:min(92vw,560px)}
h1{margin:0 0 8px;font-size:56px;letter-spacing:-2px;font-weight:800}
p{margin:0;color:#a9a9b8}
code{background:#22222b;padding:2px 6px;border-radius:6px;font-size:12px}
a{color:#c5b3ff}
</style>
<div class="card"><h1>${status}</h1><p>${safeHtml(message)}</p>${detail ? `<p><code>${safeHtml(String(detail).slice(0, 400))}</code></p>` : ""}
<p style="margin-top:18px"><a href="/">返回首页</a></p></div></html>`;
}

/**
 * 静态前端 + 远端后端的跨域放行（WindRelease 式：assets 与 worker 同域时不需要；
 * 分域部署时必须在「集成」里显式声明允许来源，否则一律不下发 CORS 头）
 */
function applyCors(app, c, res, url) {
  const isApi = c.path.startsWith("/api/") || c.path.startsWith("/feeds/");
  if (!isApi) return;
  const list = (app.settings.get("api.allow_origin") || []).map((x) => String(x).trim()).filter(Boolean);
  if (!list.length) return;
  const origin = String(c.headers.origin || "");
  const allowed = list.includes("*") || list.some((p) => (p.includes("*") ? new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$").test(origin) : p === origin));
  if (origin && allowed) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-credentials", "false");
    res.setHeader("access-control-allow-headers", "content-type, authorization, x-nekolog-json, x-csrf-token");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    res.setHeader("access-control-max-age", "600");
  }
}

/* ---------------- 响应糖 ---------------- */
function sugar(c) {
  const end = (status, headers, buf) => {
    c.handled = true;
    c.res.writeHead(status, { ...headers, "content-length": buf.length });
    c.res.end(buf);
  };
  c.html = (str, status = 200) =>
    end(
      status,
      {
        "content-type": "text/html; charset=utf-8",
        "x-content-type-options": "nosniff",
        ...htmlCacheHeaders(c, status),
      },
      Buffer.from(String(str), "utf8")
    );
  c.json = (obj, status = 200) => end(status, { "content-type": "application/json; charset=utf-8" }, Buffer.from(JSON.stringify(obj), "utf8"));
  c.text = (str, status = 200, type = "text/plain; charset=utf-8", extra = {}) => end(status, { "content-type": type, ...extra }, Buffer.from(String(str), "utf8"));
  c.xml = (str, status = 200) => end(status, { "content-type": "application/xml; charset=utf-8" }, Buffer.from(String(str), "utf8"));
  c.redirect = (to, status = 302) => {
    c.handled = true;
    c.res.writeHead(status, { location: to });
    c.res.end();
  };
}

/* ---------------- 分发 ---------------- */
const HTML_CACHE = "public, max-age=0, s-maxage=120, stale-while-revalidate=600";
const PRIVATE_PATH = /^(\/(admin|setup|api|uploads|feeds)(\/|$)|\/robots\.txt)/;

export async function dispatch(app, req, res) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const c = makeContext(req, res, url, {}, { app });
  sugar(c);

  // 跨域预检：静态前端分域部署时先在边缘放行
  if ((req.method || "GET").toUpperCase() === "OPTIONS" && (url.pathname.startsWith("/api/") || url.pathname.startsWith("/feeds/"))) {
    applyCors(app, { path: url.pathname, headers: req.headers, method: "OPTIONS" }, res, url);
    res.writeHead(204, { "content-length": "0" });
    res.end();
    return;
  }

  try {
    const found = app.router.match(req.method || "GET", url.pathname);
    if (!found) {
      if (app.renderError) return c.html(app.renderError(404, "页面不存在", c), 404);
      return c.html(errorHtml(404, "页面不存在"), 404);
    }
    if (found.methodMismatch) return c.text("method not allowed", 405);

    c.params = found.params;
    c.route = found.route;

    // 安全响应头（CSP 可由设置覆盖，默认宽松以容纳自定义脚本/图片源）
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
    res.setHeader("x-frame-options", "SAMEORIGIN");
    const csp = String(app.settings.get("security.csp") || "").trim();
    res.setHeader(
      "content-security-policy",
      csp ||
        "default-src 'self'; script-src 'self' 'unsafe-inline' https:; style-src 'self' 'unsafe-inline' https:; font-src 'self' data: https:; img-src 'self' data: blob: https: http:; media-src 'self' data: https:; connect-src 'self' https:; frame-ancestors 'self'; base-uri 'self'; form-action 'self' https:"
    );
    if (c.path.startsWith("/admin") || c.path.startsWith("/setup")) res.setHeader("x-robots-tag", "noindex, nofollow");
    applyCors(app, c, res, url);
    if (app.settings.bool("adv.feature_flags") === false) void 0;
    // 无服务器部署下把匿名公开页面交给边缘缓存：否则每个访客都要等函数冷启动（实测首字节 15 秒）。
    // 只在「请求完全不带 Cookie」时启用 —— 带 Cookie 的一定是会话/预览/统计场景，绝不能把
    // 别人的登录态导航缓存给他人；响应侧还会再检查一次 set-cookie。
    const flagged = (app.settings.get("adv.feature_flags") || []).includes("edge-cache");
    c.state.edgeCache = (onServerless() || flagged) && !c.headers.cookie && (c.method === "GET" || c.method === "HEAD") && !PRIVATE_PATH.test(c.path);

    if (app.installGate) {
      const stopped = await app.installGate(c);
      if (stopped) return;
    }

    if (found.route.opts.body !== false) await parseBody(c);
    for (const guard of app.guards) {
      await guard(c);
      if (c.handled) return;
    }

    if (found.route.opts.auth) {
      const adminBase = String(app.settings.get("security.admin_path") || "/admin").replace(/\/+$/, "");
      if (!c.state.user) {
        const back = encodeURIComponent(url.pathname + url.search);
        if (wantsJson(c)) return c.json({ error: "unauthorized", message: "需要登录" }, 401);
        return c.redirect(`${adminBase}/login?next=${back}`);
      }
      // 后台 HTML 区必须是浏览器会话（带 Cookie + CSRF），不接受 Bearer 令牌
      if (found.route.opts.session === true && !c.state.sessionUser) {
        if (wantsJson(c)) return c.json({ error: "session_required", message: "后台仅接受登录会话" }, 403);
        return c.redirect(`${adminBase}/login?next=${encodeURIComponent(url.pathname + url.search)}`);
      }
      const roleOk = found.route.opts.write === false ? true : app.auth.canAdmin(c) || (c.state.scopes && c.state.scopes.includes("write"));
      if (found.route.opts.admin !== false && !roleOk) {
        if (wantsJson(c)) return c.json({ error: "forbidden", message: "需要管理员权限" }, 403);
        return c.html(app.renderError ? app.renderError(403, "需要管理员权限", c) : errorHtml(403, "需要管理员权限"), 403);
      }
    }

    await found.route.handler(c);
    if (!res.writableEnded && !c.handled) c.text("", 204);
  } catch (err) {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error("[nekolog:error]", c.method, c.path, err);
    if (res.writableEnded || c.handled) return;
    if (wantsJson(c)) return c.json({ error: err.code || "error", message: String(err.message || err).slice(0, 300) }, status);
    if (status === 404) {
      return c.html(app.renderError ? app.renderError(404, "页面不存在", c) : errorHtml(404, "页面不存在"), 404);
    }
    return c.html(app.renderError ? app.renderError(status, status === 403 ? "没有权限" : "出了点问题", c) : errorHtml(status, "出了点问题", err.message), status);
  }
}
