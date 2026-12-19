// NekoLog / services/avatar.js
// 头像解析：QQ 号 / Gravatar（可换国内镜像源）/ 用户自填站点头像 / 管理员头像。
// 都不存在时返回 initials，由 CSS 生成首字母色块（不产出任何图片文件、不猜测品牌图标）。

import { md5 } from "../core/util.js";

const QQ_RE = /(?<!\d)(\d{5,11})(?!\d)/;

export function detectQq({ author, email, site }) {
  const fromEmail = /^(\d{5,11})@qq\.com$/i.exec(String(email || "").trim());
  if (fromEmail) return fromEmail[1];
  const fromName = QQ_RE.exec(String(author || ""));
  if (fromName) return fromName[1];
  const fromSite = /qzone\.qq\.com\/(\d{5,11})/i.exec(String(site || ""));
  if (fromSite) return fromSite[1];
  return "";
}

export function gravatarUrl(s, email, size = 100) {
  const base = String(s.get("comment.gravatar_base") || "https://www.gravatar.com/avatar/").trim();
  const hash = md5(email || "");
  const d = s.get("comment.gravatar_default") || "mp";
  const r = s.get("comment.gravatar_rating") || "g";
  if (base.includes("{md5}")) return base.replace("{md5}", hash).replace("{size}", size).replace("{d}", d);
  return `${base.replace(/\/?$/, "/")}${hash}?s=${size}&d=${encodeURIComponent(d)}&r=${encodeURIComponent(r)}`;
}

export function qqUrl(s, qq, size = 100) {
  const tpl = String(s.get("comment.qq_avatar_api") || "").trim();
  if (!tpl) return `https://q1.qlogo.cn/g?b=qq&nk=${qq}&s=${size}`;
  return tpl.replace("{qq}", qq).replace(/\{s(?:ize)?\}/g, String(size));
}

/**
 * @returns {{url:string, kind:string, initials:string, color:string}}
 */
export function avatarFor(s, { author = "", email = "", site = "", user = null, adminAvatar = "" } = {}) {
  const priority = String(s.get("comment.avatar_priority") || "qq,gravatar,site")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const name = String(user?.display_name || user?.username || author || "").trim();
  const initials = (name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1) || "◔").toUpperCase();
  const color = hueOf(name || email || "anon");
  const qq = detectQq({ author: name, email, site });
  const own = user?.avatar || site || "";
  const admin = adminAvatar || "";

  for (const mode of priority) {
    if (mode === "qq" && qq) return { url: qqUrl(s, qq), kind: "qq", initials, color };
    if (mode === "gravatar" && email) return { url: gravatarUrl(s, email), kind: "gravatar", initials, color };
    if (mode === "site" && own) return { url: own, kind: "site", initials, color };
    if (mode === "admin" && admin) return { url: admin, kind: "admin", initials, color };
  }
  if (admin) return { url: admin, kind: "admin", initials, color };
  if (email) return { url: gravatarUrl(s, email), kind: "gravatar", initials, color };
  if (own) return { url: own, kind: "site", initials, color };
  return { url: "", kind: "initials", initials, color };
}

/** 由名称哈希出稳定色相，供首字母色块与占位底色使用 */
export function hueOf(str) {
  let h = 0;
  for (const ch of String(str || "")) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

/** 评论者展示名（含匿名回退） */
export function displayName(s, comment) {
  return String(comment.author || "").trim() || String(s.get("comment.anonymous_name") || "匿名");
}
