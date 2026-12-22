// NekoLog / routes / admin-next.js
// 实验页 /admin/next：用 MUI（React + Emotion）渲染评论审核队列，
// 与前台的 mdui（Lit 自定义元素）共存 —— 也就是「混合式 UI」。
//
// 为什么可以混：
//  · 前台是被爬虫与 Lighthouse 考核的公开页，服务端渲染 + 极轻交互，适合
//    自定义元素（无需框架运行时）；
//  · 后台是重交互的表格/筛选/批量操作，MUI 的组件成熟度明显更高；
//  · 两者共用同一套取色（src/ui/theme.js 与 mduiBridgeVars 都从 theme.seed 推导），
//    不会出现「换个库就换个颜色」。
//
// 硬性约束：
//  · MUI 必须 SSR + 关键样式内联，否则后台会先闪一帧无样式表格；
//  · hydration 与服务端必须使用同一份主题选项（否则 Emotion 哈希类名不一致）；
//  · 每个操作都是真实 form POST，禁用 JS 也能审核；
//  · 依赖缺失（平台没装 react/@mui）时整页退回原后台，不能报 500。

const PAGE_LIMIT = 300;

export function registerAdminNext(app) {
  const base = () => app.settings.get("security.admin_path") || "/admin";

  app.router.get(`${base()}/next`, { auth: true, session: true }, async (c) => {
    const status = ["pending", "approved", "spam", "junk", "any"].includes(c.query.status) ? c.query.status : "pending";

    // 数据准备与原页面一致，先取数再尝试渲染，保证降级路径也能用同一份数据
    const where = status === "any" ? "" : "WHERE `status` = ?";
    const params = status === "any" ? [] : [status];
    const rows = await app.store.db.all(`SELECT * FROM \`nk_comments\` ${where} ORDER BY \`created_at\` DESC LIMIT ${PAGE_LIMIT}`, params);
    const counts = {};
    for (const st of ["pending", "approved", "spam", "junk"]) {
      counts[st] = Number((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_comments` WHERE `status` = ?", [st]))?.n || 0);
    }
    counts.any = Number((await app.store.db.get("SELECT COUNT(*) AS n FROM `nk_comments`"))?.n || 0);

    // 目标标题/链接：沿用批量查询避免 N+1
    const ids = [...new Set(rows.map((r) => r.target_id).filter(Boolean))];
    const titles = new Map();
    const links = new Map();
    if (ids.length) {
      const ph = ids.map(() => "?").join(",");
      const posts = await app.store.db.all(`SELECT \`id\`,\`title\`,\`slug\`,\`kind\` FROM \`nk_posts\` WHERE \`id\` IN (${ph})`, ids);
      for (const p of posts) {
        titles.set(p.id, p.title || p.slug);
        links.set(p.id, p.kind === "page" ? app.pagePath?.(p) || `/page/${p.slug}/` : app.postPath?.(p) || `/post/${p.slug}/`);
      }
      const notes = await app.store.db.all(`SELECT \`id\`,\`content\` FROM \`nk_notes\` WHERE \`id\` IN (${ph})`, ids).catch(() => []);
      for (const n of notes) {
        if (!titles.has(n.id)) {
          titles.set(n.id, String(n.content || "").slice(0, 24));
          links.set(n.id, `${app.settings.get("page.notes_path") || "/notes/"}${n.id}`);
        }
      }
    }
    for (const r of rows.filter((x) => !titles.has(x.target_id))) titles.set(r.target_id, r.target_id);

    const items = rows.map((r) => ({
      id: r.id,
      author: r.author || "",
      email: r.email || "",
      content: r.content || "",
      status: r.status,
      created_at: r.created_at,
      target_title: titles.get(r.target_id) || r.target_id,
      target_link: links.get(r.target_id) || "#",
    }));

    // ?fallback=1 强制走原后台（也用于验证依赖缺失时的降级路径）
    if (String(c.query.fallback || "") === "1") {
      c.redirect(`${base()}/comments?status=${encodeURIComponent(status)}`, 302);
      return;
    }

    let island = null;
    try {
      const [{ renderIsland }, { CommentBoard }, { muiTheme, muiThemeOptions }] = await Promise.all([
        import("../ui/render-island.js"),
        import("../ui/comment-board.js"),
        import("../ui/theme.js"),
      ]);
      const mode = app.settings.get("theme.mode") === "dark" ? "dark" : "light";
      const shape = app.uiShape?.() || null;
      const radiusScale = (Number(app.settings.get("theme.radius_scale")) || 100) / 100;
      island = renderIsland(CommentBoard, {
        name: "comments",
        props: { base: base(), csrf: c.state.csrf || "", items, counts, filter: status, notice: c.query.done ? "操作已生效。" : "" },
        theme: muiTheme(app.settings, mode, shape, radiusScale),
        themeOptions: muiThemeOptions(app.settings, mode, shape, radiusScale),
      });
    } catch (err) {
      // 依赖不可用（例如平台未安装 react/@mui）：退回原后台，而不是把后台弄挂
      app.uiFallback = (app.uiFallback || 0) + 1;
      c.redirect(`${base()}/comments?status=${encodeURIComponent(status)}`, 302);
      return;
    }

    const bundle = app.assets?.has?.("admin-islands.js") ? app.assets.syncUrl("admin-islands.js") : "";
    const boot = bundle ? `<script type="module" src="${bundle.split("?")[0]}?v=${encodeURIComponent(app.assets.stamp("admin-islands.js"))}"></script>` : "";

    c.html(
      (await import("../views/admin.js")).adminShell({
        c,
        app,
        title: "评论（MUI 实验）",
        section: "comment",
        wide: true,
        extraHead: `${island.css}\n<style>#nk-island-comments .MuiTable-root{min-width:760px}</style>`,
        body: `
<div class="panel">
  <h2>实验：MUI 组件后端</h2>
  <p class="sub">本页用 MUI（React + Emotion）渲染，服务端出 HTML 并内联关键样式，客户端只做 hydration；
  每行操作仍是真实表单提交，禁用 JS 也能用。前台如需叠加 mdui（Lit 自定义元素）互不影响，共用同一份 <code>theme.seed</code> 取色。</p>
</div>
${island.html}
${island.propsTag}
${boot}`,
      })
    );
  });
}
