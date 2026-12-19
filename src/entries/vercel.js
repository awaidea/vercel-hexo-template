// NekoLog / entries / vercel.js
// Vercel Node 运行时入口：api/index.js 转发到这里，路由用 catch-all 全量命中。

import { getApp } from "../core/app.js";
import { dispatch } from "../core/http.js";

export default async function handler(req, res) {
  try {
    const app = await getApp();
    await dispatch(app, req, res);
  } catch (err) {
    console.error("[nekolog:vercel]", err);
    if (!res.headersSent) {
      res.setStatusCode?.(500);
      res.setHeader?.("content-type", "text/plain; charset=utf-8");
      res.end?.(`NekoLog 初始化失败：${String(err.message || err).slice(0, 300)}`);
    }
  }
}
