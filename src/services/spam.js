// NekoLog / services/spam.js
// 反垃圾：本地规则（关键词/外链/蜜罐/频率/重复/IP 与域名黑名单）+ Akismet，可通过 Worker 代理调用。
// 判定结果映射到评论状态：approved | pending | spam | junk。

import { countWords } from "../core/models.js";
import { md5 } from "../core/util.js";

export class Spam {
  constructor(settings, cache) {
    this.s = settings;
    this.cache = cache;
  }

  /**
   * @returns {{status:string, score:number, reasons:string[], requireCaptcha:boolean}}
   */
  async check(input, c = {}) {
    const reasons = [];
    let score = 0;
    const content = String(input.content || "");
    const email = String(input.email || "").toLowerCase();
    const site = String(input.site || "");
    const author = String(input.author || "");
    const text = `${author} ${email} ${site} ${content}`.toLowerCase();

    const whites = list(this.s.get("spam.words_white"));
    if (whites.some((w) => match(text, w))) return { status: "approved", score: 0, reasons: ["白名单"], requireCaptcha: false };

    if (this.s.bool("spam.honeypot") && String(input._hp || "").length) {
      return { status: "junk", score: 100, reasons: ["蜜罐触发"], requireCaptcha: false };
    }
    const blocks = list(this.s.get("spam.words"));
    const hitWords = blocks.filter((w) => match(text, w));
    if (hitWords.length) {
      score += 55 * hitWords.length;
      reasons.push(`命中关键词: ${hitWords.slice(0, 3).join(", ")}`);
    }
    const domainBlock = list(this.s.get("spam.email_block"));
    const domain = email.split("@")[1] || "";
    if (domain && domainBlock.some((d) => match(domain, d))) {
      score += 60;
      reasons.push(`邮箱域名被拦截: ${domain}`);
    }
    const ipBlock = list(this.s.get("spam.ip_block"));
    if (c.ip && ipBlock.some((p) => String(c.ip).startsWith(String(p).replace(/\*.*$/, "").replace(/\/.*$/, "")))) {
      score += 70;
      reasons.push("IP 命中黑名单");
    }
    const links = (content.match(/https?:\/\/[^\s)"']+/gi) || []).length;
    const limit = Number(this.s.get("spam.link_limit")) || 0;
    if (limit > 0 && links > limit) {
      score += 40 + (links - limit) * 12;
      reasons.push(`外链过多 (${links})`);
    }
    const urlOnly = /^https?:\/\/\S+$/i.test(content.trim());
    if (urlOnly && links >= 1) {
      score += 30;
      reasons.push("纯链接内容");
    }
    const words = countWords(content);
    if (words > 0 && words < 4) {
      score += 15;
      reasons.push("内容过短");
    }
    if (/[\u4e00-\u9fa5a-zA-Z]{18,}/.test(content)) {
      score += 20;
      reasons.push("疑似无意义连续串");
    }
    if (/(加|留|联系).{0,4}(QQ|微信|weixin|vx)|代购|博彩|彩票|网贷|信用卡提额|发票|首充|博彩平台/i.test(content)) {
      score += 65;
      reasons.push("疑似广告/灰产");
    }
    if (site && !/^https?:\/\//i.test(site)) {
      score += 6;
      reasons.push("站点地址缺少协议");
    }

    /* 重复提交抑制 */
    const dupSec = Number(this.s.get("spam.dup_seconds")) || 0;
    if (dupSec > 0) {
      const fp = fpOf({ ip: c.ip, email, content });
      const prior = await this.cache.get(`dup:${fp}`);
      input.fingerprint = fp;
      if (prior) {
        score += 80;
        reasons.push("重复提交");
      } else {
        await this.cache.set(`dup:${fp}`, { at: Date.now() }, dupSec);
      }
    }

    /* 频率限制 */
    const interval = Number(this.s.get("comment.interval")) || 0;
    if (interval > 0 && c.ip) {
      const n = await this.cache.incr(`rate:${c.ip}`, interval);
      if (n > 1) {
        score += 22 * (n - 1);
        reasons.push(`提交过快 (${n}/${Math.max(2, Math.round(60 / interval))})`);
      }
    }

    /* Akismet */
    let akismet = null;
    if (this.s.bool("spam.akismet") && score < 80) {
      akismet = await this.#akismet(input, c);
      if (akismet?.spam) {
        score += 75;
        reasons.push(`Akismet: ${akismet.reason || "判定为垃圾"}`);
      }
    }

    const status = score >= 85 ? "junk" : score >= 60 ? "spam" : score >= 30 ? "pending" : "approved";
    return {
      status,
      score,
      reasons,
      requireCaptcha: status !== "approved",
      fingerprint: input.fingerprint || "",
      akismet,
    };
  }

  async #akismet(input, c) {
    const key = String(this.s.get("spam.akismet_key") || "").trim();
    if (!key) return { skipped: "缺少 key" };
    const blog = this.s.get("site.url") || `${c.protocol || "https"}://${c.host || "localhost"}`;
    const worker = String(this.s.get("ext.worker_base") || "").replace(/\/+$/, "");
    const url = worker ? `${worker}/akismet/comment-check` : `https://${key}.rest.akismet.com/1.1/comment-check`;
    const body = new URLSearchParams({
      blog,
      user_ip: c.ip || "",
      user_agent: c.ua || "",
      referrer: c.headers?.referer || "",
      comment_type: "comment",
      comment_content: String(input.content || ""),
      comment_author: String(input.author || ""),
      comment_author_email: String(input.email || ""),
      comment_author_url: String(input.site || ""),
    });
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "NekoLog/0.1 | nekolog" },
        body,
        signal: AbortSignal.timeout(6000),
      });
      const text = (await res.text()).trim();
      return { spam: text === "true", raw: text.slice(0, 40) };
    } catch (err) {
      return { error: String(err.message || err).slice(0, 80) };
    }
  }
}

const list = (v) => (Array.isArray(v) ? v : String(v || "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean));
function match(hay, needle) {
  const n = String(needle || "").toLowerCase();
  if (!n) return false;
  if (n.includes("*")) {
    const re = new RegExp("^" + n.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
    return re.test(hay);
  }
  return hay.includes(n);
}
const fpOf = ({ ip, email, content }) => md5(`${ip}|${email}|${String(content).trim().slice(0, 200)}`).slice(0, 20);
