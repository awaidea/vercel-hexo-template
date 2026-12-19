// NekoLog / tests / harness.js
// 极简测试基座：用例注册、断言、进程内 HTTP 客户端（带 Cookie Jar / multipart 构造）。
// 不依赖任何测试框架，便于 CI（Vitest/Jest/纯 node）之外直接 `node tests/run.js`。

import { Readable } from "node:stream";
import { createHmac, createHash } from "node:crypto";

export const registry = [];
let currentFile = "root";
export const setCurrentFile = (f) => (currentFile = f);

export function test(name, fn, opts = {}) {
  registry.push({ name: `${currentFile} :: ${name}`, fn, skip: opts.skip || false, only: opts.only || false, file: currentFile });
}
/** 支持同步或异步的用例组；异步组请在调用处 await */
export async function suite(title, body) {
  const prev = currentFile;
  currentFile = title;
  await body();
  currentFile = prev;
}

/* ---------------- 断言 ---------------- */
export function ok(v, msg) {
  if (!v) throw new Error(msg || `期望为真，实际：${fmt(v)}`);
}
export function eq(a, b, msg) {
  if (a !== b) throw new Error(`${msg || "值不相等"}：期望 ${fmt(b)}，实际 ${fmt(a)}`);
}
export function ne(a, b, msg) {
  if (a === b) throw new Error(`${msg || "值不应相等"}：${fmt(a)}`);
}
export function has(hay, needle, msg) {
  const h = String(hay ?? "");
  if (!h.includes(needle)) throw new Error(`${msg || "未包含子串"}：缺少 ${fmt(needle)}（片段：${h.slice(0, 160)}…）`);
}
export function notHas(hay, needle, msg) {
  const h = String(hay ?? "");
  if (h.includes(needle)) throw new Error(`${msg || "不应包含子串"}：出现了 ${fmt(needle)}`);
}
export function match(re, str, msg) {
  if (!re.test(String(str ?? ""))) throw new Error(`${msg || "不匹配正则"} ${re}：${fmt(str)}`);
}
export async function throws(fn, testFn, msg) {
  try {
    await fn();
  } catch (e) {
    if (!testFn || testFn(e)) return e;
    throw new Error(`${msg || "异常类型不符"}：${e.message}`);
  }
  throw new Error(msg || "期望抛出异常，但没有");
}
const fmt = (v) => (typeof v === "string" ? JSON.stringify(v.length > 80 ? v.slice(0, 80) + "…" : v) : JSON.stringify(v));

/* ---------------- 假响应对象 ---------------- */
function recorder() {
  const chunks = [];
  return {
    statusCode: 200,
    headers: {},
    writableEnded: false,
    headersSent: false,
    _chunks: chunks,
    setHeader(k, v) {
      const key = String(k).toLowerCase();
      if (key === "set-cookie") {
        const list = Array.isArray(v) ? v : [v];
        this.headers["set-cookie"] = [...(this.headers["set-cookie"] || []), ...list];
        return;
      }
      this.headers[key] = Array.isArray(v) ? v.join(", ") : String(v);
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
}

/* ---------------- 进程内客户端 ---------------- */
export class Client {
  constructor(dispatch) {
    this.dispatch = dispatch;
    this.cookies = new Map();
    this.ip = "10.0.0.9";
  }
  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  absorb(res) {
    for (const raw of res.headers["set-cookie"] || []) {
      const [pair] = String(raw).split(";");
      const i = pair.indexOf("=");
      if (i > 0) {
        const name = pair.slice(0, i);
        const value = pair.slice(i + 1);
        if (value === "") this.cookies.delete(name);
        else this.cookies.set(name, value);
      }
    }
  }
  /**
   * @param {string} method
   * @param {string} path
   * @param {{json?:any, form?:object, files?:Array<{field:string,filename:string,type:string,data:Buffer}>, headers?:object, ip?:string, raw?:string|Buffer}} opt
   */
  async request(method, path, opt = {}) {
    const url = new URL(path, "http://test.local");
    const headers = { "user-agent": "nekolog-test/1.0", host: "test.local", ...(opt.headers || {}) };
    let bodyBuf = Buffer.alloc(0);
    if (opt.json !== undefined) {
      bodyBuf = Buffer.from(JSON.stringify(opt.json), "utf8");
      headers["content-type"] = "application/json";
    } else if (opt.form) {
      bodyBuf = Buffer.from(new URLSearchParams(stringifyForm(opt.form)).toString(), "utf8");
      headers["content-type"] = "application/x-www-form-urlencoded";
    } else if (opt.files || opt.multipart) {
      const boundary = "----NekoLogTest" + Math.random().toString(36).slice(2);
      bodyBuf = buildMultipart(boundary, opt.multipart || {}, opt.files || []);
      headers["content-type"] = `multipart/form-data; boundary=${boundary}`;
    } else if (opt.raw !== undefined) {
      bodyBuf = Buffer.isBuffer(opt.raw) ? opt.raw : Buffer.from(String(opt.raw));
      headers["content-type"] = headers["content-type"] || "text/plain";
    }
    if (bodyBuf.length) headers["content-length"] = String(bodyBuf.length);
    if (this.cookies.size) headers.cookie = this.cookieHeader();
    headers["x-forwarded-for"] = opt.ip || this.ip;

    const req = Object.assign(Readable.from(bodyBuf.length ? [bodyBuf] : []), {
      method,
      url: url.pathname + url.search,
      headers,
      socket: { remoteAddress: opt.ip || this.ip, encrypted: false },
    });
    const res = recorder();
    await this.dispatch(req, res);
    this.absorb(res);
    const body = Buffer.concat(res._chunks);
    const text = body.toString("utf8");
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return {
      status: res.statusCode,
      headers: res.headers,
      body,
      text,
      json,
      get location() {
        return res.headers.location || "";
      },
      csrf: extractCsrf(text),
    };
  }
  get(p, o) { return this.request("GET", p, o); }
  post(p, o) { return this.request("POST", p, o); }
  put(p, o) { return this.request("PUT", p, o); }
  delete(p, o) { return this.request("DELETE", p, o); }
}

function stringifyForm(form) {
  const out = {};
  for (const [k, v] of Object.entries(form || {})) {
    if (v === undefined || v === null) continue;
    out[k] = Array.isArray(v) ? v.join(",") : String(typeof v === "object" ? JSON.stringify(v) : v);
  }
  return out;
}

export function buildMultipart(boundary, fields, files) {
  const parts = [];
  const dash = Buffer.from(`--${boundary}\r\n`);
  const head = (name, filename, type) => {
    let d = `Content-Disposition: form-data; name="${name}"`;
    if (filename) d += `; filename="${filename}"`;
    if (type) d += `\r\nContent-Type: ${type}`;
    return Buffer.from(d + "\r\n\r\n", "utf8");
  };
  for (const [k, v] of Object.entries(fields || {})) {
    if (v === undefined || v === null) continue;
    const vals = Array.isArray(v) ? v : [v];
    for (const val of vals) {
      parts.push(dash, head(k), Buffer.from(String(val), "utf8"), Buffer.from("\r\n"));
    }
  }
  for (const f of files || []) {
    parts.push(dash, head(f.field || "file", f.filename, f.type), f.data, Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(parts);
}

export function extractCsrf(html) {
  const m = /csrf":"([^"]+)"/.exec(String(html || ""));
  if (m) return m[1];
  const f = /name="_csrf" value="([^"]+)"/.exec(String(html || ""));
  return f ? f[1] : "";
}

/** 最小 PNG（1x1）用于上传测试 */
export function tinyPng() {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
    "base64"
  );
  return png;
}

export const sha = (s) => createHash("sha256").update(String(s)).digest("hex");
export const hmac = (k, s) => createHmac("sha256", String(k)).update(String(s)).digest("hex");
