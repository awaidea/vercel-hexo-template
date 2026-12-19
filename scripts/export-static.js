#!/usr/bin/env node
// NekoLog / scripts / export-static.js
// CLI：node scripts/export-static.js [输出目录]
// 用于 WindRelease 式部署——静态产物交给边缘托管，动态接口指向已部署的后端。
// 与常驻服务不同：CLI 必须读取安装时写下的配置文件，否则会退回到默认路径而开到一个空库
import { readConfigFile } from "../src/core/app.js";
import { createApp } from "../src/core/app.js";
import { exportStatic } from "../src/services/static-export.js";

const dir = process.argv[2] || process.env.NEKOLOG_EXPORT_DIR || "dist";
try {
  const fileCfg = readConfigFile().db || {};
  const db =
    process.env.NEKOLOG_DB_URL?.trim() || fileCfg.url
      ? { dialect: process.env.NEKOLOG_DB_DIALECT || fileCfg.dialect, url: process.env.NEKOLOG_DB_URL?.trim() || fileCfg.url }
      : { dialect: "sqlite", url: "", path: fileCfg.path || "./data/nekolog.db" };
  const app = await createApp({ db });
  app._cliConfig = db;
  const r = await exportStatic(app, { dir });
  console.log(`\n  NekoLog 静态导出完成`);
  console.log(`  目录 ${r.outDir}`);
  console.log(`  文件 ${r.count} · 页面 ${r.html} · 数据快照 ${r.data}`);
  if (r.errors.length) console.log(`  警告 ${r.errors.length} 项：${r.errors.slice(0, 6).join("; ")}`);
  console.log(`\n  部署：把该目录交给 EdgeOne Pages / Vercel 静态托管；评论等接口地址来自设置项 site.api_base\n`);
  process.exit(0);
} catch (err) {
  console.error("导出失败：", err.message);
  process.exit(1);
}
