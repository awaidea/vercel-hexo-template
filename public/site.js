/* NekoLog 前台运行时：主题切换 / 背景 / 抽屉 / 评论 / 验证码 / 灯箱 / 快捷键。零依赖。 */
(function () {
  const CFG = window.NEKOLOG || {};
/* 内置图标（与后端 src/views/icons.js 同一套 sprite；无字体依赖） */
  const SPRITE = String((window.NEKOLOG && window.NEKOLOG.sprite) || window.__NK_SPRITE__ || "/_nk/icons.svg").split("#")[0];
  const GLYPH = "dot";
  function nkIcon(name, cls) { return '<svg class="nk-ic ms' + (cls ? " " + cls : "") + '" aria-hidden="true" focusable="false"><use href="' + SPRITE + '#nk-i-' + (name || GLYPH) + '"></use></svg>'; }

  const API = String(CFG.api || "/api/v1").replace(/\/+$/, "");
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const LS = {
    get(k, d) { try { return JSON.parse(localStorage.getItem("nk:" + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("nk:" + k, JSON.stringify(v)); } catch { /* 隐私模式 */ } },
  };

  /* ---------- 主题 ---------- */
  function applyTheme(mode) {
    document.documentElement.dataset.theme = mode === "auto" ? "" : mode;
    LS.set("theme", mode);
    syncThemeIcon();
  }
  function currentMode() {
    const attr = document.documentElement.dataset.theme || "";
    if (attr) return attr;
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function syncThemeIcon() {
    const use = document.querySelector("[data-icon-theme] use") || (document.querySelector("[data-icon-theme]") || {}).querySelector?.("use");
    const name = currentMode() === "dark" ? "light_mode" : "dark_mode";
    if (use) use.setAttribute("href", SPRITE + "#nk-i-" + name);
  }
  if (CFG.mode && CFG.mode !== "auto") applyTheme(CFG.mode);
  else {
    const saved = LS.get("theme", null);
    if (saved) applyTheme(saved);
  }
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
    if (!document.documentElement.dataset.theme) syncThemeIcon();
  });
  syncThemeIcon();

  /* ---------- 背景 ---------- */
  const bg = $(".nk-bg");
  if (bg && CFG.bgImage) {
    let src = String(CFG.bgImage).split("|")[0];
    if (CFG.bgRandom) {
      if (CFG.bgRandom === true) src += (src.includes("?") ? "&" : "?") + "nk=" + Date.now();
      else if (/^\d+$/.test(String(CFG.bgRandom))) src += (src.includes("?") ? "&" : "?") + "n=" + String(CFG.bgRandom).padStart(3, "0");
    }
    const img = new Image();
    img.onload = () => bg.style.backgroundImage = `url("${src}")`;
    img.onerror = () => bg.style.backgroundImage = "none";
    img.src = src;
    bg.dataset.src = src;
  }

  function markFailedImage(img) {
    img.dataset.failed = "1";
    img.closest(".nk-avatar")?.classList.add("is-failed");
    const cover = img.closest(".nk-card-cover");
    if (cover) {
      cover.classList.add("is-broken");
      cover.innerHTML = nkIcon('image', 'watermark');
    }
    const art = img.closest(".nk-article-cover");
    if (art) art.hidden = true;
    if (img.classList.contains("md-img")) {
      const box = document.createElement("div");
      box.className = "md-img-broken";
      box.textContent = "图片加载失败：" + (img.currentSrc || img.src).slice(0, 70);
      img.replaceWith(box);
    }
  }
  function sweepFailedImages() {
    $$("img").forEach((img) => {
      if (img.complete && img.naturalWidth === 0 && img.src && !img.src.startsWith("data:")) markFailedImage(img);
    });
  }
  addEventListener("load", sweepFailedImages, { once: true });
  setTimeout(sweepFailedImages, 1500);

  /* ---------- 交互绑定 ---------- */
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act]");
    if (!t) return;
    const act = t.dataset.act;
    if (act === "theme") {
      const next = currentMode() === "dark" ? "light" : "dark";
      applyTheme(next);
      swapBackground();
    } else if (act === "drawer") {
      toggleDrawer(true);
    } else if (act === "drawer-close") {
      toggleDrawer(false);
    } else if (act === "backtop") {
      scrollTo({ top: 0, behavior: "smooth" });
    } else if (act === "search") {
      openSearch();
    } else if (act === "copy") {
      copy(t.dataset.text || "");
    } else if (act === "notice-close") {
      const n = t.closest("[data-notice]");
      if (n) { n.hidden = true; LS.set("notice-closed", n.textContent.trim().slice(0, 40)); }
    } else if (act === "cap-refresh") {
      loadCaptcha();
    } else if (act === "more-comments") {
      const list = t.closest(".nk-comments")?.querySelector(".nk-comment-list");
      $$("li.lv-2", list).slice(20).forEach((x) => (x.style.display = "none"));
      t.hidden = true;
    } else if (act === "reward") {
      window.NekoLogComments?.openReward?.();
    } else if (act === "share-more") {
      if (navigator.share) navigator.share({ title: document.title, url: location.href }).catch(() => {});
      else copy(location.href);
    } else if (act === "lightbox-close") {
      $(".nk-lightbox")?.remove();
    }
  });

  function toggleDrawer(open) {
    const d = $(".nk-drawer");
    if (!d) return;
    d.hidden = !open;
    document.body.style.overflow = open ? "hidden" : "";
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      toggleDrawer(false);
      $("#nk-search")?.remove();
      $(".nk-lightbox")?.remove();
      $("[data-reward-pop]")?.remove();
    }
    if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      e.preventDefault();
      openSearch();
    }
  });

  function swapBackground() {
    if (!bg || !bg.dataset.src) return;
    const src = bg.dataset.src.replace(/(nk|n)=\d+/, "$1=" + Date.now());
    bg.classList.add("is-swap");
    const img = new Image();
    img.onload = () => {
      bg.style.backgroundImage = `url("${src}")`;
      bg.dataset.src = src;
      bg.classList.remove("is-swap");
    };
    img.onerror = () => bg.classList.remove("is-swap");
    img.src = src;
  }

  function copy(text) {
    if (!text) return;
    (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast("已复制到剪贴板")).catch(() => {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("已复制到剪贴板");
    });
  }
  function toast(msg, isErr) {
    let box = $("[data-toasts]");
    if (!box) {
      box = document.createElement("div");
      box.className = "nk-toasts";
      box.setAttribute("data-toasts", "");
      document.body.append(box);
    }
    const el = document.createElement("div");
    el.className = "nk-toast" + (isErr ? " err" : "");
    el.innerHTML = `${nkIcon(isErr ? "error" : "check_circle")}<span></span>`;
    el.querySelector("span").textContent = msg;
    box.append(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(12px)";
      setTimeout(() => el.remove(), 300);
    }, 3200);
  }
  window.NekoLogUI = { toast, copy, currentMode, applyTheme, $, $$, LS, CFG };

  /* ---------- 搜索面板 ---------- */
  function openSearch() {
    if ($("#nk-search")) {
      $("#nk-search input").focus();
      return;
    }
    const el = document.createElement("div");
    el.id = "nk-search";
    el.className = "nk-search-pop";
    el.innerHTML = `<div class="nk-search-mask" data-act="search-close"></div>
      <form class="nk-search-box" role="search">
        <input placeholder="搜索文章…" autofocus autocomplete="off" name="q">
        <div class="nk-search-result" aria-live="polite"></div>
      </form>`;
    document.body.append(el);
    const input = inputOf(el);
    let timer;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => runSearch(el, input.value.trim()), 220);
    });
    el.querySelector("[data-act=search-close]").addEventListener("click", () => el.remove());
    input.focus();
  }
  const inputOf = (el) => el.querySelector("input");
  async function runSearch(el, q) {
    const box = el.querySelector(".nk-search-result");
    if (!q) {
      box.innerHTML = `<p class="tip">输入关键词，回车查看全部结果</p>`;
      return;
    }
    box.innerHTML = `<p class="tip">搜索中…</p>`;
    try {
      const r = await fetch(`${API}/search?q=${encodeURIComponent(q)}&limit=8`);
      const data = await r.json();
      box.innerHTML = (data.items || [])
        .map((x) => `<a href="${x.url}"><b></b><span>${new Date(x.date).toLocaleDateString()}</span></a>`)
        .join("") || `<p class="tip">没有匹配结果</p>`;
    $$("a b", box).forEach((b, i) => (b.textContent = (data.items || [])[i].title));
    } catch {
      box.innerHTML = `<p class="tip">搜索服务暂不可用</p>`;
    }
  }

  /* ---------- 滚动相关 ---------- */
  const bar = $("[data-progress] i");
  const top = $("[data-act=backtop]");
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const h = document.documentElement;
      const p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight);
      if (bar) bar.style.width = `${Math.min(100, p * 100).toFixed(1)}%`;
      if (top) top.classList.toggle("on", h.scrollTop > innerHeight * 0.8);
      markActiveToc();
      ticking = false;
    });
  }
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  function markActiveToc() {
    const links = $$(".nk-toc a");
    if (!links.length) return;
    let best = links[0];
    for (const a of links) {
      const el = document.getElementById(a.getAttribute("href").slice(1));
      if (el && el.getBoundingClientRect().top <= 140) best = a;
    }
    links.forEach((a) => a.classList.toggle("is-active", a === best));
  }

  /* 破图兜底：任何内容图片加载失败即隐藏，不留浏览器默认裂图标 */
  document.addEventListener(
    "error",
    (e) => {
      const img = e.target;
      if (!img || img.tagName !== "IMG") return;
      markFailedImage(img);
    },
    true
  );

  /* 图片灯箱 + 代码复制 + 懒渲染 */
  document.addEventListener("click", (e) => {
    const img = e.target.closest(".md-body img.md-img, .nk-note-thumb");
    if (!img) return;
    const src = img.dataset.full || img.currentSrc || img.src;
    const lb = document.createElement("div");
    lb.className = "nk-lightbox";
    lb.innerHTML = `<img alt=""><button class="nk-icon-btn" data-act="lightbox-close">${nkIcon("close")}</button>`;
    lb.querySelector("img").src = src;
    document.body.append(lb);
    lb.addEventListener("click", (ev) => ev.target === lb && lb.remove());
  });
  document.addEventListener("click", (e) => {
    const pre = e.target.closest(".md-body pre.code-block");
    if (!pre) return;
    copy(pre.innerText.replace(/^复制\s*/, ""));
  });

  const reveal = new IntersectionObserver(
    (entries) => entries.forEach((en) => {
      if (en.isIntersecting) {
        en.target.style.animationPlayState = "running";
        reveal.unobserve(en.target);
      }
    }),
    { rootMargin: "80px" }
  );
  $$(".nk-card, .nk-widget, .nk-note").forEach((el) => {
    if (CFG.motion === "off" || CFG.motion === "reduced") return;
    el.style.animationPlayState = "paused";
    reveal.observe(el);
  });


  /* ---------- 轻量代码高亮（无外部依赖，渐进增强） ---------- */
  const KW = /\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|class|extends|new|delete|typeof|instanceof|await|async|yield|import|from|export|default|try|catch|finally|throw|this|super|static|get|set|null|undefined|true|false|def|self|None|True|False|elif|lambda|with|as|pass|global|nonlocal|raise|public|private|protected|void|int|long|float|double|bool|string|package|func|type|struct|interface|map|chan|go|defer|range|end|then|fi|esac|echo|exit|local|require|use|fn|mut|impl|pub|WHERE|SELECT|FROM|JOIN|GROUP|ORDER|LIMIT|INSERT|UPDATE|DELETE)\b/g;
  function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function highlightPre(pre) {
    if (pre.dataset.hl) return;
    pre.dataset.hl = "1";
    const code = pre.querySelector("code");
    if (!code) return;
    const src = code.textContent;
    const re = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*(?=\n|$)|<!--|[\s\S])|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d+(?:\.\d+)?\b)/g;
    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(src))) {
      out += esc(src.slice(last, m.index));
      if (m[1]) out += `<span class="tok-com">${esc(m[1])}</span>`;
      else if (m[2]) out += `<span class="tok-str">${esc(m[2])}</span>`;
      else out += `<span class="tok-num">${esc(m[3])}</span>`;
      last = re.lastIndex;
    }
    out += esc(src.slice(last));
    code.innerHTML = out.replace(/(<span[^>]*>.*?<\/span>)|([^<]+)/g, (chunk, keep, text) => (keep ? keep : esc(text).replace(KW, '<span class="tok-kw">$1</span>')));
  }
  if ((CFG.flags || []).includes("code-highlight")) $$("pre.code-block").forEach(highlightPre);

  /* 公告：同一则只关闭一次 */
  const closed = LS.get("notice-closed", "");
  const notice = $("[data-notice]");
  if (notice && closed && notice.textContent.trim().startsWith(String(closed).slice(0, 20))) notice.hidden = true;

})();
