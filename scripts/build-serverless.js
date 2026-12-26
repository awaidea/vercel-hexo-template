// NekoLog / scripts / build-serverless.js
// 组装无服务器输出目录 dist/。两个平台的静态根语义不同，因此产物形态分开，
// 且**绝不把应用源码放进静态根**（否则会被平台当成可下载/可列目录的静态文件）：
//   --target=makers （默认，EdgeOne Makers）
//     dist/_nk/**                     静态资源，边缘直出
//     dist/cloud-functions/[[default]].js  捕获全部动态路由
//     dist/cloud-functions/index.js        让 / 也进函数（否则静态根会返回目录清单）
//     dist/cloud-functions/lib/**          应用源码（平台按"辅助模块"复制，不注册路由、不对外暴露）
//     dist/package.json                运行期依赖
//   --target=vercel
//     dist/_nk/**                     静态资源；函数与源码由仓库根的 api/ + functions.includeFiles 提供
//   --with-deps 会把 node_modules 一起放进产物，供"直接上传"模式使用。

import { cp, mkdir, readFile, readdir, rm, writeFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = process.env.NEKOLOG_OUTPUT_DIR ? resolve(process.env.NEKOLOG_OUTPUT_DIR) : join(root, "dist");
const target = (() => {
  const i = process.argv.findIndex((a) => a === "--target" || a.startsWith("--target="));
  if (i === -1) return "makers";
  const a = process.argv[i];
  return a.includes("=") ? a.split("=")[1] : process.argv[i + 1];
})();

const STATIC_ASSETS = ["site.css", "site.js", "comments.js", "admin.css", "admin.js", "icons.svg"];
// 由 npm run ui 生成，未生成时跳过（只有 theme.ui_lib=mdui 才会被引用）
const OPTIONAL_ASSETS = ["mdui.css", "mdui.js", "admin-islands.js"];
const ALL_ASSETS = [...STATIC_ASSETS, ...OPTIONAL_ASSETS];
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
  const missing = [];
  let bundled = false;

  // 1) 静态资源（两个平台都在静态根，边缘直出）
  for (const name of [...STATIC_ASSETS, ...OPTIONAL_ASSETS]) {
    const from = join(root, "public", name);
    if (!(await exists(from))) {
      if (!OPTIONAL_ASSETS.includes(name)) missing.push(`public/${name}`);
      continue;
    }
    await cp(from, join(out, "_nk", name));
  }

  if (target === "makers") {
    // 2) Makers：把函数与其依赖 bundle 成**单个文件**。
    //    函数目录放在仓库根（与官方模板一致），静态输出 dist 里只有 _nk/*，
    //    这样源码与函数代码都不会出现在可被静态访问/列目录的位置。
    const fns = process.env.NEKOLOG_FUNCTIONS_DIR ? resolve(process.env.NEKOLOG_FUNCTIONS_DIR) : join(root, ".build-functions");
    await mkdir(fns, { recursive: true });
    // 必须先清掉上一次生成的 bundle：留着旧文件时，一旦 esbuild 没跑起来（依赖被裁、
    // 版本不匹配等），下面只是把**陈旧产物**复制进 dist，部署出去的仍是旧代码，
    // 而构建日志看着一切正常。清掉后要么产出新 bundle，要么直接失败。
    for (const stale of ["index.js", "[[default]].js"]) await rm(join(fns, stale), { force: true });
    await rm(join(fns, "lib"), { recursive: true, force: true });    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    const externals = [
      ...Object.keys(pkg.dependencies || {}),
      ...Object.keys(pkg.optionalDependencies || {}),
      "node:sqlite",
    ];
    // 静态资源指纹：/_nk/* 下发 immutable 一年缓存，URL 必须随内容变化，
    // 否则改版后老访客永远拿不到新的 site.css / comments.js。
    let buildId = "";
    try {
      const nh = createHash("sha1");
      const nkDir = join(out, "_nk");
      for (const ent of (await readdir(nkDir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!ent.isFile()) continue;
        const buf = await readFile(join(nkDir, ent.name));
        nh.update(`${ent.name}:`).update(buf).update("\n");
      }
      buildId = nh.digest("hex").slice(0, 10);
    } catch {
      buildId = "";
    }

    const entries = { "index.js": "cloud-functions/index.js", "[[default]].js": "cloud-functions/[[default]].js" };
    try {
      const esbuild = await import("esbuild");
      for (const [file, entry] of Object.entries(entries)) {
        const from = join(root, entry);
        if (!(await exists(from))) {
          missing.push(entry);
          continue;
        }
        const r = await esbuild.build({
          define: { "process.env.NEKOLOG_BUILD_ID": JSON.stringify(buildId) },
          entryPoints: [from],
          outfile: join(fns, file),
          bundle: true,
          format: "esm",
          platform: "node",
          target: "node22",
          external: externals,
          splitting: false,
          sourcemap: false,
          legalComments: "none",
          logLevel: "error",
          // 运行时动态 import 的驱动必须留在 node_modules，不能被打进 bundle
          banner: { js: "/* NekoLog cloud function bundle */" },
        });
        if (r?.errors?.length) missing.push(`esbuild ${file}`);
      }
      bundled = true;
    } catch (err) {
      console.log(`  ⚠ esbuild 不可用（${String(err.message || err).slice(0, 60)}），退回拷贝源码目录`);
    }
    if (!bundled) {
      await mkdir(join(fns, "lib"), { recursive: true });
      for (const dir of SRC_DIRS) {
        const from = join(root, "src", dir);
        if (await exists(from)) await cp(from, join(fns, "lib", dir), { recursive: true });
        else missing.push(`src/${dir}`);
      }
      const bridge = (file) =>
        writeFile(
          join(fns, file),
          [
            `// NekoLog / cloud-functions / ${file}`,
            "// 由 scripts/build-serverless.js 生成：把动态请求交给同一套应用内核。",
            'import { onRequest } from "./lib/entries/makers.js";',
            "",
            "export default onRequest;",
            "export { onRequest };",
            "",
          ].join("\n"),
          "utf8"
        );
      await bridge("[[default]].js");
      await bridge("index.js");
    }

    await writeFile(
      join(out, "package.json"),
      JSON.stringify(
        {
          name: `${pkg.name}-makers`,
          version: pkg.version,
          private: true,
          type: "module",
          engines: pkg.engines,
          dependencies: pkg.dependencies,
          optionalDependencies: pkg.optionalDependencies,
        },
        null,
        2
      ) + "\n",
      "utf8"
    );
    // 仓库根的 edgeone.json 面向 Git 构建；上传的产物目录已经构建完毕，
    // 必须去掉 buildCommand，否则平台会在只有静态产物的目录里执行构建脚本并失败。
    if (await exists(join(root, "edgeone.json"))) {
      const cfg = JSON.parse(await readFile(join(root, "edgeone.json"), "utf8"));
      delete cfg.buildCommand;
      // 上传目录本身就是产物根，不能再指向子目录 dist（否则平台找 dist/dist 会失败）。
      cfg.outputDirectory = "./";
      await writeFile(join(out, "edgeone.json"), JSON.stringify(cfg, null, 2) + "\n", "utf8");
    }
    // 函数入口必须始终进入 dist：我们部署时上传的就是这个目录。
    // 以前这里由 NEKOLOG_INLINE_FUNCTIONS=1 控制，漏传该变量就会产出一份
    // 「只有静态资源、没有函数」的包，平台侧表现为全站 404，而构建却是 0 退出码。
    await mkdir(join(out, "cloud-functions"), { recursive: true });
    for (const f of ["index.js", "[[default]].js"]) {
      if (await exists(join(fns, f))) await cp(join(fns, f), join(out, "cloud-functions", f));
    }

  } else if (target === "vercel") {
    // 3) Vercel：静态输出只有资源；函数由仓库根 api/ + functions.includeFiles 携带源码
    const check = join(root, "api", "index.js");
    if (!(await exists(check))) missing.push("api/index.js");
  } else {
    console.error(`未知 target: ${target}（可用 makers / vercel）`);
    process.exit(2);
  }

  // 4) 可选：把运行期依赖打进产物，供"直接上传"场景
  const withDeps = process.argv.includes("--with-deps");
  let copiedDeps = false;
  if (withDeps) {
    const modules = join(root, "node_modules");
    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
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
      missing.push("node_modules（先 npm install 再用 --with-deps）");
    }
  }

  const files = await listFiles(out);
  console.log(`NekoLog 无服务器产物已就绪（target=${target}）：${out}`);
  console.log(`  文件 ${files.length} 个${copiedDeps ? "（含 node_modules）" : "（依赖由平台按 package.json 安装）"}`);
  console.log(`  静态 /_nk/*：${ALL_ASSETS.filter((n) => existsSync(join(out, "_nk", n))).join(", ")}`);
  if (target === "makers") console.log(`  函数：cloud-functions/{index,[[default]]}.js${bundled ? "（已 bundle 为单文件，产物不含源码）" : "（含 lib 源码，建议改用 Git 仓库部署）"}`);
  else console.log("  函数：仓库根 api/index.js（源码经 functions.includeFiles 打入）");

  // 5) 自检：源码与凭证不得出现在静态根可访问位置
  // 源码与凭证绝不应出现在产物里（node_modules 仅在 --with-deps 时才有，属预期）
  const leaks = files.filter(
    (f) =>
      /^src\//.test(f) ||
      /^api\/.+\.js$/.test(f) && target === "makers" ||
      /^cloud-functions\/lib\//.test(f) ||
      (/^cloud-functions\//.test(f) && !/^cloud-functions\/(index|\[\[default\]\])\.js$/.test(f)) ||
      /(^|\/)(\.env|\.neon|\.testrun)(\/|$)/.test(f) ||
      /(^|\/)config\.json$/.test(f) ||
      /\/(core|services|views|routes)\/[\w-]+\.js$/.test(f)
  );
  if (leaks.length) {
    console.log(`  ⚠ 静态根/产物中存在不该暴露的文件：${leaks.slice(0, 6).join(", ")}`);
    process.exitCode = 1;
  }
  if (target === "makers") {
    // 构建完整性校验：bundle 必须比源码新，并且确实打进了当前源码里的标记串。
    // 否则宁可让构建失败，也不要发布一份“看起来成功、其实是旧代码”的产物。
    try {
      const newest = async (dir) => {
        let n = 0;
        for (const ent of await readdir(dir, { withFileTypes: true })) {
          if (ent.name === "node_modules" || ent.name.startsWith(".")) continue;
          const f = join(dir, ent.name);
          n = Math.max(n, ent.isDirectory() ? await newest(f) : (await stat(f)).mtimeMs);
        }
        return n;
      };
      const srcM = await newest(join(root, "src"));
      for (const f of ["index.js", "[[default]].js"]) {
        const pth = join(out, "cloud-functions", f);
        if (!(await exists(pth))) continue;
        const st = await stat(pth);
        const text = await readFile(pth, "utf8");
        if (st.mtimeMs < srcM) {
          missing.push(`cloud-functions/${f} 早于源码（陈旧产物，请检查 esbuild 是否可用）`);
        }
        if (!text.includes("nekolog:makers")) {
          missing.push(`cloud-functions/${f} 不含当前源码标记（疑似旧产物）`);
        }
      }
    } catch {
      /* 校验本身失败不应阻断构建 */
    }
  }

  // 结构性校验：没有函数入口就不要产出“看起来成功”的部署包
  if (target === "makers") {
    for (const f of ["index.js", "[[default]].js"]) {
      if (!(await exists(join(out, "cloud-functions", f)))) {
        missing.push(`dist/cloud-functions/${f}`);
      }
    }
  }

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
