// NekoLog / entries / edgeone.js
// 腾讯云 EdgeOne Makers / SCF Web 函数兼容入口。
// 同时兼容三种调用形态：
//   1) (req, res) —— NodeHTTP 风格（部分平台的容器运行时）
//   2) (event, context) —— API Gateway / Web 函数事件（返回 { statusCode, headers, body }）
//   3) fetch(request) —— 边缘函数风格（返回 Response）

import { Readable } from "node:stream";
import { getApp } from "../core/app.js";
import { dispatch } from "../core/http.js";

export async function handleNode(req, res) {
  const app = await getApp();
  await dispatch(app, req, res);
}

/** 事件形态 */
export async function handler(event = {}, context = {}) {
  const { req, collect } = fromEvent(event);
  const res = recorder();
  try {
    const app = await getApp();
    await dispatch(app, req, res);
  } catch (err) {
    console.error("[nekolog:edgeone]", err);
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end(`NekoLog 初始化失败：${String(err.message || err).slice(0, 300)}`);
  }
  const body = await collect(res);
  const isBase64 = body.some((b) => !isPrintable(b));
  return {
    statusCode: res.statusCode,
    headers: flattenHeaders(res.headers),
    body: isBase64 ? Buffer.concat(body).toString("base64") : Buffer.concat(body).toString("utf8"),
    isBase64Encoded: isBase64,
    context,
  };
}

/** fetch 形态（边缘函数） */
export async function fetch(request) {
  const url = new URL(request.url);
  const res = recorder();
  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers: headersToObject(request.headers),
    socket: { remoteAddress: request.headers.get("x-real-ip") || "0.0.0.0", encrypted: url.protocol === "https:" },
  };
  req[Symbol.asyncIterator] = async function* () {
    if (request.body) for await (const chunk of request.body) yield chunk;
  };
  if (!req[Symbol.asyncIterator]) Object.defineProperty(req, Symbol.asyncIterator, { value: () => [][Symbol.asyncIterator]() });
  try {
    const app = await getApp();
    await dispatch(app, req, res);
  } catch (err) {
    return new Response(`NekoLog 初始化失败：${String(err.message || err).slice(0, 300)}`, { status: 500 });
  }
  const body = Buffer.concat(await collect(res));
  return new Response(body, { status: res.statusCode, headers: res.headers });
}

export default handler;
export const main = handler;

/* ---------------- 事件 -> IncomingMessage 形状 ---------------- */
function fromEvent(event) {
  const method = event.httpMethod || event.method || "GET";
  const path = event.path || event.rawPath || (event.rawUrl ? new URL(event.rawUrl, "http://x").pathname : "/");
  const qs = event.queryStringParameters || event.query || {};
  const search = new URLSearchParams(qs).toString();
  const headers = lowerKeys(event.headers || event.httpHeaders || {});
  const raw = event.body ?? "";
  const bodyBuf = event.isBase64Encoded ? Buffer.from(String(raw), "base64") : Buffer.from(String(raw || ""), "utf8");
  const stream = Readable.from(bodyBuf.length ? [bodyBuf] : []);
  const req = Object.assign(stream, {
    method,
    url: path + (search ? `?${search}` : ""),
    headers,
    socket: { remoteAddress: headers["x-real-ip"] || headers["x-forwarded-for"]?.split(",")[0]?.trim() || "0.0.0.0", encrypted: String(headers["x-forwarded-proto"] || "https") === "https" },
  });
  return { req, collect: (r) => r._chunks };
}

/* ---------------- 迷你 ServerResponse ---------------- */
function recorder() {
  const chunks = [];
  return {
    statusCode: 200,
    headers: {},
    writableEnded: false,
    headersSent: false,
    _chunks: chunks,
    setHeader(k, v) {
      this.headers[String(k).toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
    },
    getHeader(k) {
      return this.headers[String(k).toLowerCase()];
    },
    writeHead(status, headers = {}) {
      this.statusCode = status;
      for (const [k, v] of Object.entries(headers)) this.setHeader(k, v);
      this.headersSent = true;
      return this;
    },
    write(chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    },
    end(chunk) {
      if (chunk) this.write(chunk);
      this.writableEnded = true;
      return this;
    },
    on() {
      return this;
    },
  };
}
async function collect(res) {
  if (!res.writableEnded) await new Promise((r) => setTimeout(r, 30));
  return res._chunks.length ? res._chunks : [Buffer.alloc(0)];
}
function isPrintable(buf) {
  for (const b of buf) if (b < 9 || (b > 13 && b < 32) || b === 127) return false;
  return true;
}
function lowerKeys(o) {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) out[String(k).toLowerCase()] = Array.isArray(v) ? v.join(",") : v;
  return out;
}
function headersToObject(h) {
  const out = {};
  try {
    for (const [k, v] of h.entries()) out[k.toLowerCase()] = v;
  } catch {
    /* 某些运行时不支持 entries() */
  }
  return out;
}
function flattenHeaders(h) {
  const out = {};
  for (const [k, v] of Object.entries(h || {})) out[k] = Array.isArray(v) ? String(v[0]) : String(v);
  return out;
}
