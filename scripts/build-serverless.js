#!/usr/bin/env node
// NekoLog / scripts / build-serverless.js
// 组装 Vercel / EdgeOne Makers 的输出目录 dist/：
//   dist/_nk/*            静态前端资源（平台侧优先命中，不进函数）
//   dist/cloud-functions/ Makers 云函数入口（[[default]] 捕获全部动态路由）
//   dist/api/             Vercel 的 Node 函数入口
//   dist/src/             应用源码（函数入口以相对路径引用）
//   dist/package.json     仅保留运行期依赖声明，平台据此安装 node_modules
//   dist/CNAME            设置了 site.cname 时写出，便于边缘托管绑域
// 注意：不做任何预渲染，SSR 由函数完成，因此主题、评论、后台都能即时生效。

import { cp, mkdir, readFile, readdir, rm, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = process.env.NEKOLOG_OUTPUT_DIR ? resolve(process.env.NEKOLOG_OUTPUT_DIR) : join(root, "dist");

const STATIC_ASSETS = ["site.css", "site.js", "comments.js", "admin.css", "admin.js", "icons.svg"];
const SRC_DIRS = ["core", "services", "views", "routes", "entries"];

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, "_nk"), { recursive: true });
  await mkdir(join(out, "cloud-functions"), { recursive: true });
  await mkdir(join(out, "api"), { recursive: true });
  await mkdir(join(out, "src"), { recursive: true });

  const missing = [];

  // 1) 静态资源
  for (const name of STATIC_ASSETS) {
    const from = join(root, "public", name);
    if (!(await exists(from))) {
      missing.push(`public/${name}`);
      continue;
    }
    await cp(from, join(out, "_nk", name));
  }

  // 2) 源码
  for (const dir of SRC_DIRS) {
    const from = join(root, "src", dir);
    if (await exists(from)) await cp(from, join(out, "src", dir), { recursive: true });
    else missing.push(`src/${dir}`);
  }

  // 3) 两个平台的入口
  const makersEntry = join(root, "cloud-functions", "[[default]].js");
  if (await exists(makersEntry)) await cp(makersEntry, join(out, "cloud-functions", "[[default]].js"));
  else missing.push("cloud-functions/[[default]].js");

  await writeFile(
    join(out, "api", "index.js"),
    '// NekoLog / Vercel 入口（Node 22 运行时）\nexport { default } from "../src/entries/vercel.js";\n',
    "utf8"
  );

  // 4) package.json：只保留运行期依赖，避免把 devDependencies 装进函数
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const deployPkg = {
    name: `${pkg.name}-serverless`,
    version: pkg.version,
    private: true,
    type: "module",
    engines: pkg.engines,
    dependencies: pkg.dependencies,
    optionalDependencies: pkg.optionalDependencies,
  };
  await writeFile(join(out, "package.json"), JSON.stringify(deployPkg, null, 2) + "\n", "utf8");

  // 5) 可选：把依赖树一起打进产物，供「直接上传 / makers deploy ./dist」这类
  //    不在平台侧执行 npm install 的场景使用
  const withDeps = process.argv.includes("--with-deps");
  let copiedDeps = false;
  if (withDeps) {
    const modules = join(root, "node_modules");
    if (await exists(modules)) {
      const names = [...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.optionalDependencies || {})];
      await mkdir(join(out, "node_modules"), { recursive: true });
      for (const name of names) {
        const from = join(modules, name);
        if (await exists(from)) {
          await cp(from, join(out, "node_modules", name), { recursive: true });
          copiedDeps = true;
        } else {
          missing.push(`node_modules/${name}`);
        }
      }
    } else {
      missing.push("node_modules（先 npm install 再 --with-deps）");
    }
  }

  // 6) CNAME / edgeone.json 同步到产物根，便于「直接上传」模式
  if (await exists(join(root, "edgeone.json"))) await cp(join(root, "edgeone.json"), join(out, "edgeone.json"));

  const files = await listFiles(out);
  console.log(`NekoLog 服务器less 产物已就绪：${out}`);
  console.log(`  文件 ${files.length} 个${copiedDeps ? "（含 node_modules）" : "（依赖交由平台按 package.json 安装）"}`);
  console.log(`  静态 /_nk/*：${STATIC_ASSETS.filter((n) => existsSync(join(out, "_nk", n))).join(", ")}`);
  console.log("  入口：cloud-functions/[[default]].js（Makers） · api/index.js（Vercel）");
  if (missing.length) {
    console.log(`  ⚠ 缺失：${missing.join(", ")}`);
    process.exitCode = 1;
  }
}

async function listFiles(dir, base = dir, acc = []) {
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) await listFiles(p, base, acc);
    else acc.push(p.slice(base.length + 1));
  }
  return acc;
}

await main();
