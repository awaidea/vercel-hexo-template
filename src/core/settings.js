// NekoLog / core / settings.js
// 设置读写：defaults <- db <- env。<db> 中的值以 JSON 存于 nk_settings。
// 提供 publicSettings（可下发前台）与 themeVars（生成 M3 CSS 变量）。

import { FIELDS, defaultSettings, fieldMap, PUBLIC_KEYS, SECRET_KEYS } from "./defaults.js";
import { coerce, iso } from "./util.js";

const FMAP = fieldMap();

export class Settings {
  constructor(db) {
    this.db = db;
    this.values = defaultSettings();
    this.loaded = false;
  }

  async load() {
    if (!this.db) return this.values;
    let rows = [];
    try {
      rows = await this.db.all("SELECT `skey`, `svalue` FROM `nk_settings`");
    } catch {
      rows = [];
    }
    for (const r of rows) {
      const key = r.skey ?? r.SK ?? r[0];
      const def = FMAP[key];
      if (!def) continue;
      try {
        this.values[key] = JSON.parse(r.svalue ?? r.value);
      } catch {
        this.values[key] = def.default;
      }
    }
    this.applyEnv();
    this.loaded = true;
    return this.values;
  }

  /** 环境变量优先级最高，便于平台（Vercel / EdgeOne）集中管理密钥 */
  applyEnv() {
    const map = {
      NEKOLOG_DB_URL: "db.url",
      NEKOLOG_SECRET: "security.session_secret",
      NEKOLOG_SITE_URL: "site.url",
      NEKOLOG_UI_LIB: "theme.ui_lib", // Serverless 下可用环境变量切界面库，无需进后台
      NEKOLOG_S3_BUCKET: "storage.bucket",
      NEKOLOG_S3_KEY: "storage.key",
      NEKOLOG_S3_SECRET: "storage.secret",
      NEKOLOG_REDIS_URL: "redis.url",
    };
    for (const [envKey, sKey] of Object.entries(map)) {
      if (process.env[envKey]) this.values[sKey] = process.env[envKey];
    }
    if (process.env.NEKOLOG_DB_DIALECT) this.values["db.dialect"] = process.env.NEKOLOG_DB_DIALECT;
  }

  get(key, fallback) {
    const v = this.values[key];
    if (v === undefined || v === null || v === "") return fallback !== undefined ? fallback : FMAP[key]?.default ?? v;
    return v;
  }
  bool(key) {
    return coerce(this.get(key), "boolean");
  }
  num(key) {
    return coerce(this.get(key), "number");
  }
  list(key) {
    const v = this.get(key);
    return coerce(v, "list");
  }
  async set(key, value) {
    const def = FMAP[key];
    if (!def) {
      const err = new Error(`未知设置项: ${key}`);
      err.status = 400;
      throw err;
    }
    const stored = def.type === "number" ? coerce(value, "number") : def.type === "switch" ? coerce(value, "boolean") : value;
    this.values[key] = stored;
    await this.db.upsert(
      "nk_settings",
      { skey: key, sgroup: def.section, svalue: JSON.stringify(stored), updated_at: iso(new Date()) },
      "skey"
    );
    return stored;
  }
  async setMany(patch) {
    const changed = [];
    for (const [k, v] of Object.entries(patch)) {
      if (!FMAP[k]) continue;
      if (v === "__KEEP__") continue; // secret 字段留空表示不修改
      await this.set(k, v);
      changed.push(k);
    }
    return changed;
  }
  snapshot() {
    return { ...this.values };
  }
  /** 下发给前台的白名单设置，绝不含 secret/public=false 项 */
  public() {
    const out = {};
    for (const k of PUBLIC_KEYS) out[k] = this.values[k];
    return out;
  }
  /** 后台表单用的完整结构（secret 字段脱敏） */
  forAdmin() {
    const out = {};
    for (const f of FIELDS) {
      const v = this.values[f.key];
      if (f.type === "secret") out[f.key] = v ? "•".repeat(Math.min(10, String(v).length)) + `#${hashLen(v)}` : "";
      else out[f.key] = v;
    }
    return out;
  }
}

function hashLen(v) {
  return String(v || "").length;
}

/** 站点运行时信息（标题、路径表、导航等），供模板与 API 复用 */
export function siteInfo(s) {
  return {
    title: s.get("site.title"),
    subtitle: s.get("site.subtitle"),
    description: s.get("site.description") || s.get("site.subtitle"),
    url: String(s.get("site.url") || "").replace(/\/+$/, ""),
    language: s.get("site.language"),
    author: s.get("site.author") || s.get("site.title"),
    favicon: s.get("brand.favicon"),
    logo: s.get("brand.logo"),
    posts_per_page: s.num("site.posts_per_page"),
    paths: {
      post: s.get("page.post_prefix") || "/post/",
      category: s.get("page.category_base"),
      tag: s.get("page.tag_base"),
      archive: s.get("page.archive_path"),
      notes: s.get("page.notes_path"),
      links: s.get("page.links_path"),
      categories: s.get("page.categories_path"),
      tags: s.get("page.tags_path"),
      search: s.get("page.search_path"),
    },
  };
}
