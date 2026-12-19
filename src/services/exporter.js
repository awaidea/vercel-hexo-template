// NekoLog / services / exporter.js
// 把内容还原成 Hexo 兼容的 Markdown 包（front-matter 复原，含迁移时保留的 meta.hexo）。

import { dumpFrontmatter, iso } from "../core/util.js";
import { writeZip } from "./importer.js";

export async function toMarkdownEntries(app) {
  const posts = await app.store.db.all("SELECT * FROM `nk_posts` ORDER BY `date` ASC");
  const terms = await termsMap(app);
  const entries = [];
  for (const p of posts) {
    const meta = parseMeta(p.meta);
    const base = meta.hexo && typeof meta.hexo === "object" ? { ...meta.hexo } : {};
    delete base.layout_preset;
    const fm = {
      ...base,
      title: p.title,
      date: p.date,
      updated: p.updated_at || p.date,
      tags: (terms.get(p.id)?.tag || []).map((t) => t.name),
      categories: (terms.get(p.id)?.category || []).map((t) => t.name),
      comment: Number(p.allow_comment) !== 0,
      _nekolog: { id: p.id, slug: p.slug, status: p.status, views: Number(p.views) || 0, color: p.color || undefined, sticky: Number(p.sticky) === 1 || undefined },
    };
    for (const [k, v] of Object.entries(fm)) if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) delete fm[k];
    const name = p.kind === "page" ? `pages/${p.slug}/index.md` : `${p.slug}.md`;
    const body = String(p.content || "");
    entries.push({ name: `source/${name}`, text: dumpFrontmatter(fm) + "\n" + body + "\n" });
  }
  entries.push({ name: "NEKOLOG_EXPORT.md", text: readme(app, posts.length) });
  return entries;
}

export async function buildMarkdownZip(app) {
  const entries = await toMarkdownEntries(app);
  return writeZip(entries);
}

async function termsMap(app) {
  const rows = await app.store.db.all(
    "SELECT pt.`post_id` AS post_id, t.`name` AS name, t.`slug` AS slug, t.`kind` AS kind FROM `nk_post_terms` pt JOIN `nk_terms` t ON t.`id` = pt.`term_id`"
  );
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.post_id)) map.set(r.post_id, { tag: [], category: [] });
    map.get(r.post_id)[r.kind]?.push({ name: r.name, slug: r.slug });
  }
  return map;
}
const parseMeta = (v) => {
  try {
    return typeof v === "string" ? JSON.parse(v || "{}") : v || {};
  } catch {
    return {};
  }
};
const readme = (app, n) => `# NekoLog 导出包

- 导出时间：${iso(new Date())}
- 内容条数：${n}（文章 + 页面）
- 目录结构与 Hexo 一致：\`source/_posts/*.md\`、\`source/pages/<slug>/index.md\`
- front-matter 中尽量还原了原字段（含从 Hexo 迁移时保留在 \`meta.hexo\` 的部分）
- \`_nekolog\` 段是 NekoLog 的元数据，回导 Hexo 可忽略

把 \`source/\` 覆盖到你的 Hexo \`source/\` 即可继续用 Hexo 构建。
`;
