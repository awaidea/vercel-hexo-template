/* NekoLog 评论运行时：提交、人机验证（本机/外部）、回复、点赞、外部评论系统挂载、友链申请。 */
(function () {
  const UI = window.NekoLogUI || {};
/* 内置图标（与后端 src/views/icons.js 同一套 sprite；无字体依赖） */
  const SPRITE = String((window.NEKOLOG && window.NEKOLOG.sprite) || window.__NK_SPRITE__ || "/_nk/icons.svg").split("#")[0];
  const GLYPH = "dot";
  function nkIcon(name, cls) { return '<svg class="nk-ic ms' + (cls ? " " + cls : "") + '" aria-hidden="true" focusable="false"><use href="' + SPRITE + '#nk-i-' + (name || GLYPH) + '"></use></svg>'; }

  const CFG = UI.CFG || window.NEKOLOG || {};
  // 静态导出（WindRelease 式：静态资源 + Worker 优先命中 /api）时，前端指向远端后端
  const API = String(CFG.api || "/api/v1").replace(/\/+$/, "");
  const LS = UI.LS || { get: () => null, set: () => {} };
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const toast = (m, e) => UI.toast?.(m, e);
  const api = (path, opts = {}) => fetch(path, { headers: { "content-type": "application/json", ...(opts.headers || {}) }, ...opts }).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok && r.status !== 422) throw Object.assign(new Error(data.message || "请求失败"), { data, status: r.status });
    return data;
  });

  const cap = { id: "", token: "", provider: CFG.captcha?.provider || "off" };

  /* ---------- 本机验证 ---------- */
  async function loadCaptcha(force) {
    const slot = $("[data-captcha=local]");
    if (!slot) return;
    if (!force && cap.id) return;
    try {
      const d = await api(`${API}/captcha`, { method: "POST" });
      cap.id = d.id || "";
      slot.querySelector("[data-cap-slot]").innerHTML = d.svg || "";
      slot.querySelector("[name=cap_id]").value = cap.id;
      const a = slot.querySelector("[name=cap_answer]");
      if (a && slot.dataset.kind !== d.kind) {
        a.placeholder = d.kind === "click" ? "点击图中圆形" : "输入答案";
        slot.dataset.kind = d.kind;
      }
      bindClickCaptcha(slot, d.kind);
    } catch {
      slot.querySelector("[data-cap-slot]").innerHTML = "<i class=ms>error</i>";
    }
  }
  function bindClickCaptcha(slot, kind) {
    if (kind !== "click") return;
    slot.querySelectorAll("[data-i]").forEach((sh) => {
      sh.style.cursor = "pointer";
      sh.addEventListener("click", () => {
        slot.dataset.pick = sh.getAttribute("data-i");
        slot.querySelectorAll("[data-i]").forEach((x) => x.setAttribute("opacity", x === sh ? "1" : "0.28"));
      });
    });
  }

  /* ---------- 外部验证脚本 ---------- */
  function initExternalCaptcha() {
    const box = $("[data-captcha]:not([data-captcha=local])");
    if (!box) return;
    const provider = box.dataset.captcha;
    const key = box.dataset.sitekey;
    if (!key) return;
    if (provider === "turnstile" && window.turnstile) {
      window.turnstile.render(box, {
        sitekey: key,
        theme: box.dataset.theme === "auto" ? "auto" : box.dataset.theme,
        size: box.dataset.size,
        callback: (t) => (cap.token = t),
        "expired-callback": () => (cap.token = ""),
      });
    } else if (provider === "hcaptcha" && window.hcaptcha) {
      window.hcaptcha.render(box, { sitekey: key, theme: box.dataset.theme, size: box.dataset.size, callback: (t) => (cap.token = t) });
    } else if (provider === "recaptcha" && window.grecaptcha) {
      window.grecaptcha.ready(() => window.grecaptcha.render(box, { sitekey: key, theme: box.dataset.theme, callback: (t) => (cap.token = t) }));
    } else if (provider === "custom" && window.NekoCaptcha) {
      window.NekoCaptcha.mount(box, { onToken: (t) => (cap.token = t) });
    }
  }

  /* ---------- 提交评论 ---------- */
  async function submit(form, data) {
    const status = form.querySelector(".nk-cform-status");
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    status.className = "nk-cform-status";
    status.textContent = "提交中…";
    try {
      const r = await api(`${API}/comments`, { method: "POST", body: JSON.stringify(data) });
      if (r.error === "captcha") {
        status.textContent = r.message || "请先完成人机验证";
        loadCaptcha(true);
        return;
      }
      if (!r.ok) {
        status.textContent = r.message || "提交失败";
        return;
      }
      status.className = "nk-cform-status " + (!r.status || r.status === "approved" ? "ok" : "");
      status.textContent = r.message || "已提交";
      toast(r.message || "评论已提交");
      if (r.status === "approved" && r.item) prependComment(form, r.item);
      form.reset();
      remember(form);
      if (cap.provider === "local") loadCaptcha(true);
    } catch (err) {
      status.textContent = err?.data?.message || err.message || "网络异常，稍后再试";
      status.className = "nk-cform-status err";
      if (cap.provider === "local") loadCaptcha(true);
    } finally {
      btn.disabled = false;
      setTimeout(() => (status.textContent = ""), 6000);
    }
  }
  function remember(form) {
    if (!form.remember?.checked) return;
    LS.set("me", { author: form.author?.value || "", email: form.email?.value || "", site: form.site?.value || "" });
  }
  function payload(form) {
    const local = $("[data-captcha=local]");
    return {
      target: form.dataset.target,
      kind: form.dataset.kind || "post",
      parent: form.dataset.parent || "",
      author: form.author?.value || "",
      email: form.email?.value || "",
      site: form.site?.value || "",
      content: form.content.value,
      _hp: form._hp?.value || "",
      _csrf: form._csrf?.value || "",
      cap_id: local ? form.cap_id?.value || cap.id : "",
      cap_answer: local ? (form.dataset.pick || form.cap_answer?.value || "") : "",
      cap_token: cap.token || form.cap_token?.value || "",
    };
  }
  function prependComment(form, item) {
    const list = document.querySelector("[data-comment-list]");
    if (!list) return;
    const li = document.createElement("li");
    li.className = "nk-comment";
    li.id = "c-" + item.id;
    li.innerHTML = `<div class="nk-comment-row">
      <span class="nk-avatar ${item.avatar ? "" : "is-initial"}" style="--av-h:38px;width:38px;height:38px;--av-hue:${item.hue}" data-avatar="${item.avatar_kind}">
        ${item.avatar ? `<img src="${item.avatar}" alt="" loading="lazy">` : ""}<span class="fb">${item.initials || "?"}</span></span>
      <div class="nk-comment-main">
        <p class="nk-comment-head"><b></b>${item.is_admin ? '<span class="nk-badge filled">博主</span>' : ""}<span class="dot">·</span><time>刚刚</time></p>
        <div class="nk-comment-body md-body"></div>
        <div class="nk-comment-acts"><button type="button" data-reply>${nkIcon("reply")}回复</button><span></span></div>
      </div></div>`;
    li.querySelector(".nk-comment-head b").textContent = item.author;
    li.querySelector(".nk-comment-body").innerHTML = item.html;
    list.prepend(li);
    const none = list.querySelector(".nk-comment-none");
    if (none) none.remove();
  }

  /* ---------- 回复 ---------- */
  function openReply(id, author) {
    const form = $("[data-comment-form]");
    if (!form) return;
    const slot = $(`[data-slot="${CSS.escape(id)}"]`);
    $$(".nk-reply-box").forEach((x) => x !== slot && (x.innerHTML = ""));
    if (!slot) return;
    if (slot.firstChild) {
      slot.innerHTML = "";
      delete form.dataset.parent;
      return;
    }
    const wrap = document.createElement("form");
    wrap.className = "nk-cform nk-reply-box";
    wrap.innerHTML = form.innerHTML;
    wrap.querySelector("[data-comment-list]")?.remove();
    slot.append(wrap);
    form.dataset.parent = id;
    const ta = wrap.querySelector('textarea[name=content]');
    const status = wrap.querySelector(".nk-cform-status");
    wrap.addEventListener("submit", async (e) => {
      e.preventDefault();
      const data = payload(wrap);
      data.parent = id;
      data._csrf = form._csrf?.value || "";
      status.textContent = "提交中…";
      try {
        const r = await api(`${API}/comments`, { method: "POST", body: JSON.stringify(data) });
        if (r.ok) {
          refreshThread();
          toast(r.message || "回复成功");
          status.textContent = r.message || "";
        } else {
          status.textContent = r.message || "失败";
          loadCaptcha(true);
        }
      } catch (err) {
        status.textContent = err?.data?.message || "网络异常";
      }
    });
    ta.focus();
    ta.value = author ? `@${author} ` : "";
  }
  async function refreshThread() {
    const form = $("[data-comment-form]");
    const target = form?.dataset.target;
    if (!target) return;
    try {
      const d = await api(`${API}/comments?target=${encodeURIComponent(target)}`);
      const box = document.querySelector("[data-comment-list]");
      if (!box || !d.items) return;
      box.innerHTML = "";
      const byParent = new Map();
      d.items.forEach((x) => {
        if (!byParent.has(x.parent)) byParent.set(x.parent, []);
        byParent.get(x.parent).push(x);
      });
      const render = (parentId, depth) => {
        (byParent.get(parentId) || []).forEach((x) => {
          const li = document.createElement("li");
          li.className = `nk-comment lv-${Math.min(depth, 5)}`;
          li.id = "c-" + x.id;
          li.innerHTML = `<div class="nk-comment-row">
            <span class="nk-avatar ${x.avatar ? "" : "is-initial"}" style="--av-h:${depth ? 30 : 38}px;width:${depth ? 30 : 38}px;height:${depth ? 30 : 38}px;--av-hue:${x.hue}">
              ${x.avatar ? `<img src="${x.avatar}" alt="" loading="lazy">` : ""}<span class="fb">${x.initials || "?"}</span></span>
            <div class="nk-comment-main">
              <p class="nk-comment-head"><b></b>${x.is_admin ? '<span class="nk-badge filled">博主</span>' : ""}<span class="dot">·</span><time></time></p>
              <div class="nk-comment-body md-body"></div>
              <div class="nk-comment-acts"><button type="button" data-act="reply" data-author="">${nkIcon("reply")}回复</button>
              <button type="button" data-act="like" data-id="${x.id}">${nkIcon("favorite_border")}<i>${x.likes || 0}</i></button></div>
              <div class="nk-reply-slot" data-slot="${x.id}"></div>
            </div></div>`;
          li.querySelector("b").textContent = x.author;
          li.querySelector("time").textContent = new Date(x.created_at).toLocaleString();
          li.querySelector(".nk-comment-body").innerHTML = x.html;
          const rb = li.querySelector("[data-act=reply]");
          rb.dataset.id = x.id;
          rb.dataset.author = x.author;
          box.append(li);
          render(x.id, depth + 1);
        });
      };
      render(null, 0);
      render("", 0);
    } catch {
      /* 保留原渲染 */
    }
  }

  async function likeComment(btn) {
    const id = btn.dataset.id;
    if (!id) return;
    try {
      const r = await api(`${API}/comments/${id}/like`, { method: "POST" });
      if (r.ok) {
        btn.classList.add("did");
        btn.innerHTML = `${nkIcon("favorite")}<i>${r.likes}</i>`;
      }
    } catch { /* 忽略 */ }
  }
  async function likeNote(btn) {
    try {
      const r = await api(`${API}/notes/${btn.dataset.id}/like`, { method: "POST" });
      if (r.ok) btn.innerHTML = `${nkIcon("favorite")}<i>${r.likes}</i>`;
      else toast(r.message || "已经赞过", true);
    } catch { /* 忽略 */ }
  }

  /* ---------- 打赏 ---------- */
  function openReward() {
    const we = CFG.reward?.wechat;
    const ali = CFG.reward?.alipay;
    if (!we && !ali) return toast("站长还没有配置打赏二维码", true);
    const el = document.createElement("div");
    el.className = "nk-reward";
    el.setAttribute("data-reward-pop", "");
    el.innerHTML = `<div class="nk-reward-card"><button class="nk-icon-btn" data-act="reward-close">${nkIcon("close")}</button><div class="nk-reward-imgs"></div><p>感谢你的支持 ✨</p></div>`;
    const box = el.querySelector(".nk-reward-imgs");
    if (we) box.insertAdjacentHTML("beforeend", `<figure><img src="${we}" alt="微信"><figcaption>微信</figcaption></figure>`);
    if (ali) box.insertAdjacentHTML("beforeend", `<figure><img src="${ali}" alt="支付宝"><figcaption>支付宝</figcaption></figure>`);
    document.body.append(el);
    el.addEventListener("click", (e) => (e.target === el || e.target.closest("[data-act=reward-close]")) && el.remove());
  }

  /* ---------- 说说：展开评论、内联回复 ---------- */
  async function toggleNote(id) {
    const box = document.querySelector(`[data-note-comments="${CSS.escape(id)}"]`);
    if (!box) return;
    if (!box.hidden) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    if (box.dataset.loaded === "1") return;
    box.dataset.loaded = "1";
    const tpl = document.querySelector(`template[data-note-form="${CSS.escape(id)}"]`);
    if (tpl) {
      const form = tpl.content.firstElementChild?.cloneNode(true);
      if (form) {
        form.classList.add("is-inline");
        form.dataset.kind = "note";
        form.dataset.target = id;
        box.append(form);
        if (cap.provider === "local") bindLocalCaptcha(form);
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          submit(form, payload(form));
        });
      }
    }
    box.insertAdjacentHTML("beforeend", '<ul class="nk-comment-list" data-list></ul>');
    await loadNoteComments(id, box.querySelector("[data-list]"));
  }
  async function loadNoteComments(id, list) {
    try {
      const d = await api(`${API}/comments?target=${encodeURIComponent(id)}`);
      const items = d.items || [];
      list.innerHTML = items.length ? "" : '<p class="nk-comment-none">还没有回复</p>';
      const byParent = new Map();
      const bucket = (k) => {
        if (!byParent.has(k)) byParent.set(k, []);
        return byParent.get(k);
      };
      items.forEach((x) => bucket(x.parent || null).push(x));
      const row = (x, depth) => {
        const li = document.createElement("li");
        li.className = "nk-comment lv-" + Math.min(depth, 3);
        li.innerHTML = `<div class="nk-comment-row"><span class="nk-avatar ${x.avatar ? "" : "is-initial"}" style="--av-h:30px;width:30px;height:30px;--av-hue:${x.hue}">${x.avatar ? `<img src="${x.avatar}" alt="" loading="lazy">` : ""}<span class="fb">${x.initials || "?"}</span></span><div class="nk-comment-main"><p class="nk-comment-head"><b></b>${x.is_admin ? '<span class="nk-badge filled">博主</span>' : ""}<span class="dot">·</span><time></time></p><div class="nk-comment-body md-body"></div></div></div>`;
        li.querySelector("b").textContent = x.author;
        li.querySelector("time").textContent = new Date(x.created_at).toLocaleString();
        li.querySelector(".nk-comment-body").innerHTML = x.html;
        list.append(li);
        (byParent.get(x.id) || []).forEach((ch) => row(ch, depth + 1));
      };
      items.filter((x) => !x.parent).forEach((x) => row(x, 0));
    } catch {
      list.innerHTML = '<p class="nk-comment-none">评论加载失败</p>';
    }
  }
  function bindLocalCaptcha(form) {
    const slot = form.querySelector("[data-captcha=local]");
    if (!slot) return;
    slot.addEventListener("click", async (e) => {
      if (!e.target.closest("[data-act=cap-refresh],[data-cap-slot]")) return;
      const d = await api(`${API}/captcha`, { method: "POST" });
      slot.querySelector("[data-cap-slot]").innerHTML = d.svg || "";
      slot.querySelector("[name=cap_id]").value = d.id || "";
    });
  }

  /* ---------- 外部评论系统挂载 ---------- */
  function mountExternal(o = {}) {
    const el = o.el ? $(o.el) : $("#comment-mount");
    if (!el) return;
    el.dataset.mounted = "1";
    window.NekoLogExternalTarget = el;
    document.dispatchEvent(new CustomEvent("nekolog:comment-mount", { detail: { el, post: CFG.post } }));
  }

  /* ---------- 友链申请表 ---------- */
  function initLinkApply() {
    const form = $("[data-link-apply]");
    if (!form) return;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const st = form.querySelector(".nk-form-status");
      st.textContent = "提交中…";
      try {
        const r = await api(`${API}/links/apply`, { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) });
        st.textContent = r.message || (r.ok ? "已提交" : "提交失败");
        if (r.ok) form.reset();
      } catch (err) {
        st.textContent = err?.data?.message || "提交失败";
      }
    });
  }

  /* ---------- 启动 ---------- */
  function boot() {
    const form = $("[data-comment-form]");
    if (form) {
      if (cap.provider === "local") loadCaptcha();
      if (cap.provider !== "off" && cap.provider !== "local") initExternalCaptcha();
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        submit(form, payload(form));
      });
      $$('[name="remember"]', form).forEach((x) => (x.checked = true));
    }
    $$("[data-act=reply]").forEach((b) => b.addEventListener("click", () => openReply(b.dataset.id, b.dataset.author)));
    $$("[data-act=like]").forEach((b) => b.addEventListener("click", () => likeComment(b)));
    $$("[data-act=like-note]").forEach((b) => b.addEventListener("click", () => likeNote(b)));
    $$("[data-captcha=local] [data-cap-slot]").forEach((s) => s.addEventListener("click", () => loadCaptcha(true)));
    const noteForm = $("#note-comments");
    void noteForm;
    initLinkApply();
    const q = new URLSearchParams(location.search);
    if (q.get("to")) {
      const slot = $(`[data-slot="${CSS.escape(q.get("to"))}"]`);
      if (slot) openReply(q.get("to"), "");
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  document.addEventListener("click", (e) => {
    const b = e.target.closest('[data-act="note-reply"]');
    if (b) toggleNote(b.dataset.id);
  });

  window.NekoLogComments = { mountExternal, loadCaptcha, refreshThread, openReward, submit, toggleNote };
})();
