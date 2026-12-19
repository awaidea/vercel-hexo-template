/* NekoLog 后台交互：动作请求、编辑器、媒体选择、设置微调。零依赖。 */
(function () {
  const CFG = window.NK_ADMIN || { base: "/admin", csrf: "" };
/* 内置图标（与后端 src/views/icons.js 同一套 sprite；无字体依赖） */
  const SPRITE = String((window.NEKOLOG && window.NEKOLOG.sprite) || window.__NK_SPRITE__ || "/_nk/icons.svg").split("#")[0];
  const GLYPH = "dot";
  function nkIcon(name, cls) { return '<svg class="nk-ic ms' + (cls ? " " + cls : "") + '" aria-hidden="true" focusable="false"><use href="' + SPRITE + '#nk-i-' + (name || GLYPH) + '"></use></svg>'; }

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  function flash(msg, isErr) {
    let box = $(".flash.live");
    if (!box) {
      box = document.createElement("div");
      box.className = "flash live";
      if (isErr) box.classList.add("err");
      box.style.position = "fixed";
      box.style.bottom = "20px";
      box.style.right = "20px";
      box.style.zIndex = 99;
      document.body.append(box);
    }
    box.classList.toggle("err", !!isErr);
    box.innerHTML = `${nkIcon(isErr ? "error" : "task_alt")}<span></span>`;
    box.querySelector("span").textContent = msg;
    clearTimeout(box._t);
    box._t = setTimeout(() => box.remove(), 3500);
  }
  async function post(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": CFG.csrf },
      body: JSON.stringify({ ...(body || {}), _csrf: CFG.csrf }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.message || `请求失败 ${res.status}`), { data });
    return data;
  }

  /* ---------- 表格与动作按钮 ---------- */
  document.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const id = btn.dataset.id;
    const act = btn.dataset.action;
    if (btn.dataset.confirm && !confirm(btn.dataset.confirm)) return;
    const map = {
      del: [`${CFG.base}/content/delete`, { id }],
      toggle: [`${CFG.base}/content/toggle`, { id }],
      open: null,
      "link-del": [`${CFG.base}/links/delete`, { id }],
      "req-accept": [`${CFG.base}/links/request`, { id, action: "accept" }],
      "req-reject": [`${CFG.base}/links/request`, { id, action: "reject" }],
      "cm-approve": [`${CFG.base}/comments/status`, { id, status: "approved" }],
      "cm-pending": [`${CFG.base}/comments/status`, { id, status: "pending" }],
      "cm-spam": [`${CFG.base}/comments/status`, { id, status: "spam" }],
      "cm-del": [`${CFG.base}/comments/delete`, { id }],
      "media-del": [`${CFG.base}/media/delete`, { id }],
      "user-del": [`${CFG.base}/users/delete`, { id }],
      "token-del": [`${CFG.base}/tokens/delete`, { id }],
      "term-del": [`${CFG.base}/terms/delete`, { id }],
    };
    if (act === "cm-reply") {
      const li = btn.closest("li");
      const box = li?.querySelector(".reply-box");
      if (box) {
        box.hidden = !box.hidden;
        box.querySelector("textarea")?.focus();
      }
      return;
    }
    if (act === "copy-url") {
      navigator.clipboard?.writeText(btn.dataset.url).then(() => flash("地址已复制"));
      return;
    }
    const hit = map[act];
    if (!hit) return;
    try {
      const r = await post(hit[0], hit[1]);
      if (act === "toggle") {
        const cell = document.querySelector(`[data-status="${CSS.escape(id)}"]`);
        if (cell) {
          cell.textContent = r.status;
          cell.className = `st ${r.status}`;
        }
        flash(`状态已切换为 ${r.status}`);
        return;
      }
      flash(r.message || "操作成功");
      if (["del", "link-del", "media-del", "cm-del", "user-del", "token-del", "term-del", "req-accept", "req-reject"].includes(act)) setTimeout(() => location.reload(), 600);
    } catch (err) {
      flash(err.message, true);
    }
  });

  /* ---------- 行内筛选 ---------- */
  $$("[data-filter-row]").forEach((inp) => {
    inp.addEventListener("input", () => {
      const q = inp.value.trim().toLowerCase();
      $$("tbody tr").forEach((tr) => {
        tr.hidden = q && !tr.textContent.toLowerCase().includes(q);
      });
    });
  });

  /* ---------- 编辑器 ---------- */
  const ed = $("[data-editor]");
  if (ed) {
    const ta = ed.querySelector(".ed-content");
    const counter = ed.querySelector("[data-count]");
    const count = () => {
      if (!counter) return;
      const cjk = (ta.value.match(/[\u3400-\u9FFF]/g) || []).length;
      const latin = (ta.value.match(/[A-Za-z0-9]+/g) || []).length;
      counter.textContent = `${(cjk + latin).toLocaleString()} 字 · 约 ${Math.max(1, Math.round((cjk + latin) / 350))} 分钟`;
    };
    ta.addEventListener("input", count);
    count();
    $$(".tool[data-wrap]", ed).forEach((b) =>
      b.addEventListener("click", () => {
        const snip = b.dataset.wrap;
        const [from, to] = [ta.selectionStart, ta.selectionEnd];
        const sel = ta.value.slice(from, to);
        const wrapped = /(\*\*|__|`|\*|\[)/.test(snip) && sel && !snip.includes("\n") ? snip.replace(/(^\[?|[\]>`*]+$)/g, (m) => m) && snip.replace(/文本|文字|code|x/, sel) : snip;
        ta.setRangeText(wrapped, from, to, "end");
        if (sel && snip.includes(sel.slice(0, 2))) {
          /* 保持光标在包裹内容末尾 */
        }
        ta.focus();
        count();
      })
    );
    ta.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        save();
      }
      if (e.key === "Tab") {
        e.preventDefault();
        ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end");
      }
    });
    ed.addEventListener("submit", async (e) => {
      e.preventDefault();
      save();
    });
    async function save() {
      const btn = ed.querySelector('button[type="submit"]');
      btn.disabled = true;
      const data = Object.fromEntries(new FormData(ed).entries());
      try {
        const r = await post(ed.action, data);
        flash(r.url ? `已保存 · ${r.url}` : "已保存");
        history.replaceState({}, "", `${CFG.base}/edit/${r.id}`);
        if (ed.dataset.id !== String(r.id)) ed.dataset.id = r.id;
        const hidden = ed.querySelector('input[name="id"]');
        if (!hidden) ed.insertAdjacentHTML("afterbegin", `<input type="hidden" name="id" value="${r.id}">`);
        else hidden.value = r.id;
      } catch (err) {
        flash(err.message, true);
      } finally {
        btn.disabled = false;
      }
    }
    const pv = ed.querySelector("[data-act=preview]");
    pv?.addEventListener("click", async () => {
      const box = ed.querySelector("[data-preview]");
      if (!box) return;
      box.hidden = !box.hidden;
      if (box.hidden) return;
      box.innerHTML = '<p class="hint">渲染中…</p>';
      try {
        const r = await post(`${CFG.base}/api/preview`, { content: ta.value });
        box.innerHTML = `<div class="md-body">${r.html}</div>`;
      } catch (err) {
        box.innerHTML = `<p class="hint">${err.message}</p>`;
      }
    });
    $("[data-act=delete]", ed)?.addEventListener("click", async (e) => {
      if (!confirm("删除后不可恢复，继续？")) return;
      await post(`${CFG.base}/content/delete`, { id: e.target.closest("[data-act]").dataset.id });
      location.href = `${CFG.base}/content`;
    });
  }

  /* ---------- 抽屉式媒体选择器 ---------- */
  let pickerEl = null;
  async function openPicker(onPick) {
    if (pickerEl) pickerEl.remove();
    pickerEl = document.createElement("div");
    pickerEl.className = "picker";
    pickerEl.innerHTML = `<div class="picker-mask"></div><div class="picker-panel">
      <header><b>媒体库</b><input placeholder="筛选" data-pick-filter><button class="mini" data-pick-close>关闭</button></header>
      <div class="picker-body"><p class="empty">载入中…</p></div></div>`;
    document.body.append(pickerEl);
    const body = pickerEl.querySelector(".picker-body");
    const close = () => {
      pickerEl.remove();
      pickerEl = null;
    };
    pickerEl.querySelector("[data-pick-close]").addEventListener("click", close);
    pickerEl.querySelector(".picker-mask").addEventListener("click", close);
    try {
      const res = await fetch(`${CFG.base}/api/media`).then((r) => r.json());
      let items = res.items || [];
      const draw = (list) => {
        body.innerHTML = list.length
          ? `<div class="media-grid">${list
              .map((m) => `<figure data-url="${m.public_url}">${String(m.mime || "").startsWith("image/") ? `<img src="${m.public_url}" loading="lazy">` : '<div class="doc">${nkIcon("description")}</div>'}<figcaption><code>${(m.name || "").slice(0, 26)}</code></figcaption></figure>`)
              .join("")}</div>`
          : '<p class="empty">媒体库为空，先去「媒体库」上传</p>';
        $$("figure", body).forEach((f) => f.addEventListener("click", () => {
          onPick(f.dataset.url);
          close();
        }));
      };
      draw(items);
      pickerEl.querySelector("[data-pick-filter]").addEventListener("input", (e) => {
        const q = e.target.value.toLowerCase();
        draw(items.filter((x) => !q || String(x.name).toLowerCase().includes(q)));
      });
    } catch (err) {
      body.innerHTML = `<p class="empty">${err.message}</p>`;
    }
  }
  document.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-pick]");
    if (pick) {
      e.preventDefault();
      const target = ed?.querySelector(`[name="${pick.dataset.pick}"]`) || document.querySelector(`[name="${pick.dataset.pick}"]`);
      openPicker((url) => {
        if (target) {
          target.value = url;
          const prev = target.closest(".imgpick")?.querySelector(".prev");
          if (prev) {
            prev.src = url;
            prev.hidden = false;
          }
        }
      });
    }
    if (e.target.closest('[data-act="pick-image"]') || e.target.closest('[data-act="pick-cover"]')) {
      e.preventDefault();
      openPicker((url) => {
        if (ta && document.activeElement !== ta) ta.focus();
        if (ta) ta.setRangeText(`![描述](${url})`, ta.selectionStart, ta.selectionEnd, "end");
        if (e.target.closest('[data-act="pick-cover"]') && ed) {
          const c = ed.querySelector('[name="cover"]');
          if (c) c.value = url;
        }
      });
    }
  });

  /* ---------- 设置页 ---------- */
  $$("[data-slider]").forEach((inp) => {
    const out = document.createElement("output");
    out.textContent = `${inp.value}${inp.max <= 100 ? "%" : ""}`;
    out.style.cssText = "font-size:12px;color:var(--muted);min-width:46px;text-align:right";
    inp.type = "range";
    inp.insertAdjacentElement("afterend", out);
    inp.addEventListener("input", () => (out.textContent = `${inp.value}${inp.max <= 100 ? "%" : ""}`));
  });
  $$("input[type=color]").forEach((c) => {
    const txt = document.createElement("input");
    txt.type = "text";
    txt.value = c.value;
    txt.style.cssText = "width:110px;padding:6px 9px;font-size:12.5px;border-radius:8px;border:1px solid var(--line)";
    txt.addEventListener("input", () => {
      if (/^#[0-9a-f]{6}$/i.test(txt.value)) c.value = txt.value;
    });
    c.addEventListener("input", () => (txt.value = c.value));
    c.insertAdjacentElement("afterend", txt);
  });
  $$("[data-seed]").forEach((b) =>
    b.addEventListener("click", async () => {
      try {
        await post(`${CFG.base}/appearance/save`, { "theme.seed": b.dataset.seed });
        flash(`主题色已设为 ${b.dataset.seed}，刷新前台即可看到效果`);
      } catch (err) {
        flash(err.message, true);
      }
    })
  );
  $$("input[type=color][data-color]").forEach((inp) =>
    inp.addEventListener("change", () => post(`${CFG.base}/links/color`, { id: inp.dataset.color, color: inp.value }).then(() => flash("已更新")))
  );
  $$("input[data-sort]").forEach((inp) => {
    inp.style.width = "70px";
    inp.addEventListener("change", () => post(`${CFG.base}/links/sort`, { id: inp.dataset.sort, sort: inp.value }).then(() => flash("排序已更新")));
  });

  /* ---------- 上传 ---------- */
  const drop = $("[data-drop]");
  if (drop) {
    const input = drop.querySelector('input[type=file]');
    drop.addEventListener("click", () => input.click());
    drop.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("over");
    });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("change", () => input.files.length && upload(input.files));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      upload(e.dataTransfer.files);
    });
  }
  async function upload(files) {
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("file", f));
    fd.append("_csrf", CFG.csrf);
    flash(`上传中 ${files.length} 个文件…`);
    const res = await fetch(`${CFG.base}/media/upload`, { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) flash(data.message || "上传失败", true);
    else {
      flash(`上传成功 ${data.files.length} 个文件`);
      setTimeout(() => location.reload(), 700);
    }
  }

  /* ---------- 友链行内编辑 ---------- */
  $$("[data-edit]").forEach((b) =>
    b.addEventListener("click", () => {
      const id = b.dataset.edit;
      fetch(`${CFG.base}/api/links/${id}`)
        .then((r) => r.json())
        .then((d) => {
          const f = $("[data-edit-form]");
          if (!f) return;
          f.hidden = false;
          Object.entries(d).forEach(([k, v]) => {
            const i = f.querySelector(`[name="${k}"]`);
            if (i) i.value = v ?? "";
          });
          f.querySelector('[name="id"]').value = d.id;
          f.scrollIntoView({ behavior: "smooth", block: "center" });
        });
    })
  );

  /* ---------- JSON 字段校验 ---------- */
  $$("[data-json]").forEach((ta) =>
    ta.addEventListener("blur", () => {
      try {
        if (ta.value.trim()) JSON.parse(ta.value);
        ta.style.outline = "";
      } catch {
        ta.style.outline = "2px solid var(--err)";
      }
    })
  );
})();
