#!/usr/bin/env node
// 把 mdui 打成可自托管的两个静态文件，供前台/后台按需引用。
// 自托管是硬要求：项目已确立「零字体外链、零 CDN」的原则，UI 库同理。
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public"); // 实际文件放在 public/ 下，/_nk/ 只是 virtual 前缀
const pkgDir = join(root, "node_modules", "mdui");
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

if (!existsSync(pkgDir)) {
  console.error("✗ 未安装 mdui：npm i -D mdui");
  process.exit(1);
}
await mkdir(out, { recursive: true });

let esbuild = null;
try {
  esbuild = await import("esbuild");
} catch {
  console.error("✗ esbuild 不可用，无法生成 mdui 包");
  process.exit(1);
}

const r = await esbuild.build({
  entryPoints: [join(root, "src", "ui", "entry.js")],
  outfile: join(out, "mdui.js"),
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: false,
  legalComments: "none",
  logLevel: "error",
});
if (r?.errors?.length) {
  console.error("✗ mdui 打包失败");
  process.exit(1);
}

// mdui 的字体只用于 Material Icons；我们保留内置 SVG 精灵，因此不复制任何字体外链
const css = await readFile(join(pkgDir, "mdui.css"), "utf8");
await writeFile(join(out, "mdui.css"), css, "utf8");

const js = await stat(join(out, "mdui.js"));
const cx = await stat(join(out, "mdui.css"));
console.log(`已生成 public/_nk/mdui.js (${kb(js.size)}) · mdui.css (${kb(cx.size)})`);
console.log("  组件按需引入清单：见 src/ui/entry.js");
