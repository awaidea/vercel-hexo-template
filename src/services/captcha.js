// NekoLog / services/captcha.js
// 人机验证：off | local(服务端出图/校验，零外部依赖) | turnstile | hcaptcha | recaptcha | custom
// 外部服务校验可下沉到 Cloudflare Worker（captcha.verify_endpoint / ext.worker_base），私钥不落前端。

import { esc, uid } from "../core/util.js";

const ARITH = () => {
  const a = 2 + Math.floor(Math.random() * 8);
  const b = 1 + Math.floor(Math.random() * 8);
  const op = Math.random() < 0.5 ? "+" : "-";
  const high = Math.max(a, b);
  const low = Math.min(a, b);
  if (op === "-") return { q: `${high} − ${low} = ?`, a: String(high - low) };
  return { q: `${a} + ${b} = ?`, a: String(a + b) };
};
const CHARS = "2346789ABCDEFGHJKLMNPQRTUVWXY";
const rndChar = () => CHARS[Math.floor(Math.random() * CHARS.length)];

export class Captcha {
  constructor(settings, cache) {
    this.s = settings;
    this.cache = cache;
  }
  get provider() {
    return String(this.s.get("captcha.provider") || "off");
  }
  /** 前端渲染所需配置（不含私钥） */
  config() {
    const p = this.provider;
    return {
      provider: p,
      theme: this.s.get("captcha.theme") || "auto",
      size: this.s.get("captcha.size") || "flexible",
      position: this.s.get("captcha.position") || "smart",
      site_key: p === "local" ? "" : String(this.s.get("captcha.site_key") || ""),
      script: p === "custom" ? String(this.s.get("captcha.site_key") || "") : "",
    };
  }

  /** 本机验证：签发挑战 */
  async issue() {
    if (this.provider !== "local") return null;
    const style = this.s.get("captcha.local_style") || "arith";
    const id = uid(16);
    let challenge;
    if (style === "chars") {
      const text = Array.from({ length: 4 }, rndChar).join("");
      challenge = { kind: "chars", answer: text.toLowerCase(), svg: svgChars(text) };
    } else if (style === "click") {
      const shapes = Array.from({ length: 5 }, (_, i) => ({
        x: 24 + Math.round(Math.random() * 190),
        y: 22 + Math.round(Math.random() * 40),
        r: 12 + Math.round(Math.random() * 8),
        round: Math.random() < 0.5,
      }));
      const hit = shapes.filter((s) => s.round).map((_, i) => i);
      if (!hit.length) shapes[0].round = true;
      const answer = shapes.findIndex((s) => s.round);
      challenge = { kind: "click", answer: String(answer), svg: svgClick(shapes), hint: "点击图中的圆形" };
    } else {
      const { q, a } = ARITH();
      challenge = { kind: "arith", answer: a, svg: svgMath(q) };
    }
    await this.cache.set(`cap:${id}`, { a: challenge.answer, at: Date.now() }, 300);
    return { id, kind: challenge.kind, svg: challenge.svg, hint: challenge.hint || "" };
  }

  /** 服务端校验（外部 provider 走 verify_endpoint / provider API / worker 代理） */
  async verify(payload, c) {
    const p = this.provider;
    if (p === "off") return { ok: true, provider: p };
    if (p === "local") {
      const key = `cap:${payload.id || ""}`;
      if (!payload.id) return { ok: false, provider: p, reason: "缺少验证挑战" };
      const hit = await this.cache.get(key);
      await this.cache.del(key);
      if (!hit) return { ok: false, provider: p, reason: "验证已过期，请重新获取" };
      const got = String(payload.answer ?? "").trim().toLowerCase();
      return got === String(hit.a).toLowerCase()
        ? { ok: true, provider: p }
        : { ok: false, provider: p, reason: "答案不正确" };
    }
    const token = String(payload.token || "");
    if (!token) return { ok: false, provider: p, reason: "未完成人机验证" };
    const endpoints = {
      turnstile: "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      hcaptcha: "https://api.hcaptcha.com/siteverify",
      recaptcha: "https://www.google.com/recaptcha/api/siteverify",
    };
    const secret = String(this.s.get("captcha.secret_key") || "").trim();
    const proxy = String(this.s.get("captcha.verify_endpoint") || this.s.get("ext.worker_base") || "").replace(/\/+$/, "");
    const url = proxy ? (/(verify|captcha)/i.test(proxy) ? proxy : `${proxy}/captcha/verify`) : endpoints[p];
    if (!url) return { ok: false, provider: p, reason: `未知的人机验证服务: ${p}` };
    if (!proxy && !secret) return { ok: false, provider: p, reason: "未配置验证 Secret Key" };

    const body = new URLSearchParams({ response: token, secret: secret || "", token, remoteip: c?.ip || "" });
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
        signal: AbortSignal.timeout(6000),
      });
      const json = await res.json().catch(() => ({}));
      const ok = json.success === true || json.ok === true;
      return { ok, provider: p, via: proxy ? "proxy" : p, reason: ok ? "" : (json["error-codes"] || json.detail || json.message || "验证未通过") && String(json["error-codes"] || json.detail || json.message || "验证未通过").slice(0, 120) };
    } catch (err) {
      return { ok: false, provider: p, reason: `验证服务不可达: ${String(err.message || err).slice(0, 80)}` };
    }
  }
}

/* ---------------- 本机 SVG 题目 ---------------- */
const noise = (w, h, n = 6) =>
  Array.from({ length: n }, () => {
    const y1 = Math.random() * h;
    const y2 = Math.random() * h;
    return `<path d="M0 ${y1.toFixed(1)} Q ${(w / 2).toFixed(1)} ${(Math.random() * h).toFixed(1)} ${w} ${y2.toFixed(1)}" stroke="var(--md-sys-color-outline-variant, #999)" stroke-width="1" fill="none" opacity=".5"/>`;
  }).join("");

function svgMath(q) {
  return `<svg viewBox="0 0 220 86" width="220" height="86" role="img" aria-label="验证题" xmlns="http://www.w3.org/2000/svg">
<rect width="220" height="86" rx="18" fill="var(--md-sys-color-surface-container-high, #eee)"/>
${noise(220, 86)}
<text x="110" y="54" text-anchor="middle" font-size="30" font-family="ui-monospace, monospace" font-weight="700" fill="var(--md-sys-color-on-surface, #222)" transform="rotate(-2 110 54)">${esc(q)}</text>
</svg>`;
}
function svgChars(text) {
  const glyphs = text
    .split("")
    .map((ch, i) => {
      const x = 26 + i * 44;
      const rot = (Math.random() * 44 - 22).toFixed(1);
      const fill = ["var(--md-sys-color-primary)", "var(--md-sys-color-tertiary)", "var(--md-sys-color-on-surface)"][i % 3];
      return `<text x="${x}" y="${56 + Math.random() * 10}" font-size="36" font-weight="800" font-family="ui-monospace,monospace" fill="${fill}" transform="rotate(${rot} ${x} 58)">${esc(ch)}</text>`;
    })
    .join("");
  return `<svg viewBox="0 0 220 86" width="220" height="86" role="img" aria-label="字符验证" xmlns="http://www.w3.org/2000/svg">
<rect width="220" height="86" rx="18" fill="var(--md-sys-color-surface-container-high,#eee)"/>
${noise(220, 86, 8)}${glyphs}</svg>`;
}
function svgClick(shapes) {
  return `<svg viewBox="0 0 240 86" width="240" height="86" role="img" aria-label="点选验证" xmlns="http://www.w3.org/2000/svg">
<rect width="240" height="86" rx="18" fill="var(--md-sys-color-surface-container-high,#eee)"/>
${shapes
  .map((s, i) =>
    s.round
      ? `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="var(--md-sys-color-primary)" opacity=".9" data-i="${i}"/>`
      : `<rect x="${s.x - s.r}" y="${s.y - s.r}" width="${s.r * 1.7}" height="${s.r * 1.7}" rx="4" fill="var(--md-sys-color-tertiary)" opacity=".85" data-i="${i}"/>`
  )
  .join("")}</svg>`;
}
