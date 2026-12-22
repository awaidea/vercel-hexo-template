// NekoLog / views / oobe.js
// 首次运行的开箱引导（OOBE）：取代原来的多步安装向导。
//
// 与旧向导的关键区别：
//   · 数据库不再由表单填写 —— 一律来自环境变量（NEKOLOG_DB_URL / POSTGRES_URL / TIDB_URL …），
//     自检面板会把「读到了哪个变量、什么方言、是否可写盘」直接摊开给用户看；
//   · 站点信息与管理员账号合并成一次提交，减少来回跳转与草稿状态；
//   · 支持纯环境变量完成（NEKOLOG_BOOTSTRAP=1），用于 CI / 无人值守部署；
//   · 页面完全内联样式、零外部资源，只读文件系统与离线环境都能打开。

import { esc, escAttr } from "../core/util.js";

const STEPS = [
  { id: 1, label: "环境自检", icon: "dns" },
  { id: 2, label: "站点与管理员", icon: "person_add" },
  { id: 3, label: "完成", icon: "celebration" },
];

const ENV_ORDER = ["NEKOLOG_DB_URL", "DATABASE_URL", "POSTGRES_URL", "PRISMA_DATABASE_URL", "SUPABASE_DB_URL", "TIDB_URL", "MYSQL_URL", "TURSO_DATABASE_URL"];

const maskDb = (url) =>
  String(url || "")
    .replace(/^([a-z+]+):\/\/[^@/]*@/i, "$1://***:***@")
    .replace(/([?&](?:password|token|sslmode)=)[^&]*/gi, "$1***")
    .slice(0, 96);

const row = (name, value, ok, hint) => `<tr class="${ok === false ? "bad" : ok ? "good" : ""}"><td><code>${esc(name)}</code></td><td>${esc(value)}</td><td class="hint">${esc(hint || "")}</td></tr>`;

/** §1 自检面板：把「为什么不能继续」讲清楚，而不是丢个报错 */
function panel(env) {
  const db = env.db || {};
  const badge = db.source ? `<span class="pill ok">已识别</span>` : `<span class="pill no">未设置</span>`;
  const items = [
    row("Node.js", env.node || process.version, Number(String(env.node || process.version).slice(1)) >= 22, "内置 node:sqlite 需要 ≥ 22"),
    row(
      "数据库连接",
      db.source ? `${db.dialect || "?"} · ${maskDb(db.url) || db.path || "（本地文件）"}` : "未检测到",
      !!db.source,
      db.source ? `来自环境变量 ${db.source}` : "请在平台设置 NEKOLOG_DB_URL 等变量后重新自检"
    ),
    row("配置写盘", env.writable ? "可写" : "只读", env.writable, env.serverless ? "Serverless 环境，配置落数据库" : "只读时请全部用环境变量"),
    row("驱动模块", (env.drivers || []).filter((d) => d.ok).map((d) => d.name).join(" / ") || "无", true, "按需安装，缺失不影响其它方言"),
  ];
  return `<section class="card">
  <h2>${badge} 运行环境</h2>
  <p class="lead">${db.source ? `已读取 ${esc(db.source)}，可直接继续。` : "NekoLog 的数据库配置只在 OOBE 之外提供：请把连接串写到平台的环境变量里，然后点「重新自检」。"}</p>
  <table class="kv"><thead><tr><th>检查项</th><th>结果</th><th>说明</th></tr></thead><tbody>${items.join("")}</tbody></table>
  <div class="envbox">
    <p class="cap">识别顺序（取第一个非空）</p>
    <code>${ENV_ORDER.join(" · ")}</code>
    <p class="cap">可选</p>
    <code>NEKOLOG_DB_DIALECT · NEKOLOG_DB_TOKEN · NEKOLOG_DB_SSL · NEKOLOG_SECRET · NEKOLOG_S3_* · NEKOLOG_DATA · NEKOLOG_CONFIG</code>
    <p class="cap">无人值守（全部预填并跳过表单）</p>
    <code>NEKOLOG_BOOTSTRAP=1 · NEKOLOG_SITE_TITLE · NEKOLOG_ADMIN_USERNAME · NEKOLOG_ADMIN_EMAIL · NEKOLOG_ADMIN_PASSWORD · NEKOLOG_SEED_DEMO=0</code>
  </div>
  ${db.source ? "" : `<form method="post" action="/setup/recheck" class="row"><input type="hidden" name="token" value="${escAttr(env.token || "")}"><button class="btn solid" type="submit">$重新自检</button></form>`}
</section>`;
}

/** §2 一次性收集站点信息与管理员账号 */
function form(m, env) {
  const v = (k, d = "") => escAttr(m[k] ?? d);
  return `<form method="post" action="/setup/complete" class="card" autocomplete="on">
  <input type="hidden" name="token" value="${escAttr(env.token || "")}">
  <input type="hidden" name="seed_form" value="1">
  <h2>站点与管理员</h2>
  <p class="lead">以下字段已按环境变量预填，可直接修改。数据库配置不在这里填 —— 它来自环境变量。</p>
  <fieldset>
    <legend>站点</legend>
    <label><span>站点名称 *</span><input name="site.title" value="${v("site.title")}" maxlength="60" required></label>
    <label><span>副标题</span><input name="site.subtitle" value="${v("site.subtitle")}" maxlength="120"></label>
    <label><span>站点地址</span><input name="site.url" type="url" value="${v("site.url")}" placeholder="https://example.com（留空则用当前域名）"></label>
    <label><span>语言</span><select name="site.language"><option value="zh-CN"${m["site.language"] === "en" ? "" : " selected"}>简体中文</option><option value="en"${m["site.language"] === "en" ? " selected" : ""}>English</option></select></label>
  </fieldset>
  <fieldset>
    <legend>管理员（Owner）</legend>
    <label><span>登录名 *</span><input name="username" value="${v("username")}" maxlength="32" pattern="[a-z0-9_.-]{3,32}" required></label>
    <label><span>昵称</span><input name="display_name" value="${v("display_name")}" maxlength="32"></label>
    <label><span>邮箱 *</span><input name="email" type="email" value="${v("email")}" required></label>
    <label><span>密码 *</span><input name="password" type="password" minlength="10" required autocomplete="new-password"><em>至少 10 位，不要用与其它站点相同的密码</em></label>
    <label><span>重复密码 *</span><input name="password2" type="password" minlength="10" required autocomplete="new-password"></label>
  </fieldset>
  ${m.localOnly ? `<label class="chk"><input type="checkbox" name="use_local" value="1" checked>使用本地 SQLite（${esc(m.dbPath || "data/nekolog.db")}）—— 仅在未检测到数据库环境变量且文件系统可写时提供</label>` : ""}
  <label class="chk"><input type="checkbox" name="seed_demo" value="1" ${m.seed_demo === "0" ? "" : "checked"}>写入示例内容（示例文章、分类与说说）；空白站点请取消勾选</label>
  <div class="row"><button class="btn solid" type="submit">完成安装</button><a class="btn" href="/setup">返回自检</a></div>
</form>`;
}

/** §3 完成 */
function done(env) {
  return `<section class="card done">
  <h2>安装完成 🎉</h2>
  <p class="lead">站点已就绪，数据库方言 <code>${esc(env.db?.dialect || "-")}</code>（来源 <code>${esc(env.db?.source || "config")}</code>）。后续换库只需改环境变量。</p>
  <ul class="next">
    <li><b>迁移文章</b><span>后台 → 工具 → Hexo / Qexo 导入，支持 frontmatter 与图片链接改写。</span></li>
    <li><b>品牌资源</b><span>站点图标、Logo、头像、打赏二维码需自行上传，系统不会生成占位图。</span></li>
    <li><b>换库与迁移</b><span>改 <code>NEKOLOG_DB_URL</code> 后执行 <code>npm run db:migrate</code>，或后台「工具 → 重建索引」。</span></li>
  </ul>
  <div class="row"><a class="btn solid" href="/${escAttr(String(env.adminPath || "admin").replace(/^[\/]+|[\/]+$/g, ""))}">进入后台</a><a class="btn" href="/">查看站点</a></div>
</section>`;
}

export function oobePage({ step = 1, model = {}, env = {}, error = "", ok = "" } = {}) {
  const bar = STEPS.map((x) => `<li class="${x.id === step ? "on" : x.id < step ? "done" : ""}"><i>${x.id < step ? "✓" : x.id}</i>${esc(x.label)}</li>`).join("");
  const main = step === 3 ? done(env) : step === 2 ? form(model, env) : panel(env);
  const blocked = step === 1 && !env.db?.source;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>初始化 NekoLog</title>
<style>${CSS}</style></head>
<body>
<main class="wrap">
  <header class="head"><div class="mark">NekoLog</div><p class="sub">开箱设置 · Material You / M3 Expressive</p></header>
  <ol class="steps">${bar}</ol>
  ${error ? `<div class="alert bad"><b>无法继续</b><span>${esc(error)}</span></div>` : ""}
  ${ok ? `<div class="alert ok"><span>${esc(ok)}</span></div>` : ""}
  ${main}
  ${step === 1 && !blocked ? `<form method="post" action="/setup/step2" class="row cont"><input type="hidden" name="token" value="${escAttr(env.token || "")}"><button class="btn solid" type="submit">继续 →</button></form>` : ""}
  <footer class="foot">OOBE 只收集必须由你决定的信息；连接串、密钥、对象存储等运行配置一律来自环境变量，便于在 Vercel / EdgeOne Makers / Docker 之间平移。</footer>
</main>
</body></html>`;
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:radial-gradient(1200px 600px at 20% -10%,#3b2f63 0%,transparent 60%),#0f0f16;color:#e7e7f0;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:860px;margin:0 auto;padding:44px 20px 72px}
.head{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap;margin-bottom:20px}
.mark{font-size:32px;font-weight:800;letter-spacing:-.5px;background:linear-gradient(90deg,#c8b6ff,#8ce0c0);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin:0;color:#9a9aae;font-size:14px}
.steps{display:flex;gap:8px;list-style:none;padding:0;margin:0 0 20px;flex-wrap:wrap}
.steps li{display:flex;align-items:center;gap:7px;padding:8px 14px;border-radius:999px;background:#1a1a24;border:1px solid #262631;color:#9a9aae;font-size:13px}
.steps li.on{background:#4b3a7a;color:#fff;border-color:#7a63b8}
.steps li.done{background:#173325;color:#8ce0c0;border-color:#22503a}
.card{background:#15151d;border:1px solid #262631;border-radius:24px;padding:24px 24px 26px;margin-bottom:16px}
h2{font-size:19px;margin:0 0 8px;display:flex;align-items:center;gap:10px}
.lead{color:#a6a6ba;margin:0 0 18px;font-size:14px}
code{background:#22222c;padding:2px 6px;border-radius:6px;font-size:12.5px;font-family:ui-monospace,Menlo,Consolas,monospace;word-break:break-all}
.pill{font-size:12px;padding:3px 10px;border-radius:999px;border:1px solid}
.pill.ok{background:#173325;color:#8ce0c0;border-color:#22503a}
.pill.no{background:#3a1d24;color:#ff9db0;border-color:#5a2a35}
table.kv{width:100%;border-collapse:collapse;margin:0 0 16px;font-size:13.5px}
table.kv th{text-align:left;color:#8b8b9e;font-weight:600;padding:8px 10px;border-bottom:1px solid #262631}
table.kv td{padding:9px 10px;border-bottom:1px solid #1e1e28;vertical-align:top}
table.kv td.hint{color:#8b8b9e;font-size:12.5px}
table.kv tr.good td:first-child{color:#8ce0c0}
table.kv tr.bad td:first-child{color:#ff9db0}
.envbox{background:#101018;border:1px dashed #2c2c3a;border-radius:16px;padding:14px 16px;margin-bottom:16px}
.envbox .cap{margin:10px 0 4px;font-size:12px;color:#8b8b9e;text-transform:uppercase;letter-spacing:.06em}
.envbox .cap:first-child{margin-top:0}
fieldset{border:1px solid #262631;border-radius:16px;padding:14px 16px 18px;margin:0 0 16px}
legend{padding:0 8px;font-size:13px;color:#9a9aae}
label{display:block;margin:10px 0;font-size:13px;color:#9a9aae}
label>span{display:block;margin-bottom:5px}
label>em{display:block;margin-top:5px;font-style:normal;font-size:12px;color:#8b8b9e}
input,select{width:100%;padding:11px 13px;border-radius:12px;background:#101018;border:1px solid #2c2c3a;color:#e7e7f0;font:inherit}
input:focus,select:focus{outline:none;border-color:#9a82d6}
label.chk{display:flex;align-items:center;gap:9px;font-size:13.5px;color:#c2c2d4}
label.chk input{width:auto}
.row{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:11px 20px;border-radius:999px;border:1px solid #333345;background:#1b1b26;color:#dcdcec;font-size:14px;text-decoration:none;cursor:pointer}
.btn.solid{background:#6750a4;border-color:#9a82d6;color:#fff}
.btn:hover{border-color:#9a82d6}
.alert{border-radius:16px;padding:13px 16px;margin-bottom:16px;font-size:14px;display:flex;gap:10px;align-items:flex-start;border:1px solid}
.alert.bad{background:#33161d;color:#ff9db0;border-color:#5a2a35}
.alert.ok{background:#173325;color:#8ce0c0;border-color:#22503a}
ul.next{list-style:none;padding:0;margin:0 0 6px;display:grid;gap:10px}
ul.next li{background:#101018;border:1px solid #262631;border-radius:14px;padding:12px 14px;font-size:13.5px;color:#a6a6ba}
ul.next li b{display:block;color:#e7e7f0;margin-bottom:3px}
.foot{margin-top:22px;color:#7e7e92;font-size:12.5px;line-height:1.7}
@media (max-width:620px){.wrap{padding:28px 14px 48px}.card{padding:18px}}
`;
