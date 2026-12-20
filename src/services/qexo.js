// NekoLog / services / qexo.js
// Qexo Public API 客户端（友链方向）。参考文档 https://oplog.cn/qexo/dev/api.html
//
// 实测要点（panel.catp.cc）：
// - 路径会 308 跳转到带斜杠形式，因此必须跟随重定向；
// - GET  /pub/friends      🌐 公开，返回 { data:[{name,url,image,description,time}], status:true }
// - GET  /pub/get_friends  🔒 需 token，额外返回每条的 status（含隐藏项）；token 错误返回 { msg:"鉴权错误！", status:false }
// - time 是友链的主键（编辑/删除都靠它），值可能是 "1747063142.416315" 这种带小数秒的字符串
// - 脏数据常见（image 带乱码后缀、url 缺协议），映射层必须容错
//
// 该模块只负责“取数据 + 归一”，落库与合并逻辑在 services/link-sync.js。

import { iso } from "../core/util.js";

const DEFAULT_TIMEOUT = 8000;
const DEFAULT_TTL = 300;
// 页面渲染等待上游的预算：超过就先出页面，拉取转入后台继续
const DEFAULT_WAIT = 1200;

export class Qexo {
  /**
   * @param {{endpoint?:string,token?:string,timeout?:number,cache?:{get:Function,set:Function,del:Function},cacheTtl?:number}} cfg
   */
  constructor(cfg = {}) {
    this.endpoint = normalizeEndpoint(cfg.endpoint);
    this.token = String(cfg.token || "").trim();
    this.timeout = Number(cfg.timeout) || DEFAULT_TIMEOUT;
    this.cache = cfg.cache || null;
    this.cacheTtl = Number(cfg.cacheTtl) || DEFAULT_TTL;
    this.inflight = new Map();
  }

  get configured() {
    return Boolean(this.endpoint);
  }

  url(path) {
    return `${this.endpoint}/pub/${path}`;
  }

  /** 连接自检：/pub/status 为公开接口，可同时验证域名可达与响应结构 */
  async ping() {
    if (!this.configured) return { ok: false, error: "未配置 Qexo 端点", endpoint: "" };
    const r = await this.#request("status", {}, { cacheKey: "" });
    if (!r.ok) return { ok: false, endpoint: this.endpoint, ...r };
    return {
      ok: r.json?.status === true,
      endpoint: this.endpoint,
      posts: r.json?.data?.posts ?? null,
      last: r.json?.data?.last ?? null,
      error: r.json?.status === true ? "" : r.json?.msg || "响应 status 不为 true",
      status: r.status,
    };
  }

  /**
   * 拉取友链
   * @param {{includeHidden?:boolean,force?:boolean}} opt
   * @returns {{ok:boolean, friends:Array, error:string, source:"qexo-cache"|"qexo-net"|string, status?:number}}
   */
  /** opt.maxWait: 等待预算（默认 1200ms）；opt.force: 后台手动刷新，等到底 */
  async listFriends(opt = {}) {
    if (!this.configured) return { ok: false, friends: [], error: "未配置 Qexo 端点", source: "none" };
    const wantAll = Boolean(opt.includeHidden) && Boolean(this.token);
    // 无 token 时不能走鉴权接口，否则会拿到“鉴权错误！”
    const path = wantAll ? "get_friends" : "friends";
    const cacheKey = `qexo:${path}:${this.endpoint}`;

    if (!opt.force && this.cache) {
      const hit = await this.cache.get(cacheKey).catch(() => null);
      if (hit && Array.isArray(hit.friends)) {
        return { ok: true, friends: hit.friends.map(mapQexoFriend), source: "qexo-cache", fetchedAt: hit.at };
      }
      // 负缓存：上游不可达时短时间内不再反复重试，避免拖慢整个页面渲染
      if (hit && hit.failed) {
        return { ok: false, friends: [], error: hit.failed, source: "qexo-negative-cache" };
      }
    }

    const query = wantAll ? { token: this.token } : {};
    const wait = opt.maxWait === undefined ? DEFAULT_WAIT : Number(opt.maxWait) || 0;
    if (wait <= 0) return this.#fetchList(path, query, cacheKey);

    // 上游偶发很慢时不能让访客干等：超过预算就先返回旧缓存（或空列表），
    // 本次请求继续在后台跑完并写缓存，下一位访客拿到的就是新数据。
    let job = opt.force ? null : this.inflight.get(cacheKey);
    if (!job) {
      job = this.#fetchList(path, query, cacheKey);
      this.inflight.set(cacheKey, job);
      job.catch(() => {}).finally(() => this.inflight.delete(cacheKey));
    }
    const raced = await Promise.race([job, new Promise((res) => setTimeout(() => res(null), wait))]);
    if (raced) return raced;
    const stale = this.cache ? await this.cache.get(cacheKey).catch(() => null) : null;
    const friends = Array.isArray(stale?.friends) ? stale.friends.map(mapQexoFriend) : [];
    return {
      ok: friends.length > 0,
      friends,
      source: friends.length ? "qexo-stale" : "qexo-slow",
      error: friends.length ? "" : "上游响应超时",
      pending: true,
    };
  }

  async #fetchList(path, query, cacheKey) {
    const r = await this.#request(path, query, { cacheKey });
    if (!r.ok) {
      if (cacheKey && this.cache) await this.cache.set(cacheKey, { failed: r.error || "拉取失败" }, Math.min(60, this.cacheTtl)).catch(() => {});
      return { ok: false, friends: [], error: r.error, source: r.source || "qexo-net", status: r.status };
    }
    if (cacheKey && this.cache) await this.cache.del(cacheKey).catch(() => {});
    const list = Array.isArray(r.json?.data) ? r.json.data : Array.isArray(r.json?.friends) ? r.json.friends : [];
    const friends = list.filter((x) => x && typeof x === "object").map(mapQexoFriend);
    if (this.cache && friends.length) {
      await this.cache
        .set(cacheKey, { at: iso(new Date()), friends: friends.map(encodeQexoFriend) }, Math.max(this.cacheTtl, this.cacheTtl * 3))
        .catch(() => {});
    }
    return { ok: r.json?.status !== false, friends, source: "qexo-net", status: r.status, msg: r.json?.msg };
  }

  async #request(path, query, opts = {}) {
    const url = this.url(path);
    const qs = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v !== undefined && v !== "")).toString();
    const target = qs ? `${url}?${qs}` : url;
    const key = opts.cacheKey || "";
    try {
      const res = await fetch(target, {
        method: "GET",
        redirect: "follow",
        headers: { accept: "application/json", "user-agent": "NekoLog/qexo-client" },
        signal: AbortSignal.timeout(this.timeout),
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        return { ok: false, error: `响应不是 JSON（HTTP ${res.status}）`, body: text.slice(0, 160), json: null, status: res.status, source: "qexo-net" };
      }
      if (!res.ok && json?.status !== true) {
        return { ok: false, error: json?.msg || `HTTP ${res.status}`, json, status: res.status, source: "qexo-net" };
      }
      return { ok: true, json, status: res.status, source: "qexo-net" };
    } catch (err) {
      const name = String(err?.name || "");
      const reason = name === "TimeoutError" || /abort/i.test(String(err?.message)) ? "请求超时" : String(err?.message || err).slice(0, 140);
      if (key && this.cache) await this.cache.del(key).catch(() => {});
      return { ok: false, error: `无法访问 Qexo：${reason}`, json: null, source: "qexo-net" };
    }
  }
}

/** 端点归一：允许贴 /pub/friends、带斜杠、大小写混写 */
export function normalizeEndpoint(input) {
  let e = String(input || "").trim().replace(/\s+/g, "");
  if (!e) return "";
  if (!/^https?:\/\//i.test(e)) e = `https://${e}`;
  e = e.replace(/\/+$/, "");
  e = e.replace(/\/pub(\/(friends|get_friends|status))?$/i, "");
  return e.replace(/\/+$/, "");
}

/** Qexo 友链 -> NekoLog 结构（容错：URL 缺协议、字段类型混乱、time 带小数） */
export function mapQexoFriend(f = {}) {
  const url = cleanUrl(f.url || f.link || f.href);
  const name = String(f.name || f.title || "").trim() || (url ? hostOf(url) : "");
  const timeId = String(f.time ?? f.id ?? "").trim();
  return {
    key: timeId,
    name: name.slice(0, 60),
    url,
    avatar: cleanUrl(f.image || f.avatar || f.img),
    description: String(f.description || f.desc || "").replace(/\s+/g, " ").trim().slice(0, 200),
    // Qexo 的 status：true/“显示” 为可见；无该字段（公开接口）时按可见处理
    visible: f.status === undefined ? true : truthyStatus(f.status),
    time: timeId,
    createdAt: stampToIso(timeId),
    source: "qexo",
  };
}

/** 写回缓存时可反序列化，保持体积小巧 */
export function encodeQexoFriend(f) {
  return { name: f.name, url: f.url, image: f.avatar, description: f.description, time: f.time, status: f.visible };
}

export function truthyStatus(v) {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v).trim().toLowerCase();
  if (!s) return true;
  if (["false", "0", "hide", "hidden", "隐藏"].includes(s)) return false;
  if (["true", "1", "show", "显示", "visible"].includes(s)) return true;
  return true;
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return String(url || "").replace(/^https?:\/\//, "").split("/")[0];
  }
}

/** 域名兜底排序键，便于分组内稳定展示 */
export function domainKey(url) {
  return hostOf(url).split(".").reverse().join(".");
}

function cleanUrl(v) {
  let u = String(v || "").trim();
  if (!u) return "";
  u = u.replace(/^["'<]|["'>]$/g, "").replace(/\s+$/, "");
  if (/^\/\//.test(u)) u = `https:${u}`;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = `https://${u.replace(/^\/+/, "")}`;
  // 剔除文档里见过的乱码尾巴（如 ?s=500吗%。），但保留正常查询串
  try {
    const x = new URL(u);
    if (!/^https?:$/.test(x.protocol)) return "";
    x.hash = "";
    return x.toString().slice(0, 600);
  } catch {
    return u.slice(0, 600);
  }
}

function stampToIso(stamp) {
  const n = Number(String(stamp).split(".")[0]);
  if (!Number.isFinite(n) || n <= 0) return iso(new Date());
  // Qexo 的 time 是 Unix 秒（可能带小数）；也兼容 "YYYY-MM-DD HH:mm:ss"
  return new Date(n * 1000).toISOString();
}
