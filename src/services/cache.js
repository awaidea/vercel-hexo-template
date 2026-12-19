// NekoLog / services/cache.js
// Redis 可选：启用则跨实例共享限流/缓存；未启用退化为进程内 Map（Serverless 下每实例独立）。

export class Cache {
  constructor(settings) {
    this.s = settings;
    this.mem = new Map();
    this.client = null;
    this.prefix = String(settings.get("redis.prefix") || "nekolog:");
    this.enabled = settings.bool("redis.enabled");
  }
  async init() {
    if (!this.enabled) return { ok: false, reason: "未启用" };
    const url = String(this.s.get("redis.url") || "").trim();
    if (!url) return { ok: false, reason: "缺少 redis.url" };
    let client = null;
    try {
      const mod = await import("ioredis");
      const Redis = mod.default?.default ?? mod.default ?? mod;
      client = new Redis(url, {
        maxRetriesPerRequest: 1,
        lazyConnect: true,
        enableOfflineQueue: false,
        retryStrategy: () => null, // 连接失败不无限重连，否则进程无法退出
        reconnectOnError: () => false,
      });
      client.on("error", () => {});
      await client.connect();
      await client.ping();
      this.client = client;
      return { ok: true, reason: "Redis 已连接" };
    } catch (err) {
      // 失败即彻底释放，降级为内存缓存
      try {
        client?.removeAllListeners?.();
        await client?.disconnect?.();
        client?.disconnect?.();
      } catch {
        /* 忽略 */
      }
      this.client = null;
      return { ok: false, reason: String(err.message || err).slice(0, 120) };
    }
  }
  async get(key) {
    if (this.client) {
      try {
        const v = await this.client.get(this.prefix + key);
        return v ? JSON.parse(v) : null;
      } catch {
        /* fallthrough */
      }
    }
    const hit = this.mem.get(key);
    if (!hit) return null;
    if (hit.exp && hit.exp < Date.now()) {
      this.mem.delete(key);
      return null;
    }
    return hit.value;
  }
  async set(key, value, ttl = 60) {
    if (this.client) {
      try {
        await this.client.set(this.prefix + key, JSON.stringify(value), "EX", Math.max(1, Math.round(ttl)));
        return value;
      } catch {
        /* fallthrough */
      }
    }
    this.mem.set(key, { value, exp: Date.now() + ttl * 1000 });
    if (this.mem.size > 5000) this.#gc();
    return value;
  }
  async del(key) {
    if (this.client) await this.client.del(this.prefix + key).catch(() => {});
    this.mem.delete(key);
  }
  async incr(key, windowSec = 60) {
    if (this.client) {
      try {
        const n = await this.client.incr(this.prefix + key);
        if (n === 1) await this.client.expire(this.prefix + key, windowSec);
        return n;
      } catch {
        /* fallthrough */
      }
    }
    const hit = await this.get(key);
    const n = Number(hit?.n || 0) + 1;
    await this.set(key, { n, resetAt: hit?.resetAt || Date.now() + windowSec * 1000 }, windowSec);
    return n;
  }
  async ttl(key) {
    const hit = this.mem.get(key);
    return hit?.exp ? Math.max(0, Math.round((hit.exp - Date.now()) / 1000)) : 0;
  }
  #gc() {
    const now = Date.now();
    for (const [k, v] of this.mem) if (v.exp && v.exp < now) this.mem.delete(k);
  }
  async info() {
    return { driver: this.client ? "redis" : "memory", keys: this.client ? null : this.mem.size };
  }
}
