// NekoLog / entries / makers.js
// EdgeOne Makers Cloud Functions（Node.js 运行时）入口。
//
// 平台契约（https://pages.edgeone.ai/zh/document/node-functions）：
//   - 文件即路由：cloud-functions/[[default]].js 捕获全部未命中静态资源的路径
//   - 静态资源优先于函数路由，因此 /_nk/*、/favicon.ico 等由边缘直接回源，不进函数
//   - handler 形如 onRequest(context) / onRequestGet(context)…，context = { request, params, env, clientIp, geo, server, uuid }
//   - 必须返回 Web Response 对象
//
// 应用本身是 Node 的 (req, res) 管线，这里做一次 Request <-> req/res 的桥接；
// 桥接层是无状态函数环境的关键，因此单独可测（tests/06-serverless.test.js）。

import { Readable } from "node:stream";
import { getApp } from "../core/app.js";
import { dispatch } from "../core/http.js";

/** 平台 env 注入兜底：部分运行时只在 context.env 暴露，不落 process.env */
export function absorbEnv(context = {}) {
  const injected = [];
  for (const [k, v] of Object.entries(context.env || {})) {
    if (typeof v !== "string" || !v) continue;
    if (process.env[k] === undefined) {
      process.env[k] = v;
      injected.push(k);
    }
  }
  return injected;
}

/** Web Request -> Node 风格的 IncomingMessage 形状 */
export async function toNodeRequest(request, context = {}) {
  const url = new URL(request.url);
  const headers = {};
  for (const [k, v] of request.headers.entries()) headers[k.toLowerCase()] = v;
  // 平台提供真实客户端 IP 时优先使用，避免所有访客共用一个限流桶
  if (context.clientIp) headers["x-forwarded-for"] = String(context.clientIp);
  const body = request.method === "GET" || request.method === "HEAD" ? null : await request.arrayBuffer();
  const stream = Readable.from(body && body.byteLength ? [Buffer.from(body)] : []);
  return Object.assign(stream, {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    socket: { remoteAddress: context.clientIp || headers["x-forwarded-for"] || "0.0.0.0", encrypted: url.protocol === "https:" },
  });
}

/** 迷你 ServerResponse：收集状态码、响应头（含 Set-Cookie 多值）与二进制主体 */
export function collectResponse() {
  const chunks = [];
  const res = {
    statusCode: 200,
    statusMessage: "",
    headers: {},
    cookies: [],
    writableEnded: false,
    headersSent: false,
    setHeader(k, v) {
      const key = String(k).toLowerCase();
      if (key === "set-cookie") {
        res.cookies.push(...(Array.isArray(v) ? v : [v]).map(String));
        return;
      }
      res.headers[key] = Array.isArray(v) ? v.join(", ") : String(v);
    },
    getHeader(k) {
      const key = String(k).toLowerCase();
      return key === "set-cookie" ? res.cookies : res.headers[key];
    },
    writeHead(code, headers = {}) {
      res.statusCode = code;
      for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
      res.headersSent = true;
      return res;
    },
    write(chunk) {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    },
    end(chunk) {
      if (chunk) res.write(chunk);
      res.writableEnded = true;
      return res;
    },
    on() {
      return res;
    },
    once() {},
    removeHeader(k) {
      delete res.headers[String(k).toLowerCase()];
    },
    flushHeaders() {},
    getBody() {
      return Buffer.concat(chunks);
    },
  };
  return res;
}

/** 核心桥接：一次函数调用 = 一次完整应用请求（冷启动后实例内的连接池复用） */
export async function handleRequest(request, context = {}) {
  absorbEnv(context);
  let app;
  try {
    app = await getApp();
  } catch (err) {
    console.error("[nekolog:makers] 应用初始化失败", err);
    const hint = err.code === "db_not_configured" ? "请在 Makers 项目的环境变量里配置 NEKOLOG_DB_URL（Neon / TiDB / Turso 连接串）。" : "详见函数日志。";
    return textResponse(`NekoLog 初始化失败：${String(err.message || err).slice(0, 300)}\n\n${hint}`, 503);
  }
  const req = await toNodeRequest(request, context);
  const res = collectResponse();
  try {
    await dispatch(app, req, res);
  } catch (err) {
    console.error("[nekolog:makers] 请求处理失败", err);
    if (!res.headersSent) res.statusCode = 500;
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(res.headers)) {
    if (["content-length", "transfer-encoding", "connection"].includes(k)) continue;
    try {
      headers.append(k, v);
    } catch {
      /* 非法头值直接丢弃，避免整个响应失败 */
    }
  }
  for (const cookie of res.cookies) headers.append("set-cookie", cookie);
  const body = res.getBody();
  if (request.method === "HEAD") return new Response(null, { status: res.statusCode, headers });
  return new Response(body.length || res.statusCode !== 204 ? body : null, { status: res.statusCode, headers });
}

function textResponse(text, status = 200) {
  return new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

/** Makers 的 catch-all 入口：所有方法都走同一个桥接函数 */
export function onRequest(context) {
  return handleRequest(context.request, context);
}
export const onRequestGet = onRequest;
export const onRequestPost = onRequest;
export const onRequestPut = onRequest;
export const onRequestPatch = onRequest;
export const onRequestDelete = onRequest;
export const onRequestHead = onRequest;
export const onRequestOptions = onRequest;

export default onRequest;
