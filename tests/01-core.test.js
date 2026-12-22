// NekoLog / tests / 01-core.test.js
// 核心层单元测试：转义与白名单清洗、Markdown、frontmatter、主题 token、SQL 方言、设置契约。

import { test, suite, ok, eq, ne, has, notHas, match, throws } from "./harness.js";
import {
  coerce, dumpFrontmatter, excerpt, fmtDate, hashPassword, iso, md5, parseFrontmatter, paging,
  renderMarkdown, safeHtml, slugify, toDate, uid, unescapeHtml, absUrl, guessMime, verifyPassword,
} from "../src/core/util.js";
import { buildThemeCss, colorRoles, hexToOklch, tone } from "../src/core/theme.js";
import { countWords } from "../src/core/models.js";
import { translate, upsertSqlFor, dialectOf } from "./helpers/sql.js";
import { FIELDS, SECTIONS, PUBLIC_KEYS, SECRET_KEYS, defaultSettings, fieldsBySection } from "../src/core/defaults.js";

const XSS = [
  ['<script>alert(1)</script>', "script"],
  ['<img src=x onerror=alert(1)>', "onerror"],
  ['<a href="javascript:alert(1)">x</a>', "javascript:"],
  ['<iframe src="//evil"></iframe>', "iframe"],
  ['<svg onload=alert(1)>', "onload"],
  ['<form action="/x"><input name=a></form>', "<form"],
  ['<div style="background:url(javascript:1)">z</div>', "url(javascript"],
  ['<object data=x></object><embed src=x>', "<embed"],
];

suite("util / 安全清洗", () => {
  for (const [input, mustNot] of XSS) {
    test(`剔除危险结构：${mustNot}`, () => {
      const out = safeHtml(input);
      notHas(out, mustNot.toLowerCase());
      notHas(out.toLowerCase(), "<script");
    });
  }

  test("保留合法实体，不做二次转义", () => {
    const out = safeHtml("<h2>What&#39;s this?</h2><p>a &amp; b &nbsp; c</p>");
    has(out, "What&#39;s this?");
    has(out, "a &amp; b");
    notHas(out, "&amp;#39;");
    notHas(out, "&amp;amp;");
  });

  test("属性白名单：放行 data-/aria-，拒绝事件与任意属性", () => {
    const out = safeHtml('<p class="a" data-lang="js" aria-label="x" onclick="e()" style="color:red" form="f">t</p>');
    has(out, 'class="a"');
    has(out, 'data-lang="js"');
    has(out, 'aria-label="x"');
    has(out, "color:red");
    notHas(out, "onclick");
    notHas(out, "form=");
  });

  test("未闭合标签自动闭合，保留结构", () => {
    eq(safeHtml("<b>x"), "<b>x</b>");
    eq(safeHtml("<div><p>x</div>"), "<div><p>x</p></div>");
  });

  test("data 协议仅允许图片类 base64", () => {
    has(safeHtml('<img src="data:image/png;base64,iVBOR">'), "data:image/png");
    notHas(safeHtml('<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>'), "data:text/html");
  });

  test("外链补齐 rel=noopener，target 限定枚举", () => {
    const out = safeHtml('<a href="https://e.com" target="_bogus">x</a>');
    has(out, "noopener");
    notHas(out, '_bogus');
    ok(safeHtml('<a href="https://e.com" target="_blank">x</a>').includes('target="_blank"'));
  });
});

suite("util / Markdown", () => {
  test("标题生成锚点且中文/emoji 可用", () => {
    const { html, toc } = renderMarkdown("## 安装步骤\n### 第二步\n## 安装步骤");
    match(/<h2 id="安装步骤"/, html);
    match(/<h2 id="安装步骤-1"/, html);
    eq(toc.length, 3);
    eq(toc[2].id, "安装步骤-1");
  });

  test("围栏代码块标注语言且内容被转义", () => {
    const { html } = renderMarkdown('```js\nconst a = "<script>";\n```');
    has(html, 'class="code-block"');
    has(html, 'data-lang="js"');
    notHas(html, "<script>");
    has(html, "&lt;script&gt;");
  });

  test("图片懒加载与外链 rel", () => {
    const { html } = renderMarkdown("![x](/a.png)\n\n[e](https://b.com)", { host: "b.com" });
    has(html, 'loading="lazy"');
    has(html, 'href="https://b.com"');
    has(html, "nofollow");
  });

  test("表格（GFM）结构完整", () => {
    const { html } = renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |");
    for (const t of ["<table>", "<thead>", "<tr>", "<th>a</th>", "<td>2</td>", "</table>"]) has(html, t);
  });

  test("恶意 HTML 混入正文会被清洗", () => {
    const { html } = renderMarkdown('<div onclick="x()">正文<b>粗</b></div>\n\n<script>bad()</script>');
    has(html, "<b>粗</b>");
    notHas(html, "onclick");
    notHas(html, "bad()");
  });
});

suite("util / frontmatter 与摘要", () => {
  test("解析 YAML frontmatter", () => {
    const { data, body } = parseFrontmatter('---\ntitle: Hi\ntags: [a, b]\ndate: 2024-01-02 03:04:05\n---\n正文');
    eq(data.title, "Hi");
    eq(data.tags.length, 2);
    eq(body, "正文");
  });

  test("坏 YAML 退回逐行解析而不是崩溃", () => {
    const { data, body } = parseFrontmatter("---\ntitle: \"未闭合\ncategory: x\n---\n" + "内容");
    eq(body, "内容");
    ok(typeof data === "object");
  });

  test("无 frontmatter 时原样返回", () => {
    const { data, body } = parseFrontmatter("只有正文");
    eq(data.title, undefined);
    eq(body, "只有正文");
  });

  test("dump/parse 往返一致", () => {
    const src = dumpFrontmatter({ title: "A", tags: ["x", "y"], password: "" });
    const back = parseFrontmatter(src + "body");
    eq(back.data.title, "A");
    eq(back.data.tags.join(","), "x,y");
    eq(back.body, "body");
  });

  test("more 摘要优先级高于长度截断", () => {
    eq(excerpt("前段<!-- more -->后段"), "前段");
    match(/…$/, excerpt("x".repeat(500)));
  });

  test("countWords 中文按字、英文按词，并跳过代码块", () => {
    eq(countWords("你好 world"), 3);
    eq(countWords("```\n你好 你好\n```"), 0);
    eq(countWords(""), 0);
    eq(countWords("# 标题\n\n一段话 abc"), 6);
  });
});

suite("util / 基础函数", () => {
  test("slugify 保留中文、压掉符号", () => {
    eq(slugify("Hello World! 世界"), "hello-world-世界");
    ok(slugify("./../etc/passwd", "fb").length > 0 && !slugify("./../etc/passwd", "fb").includes(".."));
    eq(slugify("###", "fb"), "fb");
  });
  test("paging 边界", () => {
    const p = paging(0, 1, 10);
    eq(p.pages, 1);
    eq(paging(45, 99, 10).page, 5);
    eq(paging(45, 2, 10).offset, 10);
  });
  test("日期格式化与时区无关（UTC 存储）", () => {
    eq(fmtDate("2024-03-05T07:08:09Z", "YYYY-MM-DD HH:mm"), "2024-03-05 07:08");
    eq(iso(toDate("2024-03-05 07:08:09")), "2024-03-05T07:08:09.000Z");
  });
  test("coerce 类型转换", () => {
    eq(coerce("1", "number"), 1);
    eq(coerce("on", "boolean"), true);
    eq(coerce("", "boolean"), false);
    eq(coerce('{"a":1}', "json").a, 1);
    eq(coerce("a,b , c", "list").length, 3);
  });
  test("uid 唯一性", () => {
    const set = new Set(Array.from({ length: 500 }, () => uid(12)));
    eq(set.size, 500);
  });
  test("md5 遵循 Gravatar 规范（trim + 小写，值与标准实现一致）", async () => {
    const { createHash } = await import("node:crypto");
    eq(md5(" Me@Catp.cc "), createHash("md5").update("me@catp.cc").digest("hex"));
    eq(md5("a@b.co"), createHash("md5").update("a@b.co").digest("hex"));
    eq(md5(""), createHash("md5").update("").digest("hex"));
  });
  
  test("口令散列：scrypt 加盐且可校验", async () => {
    const h = await hashPassword("correct horse");
    has(h, "scrypt$");
    ok(verifyPassword("correct horse", h));
    ok(!verifyPassword("wrong", h));
    ok(!verifyPassword("x", "plain-hash"));
    const h2 = await hashPassword("correct horse");
    ne(h, h2);
  });
  test("absUrl / guessMime", () => {
    eq(absUrl("https://a.dev/", "/x/"), "https://a.dev/x/");
    eq(absUrl("https://a.dev", "https://b.dev/y"), "https://b.dev/y");
    eq(guessMime("a.SVG"), "image/svg+xml");
  });
  test("unescapeHtml", () => {
    eq(unescapeHtml("a &amp; b &#39;c&#39;"), "a & b 'c'");
  });
});

suite("theme / M3 token 生成", () => {
  test("种子色 -> OKLCH", () => {
    const { H, C } = hexToOklch("#6750A4");
    ok(H > 280 && H < 300, `紫色色相应在 280-300，实际 ${H}`);
    ok(C > 0.05);
  });
  test("纯灰种子色不会产生 NaN 通道", () => {
    const { H, C } = hexToOklch("#000000");
    ok(Number.isFinite(H) && Number.isFinite(C));
    eq(C, 0);
    const r = colorRoles("#ffffff", "");
    eq(typeof r.light.primary, "string");
    ok(!/NaN/.test(JSON.stringify(r)));
  });

  test("色阶单调：tone 越高越亮", () => {
    const s = hexToOklch("#6750A4");
    const l = (t) => Number(/oklch\(([\d.]+)%/.exec(tone(s, t))[1]);
    ok(l(10) < l(40) && l(40) < l(80) && l(80) < l(99));
  });
  test("角色集合完整（light/dark 各含全部键）", () => {
    const { light, dark } = colorRoles("#6750A4", "#D0BCFF");
    const keys = Object.keys(light);
    for (const k of ["primary", "on_primary", "surface_container_highest", "outline_variant", "inverse_surface"]) ok(k in light, `缺少角色 ${k}`);
    eq(Object.keys(dark).sort().join(","), keys.sort().join(","));
  });
  test("buildThemeCss 输出 :root、dark 与 prefers-color-scheme 三段", () => {
    const css = buildThemeCss(fakeSettings(defaultSettings()));
    has(css, ":root {");
    has(css, '[data-theme="dark"] {');
    has(css, "@media (prefers-color-scheme: dark)");
    has(css, "--md-sys-color-primary:");
    has(css, "--md-sys-shape-xl:");
    has(css, "--md-sys-typescale-display-large-size:");
    has(css, "--nk-panel-a:");
    has(css, "--nk-veil-a:");
    notHas(css, "expression(");
  });
  test("异常设置值不会产出 NaN/无限大的 CSS", () => {
    const s = defaultSettings();
    Object.assign(s, {
      "theme.radius_scale": 0,
      "theme.font_scale": -5,
      "theme.glass_opacity": 0,
      "theme.bg_blur": 99999,
      "theme.content_width": 0,
      "theme.card_gap": NaN,
      "theme.radius": "不存在的形状",
      "theme.seed": "not-a-color",
      "theme.motion": "",
    });
    const css = buildThemeCss(fakeSettings(s));
    notHas(css, "NaN");
    notHas(css, "undefined");
    match(/--nk-content-width: (7[2-9]\d|1\d{3})px/, css);
    match(/--md-sys-shape-lg: \d+(\.\d+)?px/, css);
  });
  test("亮色面板不透明度不低于 0.9，深色不低于 0.72", () => {
    const s = defaultSettings();
    s["theme.glass_opacity"] = 30;
    const css = buildThemeCss(fakeSettings(s));
    const light = /:root \{[\s\S]*?--nk-panel-a: ([\d.]+)/.exec(css)[1];
    const dark = /\[data-theme="dark"\] \{[\s\S]*?--nk-panel-a: ([\d.]+)/.exec(css)[1];
    ok(Number(light) >= 0.9, `亮色面板 ${light}`);
    ok(Number(dark) >= 0.72, `深色面板 ${dark}`);
  });
});

/* ---------------- 数据层：不可写环境的错误语义 ---------------- */
suite("db / 失败可读性", () => {
  test("目录不可写时报 db 相关错误而不是裸 EACCES", async () => {
    const { mkdtemp, mkdir, chmod, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = await mkdtemp(join(tmpdir(), "nk-dbperm-"));
    const ro = join(dir, "ro");
    await mkdir(ro, { recursive: true });
    await chmod(ro, 0o500);
    const { createDb } = await import("../src/core/db.js");
    let err = null;
    try {
      await createDb({ dialect: "sqlite", path: join(ro, "a.db") });
    } catch (e) {
      err = e;
    }
    await chmod(ro, 0o700);
    await rm(dir, { recursive: true, force: true });
    ok(err, "不可写目录应报错，而不是静默打开一个内存库");
    ok([503, 500].includes(err.status), `status=${err.status}`);
    has(String(err.code || ""), "db", `code=${err.code}`);
    has(String(err.message), "SQLite");
  });

  test("normalizePgUrl 去掉 pg 不认识的 libpq 参数并保留其余", async () => {
    const { normalizePgUrl, needsTls, dialectOf } = await import("../src/core/db.js");
    const a = normalizePgUrl("postgresql://u:p@ep-x-pooler.c-10.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require");
    notHas(a.url, "sslmode");
    notHas(a.url, "channel_binding");
    eq(a.sslmode, "require");
    ok(needsTls(a.url), "Neon 主机应自动判定需要 TLS");
    const b = normalizePgUrl("postgres://u:p@127.0.0.1:5432/db");
    eq(b.sslmode, "");
    eq(needsTls(b.url), false);
    const c = normalizePgUrl("postgres://u:p@h/db?sslmode=disable");
    eq(c.sslmode, "", "显式 disable 不应被当成需要 TLS");
    notHas(c.url, "sslmode");
    eq(dialectOf("postgres://u:p@h/db"), "pg");
    const d = normalizePgUrl("postgres://u:p@h/db?options=pool%3D1&application_name=x");
    has(d.url, "options=pool%3D1");
    has(d.url, "application_name=x");
  });
});

/* ---------------- 数据层：SQL 方言翻译（纯函数，无需真实数据库） ---------------- */
suite("db / SQL 方言", () => {
  test("identify dialect from url", () => {
    eq(dialectOf("postgres://u:p@h/db"), "pg");
    eq(dialectOf("postgresql://h/db"), "pg");
    eq(dialectOf("mysql://h/db"), "mysql");
    eq(dialectOf("mariadb://h/db"), "mysql");
    eq(dialectOf("libsql://x.turso.io"), "libsql");
    eq(dialectOf("file:./a.db"), "sqlite");
    eq(dialectOf("./a.db"), "sqlite");
  });
  test("pg：占位符顺序改写 + 反引号转双引号", () => {
    const sql = translate("SELECT * FROM `t` WHERE a=? AND b=? OR c=?", "pg");
    has(sql, "$1");
    has(sql, "$3");
    notHas(sql, "?");
    has(sql, '"t"');
    notHas(sql, "`");
  });
  test("sqlite/mysql 保留 ? 位置", () => {
    has(translate("SELECT ? ", "mysql"), "?");
    has(translate("SELECT ?", "sqlite"), "?");
  });
  test("upsert：mysql 用 ON DUPLICATE KEY，其余用 ON CONFLICT", () => {
    ok(/ON DUPLICATE KEY UPDATE/i.test(upsertSqlFor("mysql", "nk_settings", ["skey", "svalue"], "skey")));
    ok(/VALUES\(`svalue`\)/.test(upsertSqlFor("mysql", "nk_settings", ["skey", "svalue"], "skey")));
    ok(/ON CONFLICT \("skey"\) DO UPDATE/i.test(upsertSqlFor("pg", "nk_settings", ["skey", "svalue"], "skey")));
    ok(/ON CONFLICT/.test(upsertSqlFor("libsql", "nk_settings", ["skey", "svalue"], "skey")));
  });
  test("upsert：仅主键时不产出空 SET 子句", () => {
    const sql = upsertSqlFor("pg", "nk_meta", ["mkey"], "mkey");
    ok(/DO UPDATE SET "mkey"/.test(sql), sql);
  });
});

/* ---------------- 设置契约：后台表单/文档/公开接口的唯一数据源 ---------------- */
suite("defaults / 设置项契约", () => {
  const keys = FIELDS.map((f) => f.key);
  test("键名唯一", () => {
    eq(new Set(keys).size, keys.length);
  });
  test("每个字段都有分区、标签、类型、默认值与说明", () => {
    const sectionIds = new Set(SECTIONS.map((s) => s.id));
    const types = new Set(["text", "textarea", "markdown", "url", "color", "number", "switch", "select", "multiselect", "image", "code", "list", "json", "secret"]);
    for (const f of FIELDS) {
      ok(sectionIds.has(f.section), `${f.key} 的分区 ${f.section} 不存在`);
      ok(typeof f.public === "boolean", `${f.key} 必须显式声明是否下发前台`);
      ok(f.label && f.label.length <= 24, `${f.key} 标签过长/为空`);
      ok(types.has(f.type), `${f.key} 类型未知：${f.type}`);
      ok(f.help && f.help.length >= 8, `${f.key} 缺少说明（文档分区需要）`);
      ok(f.default !== undefined, `${f.key} 缺少默认值`);
      if (f.type === "select") ok(Array.isArray(f.options) && f.options.length, `${f.key} select 缺少选项`);
      if (f.type === "select") ok(f.options.includes(f.default) || f.default === "", `${f.key} 默认值不在选项中`);
    }
  });
  test("命名空间与分区一致（防止表单分组错位）", () => {
    for (const f of FIELDS) {
      const ns = f.key.split(".")[0];
      const override = { "theme.custom_css": "advanced", "theme.custom_js": "advanced", "theme.head_extra": "advanced" };
      const expect = override[f.key] || { site: "site", icon: "appearance", theme: "appearance", brand: "appearance", layout: "layout", page: "layout", comment: "comment", captcha: "security", spam: "security", security: "security", qexo: "integrations", db: "integrations", storage: "integrations", redis: "integrations", api: "integrations", ext: "integrations", adv: "advanced" }[ns];
      eq(f.section, expect, `${f.key} 分区应为 ${expect}`);
    }
  });
  test("外部数据源设置项齐备且不泄露密钥", () => {
    for (const k of ["qexo.endpoint", "qexo.token", "qexo.cache_secs", "qexo.group_name", "page.links_source"]) {
      ok(FIELDS.some((f) => f.key === k), `缺少 ${k}`);
    }
    const token = FIELDS.find((f) => f.key === "qexo.token");
    eq(token.type, "secret");
    eq(token.public, false);
    ok(!PUBLIC_KEYS.includes("qexo.token"));
    ok(!PUBLIC_KEYS.includes("qexo.endpoint"), "端点属服务端配置，不应下发前台");
    const src = FIELDS.find((f) => f.key === "page.links_source");
    eq(src.options.join(","), "local,qexo,merge");
  });

  test("密钥类字段永远不下发前台", () => {
    for (const k of SECRET_KEYS) {
      ok(!PUBLIC_KEYS.includes(k), `${k} 是密钥却标记为 public`);
    }
  });
  test("后台存在的分区都能渲染（除内容/概览/文档由专用页处理）", () => {
    for (const s of SECTIONS) {
      if (["dashboard", "content", "docs"].includes(s.id)) {
        ok(!fieldsBySection(s.id).length || ["content"].includes(s.id), `${s.id} 不应有散挂字段`);
        continue;
      }
      ok(fieldsBySection(s.id).length > 0, `分区 ${s.id} 没有任何设置项`);
    }
  });
  test("品牌图标类字段不得有自动生成的默认值", () => {
    for (const f of FIELDS.filter((x) => x.type === "image")) {
      eq(f.default, "", `${f.key} 不应预置图标地址`);
      has(f.help, "上传", `${f.key} 说明应要求用户上传`);
      notHas(f.help, "自动生成占位");
    }
  });
  test("图标体系：内置精灵 + 可调外观，且不存在任何图标字体外链", () => {
    for (const k of ["icon.sprite", "icon.strength", "icon.scale", "icon.offset", "icon.caps", "icon.fill"]) {
      ok(FIELDS.some((f) => f.key === k), `缺少设置项 ${k}`);
    }
    ok(!FIELDS.some((f) => ["theme.icon_font", "theme.icon_cdn"].includes(f.key)), "不应再有图标字体设置项");
    const sprite = FIELDS.find((f) => f.key === "icon.sprite");
    eq(sprite.default, "/_nk/icons.svg");
    for (const f of FIELDS) notHas(JSON.stringify(f), "Material+Symbols");
    for (const t of ["text", "url", "number", "select"]) ok(FIELDS.some((f) => f.type === t), `类型 ${t} 缺失`);
  });
  test("随机底图默认使用测试源", () => {
    const bg = FIELDS.find((f) => f.key === "theme.bg_image");
    has(bg.default, "t.alcy.cc/fj");
    ok(FIELDS.some((f) => f.key === "theme.bg_random" && f.default === true));
  });
  test("人机验证与反垃圾均支持本机和外部", () => {
    const p = FIELDS.find((f) => f.key === "captcha.provider");
    for (const need of ["off", "local", "turnstile", "hcaptcha", "recaptcha", "custom"]) ok(p.options.includes(need), `缺少 provider ${need}`);
    ok(FIELDS.some((f) => f.key === "captcha.verify_endpoint"));
    ok(FIELDS.some((f) => f.key === "spam.akismet") && FIELDS.some((f) => f.key === "spam.akismet_key"));
  });
  test("数据库/存储连接覆盖需求清单", () => {
    const db = FIELDS.find((f) => f.key === "db.dialect");
    for (const need of ["sqlite", "libsql", "pg", "mysql"]) ok(db.options.includes(need), `缺少方言 ${need}`);
    ok(FIELDS.some((f) => f.key.startsWith("storage.")));
    ok(FIELDS.some((f) => f.key === "redis.enabled"));
    ok(FIELDS.some((f) => f.key === "ext.worker_base"));
  });
});

/* ---------------- 辅助：把设置对象伪装成 Settings ---------------- */
function fakeSettings(values) {
  return {
    values,
    get(k, fb) {
      const v = values[k];
      if (v === undefined || v === null || v === "") return fb ?? FIELDS.find((f) => f.key === k)?.default ?? v;
      return v;
    },
    bool(k) {
      return coerce(this.get(k), "boolean");
    },
    num(k) {
      return coerce(this.get(k), "number");
    },
  };
}

suite("theme / mdui token 桥", () => {
  test("oklch / hex / rgb / hsl 都能转成 r,g,b 三元组", async () => {
    const { toRgbTriplet, oklchTriplet } = await import("../src/core/theme.js?t=" + Date.now());
    eq(toRgbTriplet("#6750A4"), "103,80,164");
    eq(toRgbTriplet("rgb(103 80 164)"), "103,80,164");
    eq(toRgbTriplet("oklch(0% 0 0)"), "0,0,0");
    eq(toRgbTriplet("oklch(100% 0 0)"), "255,255,255");
    eq(toRgbTriplet(""), "0,0,0");
    eq(/^\d+,\d+,\d+$/.test(oklchTriplet(49.55, 0.1305, 293.71)), true);
    // 往返一致性：hex → oklch → 三元组 应回到原色（±2）
    const { hexToOklch } = await import("../src/core/theme.js");
    for (const hex of ["#6750A4", "#0061A4", "#B3261E", "#1A6C3A"]) {
      const o = hexToOklch(hex);
      const back = toRgbTriplet(`oklch(${(o.L * 100).toFixed(2)}% ${o.C.toFixed(4)} ${o.H.toFixed(2)})`).split(",").map(Number);
      const want = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
      eq(back.every((v, i) => Math.abs(v - want[i]) <= 2), true, `${hex} 往返偏差过大：${back} vs ${want}`);
    }
  });

  test("桥接变量名必须存在于 mdui 自带的 CSS 里（防止拼错导致主题失效）", async () => {
    const { mduiBridgeVars } = await import("../src/core/theme.js");
    const { existsSync, readFileSync } = await import("node:fs");
    const map = new Map([
      ["theme.seed", "#0061A4"], ["theme.seed_dark", ""], ["theme.radius", "expressive"],
      ["theme.radius_scale", "100"], ["theme.motion", "spring"], ["theme.ui_lib", "mdui"],
    ]);
    const s = { get: (k) => map.get(k) ?? "", bool: () => false };
    const vars = mduiBridgeVars(s);
    const names = [...new Set([...vars.matchAll(/--mdui-[a-z-]+(?=:)/g)].map((m) => m[0]))];
    ok(names.length > 40, `桥接变量过少：${names.length}`);
    eq(/--mdui-color-[a-z-]+-light: \d+,\d+,\d+;/.test(vars), true, "颜色必须是 r,g,b 三元组");
    const cssPath = process.cwd() + "/node_modules/mdui/mdui.css";
    if (!existsSync(cssPath)) return; // 未安装 mdui（devDependency）时跳过
    const theirs = readFileSync(cssPath, "utf8");
    const bad = names.filter((n) => !theirs.includes(n));
    eq(bad.length, 0, `mdui 不认识这些变量名：${bad.slice(0, 6).join(", ")}`);
  });
});
