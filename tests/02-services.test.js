// NekoLog / tests / 02-services.test.js
// 服务层单元测试：头像解析、人机验证、反垃圾流水线、存储、Hexo 迁移与导出、缓存。

import { test, suite, ok, eq, ne, has, notHas, match, throws, tinyPng, buildMultipart } from "./harness.js";
import { makeApp, dispose, stubServer } from "./helpers/app.js";
import { avatarFor, detectQq, gravatarUrl, qqUrl, hueOf, displayName } from "../src/services/avatar.js";
import { convertHexoTags, hexoTagSummary } from "../src/services/hexo-tags.js";
import { readZip, writeZip } from "../src/services/importer.js";
import { toMarkdownEntries } from "../src/services/exporter.js";
import { saveNote, listNotes, saveLink, listLinks, stats as statsOf } from "../src/core/models.js";

const fakeSettings = (values) => ({
  values,
  get(k) {
    return values[k] ?? undefined;
  },
  bool(k) {
    return values[k] === true || values[k] === "true" || values[k] === 1;
  },
  num(k) {
    return Number(values[k]) || 0;
  },
});

/* ================= 头像 ================= */
suite("services / 头像", () => {
  const base = {
    "comment.gravatar_base": "https://www.gravatar.com/avatar/",
    "comment.gravatar_default": "mp",
    "comment.gravatar_rating": "g",
    "comment.qq_avatar_api": "https://q1.qlogo.cn/g?b=qq&nk={qq}&s=100",
    "comment.avatar_priority": "qq,gravatar,site",
    "comment.anonymous_name": "猫猫头",
  };
  test("识别 QQ 号：昵称 / 邮箱 / qzone 链接", () => {
    eq(detectQq({ author: "猫(123456)" }), "123456");
    eq(detectQq({ email: "100001@qq.com" }), "100001");
    eq(detectQq({ site: "https://user.qzone.qq.com/987654" }), "987654");
    eq(detectQq({ author: "no digits here" }), "");
  });
  test("QQ 头像接口可自定义，占位符替换", () => {
    const s = fakeSettings({ ...base, "comment.qq_avatar_api": "https://my.api/qq/{qq}?size={s}" });
    eq(qqUrl(s, "12345", 64), "https://my.api/qq/12345?size=64");
  });
  test("Gravatar 源可换成国内镜像，支持 {md5}/{size}/{d}", () => {
    const s = fakeSettings({ ...base, "comment.gravatar_base": "https://cn.mirror/avatar/{md5}?s={size}&d=default" });
    const url = gravatarUrl(s, "Me@X.com");
    has(url, "cn.mirror/avatar/");
    has(url, "?s=100");
    ok(!url.includes("{md5}"));
    match(/\/[0-9a-f]{32}\?/, url);
  });
  test("默认 Gravatar 走 ?s=&d=&r= 参数", () => {
    const url = gravatarUrl(fakeSettings(base), "a@b.co");
    has(url, "gravatar.com/avatar/");
    has(url, "s=100");
    has(url, "d=mp");
    has(url, "r=g");
  });
  test("优先级：有 QQ 用 QQ；关掉 qq 后落到 gravatar", () => {
    const s = fakeSettings(base);
    const a = avatarFor(s, { author: "游客 200000", email: "x@y.zz" });
    eq(a.kind, "qq");
    const s2 = fakeSettings({ ...base, "comment.avatar_priority": "gravatar,site" });
    eq(avatarFor(s2, { author: "游客 200000", email: "x@y.zz" }).kind, "gravatar");
  });
  test("什么都没有时回退首字母，不产出任何图片 URL", () => {
    const a = avatarFor(fakeSettings(base), { author: "阿星" });
    eq(a.kind, "initials");
    eq(a.url, "");
    eq(a.initials, "阿");
    ok(a.color >= 0 && a.color < 360);
  });
  test("同一身份的色相稳定（不同浏览器不错色）", () => {
    eq(hueOf("EdgeCat"), hueOf("EdgeCat"));
    ne(hueOf("a"), hueOf("b"));
  });
  test("昵称为空时使用匿名文案", () => {
    eq(displayName(fakeSettings(base), { author: "  " }), "猫猫头");
  });
});

/* ================= 人机验证 ================= */
suite("services / 人机验证", () => {
  const mk = async (values) => {
    const { Captcha } = await import("../src/services/captcha.js");
    const { Cache } = await import("../src/services/cache.js");
    const s = fakeSettings({ "captcha.provider": "local", "captcha.local_style": "arith", "captcha.position": "all", ...values });
    return new Captcha(s, new Cache(s));
  };

  test("off 模式直接通过", async () => {
    const c = await mk({ "captcha.provider": "off" });
    eq(c.provider, "off");
    eq((await c.verify({}, {})).ok, true);
    eq(await c.issue(), null);
  });

  test("local 出题：服务端持有答案，SVG 无外部脚本", async () => {
    const c = await mk({});
    const ch = await c.issue();
    ok(ch && ch.id && ch.svg);
    has(ch.svg, "<svg");
    const low = ch.svg.toLowerCase();
    notHas(low, "<script");
    notHas(low, "<image");
    notHas(low, "onerror");
    notHas(low, "onclick");
    notHas(low, "url(http");
    notHas(low, "xlink:href");
    eq(c.config().site_key, "");
  });

  test("local 校验：正确答案通过，错误答案拒绝，一次性失效", async () => {
    const c = await mk({});
    const ch = await c.issue();
    const answer = await c.cache.get(`cap:${ch.id}`);
    eq((await c.verify({ id: ch.id, answer: answer.a }, { ip: "1.1.1.1" })).ok, true);
    const again = await c.verify({ id: ch.id, answer: answer.a }, { ip: "1.1.1.1" });
    eq(again.ok, false, "挑战应已被消费");
    const bad = await c.issue();
    eq((await c.verify({ id: bad.id, answer: "不是答案" }, {})).ok, false);
  });

  test("字符题与点选题同样可签发/校验", async () => {
    for (const style of ["chars", "click"]) {
      const c = await mk({ "captcha.local_style": style });
      const ch = await c.issue();
      has(ch.svg, "<svg");
      eq(ch.kind, style);
      const a = await c.cache.get(`cap:${ch.id}`);
      eq((await c.verify({ id: ch.id, answer: a.a }, {})).ok, true);
    }
  });

  test("缺失 id / 过期 均给出可读原因", async () => {
    const c = await mk({});
    eq((await c.verify({}, {})).ok, false);
    eq((await c.verify({ id: "不存在", answer: "1" }, {})).ok, false);
  });

  test("Turnstile 走 verify_endpoint 代理时不需要本地私钥", async () => {
    const stub = await stubServer(({ body }) => {
      const p = new URLSearchParams(body);
      return { body: { success: p.get("token") === "good-token", seen: { ip: p.get("remoteip") } } };
    });
    try {
      const c = await mk({ "captcha.provider": "turnstile", "captcha.verify_endpoint": stub.url, "captcha.site_key": "k" });
      eq((await c.verify({ token: "good-token" }, { ip: "9.9.9.9" })).ok, true);
      eq((await c.verify({ token: "bad" }, { ip: "9.9.9.9" })).ok, false);
      eq((await c.verify({}, { ip: "9.9.9.9" })).ok, false, "缺少 token 必须拒绝");
    } finally {
      await stub.close();
    }
  });

  test("外部模式未配私钥与代理 -> 直接判定未通过（不会放行）", async () => {
    const c = await mk({ "captcha.provider": "hcaptcha", "captcha.secret_key": "", "captcha.verify_endpoint": "" });
    const r = await c.verify({ token: "x" }, {});
    eq(r.ok, false);
    has(String(r.reason), "Secret");
  });

  test("验证服务不可达时失败关闭（fail-closed）", async () => {
    const c = await mk({ "captcha.provider": "turnstile", "captcha.secret_key": "s", "captcha.verify_endpoint": "http://127.0.0.1:1/nope" });
    const r = await c.verify({ token: "x" }, {});
    eq(r.ok, false);
    has(String(r.reason), "不可达");
  });

  test("config() 只暴露公钥，不含私钥", async () => {
    const c = await mk({ "captcha.provider": "turnstile", "captcha.site_key": "pub", "captcha.secret_key": "SEC" });
    const cfg = c.config();
    eq(cfg.site_key, "pub");
    notHas(JSON.stringify(cfg), "SEC");
  });
});

/* ================= 反垃圾 ================= */
suite("services / 反垃圾", () => {
  const mk = async (values) => {
    const { Spam } = await import("../src/services/spam.js");
    const { Cache } = await import("../src/services/cache.js");
    const s = fakeSettings({
      "spam.words": [],
      "spam.words_white": [],
      "spam.email_block": [],
      "spam.ip_block": [],
      "spam.link_limit": 3,
      "spam.dup_seconds": 60,
      "spam.honeypot": true,
      "spam.akismet": false,
      "comment.interval": 0,
      "site.url": "https://blog.test",
      ...values,
    });
    return new Spam(s, new Cache(s));
  };
  const clean = { content: "这是一条正常的读者留言，感谢分享。", author: "路人", email: "a@b.co", site: "" };

  test("正常留言直接通过", async () => {
    const r = await (await mk({})).check({ ...clean }, { ip: "1.1.1.1" });
    eq(r.status, "approved");
    ok(r.score < 30);
  });
  test("蜜罐命中 => junk 且立刻返回", async () => {
    const r = await (await mk({})).check({ ...clean, _hp: "bot" }, { ip: "2.2.2.2" });
    eq(r.status, "junk");
    eq(r.score, 100);
  });
  test("关键词黑名单支持 * 通配", async () => {
    const sp = await mk({ "spam.words": ["*博彩*", "*澳门*"] });
    eq((await sp.check({ ...clean, content: " online 博彩 平台 欢迎 " }, {})).status !== "approved", true);
    const r2 = await sp.check({ content: "澳门旅游攻略分享，写得多一点以便通过长度检查", author: "x" }, { ip: "3.3.3.1" });
    ok(r2.score >= 30, `应至少转待审：${JSON.stringify(r2)}`);
  });
  test("白名单优先于黑名单", async () => {
    const sp = await mk({ "spam.words": ["贷款"], "spam.words_white": ["免抵押贷款政策讨论"] });
    const r = await sp.check({ ...clean, content: "免抵押贷款政策讨论" }, {});
    eq(r.status, "approved");
  });
  test("邮箱域名黑名单", async () => {
    const sp = await mk({ "spam.email_block": ["*.spam.cn", "mail.ru"] });
    const r = await sp.check({ ...clean, email: "a@x.spam.cn", content: "内容稍微长一点以避开短内容惩罚" }, { ip: "4.4.4.4" });
    has(r.reasons.join(","), "域名");
    ok(r.score >= 60);
  });
  test("外链过多与纯链接", async () => {
    const sp = await mk({ "spam.link_limit": 2 });
    const r = await sp.check({ ...clean, content: "https://a.com https://b.com https://c.com https://d.com 一堆链接" }, {});
    has(r.reasons.join(","), "外链");
  });
  test("灰产话术识别", async () => {
    const r = await (await mk({})).check({ ...clean, content: "加微信留QQ咨询，信用卡提额、网贷、首充送大礼包" }, {});
    has(r.reasons.join(","), "广告");
  });
  test("重复内容指纹抑制", async () => {
    const sp = await mk({ "spam.dup_seconds": 120 });
    const first = await sp.check({ ...clean }, { ip: "5.5.5.5" });
    eq(first.status, "approved");
    const second = await sp.check({ ...clean }, { ip: "5.5.5.5" });
    has(second.reasons.join(","), "重复");
    ok(second.score >= 80);
  });
  test("同 IP 频率限制递增扣分", async () => {
    const sp = await mk({ "comment.interval": 30, "spam.dup_seconds": 0 });
    const outs = [];
    for (let i = 0; i < 3; i++) outs.push(await sp.check({ ...clean, content: clean.content + i }, { ip: "6.6.6.6" }));
    ok(outs[2].score > outs[0].score, JSON.stringify(outs.map((o) => o.score)));
  });
  test("IP 前缀黑名单", async () => {
    const r = await (await mk({ "spam.ip_block": ["10.7."] })).check({ ...clean }, { ip: "10.7.1.9" });
    has(r.reasons.join(","), "IP");
  });
  test("Akismet 判垃圾（走桩服务，含 Worker 代理路径）", async () => {
    const stub = await stubServer(() => ({ body: "true", status: 200 }));
    try {
      const sp = await mk({ "spam.akismet": true, "spam.akismet_key": "KEY", "ext.worker_base": stub.url, "spam.dup_seconds": 0 });
      const r = await sp.check({ ...clean, content: "spammy content here for akismet test" }, { ip: "7.7.7.7" });
      has(r.reasons.join(","), "Akismet");
      ok(r.score >= 60);
      ok(r.akismet && r.akismet.spam === true);
    } finally {
      await stub.close();
    }
  });
  test("Akismet 不可达不影响正常留言发布", async () => {
    const sp = await mk({ "spam.akismet": true, "spam.akismet_key": "KEY", "ext.worker_base": "http://127.0.0.1:1/x", "spam.dup_seconds": 0 });
    const r = await sp.check({ ...clean }, { ip: "8.8.8.8" });
    eq(r.status, "approved");
    ok(r.akismet && r.akismet.error);
  });
});

/* ================= 存储 ================= */
suite("services / 存储与媒体", () => {
  test("本地驱动：写入、记录入库、可回读", async () => {
    const app = await makeApp("storage");
    try {
      await app.settings.set("storage.driver", "local");
      const r = await app.storage.put({ filename: "cat.png", type: "image/png", data: tinyPng() });
      has(r.url, "/uploads/");
      ok(r.id);
      const row = await app.store.media.findOne({ id: r.id });
      eq(row.ext, "png");
      ok(Number(row.width) === 1);
      const back = await app.storage.readLocal(r.key);
      eq(back.length, tinyPng().length);
    } finally {
      await dispose(app);
    }
  });
  test("拒绝不支持的类型与超大文件", async () => {
    const app = await makeApp("storage2");
    try {
      await app.settings.set("storage.max_mb", 1);
      await throws(() => app.storage.put({ filename: "evil.exe", data: Buffer.from("MZ") }), (e) => e.status === 415);
      await throws(() => app.storage.put({ filename: "big.png", data: Buffer.alloc(1024 * 1024 * 2) }), (e) => e.status === 413);
      await throws(() => app.storage.put({ filename: "x.png", data: Buffer.alloc(0) }), (e) => e.status === 400);
    } finally {
      await dispose(app);
    }
  });
  test("文件名消毒：路径穿越与控制字符", async () => {
    const app = await makeApp("storage3");
    try {
      const r = await app.storage.put({ filename: "../../../../etc/passwd.png", data: tinyPng() });
      notHas(r.key, "..");
      const row = await app.store.media.findOne({ id: r.id });
      notHas(row.filename, "/");
      const r2 = await app.storage.put({ filename: "b‮ad name.png", data: tinyPng() });
      ok(!/[\u202e\u0000]/.test(r2.key));
    } finally {
      await dispose(app);
    }
  });
  test("S3 驱动未配置时给出可读错误而不是崩溃", async () => {
    const app = await makeApp("storage4");
    try {
      await app.settings.set("storage.driver", "s3");
      const st = await app.storage.stats();
      eq(st.driver, "s3");
      ok(st.error, "应报告缺失配置");
      await throws(() => app.storage.put({ filename: "a.png", data: tinyPng() }), (e) => e.status === 502);
    } finally {
      await dispose(app);
    }
  });
  test("公网地址拼接：自定义 CDN 优先于 endpoint/bucket", async () => {
    const app = await makeApp("storage5");
    try {
      await app.settings.set("storage.driver", "s3");
      await app.settings.set("storage.bucket", "b");
      await app.settings.set("storage.endpoint", "https://acct.r2.cloudflarestorage.com");
      eq(app.storage.publicBase, "https://acct.r2.cloudflarestorage.com/b");
      await app.settings.set("storage.public_base", "https://cdn.x.dev/");
      eq(app.storage.publicBase, "https://cdn.x.dev");
    } finally {
      await dispose(app);
    }
  });
});

/* ================= Hexo 迁移 ================= */
const POST_A = `---
title: 用 Hexo 搭一个博客
date: 2024-05-01 10:00:00
updated: 2024-06-01 12:30:00
tags:
  - hexo
  - 部署
categories:
  - [技术, 建站]
cover: https://img.test/cover.png
comment: false
sticky: true
password: "1234"
abbrlink: ab12
toc: true
mathjax: true
---

这是摘要部分，出现在列表卡片里。

<!-- more -->

正文第二段，含 Butterfly 标签：

{% note warning %}
注意安全
{% endnote %}

{% asset_img extra.png 补充图 %}
`;

const POST_B = `---
title: 没有 frontmatter 也要活
---

# 标题

内容。
`;

suite("services / Hexo 迁移", () => {
  test("front-matter 字段映射与别名处理", async () => {
    const app = await makeApp("hexo");
    try {
      const { importHexo } = await import("../src/services/importer.js");
      const r = await importHexo(app, {
        files: [
          { name: "post-a.md", data: Buffer.from(POST_A) },
          { name: "post-b.md", data: Buffer.from(POST_B) },
        ],
        status: "publish",
      });
      eq(r.created, 2, JSON.stringify(r.log));
      eq(r.failed, 0);
      // Hexo 的 URL 别名来自文件名，迁移后必须保持一致
      const post = await app.store.posts.findOne({ slug: "post-a" });
      ok(post, "应按文件名生成 slug（与 Hexo 原有链接一致）");
      eq(post.status, "publish");
      eq(post.password, "1234");
      eq(Number(post.allow_comment), 0, "comment:false 应关闭评论");
      eq(Number(post.sticky), 1, "sticky 应置顶");
      eq(post.cover, "https://img.test/cover.png");
      has(post.summary, "摘要部分");
      notHas(post.summary, "正文第二段");
      const meta = JSON.parse(post.meta);
      eq(meta.hexo.abbrlink, "ab12");
      eq(meta.hexo.mathjax, true);
      eq(meta.sticky, true, "sticky 别名应落到 meta");
      const terms = await app.store.db.all("SELECT t.name FROM `nk_post_terms` pt JOIN `nk_terms` t ON t.id=pt.term_id WHERE pt.post_id = ?", [post.id]);
      eq(terms.length, 4, `2 标签 + 2 分类层级：${JSON.stringify(terms.map((x) => x.name))}`);
      eq(terms.filter((x) => String(x.name) === "hexo").length, 1);
      eq(terms.filter((x) => ["技术", "建站"].includes(String(x.name))).length, 2, "多级分类应保留全链");
    } finally {
      await dispose(app);
    }
  });

  test("Butterfly 标签在渲染阶段被还原", async () => {
    const app = await makeApp("hexo2");
    try {
      const { importHexo } = await import("../src/services/importer.js");
      await importHexo(app, { files: [{ name: "post-a.md", data: Buffer.from(POST_A) }], status: "publish" });
      const post = await app.store.posts.findOne({ slug: "post-a" });
      const { hydratePost } = await import("../src/core/models.js");
      const full = await hydratePost(app.store, post);
      has(full.html, 'class="hx-note hx-warning"');
      has(full.html, "src=\"/extra.png\"");
      notHas(full.html, "{%");
    } finally {
      await dispose(app);
    }
  });

  test('重复导入跳过（slug 冲突）', async () => {
    const app = await makeApp("hexo3");
    try {
      const { importHexo } = await import("../src/services/importer.js");
      await importHexo(app, { files: [{ name: "post-a.md", data: Buffer.from(POST_A) }], status: "publish" });
      const again = await importHexo(app, { files: [{ name: "post-a.md", data: Buffer.from(POST_A) }], status: "publish" });
      eq(again.created, 0, JSON.stringify(again.log));
      eq(again.skipped, 1);
    } finally {
      await dispose(app);
    }
  });

  test("目录扫描 + zip 往返（deflate 与 store 两种方法）", async () => {
    const app = await makeApp("hexo4");
    try {
      const { writeFile, mkdir } = await import("node:fs/promises");
      const { join } = await import("node:path");
      const dir = join(app._tmpDir, "posts");
      await mkdir(join(dir, "nested"), { recursive: true });
      await writeFile(join(dir, "one.md"), POST_A);
      await writeFile(join(dir, "nested", "two.md"), POST_B);
      await writeFile(join(dir, "skip.txt"), "not markdown");
      const { importHexo } = await import("../src/services/importer.js");
      const r = await importHexo(app, { dir, status: "publish" });
      eq(r.created, 2, JSON.stringify(r.log));

      const zipped = writeZip([
        { name: "source/_posts/post-a.md", text: POST_A },
        { name: "source/_posts/post-b.md", text: POST_B },
      ]);
      const entries = readZip(zipped);
      eq(entries.length, 2);
      has(entries[0].text, "摘要部分");
      const r2 = await importHexo(app, { files: [{ name: "posts.zip", data: zipped }], status: "publish" });
      eq(r2.created, 2, JSON.stringify(r2.log.slice(-3)));
    } finally {
      await dispose(app);
    }
  });

  test("导出 Markdown 可再次导入（round-trip）", async () => {
    const app = await makeApp("roundtrip");
    try {
      const { importHexo } = await import("../src/services/importer.js");
      await importHexo(app, { files: [{ name: "post-a.md", data: Buffer.from(POST_A) }, { name: "post-b.md", data: Buffer.from(POST_B) }], status: "publish" });
      const entries = await toMarkdownEntries(app);
      const zip = writeZip(entries);
      const back = readZip(zip).filter((e) => e.name.endsWith(".md"));
      eq(back.length >= 2, true);
      const app2 = await makeApp("roundtrip2");
      try {
        const r = await importHexo(app2, { files: back.map((e) => ({ name: e.name, data: Buffer.from(e.text) })), status: "publish" });
        eq(r.created, 2, JSON.stringify(r.log));
        const p1 = await app2.store.posts.findOne({ slug: "post-a" });
        ok(p1, "导出→再导入后 slug 应保持一致");
        eq(p1.title, "用 Hexo 搭一个博客");
        eq(p1.password, "1234", "密码字段应经导出还原");
        const meta = JSON.parse(p1.meta);
        eq(meta.hexo.abbrlink, "ab12", "原始 front-matter 应保留");
      } finally {
        await dispose(app2);
      }
    } finally {
      await dispose(app);
    }
  });

  test("资源重写策略：站内绝对路径加前缀", async () => {
    const app = await makeApp("assets");
    try {
      await app.settings.set("storage.public_base", "https://cdn.test/imgs");
      await app.settings.set("adv.hexo.asset_mode", "reference");
      const { importHexo } = await import("../src/services/importer.js");
      await importHexo(app, {
        files: [{ name: "c.md", data: Buffer.from('---\ntitle: 资源\n---\n![](/images/a.png)\n![](https://keep.me/b.png)\n') }],
        status: "publish",
        rewriteAssets: true,
      });
      const p = await app.store.posts.findOne({ slug: "c" });
      has(p.content, "https://cdn.test/imgs/images/a.png");
      has(p.content, "https://keep.me/b.png");
    } finally {
      await dispose(app);
    }
  });

  test("hexoTagSummary 能列出正文用到的插件", () => {
    eq(hexoTagSummary("{% note x %}a{% endnote %}{% flink %}").sort().join(","), "flink,note");
    eq(hexoTagSummary("纯内容").length, 0);
    eq(hexoTagSummary("{% tabs %}{% tab a %}{% endtab %}{% endtabs %}").sort().join(","), "tabs");

  });
});

/* ================= 标签插件转换 ================= */
suite("services / tag plugin 转换", () => {
  const cases = [
    ["{% note info %}\n内容\n{% endnote %}", 'class="hx-note hx-info"'],
    ["{% btn /x/ 点我 %}", '<a class="hx-btn" href="/x/">点我</a>'],
    ["{% hide %}\n秘密\n{% endhide %}", "<details"],
    ["{% folding open:true 折叠标题 %}\n内容\n{% endfolding %}", "<details"],
    ["{% asset_img a.png 图 %}", "![图](/a.png)"],
    ["{% iframe https://e.test 300 %}", "> 内嵌页面"],
    ["{% bilibili BV1xx %}", "bilibili.com/video/BV1xx"],
    ["{% tabs %}\n{% tab 甲 %}\nA\n{% endtab %}\n{% endtabs %}", "### 甲"],
    ["{% flink %}", 'class="nekolog-flink"'],
    ["{% math %}x^2{% endmath %}", "$$"],
  ];
  for (const [src, expect] of cases) {
    test(`转换 ${expect}`, () => {
      has(convertHexoTags(src).text.replace(/\s+/g, " "), expect);
    });
  }
  test("无意义尖括号与未知标签不崩溃", () => {
    eq(typeof convertHexoTags("<>abc{% foobar baz %}").text, "string");
    eq(typeof convertHexoTags("").text, "string");
    eq(convertHexoTags("").converted.length, 0);
  });
  test("未知标签不崩溃", () => {
    eq(typeof convertHexoTags("{% foobar baz %}").text, "string");
  });
});

/* ================= 数据仓储行为 ================= */
suite("services / 模型与统计", () => {
  test("说说的图片 JSON、隐私过滤、点赞计数", async () => {
    const app = await makeApp("notes");
    try {
      const n1 = await saveNote(app.store, null, { content: "公开", images: ["https://a/1.png", "", "https://a/2.png"], privacy: 0, top: true });
      await saveNote(app.store, null, { content: "私密", privacy: 1 });
      const pub = await listNotes(app.store, { includePrivate: false });
      eq(pub.length, 1);
      eq(pub[0].images.length, 2);
      eq(pub[0].top, true);
      const all = await listNotes(app.store, { includePrivate: true });
      eq(all.length, 2);
      const { listNotes: ln } = await import("../src/core/models.js");
      const withCount = await ln(app.store);
      eq(typeof withCount[0].comment_count, "number");
      void n1;
    } finally {
      await dispose(app);
    }
  });
  test("友链分组", async () => {
    const app = await makeApp("links");
    try {
      await saveLink(app.store, null, { name: "A", url: "https://a", group_name: "朋友" });
      await saveLink(app.store, null, { name: "B", url: "https://b", group_name: "前辈" });
      await saveLink(app.store, null, { name: "C", url: "https://c", group_name: "朋友", status: "hidden" });
      const { items, groups } = await listLinks(app.store, { status: "active" });
      eq(items.length, 2);
      eq(groups.map((g) => g.name).sort().join(","), "前辈,朋友");
      eq(groups.find((g) => g.name === "朋友").links.length, 1);
    } finally {
      await dispose(app);
    }
  });
  test("统计口径：草稿不计入已发布，字数与浏览聚合", async () => {
    const app = await makeApp("stats");
    try {
      const { savePost } = await import("../src/core/models.js");
      await savePost(app.store, null, { kind: "post", title: "已发布", content: "你好 world", status: "publish" });
      const d = await savePost(app.store, null, { kind: "post", title: "草稿", content: "内容", status: "draft" });
      await savePost(app.store, null, { kind: "page", title: "关于", content: "页面内容", status: "publish" });
      const st = await statsOf(app.store);
      eq(st.posts, 1);
      eq(st.drafts, 1);
      eq(st.pages, 1);
      eq(st.words, 7, "文章 + 页面的已发布字数都应计入");
      ok(d.id);
    } finally {
      await dispose(app);
    }
  });
  test("自定义字段（meta）以 JSON 保存且可回读", async () => {
    const app = await makeApp("meta");
    try {
      const { savePost } = await import("../src/core/models.js");
      const p = await savePost(app.store, null, { kind: "post", title: "带 meta", content: "x", meta: { cover: "https://c/1.png", custom: 42 } });
      eq(p.meta.custom, 42);
      const again = await app.store.posts.findOne({ id: p.id });
      eq(JSON.parse(again.meta).cover, "https://c/1.png");
    } finally {
      await dispose(app);
    }
  });
});

/* ================= 缓存 ================= */
suite("services / 缓存", () => {
  test("未启用 Redis 时使用内存缓存并可计数", async () => {
    const { Cache } = await import("../src/services/cache.js");
    const c = new Cache(fakeSettings({ "redis.enabled": false, "redis.url": "" }));
    await c.init();
    const info = await c.info();
    eq(info.driver, "memory");
    eq(await c.get("x"), null);
    await c.set("x", { a: 1 }, 60);
    eq((await c.get("x")).a, 1);
    eq(await c.incr("n", 60), 1);
    eq(await c.incr("n", 60), 2);
    await c.del("x");
    eq(await c.get("x"), null);
  });
  test("过期条目不再返回", async () => {
    const { Cache } = await import("../src/services/cache.js");
    const c = new Cache(fakeSettings({ "redis.enabled": false }));
    await c.set("k", 1, 0.02);
    await new Promise((r) => setTimeout(r, 40));
    eq(await c.get("k"), null);
  });
  test("URL 存在但未启用 -> 不建立连接", async () => {
    const { Cache } = await import("../src/services/cache.js");
    const c = new Cache(fakeSettings({ "redis.enabled": false, "redis.url": "redis://127.0.0.1:1" }));
    const r = await c.init();
    eq(r.ok, false);
    eq((await c.info()).driver, "memory");
  });
  test("启用 Redis 但地址不可达 -> 优雅降级为内存", async () => {
    const { Cache } = await import("../src/services/cache.js");
    const c = new Cache(fakeSettings({ "redis.enabled": true, "redis.url": "redis://127.0.0.1:1/0" }));
    const r = await c.init();
    eq(r.ok, false);
    ok(r.reason, "应给出失败原因");
    await c.set("k", 5, 30);
    eq(await c.get("k"), 5);
  });
});

/* ================= 平台对象存储环境变量识别 ================= */
suite("services / 云环境变量", () => {
  test("Neon 注入的 AWS_* 系列可被识别", async () => {
    const { detectObjectStorage } = await import("../src/services/cloud-env.js");
    const r = detectObjectStorage({
      AWS_ENDPOINT_URL_S3: "https://aws-neon-endpoint.s3.amazonaws.com",
      AWS_ACCESS_KEY_ID: "AKIA1",
      AWS_SECRET_ACCESS_KEY: "sk-1",
      AWS_REGION: "us-east-2",
      NEON_BUCKET_UPLOADS: "uploads",
    });
    eq(r.found, true, r.note);
    eq(r.values.bucket, "uploads");
    eq(r.values.key, "AKIA1");
    has(r.note, "AWS_ACCESS_KEY_ID");
  });

  test("NEKOLOG_S3_* 显式配置优先于平台变量", async () => {
    const { detectObjectStorage } = await import("../src/services/cloud-env.js");
    const r = detectObjectStorage({
      AWS_ACCESS_KEY_ID: "平台",
      AWS_SECRET_ACCESS_KEY: "平台",
      NEKOLOG_S3_BUCKET: "我的桶",
      NEKOLOG_S3_KEY: "我的",
      NEKOLOG_S3_SECRET: "我的密钥",
      NEKOLOG_S3_ENDPOINT: "https://cos.ap-guangzhou.myqcloud.com",
      NEKOLOG_S3_REGION: "ap-guangzhou",
    });
    eq(r.found, true);
    eq(r.values.bucket, "我的桶");
    eq(r.values.endpoint, "https://cos.ap-guangzhou.myqcloud.com");
    eq(r.values.key, "我的");
  });

  test("只有半边配置时判为未配置（不拼出坏状态）", async () => {
    const { detectObjectStorage } = await import("../src/services/cloud-env.js");
    const a = detectObjectStorage({ AWS_ACCESS_KEY_ID: "x", AWS_SECRET_ACCESS_KEY: "y" });
    eq(a.found, false);
    has(a.missing.join(","), "bucket");
    const b = detectObjectStorage({ NEKOLOG_S3_BUCKET: "only-bucket" });
    eq(b.found, false);
    has(b.missing.join(","), "key");
    has(b.note, "neon deploy");
    const c = detectObjectStorage({});
    eq(c.found, false);
  });

  test("R2 端点会被标注，describe 给出不含密钥的摘要", async () => {
    const { describeObjectStorage } = await import("../src/services/cloud-env.js");
    const settings = { get: (k) => ({ "storage.bucket": "", "storage.public_base": "" })[k] ?? "" };
    const d = describeObjectStorage(
      {
        R2_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
        R2_BUCKET: "img",
        R2_ACCESS_KEY_ID: "AKIA-SUPER-SECRET-VALUE",
        R2_SECRET_ACCESS_KEY: "sk-SUPER-SECRET-VALUE",
      },
      settings
    );
    eq(d.found, true);
    has(d.note, "R2");
    // 自检面板只应暴露"来源变量名"，绝不能带出密钥本身
    notHas(JSON.stringify(d.sources), "SUPER-SECRET", "sources 只能记录变量名");
    notHas(d.note, "sk-SUPER-SECRET", "note 不得含密钥");
    eq(d.publicBase, "https://acct.r2.cloudflarestorage.com/img");
  });
});
