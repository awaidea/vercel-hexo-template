// NekoLog / core / auth.js
// 会话 = 签名 Cookie（无状态，适配 Serverless）；CSRF 双提交；登录失败限流；API Token 鉴权。

import { createHash } from "node:crypto";
import { coerce, iso, safeEqual, sign, uid, verifyPassword } from "./util.js";

const COOKIE = "nk_session";
const CSRF_COOKIE = "nk_csrf";
const TTL = 30 * 24 * 3600; // 30 天

export class Auth {
  constructor({ db, store, settings, cache }) {
    this.db = db;
    this.store = store;
    this.s = settings;
    this.cache = cache;
    this.secret = "";
  }

  async ensureSecret() {
    if (this.secret) return this.secret;
    const generated = uid(40);
    await this.settings_set(generated);
    this.secret = generated;
    return generated;
  }
  async settings_set(value) {
    try {
      await this.s.set("security.session_secret", value);
    } catch {
      /* 安装阶段表尚未建好时忽略 */
    }
  }

  /* ---------- 密码登录 ---------- */
  async attempt(username, password, ip = "") {
    await this.ensureSecret();
    const limit = Number(this.s.get("security.login_attempts")) || 8;
    const lockKey = `login:${ip || "na"}`;
    const fails = await this.cache.incr(lockKey, 900);
    if (fails > limit) {
      const err = new Error("失败次数过多，请 15 分钟后再试");
      err.status = 429;
      throw err;
    }
    const user = await this.store.users.findOne({ username: String(username || "").trim().toLowerCase() });
    const ok = user && user.status === "active" && (await verifyPassword(String(password || ""), user.password));
    if (!ok) {
      const err = new Error("用户名或密码错误");
      err.status = 401;
      throw err;
    }
    await this.cache.del(lockKey);
    await this.db.query("UPDATE `nk_users` SET `last_login` = ? WHERE `id` = ?", [iso(new Date()), user.id]);
    return user;
  }

  /* ---------- 会话 ---------- */
  issue(res, user, opts = {}) {
    const payload = { uid: user.id, role: user.role, v: Number(user.pwd_version || 0), sid: uid(8), exp: Date.now() + TTL * 1000 };
    const raw = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = sign(this.secret, raw);
    const csrf = sign(this.secret, `csrf:${user.id}:${payload.sid}`);
    // 本机调试（http://localhost）无法使用 Secure Cookie，自动豁免；生产仍强制
    const local = /^(localhost|127\.0\.0\.1|\[::1\]|\[::ffff:127\.0\.0\.1\])$/i.test(String(opts.host || "").split(":")[0]);
    const secure = this.s.bool("security.cookie_secure") && !local ? "; Secure" : "";
    const attrs = `Path=/; HttpOnly; SameSite=Lax; Max-Age=${TTL}${secure}`;
    setCookie(res, `${COOKIE}=${raw}.${sig}; ${attrs}`);
    setCookie(res, `${CSRF_COOKIE}=${csrf}; Path=/; SameSite=Lax; Max-Age=${TTL}${secure}`);
    return { csrf, user };
  }
  session(c) {
    if (!this.secret) return null;
    const raw = String(c.cookies[COOKIE] || "");
    if (!raw.includes(".")) return null;
    const [value, sig] = raw.split(".");
    if (!safeEqual(sig || "", sign(this.secret, value))) return null;
    let data;
    try {
      data = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    } catch {
      return null;
    }
    if (!data?.uid || Number(data.exp) < Date.now()) return null;
    return data;
  }
  async user(c) {
    if (c.state.user) return c.state.user;
    const viaToken = await this.apiToken(c);
    if (viaToken) {
      // Bearer 令牌只代表 API 身份：可读写数据接口，绝不进入后台 HTML 区
      c.state.scopes = viaToken.scopes;
      c.state.token = viaToken.row;
      c.state.sessionUser = false;
      const owner = await this.store.users.findOne({ role: "owner" });
      const apiUser = { id: owner?.id || `token:${viaToken.row.id}`, username: owner?.username || "api", role: "owner", display_name: `Token ${viaToken.row.prefix || ""}`, email: owner?.email || "" };
      c.state.user = owner ? apiUser : null;
      if (!owner) return null;
      return apiUser;
    }
    if (!this.secret) return null;
    const sess = this.session(c);
    if (!sess) return null;
    const user = await this.store.users.findOne({ id: sess.uid });
    if (!user || user.status !== "active") return null;
    if (Number(user.pwd_version || 0) !== Number(sess.v)) return null; // 改密后旧会话立即失效
    c.state.sessionUser = true;
    c.state.user = user;
    return user;
  }
  canAdmin(c) {
    const role = c.state.user?.role;
    return role === "owner" || role === "admin";
  }
  canWrite(c) {
    if (c.state.scopes) return c.state.scopes.includes("write");
    return this.canAdmin(c);
  }
  async bumpPassword(res, userId) {
    await this.db.query("UPDATE `nk_users` SET `pwd_version` = \`pwd_version\` + 1 WHERE `id` = ?", [userId]);
    this.destroy(res);
  }

  destroy(res) {
    setCookie(res, `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
    setCookie(res, `${CSRF_COOKIE}=; Path=/; Max-Age=0`);
  }

  /* ---------- CSRF ---------- */
  csrfToken(c) {
    const sess = this.session(c);
    if (!sess) return "";
    return sign(this.secret, `csrf:${sess.uid}:${sess.sid}`);
  }
  checkCsrf(c) {
    if (["GET", "HEAD", "OPTIONS"].includes(c.method)) return true;
    if (!this.secret) return true;
    if (c.state.token) return true; // Bearer Token 天然免于 CSRF
    const sess = this.session(c);
    if (!sess) return true; // 未登录的公开提交（评论）由验证码/蜜罐保护
    const got = String(c.body?._csrf || c.headers["x-csrf-token"] || "");
    return safeEqual(got, sign(this.secret, `csrf:${sess.uid}:${sess.sid}`));
  }

  /* ---------- API Token ---------- */
  hashToken(token) {
    return createHash("sha256").update(String(token)).digest("hex");
  }
  async createToken(name, scopes) {
    const plain = `nlk_${uid(28)}`;
    const id = uid(12);
    await this.store.tokens.insert({
      id,
      name: String(name || "token").slice(0, 40),
      token_hash: this.hashToken(plain),
      prefix: plain.slice(0, 12),
      scopes: (Array.isArray(scopes) ? scopes : String(scopes || "read").split(",")).join(","),
      enabled: 1,
      created_at: iso(new Date()),
      last_used: "",
    });
    return { id, plain };
  }
  async apiToken(c) {
    const header = String(c.headers.authorization || "");
    if (!header.startsWith("Bearer ")) return null;
    const hash = this.hashToken(header.slice(7).trim());
    const row = await this.store.tokens.findOne({ token_hash: hash });
    if (!row || !coerce(row.enabled, "boolean")) return null;
    this.db.query("UPDATE `nk_tokens` SET `last_used` = ? WHERE `id` = ?", [iso(new Date()), row.id]).catch(() => {});
    return { row, scopes: String(row.scopes || "read").split(",").map((x) => x.trim()).filter(Boolean) };
  }

  async log(level, action, detail, c = {}) {
    try {
      await this.store.activity.insert({
        id: uid(12),
        level,
        actor: c.user?.username || c.state?.user?.username || "system",
        action: String(action).slice(0, 80),
        detail: typeof detail === "string" ? detail.slice(0, 2000) : JSON.stringify(detail ?? {}).slice(0, 2000),
        ip: c.ip || "",
        created_at: iso(new Date()),
      });
    } catch {
      /* 审计失败不阻断业务 */
    }
  }
}

export function setCookie(res, value) {
  const prev = res.getHeader("set-cookie");
  const list = prev ? (Array.isArray(prev) ? prev : [String(prev)]) : [];
  list.push(value);
  res.setHeader("set-cookie", list);
}
