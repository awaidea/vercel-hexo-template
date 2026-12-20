#!/usr/bin/env node
// NekoLog / scripts / build-icons.js
// 由 src/views/icons.js 生成 public/icons.svg（内置线性图标精灵，零外链、零字体依赖），
// 并巡检源码引用的图标名，报告未定义项（未定义会退化为通用点，而不是空白或乱码）。
// 改图标只需改 src/views/icons.js 然后 `npm run icons`。

import { writeFile } from "node:fs/promises";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ICONS, ALIAS, buildSpriteFile } from "../src/views/icons.js";

// 前端 nkIcon() 不走别名表，引用名必须与 symbol id 完全一致，构建期硬校验见下方。

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "public", "icons.svg");
const svg = buildSpriteFile();

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".git", ".testrun", "dist"].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
};

const seen = new Set();
// 前端 nkIcon() 直接拼出 #nk-i-<name>，不经过别名表 —— 别名名在服务端模板可用，
// 在浏览器里只会得到空白图标。单独收集 public/ 下的引用名做硬校验。
const clientNames = new Set();
// 只扫描参与渲染的源码目录，脚本与测试里的字面量不算引用
const sources = ["src", "public"].flatMap((d) => walk(join(root, d)));
for (const p of sources) {
  const text = readFileSync(p, "utf8");
  for (const m of text.matchAll(/\bicon(?:Tag)?\(\s*"([a-z_0-9]+)"/g)) seen.add(m[1]);
  for (const m of text.matchAll(/\bnkIcon\("([a-z_0-9]+)"/g)) {
    seen.add(m[1]);
    if (p.includes("/public")) clientNames.add(m[1]);
  }
  for (const m of text.matchAll(/icon:\s*"([a-z_0-9]+)"/g)) seen.add(m[1]);
  for (const m of text.matchAll(/class="ms[^"]*"[^>]*>\s*([a-z_0-9]+)\s*</g)) seen.add(m[1]);
}
seen.delete("");

const dangling = Object.entries(ALIAS).filter(([, to]) => !ICONS[to]).map(([from]) => from);
const missing = [...seen].filter((n) => !ICONS[n] && !ICONS[ALIAS[n]]).sort();

await writeFile(target, svg, "utf8");
console.log(`已生成 public/icons.svg · 字形 ${Object.keys(ICONS).length} 个 · ${(svg.length / 1024).toFixed(1)} KB`);
const clientBad = [...clientNames].filter((n) => !ICONS[n]).sort();
if (clientBad.length) {
  console.error(`✗ 前端 nkIcon 引用了别名或不存在的图标：${clientBad.join(", ")}（客户端不解析别名，会显示空白）`);
  process.exit(1);
}
console.log(`源码引用 ${seen.size} 个图标名（其中前端直接引用 ${clientNames.size} 个）`);
if (dangling.length) console.log(`⚠ 别名指向缺失：${dangling.join(", ")}`);
if (missing.length) console.log(`⚠ 未定义（将显示通用点）：${missing.join(", ")}`);
if (!dangling.length && !missing.length) console.log("✓ 图标引用全部有对应字形");
