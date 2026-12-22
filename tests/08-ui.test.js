// MUI 岛（/admin/next）的契约测试：
//  · SSR 必须产出可用 HTML（含真实 form，禁 JS 也能审核）
//  · 关键样式必须内联，且两次渲染的哈希类名一致（否则客户端 hydration 会整树重渲染）
//  · 权限：匿名不得进入
//  · 原后台评论页不受影响
import { test, suite, ok, eq, has, notHas } from "./harness.js";
import { makeApp, dispose } from "./helpers/app.js";
import { dispatch } from "../src/core/http.js";
import { Client } from "./harness.js";

suite("ui / MUI 岛", () => {
  test("SSR 产出 MUI 结构、内联关键样式与无 JS 可用的表单", async () => {
    const app = await makeApp("mui-ssr");
    const cli = new Client((req, res) => dispatch(app, req, res));
    let skip = "";
    try {
      const { renderIsland } = await import("../src/ui/render-island.js");
      const { CommentBoard } = await import("../src/ui/comment-board.js");
      const { muiTheme, muiThemeOptions } = await import("../src/ui/theme.js");
      const props = {
        base: "/admin",
        csrf: "tok-1",
        filter: "pending",
        counts: { pending: 2, approved: 1, spam: 0, junk: 0, any: 3 },
        items: [
          { id: "c1", author: "猫", email: "n@e.co", content: "混合式测试", status: "pending", created_at: "2026-12-22T00:00:00Z", target_title: "欢迎", target_link: "/post/nekolog-hello/" },
        ],
      };
      const themeOptions = muiThemeOptions(app.settings, "light", app.uiShape(), 0.25);
      const a = renderIsland(CommentBoard, { name: "comments", props, theme: muiTheme(app.settings, "light", app.uiShape(), 0.25), themeOptions });
      const b = renderIsland(CommentBoard, { name: "comments", props, theme: muiTheme(app.settings, "light", app.uiShape(), 0.25), themeOptions });

      has(a.html, "MuiTable-root", "应渲染 MUI 表格");
      has(a.html, 'action="/admin/comments/status"', "每行操作应为真实 form POST");
      has(a.html, 'name="_csrf"', "表单必须带 CSRF 隐藏域");
      has(a.html, "混合式测试", "内容应在服务端 HTML 里");
      has(a.css, "data-emotion=", "关键样式应可内联");
      ok(a.css.length > 1500, `内联样式过少：${a.css.length}`);
      eq(a.html.replace(/nk-css-[a-z0-9]+/g, "H"), b.html.replace(/nk-css-[a-z0-9]+/g, "H"), "两次渲染的结构应一致");
      // 关键：Emotion 哈希必须稳定，否则 hydration 会重建 DOM
      const classOf = (s) => (s.match(/nk-css-[a-z0-9]+-MuiTable-root/) || [])[0];
      ok(classOf(a.html) && classOf(a.html) === classOf(b.html), `哈希类名不稳定：${classOf(a.html)} vs ${classOf(b.html)}`);
      has(a.propsTag, "nk-island-comments-props", "应输出 hydration 用的 props 脚本");
      has(a.propsTag, '"themeOptions"', "hydration 需要同一份主题选项");
    } catch (err) {
      skip = /Cannot find|ERR_MODULE|ENOENT|@mui|react/.test(String(err && err.message)) ? "未安装 react/@mui（可选 devDependency）" : "";
      if (!skip) throw err;
    }
    if (skip) console.log(`   ↷ 跳过（${skip}）`);
    await dispose(app);
  });

  test("/admin/next 需登录，匿名被拦", async () => {
    const app = await makeApp("mui-auth");
    await app.markInstalled();
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      const r = await cli.get("/admin/next");
      ok(r.status === 302 || r.status === 401, `匿名应被拦截，实际 ${r.status}`);
      if (r.location) has(r.location, "/admin/login");
    } finally {
      await dispose(app);
    }
  });

  test("已登录可访问，且主题色来自 theme.seed", async () => {
    const app = await makeApp("mui-page");
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      await app.markInstalled();
      const { hashPassword } = await import("../src/core/util.js");
      await app.store.users.insert({
        id: "u-mui", username: "owner", email: "o@b.co", password: await hashPassword("Mui-Page-2026"),
        display_name: "站长", avatar: "", bio: "", role: "owner", provider: "local", status: "active",
        pwd_version: 0, created_at: new Date().toISOString(), last_login: "",
      });
      await app.settings.set("theme.seed", "#0061A4");
      const lg = await cli.post("/admin/login", { form: { username: "owner", password: "Mui-Page-2026" } });
      eq(lg.status, 302, "登录应成功");
      const r = await cli.get("/admin/next?status=any");
      // 未安装 react/@mui 时按设计退回原评论页（302），这条断言覆盖两种路径
      if (r.status === 200) {
        has(r.text, "nk-island-comments");
        has(r.text, "theme.seed", "说明文案应点明取色同源") ;
        // 期望值独立算一遍：主色必须由 theme.seed 推导，而不是 MUI 默认紫
        const { colorRoles } = await import("../src/core/theme.js");
        const { colorHex, muiThemeOptions } = await import("../src/ui/theme.js");
        const expectMain = colorHex(colorRoles("#0061A4").light.primary);
        const theme = muiThemeOptions(app.settings, "light", app.uiShape(), 1);
        ok(/^#[0-9a-f]{6}$/.test(theme.palette.primary.main), `主色格式异常：${theme.palette.primary.main}`);
        eq(theme.palette.primary.main, expectMain, "主色应由 theme.seed 推导");
        notHas(JSON.stringify(theme.palette.primary), "6750a4", "不应是 MUI 默认紫色");
      } else {
        eq(r.status, 302);
        has(r.location, "/admin/comments");
      }
    } finally {
      await dispose(app);
    }
  });

  test("原后台评论页仍可用（实验页不改既有链路）", async () => {
    const app = await makeApp("mui-reg");
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      await app.markInstalled();
      eq((await cli.get("/admin/comments")).status, 302, "未登录仍拦截");
    } finally {
      await dispose(app);
    }
  });
});

suite("ui / MUI 岛降级与挂载", () => {
  test("依赖缺失或显式 fallback 时退回原评论页，不产生 500", async () => {
    const app = await makeApp("mui-fb");
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      await app.markInstalled();
      const { hashPassword } = await import("../src/core/util.js");
      await app.store.users.insert({
        id: "u-fb", username: "fb", email: "f@b.co", password: await hashPassword("Fallback-2026"),
        display_name: "FB", avatar: "", bio: "", role: "owner", provider: "local", status: "active",
        pwd_version: 0, created_at: new Date().toISOString(), last_login: "",
      });
      const lg = await cli.post("/admin/login", { form: { username: "fb", password: "Fallback-2026" } });
      eq(lg.status, 302);
      const r = await cli.get("/admin/next?fallback=1");
      eq(r.status, 302, "fallback 应重定向");
      has(r.location, "/admin/comments");
      eq((await cli.get(r.location.replace(/^https?:\/\/[^/]+/, ""))).status, 200, "原评论页必须仍可打开");
    } finally {
      await dispose(app);
    }
  });

  test("实验页在 HTML 里就带齐挂载点、props 与 module 脚本（不靠内联事件）", async () => {
    const app = await makeApp("mui-mount");
    const cli = new Client((req, res) => dispatch(app, req, res));
    try {
      // 用真实 OOBE 链路造数据（会播种演示文章与示例评论），避免手搓表字段
      const saved = { ...process.env };
      Object.assign(process.env, {
        NEKOLOG_BOOTSTRAP: "1",
        NEKOLOG_ADMIN_USERNAME: "mounter",
        NEKOLOG_ADMIN_EMAIL: "m@m.co",
        NEKOLOG_ADMIN_PASSWORD: "Mount-Test-2026",
        NEKOLOG_SITE_TITLE: "挂载检查",
        NEKOLOG_SEED_DEMO: "1",
      });
      globalThis.__NEKOLOG_STALE__ = true;
      try {
        const bs = await cli.get("/setup");
        eq(bs.status, 302, "OOBE 应完成安装");
      } finally {
        for (const k of ["NEKOLOG_BOOTSTRAP", "NEKOLOG_ADMIN_USERNAME", "NEKOLOG_ADMIN_EMAIL", "NEKOLOG_ADMIN_PASSWORD", "NEKOLOG_SITE_TITLE", "NEKOLOG_SEED_DEMO"]) delete process.env[k];
        Object.assign(process.env, saved);
        globalThis.__NEKOLOG_STALE__ = true;
      }
      const lg = await cli.post("/admin/login", { form: { username: "mounter", password: "Mount-Test-2026" } });
      eq(lg.status, 302);
      // 播种只造文章，这里补一条待审评论，保证岛里有数据行
      await app.store.db.query(
        "INSERT INTO `nk_comments` (`id`,`target_type`,`target_id`,`author`,`content`,`status`,`score`,`is_admin`,`top`,`likes`,`created_at`) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        ["cm-1", "post", "p-1", "猫", "挂载检查内容", "pending", 0, 0, 0, 0, new Date().toISOString()]
      );
      const r = await cli.get("/admin/next?status=any");
      if (r.status !== 200) return; // 未安装 react/@mui 时按设计退回
      has(r.text, 'id="nk-island-comments"');
      has(r.text, 'id="nk-island-comments-props"');
      has(r.text, '<script type="module" src="/_nk/admin-islands.js');
      notHas(r.text, "onclick=", "不得依赖内联事件（CSP 友好）");
      const props = JSON.parse((r.text.match(/<script type="application\/json" id="nk-island-comments-props">([\s\S]*?)<\/script>/) || [])[1] || "{}");
      eq(props.island, "comments");
      ok(Array.isArray(props.props.items) && props.props.items.length >= 1, "props 应带列表数据");
      ok(props.themeOptions && props.themeOptions.palette, "hydration 需要同一份主题选项");
    } finally {
      await dispose(app);
    }
  });
});
