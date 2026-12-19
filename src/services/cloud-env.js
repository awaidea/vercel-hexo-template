// NekoLog / services / cloud-env.js
// 从平台注入的环境变量里认出对象存储配置，避免"部署完还要手工抄四个变量"。
// 各家命名不一致（Neon 对象存储沿用 AWS_* 系列、Cloudflare R2 常用自有前缀、
// 通用 S3 兼容服务常用 S3_*/AWS_S3_*），这里按候选键匹配；显式的后台设置始终优先。

const CANDIDATES = [
  {
    // Neon 对象存储（neon deploy 注入）
    endpoint: ["NEON_S3_ENDPOINT", "NEON_OBJECT_STORAGE_ENDPOINT", "AWS_ENDPOINT_URL_S3", "AWS_ENDPOINT_URL"],
    bucket: ["NEON_S3_BUCKET", "NEON_BUCKET_UPLOADS", "NEON_OBJECT_STORAGE_BUCKET", "S3_BUCKET", "AWS_S3_BUCKET", "BUCKET_NAME", "BUCKET"],
    key: ["NEON_S3_ACCESS_KEY_ID", "AWS_ACCESS_KEY_ID", "S3_ACCESS_KEY_ID", "AWS_S3_ACCESS_KEY_ID"],
    secret: ["NEON_S3_SECRET_ACCESS_KEY", "AWS_SECRET_ACCESS_KEY", "S3_SECRET_ACCESS_KEY", "AWS_S3_SECRET_ACCESS_KEY"],
    region: ["NEON_S3_REGION", "AWS_REGION", "S3_REGION", "AWS_DEFAULT_REGION"],
  },
  {
    // Cloudflare R2 习惯命名
    endpoint: ["R2_ENDPOINT", "CLOUDFLARE_R2_ENDPOINT"],
    bucket: ["R2_BUCKET", "CLOUDFLARE_R2_BUCKET"],
    key: ["R2_ACCESS_KEY_ID", "CLOUDFLARE_R2_ACCESS_KEY_ID"],
    secret: ["R2_SECRET_ACCESS_KEY", "CLOUDFLARE_R2_SECRET_ACCESS_KEY"],
    region: ["R2_REGION"],
  },
];

/** NekoLog 自有变量优先级最高 */
const OWN = {
  endpoint: ["NEKOLOG_S3_ENDPOINT"],
  bucket: ["NEKOLOG_S3_BUCKET"],
  key: ["NEKOLOG_S3_KEY"],
  secret: ["NEKOLOG_S3_SECRET"],
  region: ["NEKOLOG_S3_REGION"],
};

function pick(env, names) {
  for (const n of names) {
    const v = env?.[n];
    if (typeof v === "string" && v.trim()) return { value: v.trim(), from: n };
  }
  return null;
}

/**
 * @param {Record<string,string|undefined>} env
 * @returns {{found:boolean, values:Record<string,string>, sources:Record<string,string>, missing:string[], note:string}}
 */
export function detectObjectStorage(env = process.env) {
  const values = {};
  const sources = {};
  const own = Object.entries(OWN).map(([field, names]) => [field, pick(env, names)]);
  if (own.some(([, hit]) => hit)) {
    for (const [field, hit] of own) {
      if (hit) {
        values[field] = hit.value;
        sources[field] = hit.from;
      }
    }
  } else {
    for (const group of CANDIDATES) {
      const hits = Object.entries(group).map(([field, names]) => [field, pick(env, names)]);
      const got = hits.filter(([, hit]) => hit);
      // 至少要同时拿到 bucket 与凭证，否则视为未配置（避免半个配置拼出坏状态）
      const hasBucket = hits.find(([f]) => f === "bucket")?.[1];
      const hasCred = hits.find(([f]) => f === "key")?.[1] && hits.find(([f]) => f === "secret")?.[1];
      if (!hasBucket || !hasCred) continue;
      for (const [field, hit] of got) {
        values[field] = hit.value;
        sources[field] = hit.from;
      }
      break;
    }
  }

  const required = ["bucket", "key", "secret"];
  const missing = required.filter((f) => !values[f]);
  const looksLikeR2 = /r2\.dev|cloudflarestorage/i.test(values.endpoint || "");
  return {
    found: missing.length === 0,
    values,
    sources,
    missing,
    note: missing.length
      ? `未检测到对象存储环境变量（缺少 ${missing.join(" / ")}）。可设置 NEKOLOG_S3_* 或在 Neon 执行 neon deploy 注入。`
      : `已识别 ${Object.values(sources).join(", ")}${looksLikeR2 ? "（Cloudflare R2 兼容端点）" : ""}`,
  };
}

/** 供「集成」自检展示：不泄露密钥本体，只说明来源 */
export function describeObjectStorage(env = process.env, settings = null) {
  const d = detectObjectStorage(env);
  const manual = settings ? String(settings.get("storage.bucket") || "").trim() : "";
  const publicBase = settings ? String(settings.get("storage.public_base") || "").trim() : "";
  return {
    ...d,
    manualConfigured: Boolean(manual),
    publicBase: publicBase || (d.values.endpoint && d.values.bucket ? `${String(d.values.endpoint).replace(/\/+$/, "")}/${d.values.bucket}` : ""),
  };
}
