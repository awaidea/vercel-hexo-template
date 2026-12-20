// NekoLog / views / installer.js
// 独立于前台主题的安装向导页：无外部依赖，内联 M3 风格样式，可离线打开。

import { esc, escAttr } from "../core/util.js";

const STEPS = [
  { id: 1, label: "环境检查", icon: "verified" },
  { id: 2, label: "数据库", icon: "storage" },
  { id: 3, label: "站点信息", icon: "dns" },
  { id: 4, label: "管理员", icon: "person_add" },
  { id: 5, label: "完成", icon: "celebration" },
];

export function installPage({ step, app, data = {}, error = "", ok = "", env = {}, token = "", ro = false }) {
  const bar = STEPS.map(
    (x) => `<li class="${x.id === step ? "on" : x.id < step ? "done" : ""}"><i>${x.id < step ? "check" : x.icon}</i><span>${esc(x.label)}</span></li>`
  ).join("");

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>安装 NekoLog · 第 ${step} 步</title>
<style>${CSS}</style></head>
<body>
<main class="wrap">
  <header class="head">
    <div class="mark">NekoLog</div>
    <p class="sub">Material You / M3 Expressive · 前后端一体化 Blog 框架</p>
  </header>
  <ol class="steps">${bar}</ol>
  ${ro ? `<div class="alert warn"><i>lock</i><span>当前文件系统只读（Vercel / EdgeOne Makers 的函数环境）：配置无法写盘。请把连接串与密钥配置到平台环境变量 —— <code>NEKOLOG_DB_URL</code>（Neon 集成注入的 <code>POSTGRES_URL</code> 会被自动识别）、<code>NEKOLOG_SECRET</code>；安装标记仍然写入数据库，所以刷新后不会要求重装。</span></div>` : ""}
  ${error ? `<div class="alert err"><i>error</i><span>${esc(error)}</span></div>` : ""}
  ${ok ? `<div class="alert ok"><i>task_alt</i><span>${esc(ok)}</span></div>` : ""}
  <section class="card">${panel({ step, app, data, env, token })}</section>
  <footer class="foot">NekoLog ${esc(app?.product?.version || "0.1.0")} · 安装完成后本页将自动关闭访问</footer>
</main>
</body></html>`;
}

function panel({ step, app, data, env, token }) {
  if (step === 1) {
    const rows = env.items
      .map(
        (x) => `<tr><td>${esc(x.name)}</td><td class="mono">${esc(x.value)}</td><td class="${x.ok ? "pass" : "fail"}">${x.ok ? "✓ 可用" : "✕ " + esc(x.hint || "")}</td></tr>`
      )
      .join("");
    return `<h1>环境检查</h1><p class="lead">NekoLog 需要 Node.js 22+。SQLite 走内置 <code>node:sqlite</code>，其它数据库需要在安装后安装对应驱动。</p>
      <table class="tbl"><tbody>${rows}</tbody></table>
      <form method="post" class="row"><input type="hidden" name="token" value="${escAttr(token)}"><input type="hidden" name="action" value="next"><button class="btn">下一步 · 选择数据库</button></form>`;
  }
  if (step === 2) {
    return `<h1>数据库</h1><p class="lead">支持 <b>libsql / Turso</b>、<b>PostgreSQL</b>（含 Supabase、Neon）、<b>MySQL</b>（含 TiDB、MariaDB）与本地 <b>SQLite</b>。连接串也可用环境变量 <code>NEKOLOG_DB_URL</code> 提供，环境变量优先级更高。</p>
      <form method="post" class="form">
        <input type="hidden" name="token" value="${escAttr(token)}">
        <label><span>方言</span>
          <select name="dialect">
            ${["sqlite", "libsql", "pg", "mysql"]
              .map((d) => `<option value="${d}" ${data.dialect === d ? "selected" : ""}>${labelOf(d)}</option>`)
              .join("")}
          </select>
        </label>
        <label><span>连接串 / 文件路径</span><input name="url" placeholder="libsql://your-db.turso.io 或 postgres://user:pass@host/db 或 ./data/nekolog.db" value="${escAttr(data.url || "")}"></label>
        <label><span>Auth Token（可选，Turso 用）</span><input name="token_db" placeholder="留空表示不需要"></label>
        <p class="hint">SQLite 无需连接串，直接写入实例磁盘；在 Vercel / EdgeOne 等无状态运行时请选用服务端数据库。</p>
        <div class="row"><button class="btn" name="action" value="test">先测试连接</button><button class="btn solid" name="action" value="save">保存并继续</button></div>
      </form>`;
  }
  if (step === 3) {
    return `<h1>站点信息</h1>
      <form method="post" class="form" action="/setup/site">
        <input type="hidden" name="token" value="${escAttr(token)}">
        <label><span>站点名称 *</span><input name="site.title" value="${escAttr(data["site.title"] || "NekoLog")}" required></label>
        <label><span>副标题</span><input name="site.subtitle" value="${escAttr(data["site.subtitle"] || "")}" placeholder="一句喜欢很久以内的话"></label>
        <label><span>站点地址</span><input name="site.url" value="${escAttr(data["site.url"] || "")}" placeholder="https://blog.example.com"></label>
        <label><span>语言</span><select name="site.language">${["zh-CN", "zh-TW", "en", "ja", "ko"].map((x) => `<option ${data["site.language"] === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label><span>时区偏移（小时）</span><input name="site.timezone" type="number" min="-12" max="14" value="${escAttr(data["site.timezone"] || 8)}"></label>
        <input type="hidden" name="action" value="site"><div class="row"><button class="btn solid">下一步 · 创建管理员</button></div>
      </form>`;
  }
  if (step === 4) {
    return `<h1>管理员账号</h1><p class="lead">评论走独立体系，此账号仅用于登录后台。口令至少 10 位。</p>
      <form method="post" class="form" action="/setup/admin">
        <input type="hidden" name="token" value="${escAttr(token)}">
        <label><span>登录名 *</span><input name="username" value="${escAttr(data.username || "")}" autocomplete="username" required></label>
        <label><span>昵称</span><input name="display_name" value="${escAttr(data.display_name || "")}"></label>
        <label><span>邮箱 *</span><input name="email" type="email" value="${escAttr(data.email || "")}" required></label>
        <label><span>密码 *</span><input name="password" type="password" minlength="10" required autocomplete="new-password"></label>
        <label><span>重复密码 *</span><input name="password2" type="password" minlength="10" required autocomplete="new-password"></label>
        <input type="hidden" name="seed_form" value="1">
        <label class="chk"><input type="checkbox" name="seed_demo" value="1" checked>写入示例内容（示例文章、分类与说说）；空白站点请取消勾选</label>
        <input type="hidden" name="seed_absent" value="0">        <input type="hidden" name="action" value="admin"><div class="row"><button class="btn solid">安装 NekoLog</button></div>
      </form>`;
  }
  return `<h1>安装完成 🎉</h1>
    <p class="lead">站点 <b>${esc(data.title || "NekoLog")}</b> 已就绪，数据库方言 <code>${esc(data.dialect || "sqlite")}</code>。默认主题色、背景图与玻璃质感已启用，进后台「外观」可即时调整。</p>
    <ul class="next">
      <li><i>edit_note</i><span><b>迁移文章</b>：后台 → 工具 →  Hexo 导入，支持上传 <code>_posts</code> 目录或粘贴绝对路径。</span></li>
      <li><i>image</i><span><b>上传图标</b>：站点图标 / Logo / 头像必须由你提供，系统不会自动生成。</span></li>
      <li><i>menu_book</i><span><b>查阅说明</b>：后台 → 文档，含全部设置项与功能解释（前台不会出现这些内容）。</span></li>
    </ul>
    <div class="row"><a class="btn solid" href="/${esc((data.admin_path || "admin").replace(/^[\\/]+|[\\/]+$/g, ""))}">进入管理后台</a><a class="btn" href="/">查看站点</a></div>`;
}

const labelOf = (d) => ({ sqlite: "SQLite（本地文件，内置驱动）", libsql: "libSQL / Turso", pg: "PostgreSQL / Supabase / Neon", mysql: "MySQL / MariaDB / TiDB" })[d] || d;

const CSS = `
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:radial-gradient(1200px 600px at 20% -10%,#3b2f63 0%,transparent 60%),radial-gradient(900px 500px at 90% 10%,#1c3f52 0%,transparent 55%),#0e0e13;color:#e9e9f1;font:16px/1.65 "Roboto Flex",system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:820px;margin:0 auto;padding:48px 20px 80px}
.head{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap;margin-bottom:22px}
.mark{font-size:34px;font-weight:800;letter-spacing:-.5px;background:linear-gradient(90deg,#c8b6ff,#8ce0c0);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin:0;color:#9a9aae;font-size:14px}
.steps{display:flex;gap:8px;list-style:none;padding:0;margin:0 0 22px;flex-wrap:wrap}
.steps li{display:flex;align-items:center;gap:7px;padding:8px 14px;border-radius:999px;background:#1a1a23;color:#8b8b9e;font-size:13px;border:1px solid #26262f}
.steps li.on{background:#4b3a7a;color:#fff;border-color:#7a63b8}
.steps li.done{background:#173325;color:#8ce0c0;border-color:#22503a}
.steps i{font-style:normal;font-weight:700}
.card{background:#15151d;border:1px solid #262631;border-radius:26px;padding:26px 26px 30px}
h1{font-size:22px;margin:0 0 10px}
.lead{color:#a6a6ba;margin:0 0 20px;font-size:14.5px}
code{background:#22222c;padding:2px 6px;border-radius:6px;font-size:12.5px;font-family:ui-monospace,Menlo,monospace}
.form{display:grid;gap:14px}
label{display:grid;gap:6px;font-size:13px;color:#a6a6ba}
input,select,textarea{width:100%;padding:12px 14px;border-radius:14px;border:1px solid #33333f;background:#101017;color:#efefF5;font:inherit}
input:focus,select:focus{outline:2px solid #7a63b8;border-color:transparent}
.hint{font-size:12.5px;color:#8b8b9e;margin:2px 0 0}
.row{display:flex;gap:10px;margin-top:18px;flex-wrap:wrap}
.btn{padding:11px 22px;border-radius:999px;border:1px solid #4a4a5c;background:transparent;color:#e9e9f1;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}
.btn.solid{background:#6750a4;border-color:transparent;color:#fff}
.btn:hover{filter:brightness(1.12)}
.tbl{width:100%;border-collapse:collapse;font-size:14px}
.tbl td{padding:10px 8px;border-bottom:1px solid #23232d}
.mono{font-family:ui-monospace,monospace;font-size:12.5px;color:#bcbcd0}
.pass{color:#8ce0c0}.fail{color:#ff9a9a}
.alert{display:flex;gap:10px;align-items:center;padding:12px 16px;border-radius:16px;margin-bottom:16px;font-size:14px}
.alert i{font-style:normal}
.alert.err{background:#3a1d24;border:1px solid #6d2f3c;color:#ffc9d2}
.alert.ok{background:#183427;border:1px solid #2d6147;color:#9fe8c3}
.alert.warn{background:#2f2716;border:1px solid #6b5626;color:#f0d9a8}
.alert.warn code{background:#22201a;color:#e9d9b0}
.next{list-style:none;padding:0;margin:18px 0;display:grid;gap:12px}
.next li{display:flex;gap:12px;align-items:flex-start;background:#101017;border:1px solid #23232d;border-radius:18px;padding:14px 16px;font-size:14px}
.next i{font-style:normal}
.next b{color:#c8b6ff}
.foot{margin-top:26px;color:#6e6e80;font-size:12.5px;text-align:center}
`;
