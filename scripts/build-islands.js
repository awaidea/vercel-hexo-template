#!/usr/bin/env node
// 把 MUI 岛的客户端入口打成 public/admin-islands.js（服务端渲染不需要它）。
// 之所以单独打包而不是走 npm 依赖：Makers 上只装 dependencies，React/MUI 是构建期依赖。
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public");
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

if (!existsSync(join(root, "node_modules/react")) || !existsSync(join(root, "node_modules/@mui/material"))) {
  console.log("· 跳过 admin-islands：未安装 react/@mui（可选依赖，缺失时 /admin/next 自动退回原后台）");
  process.exit(0);
}

const esbuild = await import("esbuild");
const r = await esbuild.build({
  entryPoints: [join(root, "src", "ui", "boot.js")],
  outfile: join(out, "admin-islands.js"),
  bundle: true,
  format: "esm",
  target: "es2020",
  minify: true,
  sourcemap: false,
  legalComments: "none",
  logLevel: "error",
  define: { "process.env.NODE_ENV": '"production"' },
});
if (r?.errors?.length) {
  console.error("✗ admin-islands 打包失败");
  process.exit(1);
}
const st = await stat(join(out, "admin-islands.js"));
console.log(`已生成 public/admin-islands.js (${kb(st.size)} / gzip ${kb(gzipSync(await readFile(join(out, "admin-islands.js"))).length)})`);
