// NekoLog / services / hexo-tags.js
// 把 Hexo / Butterfly 的 tag plugins 转成等价 Markdown/HTML，实现"内容搬过来就能看"。
// 只处理有把握还原的标签；无法安全还原的（iframe、外部播放器）降级为可点击的引用块，
// 因为前台 HTML 白名单会剔除 script/iframe —— 静默丢内容比丢样式更糟。

import { iconTag } from "../views/icons.js";

/** note 类型 → 内置图标（原先依赖 Material 字体字形，现改为精灵引用） */
const NOTE_ICON = { warning: "warning", danger: "error", error: "error", success: "task_alt", info: "info", primary: "info", default: "article", faq: "info" };

/**
 * @param {string} md
 * @returns {{text:string, converted:string[], unknown:string[]}}
 */
export function convertHexoTags(md) {
  let text = String(md ?? "");
  const converted = [];
  const unknown = new Set();
  const hit = (n) => converted.includes(n) || converted.push(n);

  // note 提示块
  if (/{%\s*note\b/.test(text)) {
    hit("note");
    text = text.replace(
      /{%\s*note\s+([a-zA-Z-]+)?\s*([a-zA-Z-]+)?\s*%}([\s\S]*?){%\s*endnote\s*%}/g,
      (_, type = "default", style = "", inner = "") => {
        const kind = (type || "default").trim();
        return `\n<div class="hx-note hx-${kind}${style ? ` hx-${style.trim()}` : ""}">` 
          + `<span class="hx-note-ic">${iconTag(NOTE_ICON[kind] || "article")}</span>\n\n${inner.trim()}\n\n</div>\n`;
      }
    );
  }
  // 隐藏/折叠
  if (/{%\s*(hide|folding)\b/.test(text)) {
    hit("hide/folding");
    text = text
      .replace(/{%\s*hide\s*%}([\s\S]*?){%\s*endhide\s*%}/g, (_, inner) => `\n<details class="hx-hide"><summary>展开全部内容</summary>\n\n${inner.trim()}\n\n</details>\n`)
      .replace(
        /{%\s*folding\s+([^%]*)%}([\s\S]*?){%\s*endfolding\s*%}/g,
        (_, args, inner) => {
          const open = /open\s*:\s*true/i.test(args);
          const label = args.replace(/open\s*:\s*\w+/i, "").trim() || "点击展开";
          return `\n<details class="hx-fold"${open ? " open" : ""}><summary>${label.trim()}</summary>\n\n${inner.trim()}\n\n</details>\n`;
        }
      );
  }
  // 按钮 / 链接
  if (/{%\s*(btn|button|link|inlineLink)\b/.test(text)) {
    hit("btn/link");
    text = text
      .replace(/{%\s*(?:btn|button)\s+(\S+)\s+([^%]*?)\s*(?:[a-zA-Z-]+\s*)?%}/g, (_, url, label) => `<a class="hx-btn" href="${url.trim().replace(/^\/|\/$/g, "/")}">${(label || "链接").trim()}</a>`)
      .replace(/{%\s*(?:link|inlineLink)\s+([^%]*?)%}/g, (_, rest) => {
        const parts = rest.trim().split(/\s+/);
        return parts.length >= 2 ? `[${parts.slice(0, -1).join(" ")}](${parts.at(-1)})` : rest.trim();
      });
  }
  // 引用来源
  if (/{%\s*quot\b/.test(text)) {
    hit("quot");
    text = text.replace(/{%\s*quot\s+(\S+)\s+([^%]*?)%}([\s\S]*?){%\s*endquot\s*%}/g, (_, url, site, inner) => `\n> ${inner.trim()}\n>\n> —— [${site.trim() || url}](${url})\n`);
  }
  // 行内图片 / 资源标签
  if (/{%\s*(asset_img|asset_path|asset_link|inlineImg|gallery|image)\b/.test(text)) {
    hit("asset");
    text = text
      .replace(/{%\s*asset_img\s+(\S+)(?:\s+([^%]*?))?%}/g, (_, p, alt) => `![${(alt || "").trim()}](/${p.replace(/^\/+/, "")})`)
      .replace(/{%\s*inlineImg\s+(\S+)%}/g, "![]($1)")
      .replace(/{%\s*asset_path\s+(\S+)%}/g, "/$1")
      .replace(/{%\s*asset_link\s+(\S+)(?:\s+([^%]*?))?%}/g, (_, p, t) => `[${(t || p).trim()}](/${p.replace(/^\/+/, "")})`)
      .replace(/{%\s*(?:gallery|image)\s+[^%]*%}([\s\S]*?){%\s*end(?:gallery|image)\s*%}/g, (_, inner) => inner.trim());
  }
  // tabs
  if (/{%\s*tabs\b/.test(text)) {
    hit("tabs");
    text = text
      .replace(/{%\s*tabs[^%]*%}/g, "\n")
      .replace(/{%\s*endtabs\s*%}/g, "\n")
      .replace(/{%\s*tab\b([^%]*)%}/g, (_, a) => `\n### ${a.trim().replace(/^["']|["']$/g, "") || "标签页"}\n`);
  }
  // 无法安全内嵌的外链媒体 -> 引用块
  if (/{%\s*(iframe|bilibili|video|audio|talkings|mkApi)\b/.test(text)) {
    hit("media→link");
    text = text.replace(/{%\s*(iframe|bilibili|video|audio|talkings|mkApi)\b([^%]*)%}/g, (_, tag, args) => {
      const arg = args.trim().split(/\s+/)[0] || "#";
      const pretty = { iframe: "内嵌页面", bilibili: "Bilibili 视频", video: "视频", audio: "音频", talkings: "对话演示", mkApi: "接口演示" }[tag];
      const href = /^https?:|^\/\//.test(arg) ? arg : tag === "bilibili" ? `https://www.bilibili.com/video/${arg}` : arg;
      return `\n> ${pretty}（出于安全策略不直接内嵌 iframe）：[点此打开](${href})\n`;
    });
  }
  // 友链页标记
  if (/{%\s*flink\b/.test(text)) {
    hit("flink");
    text = text.replace(
      /{%\s*flink\b([^%]*)%}/g,
      (_, args) => `<div class="nekolog-flink" data-group="${String(args).trim().replace(/"/g, "")}"></div>`
    );
  }
  // 数学公式块
  text = text.replace(/{%\s*(math|katex)\b[^%]*%}([\s\S]*?){%\s*end\1\s*%}/g, (_, t, inner) => `\n$$\n${inner.trim()}\n$$\n`);

  // 其余未识别的 tag plugin：暴露为行内代码，避免输出成无意义的大括号文本
  text = text.replace(/{%\s*([a-zA-Z][\w-]*)[^%]*%}/g, (m, name) => {
    if (!converted.includes("cleaned:" + name)) {
      unknown.add(name);
      converted.push("cleaned:" + name);
    }
    return m;
  });

  return { text, converted, unknown: [...unknown] };
}

/** 渲染后：把被白名单剔除的 iframe 类内容标记出来，便于在后台提示 */
export function hexoTagSummary(md) {
  const found = new Set();
  const re = /{%\s*([a-zA-Z][\w-]*)/g;
  let m;
  while ((m = re.exec(String(md || "")))) {
    const name = m[1];
    if (/^end/i.test(name) || name === "tab") continue;
    found.add(name);
  }
  return [...found];
}
