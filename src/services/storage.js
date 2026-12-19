// NekoLog / services/storage.js
// 媒体存储：本地磁盘（单机/Vercel 只读临时盘）或任意 S3 兼容对象存储（R2 / OSS / COS / MinIO）。

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { guessMime, iso, sanitizeFilename, uid } from "../core/util.js";
import { detectObjectStorage } from "./cloud-env.js";

const IMAGE = new Set(["png", "jpg", "jpeg", "webp", "gif", "avif", "svg", "ico"]);
const DOC = new Set(["pdf", "txt", "md", "json", "csv", "zip", "mp3", "mp4", "webm"]);

export class Storage {
  constructor(settings, store) {
    this.s = settings;
    this.store = store;
    this._driver = null;
    this.baseDir = resolve(process.env.NEKOLOG_DATA || "./data", "uploads");
    this._s3 = null;
  }

  /** 驱动名即时读取，后台改完不需要重启 */
  get driver() {
    return String(this.s.get("storage.driver") || "local");
  }
  /** 设置项优先，缺省时用平台注入的对象存储环境变量 */
  conf(field) {
    const manual = String(this.s.get(`storage.${field}`) || "").trim();
    if (manual) return manual;
    if (field === "max_mb" || field === "image_quality") return manual;
    const detected = detectObjectStorage(process.env);
    const map = { endpoint: "endpoint", bucket: "bucket", key: "key", secret: "secret", region: "region", public_base: "" };
    const key = map[field];
    return key ? String(detected.values[key] || "").trim() : manual;
  }

  get envHints() {
    return detectObjectStorage(process.env);
  }

  get publicBase() {
    const custom = String(this.conf("public_base") || "").replace(/\/+$/, "");
    if (custom) return custom;
    if (this.driver === "s3") {
      const endpoint = String(this.conf("endpoint") || "").replace(/\/+$/, "");
      const bucket = this.conf("bucket");
      if (endpoint) return `${endpoint}/${bucket}`;
      return `https://${bucket}.s3.amazonaws.com`;
    }
    return "/uploads";
  }

  async stats() {
    if (this.driver !== "s3") {
      return { driver: "local", path: this.baseDir, writable: await this.#localWritable() };
    }
    const r = await this.#client();
    if (r.error) return { driver: "s3", ...r };
    try {
      await r.Client.send(new r.HeadBucketCommand({ Bucket: this.s.get("storage.bucket") }));
      return { driver: "s3", ok: true, bucket: this.s.get("storage.bucket"), endpoint: this.s.get("storage.endpoint") || "aws" };
    } catch (err) {
      return { driver: "s3", ok: false, error: String(err.message || err).slice(0, 200) };
    }
  }

  async #localWritable() {
    try {
      await mkdir(this.baseDir, { recursive: true });
      return true;
    } catch {
      return false;
    }
  }

  async #client() {
    const bucket = String(this.conf("bucket") || "").trim();
    const key = String(this.conf("key") || "").trim();
    const secret = String(this.conf("secret") || "").trim();
    if (!bucket || !key || !secret) return { error: "缺少 bucket / access key / secret key" };
    let mod;
    try {
      mod = await import("@aws-sdk/client-s3");
    } catch {
      return { error: "未安装依赖 @aws-sdk/client-s3（Serverless 部署需加入 dependencies）" };
    }
    if (!this._s3) {
      const endpoint = String(this.s.get("storage.endpoint") || "").trim();
      this._s3 = new mod.S3Client({
        region: this.conf("region") || "auto",
        endpoint: endpoint || undefined,
        forcePathStyle: Boolean(endpoint) && !/amazonaws\.com/.test(endpoint),
        credentials: { accessKeyId: key, secretAccessKey: secret },
      });
    }
    return {
      Client: this._s3,
      mod,
      HeadBucketCommand: mod.HeadBucketCommand,
      PutObjectCommand: mod.PutObjectCommand,
      DeleteObjectCommand: mod.DeleteObjectCommand,
      GetObjectCommand: mod.GetObjectCommand,
    };
  }

  /**
   * 保存上传文件，返回媒体记录（含可用于富文本的 url）
   * @param {{filename:string,type:string,data:Buffer}} file
   */
  async put(file, { alt = "" } = {}) {
    const maxMb = Number(this.s.get("storage.max_mb")) || 8;
    if (!file?.data?.length) {
      const e = new Error("文件为空");
      e.status = 400;
      throw e;
    }
    if (file.data.length > maxMb * 1024 * 1024) {
      const e = new Error(`超过上传上限 ${maxMb}MB`);
      e.status = 413;
      throw e;
    }
    const original = sanitizeFilename(file.filename || "file");
    const ext = (extname(original).replace(".", "") || guessMime(original).split("/")[1] || "bin").toLowerCase().split("?")[0];
    if (!IMAGE.has(ext) && !DOC.has(ext)) {
      const e = new Error(`不支持的文件类型 .${ext}`);
      e.status = 415;
      throw e;
    }
    const hash = createHash("sha256").update(file.data).digest("hex").slice(0, 16);
    const d = new Date();
    const folder = `${String(this.s.get("storage.prefix") || "").replace(/^\/+|\/+$/g, "")}${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`.replace(/^\/+/, "");
    const name = `${hash.slice(0, 8)}-${uid(8)}.${ext}`;
    const key = folder ? `${folder}/${name}` : name;
    const mime = IMAGE.has(ext) ? `image/${ext === "jpg" ? "jpeg" : ext}` : guessMime(original);
    const dim = IMAGE.has(ext) ? readImageSize(file.data, ext) : {};

    let url;
    if (this.driver === "s3") {
      const r = await this.#client();
      if (r.error) {
        const e = new Error(r.error);
        e.status = 502;
        throw e;
      }
      await r.Client.send(
        new r.PutObjectCommand({
          Bucket: this.conf("bucket"),
          Key: key,
          Body: file.data,
          ContentType: mime,
          CacheControl: "public, max-age=31536000, immutable",
        })
      );
      // 私有桶不拼公网地址：交给 /uploads/<key> 由服务端签名回源，浏览器永远看不到凭证
      url = `${String(this.s.get("media.proxy_prefix") || "/uploads/").replace(/\/+$/, "")}/${key}`;
      this.lastSigned = null;
    } else {
      const target = join(this.baseDir, key);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.data);
      // 私有桶不拼公网地址：交给 /uploads/<key> 由服务端签名回源，浏览器永远看不到凭证
      url = `${String(this.s.get("media.proxy_prefix") || "/uploads/").replace(/\/+$/, "")}/${key}`;
      this.lastSigned = null;
    }

    const id = uid(14);
    await this.store.media.insert({
      id,
      name: original,
      filename: name,
      mime,
      ext,
      size: file.data.length,
      storage: this.driver,
      object_key: key,
      public_url: url,
      width: dim.width || 0,
      height: dim.height || 0,
      alt,
      hash,
      created_at: iso(new Date()),
    });
    return { id, url, key, name: original, size: file.data.length, mime, width: dim.width || 0, height: dim.height || 0 };
  }

  async remove(recordOrId) {
    const row = typeof recordOrId === "string" ? await this.store.media.findOne({ id: recordOrId }) : recordOrId;
    if (!row) return false;
    if (row.storage === "s3") {
      const r = await this.#client();
      if (!r.error) await r.Client.send(new r.DeleteObjectCommand({ Bucket: this.s.get("storage.bucket"), Key: row.object_key })).catch(() => {});
    } else {
      const { unlink } = await import("node:fs/promises");
      await unlink(join(this.baseDir, row.object_key || row.filename)).catch(() => {});
    }
    await this.store.media.remove(row.id);
    return true;
  }

  /**
   * 回源一个对象：S3 走 SDK 取流，local 走磁盘。
   * 用于 /uploads/* 代理 —— 私有桶无需公开读策略，也不需要把签名 URL 暴露给浏览器。
   */
  async fetchObject(key) {
    const clean = String(key || "").replace(/^\/+/, "");
    if (!clean || clean.includes("..")) return null;
    if (this.driver === "s3") {
      const r = await this.#client();
      if (r.error) return null;
      try {
        const out = await r.Client.send(new r.GetObjectCommand({ Bucket: this.conf("bucket"), Key: clean }));
        const chunks = [];
        for await (const ch of out.Body) chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
        const buf = Buffer.concat(chunks);
        return { buffer: buf, mime: out.ContentType || "", cache: (out.CacheControl || "public, max-age=86400").slice(0, 128) };
      } catch {
        return null;
      }
    }
    const buf = await this.readLocal(clean);
    if (!buf) return null;
    return { buffer: buf, mime: "", cache: "public, max-age=31536000, immutable" };
  }

  /** 读取本地上传文件（用于 /uploads/* 静态回源） */
  async readLocal(key) {
    const { readFile } = await import("node:fs/promises");
    const safe = String(key).replace(/\.\.\//g, "");
    return readFile(join(this.baseDir, safe)).catch(() => null);
  }
}

/** 仅解析头部字节获取宽高，避免引入图像处理依赖 */
function readImageSize(buf, ext) {
  try {
    if (ext === "png") return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (ext === "gif") return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (ext === "jpg" || ext === "jpeg") {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) break;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
    if (ext === "webp") {
      const riff = buf.toString("latin1", 0, 4);
      if (riff === "RIFF") {
        const fmt = buf.toString("latin1", 8, 12);
        if (fmt === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
        if (fmt === "VP8L") return { width: 1 + ((buf[17] | (buf[18] << 8)) & 0x3fff), height: 1 + (((buf[18] >> 6) | (buf[19] << 2) | ((buf[20] & 15) << 10)) & 0x3fff) };
      }
    }
    if (ext === "svg") {
      const head = buf.toString("utf8", 0, Math.min(buf.length, 2000));
      const w = /width="(\d+)/.exec(head)?.[1];
      const h = /height="(\d+)/.exec(head)?.[1];
      const vb = /viewBox="[^"]*\s([\d.]+)\s([\d.]+)"/.exec(head);
      return { width: Number(w || vb?.[1] || 0), height: Number(h || vb?.[2] || 0) };
    }
  } catch {
    /* 尺寸解析失败不影响上传 */
  }
  return {};
}
