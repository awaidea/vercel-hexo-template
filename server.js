// NekoLog / server.js
// 本地 / 容器入口：node server.js，端口取 PORT（默认 3000）。

import { createServer } from "node:http";
import { getApp } from "./src/core/app.js";
import { dispatch } from "./src/core/http.js";

const port = Number(process.env.PORT || 3000);

export async function handle(req, res) {
  try {
    const app = await getApp();
    await dispatch(app, req, res);
  } catch (err) {
    console.error("[nekolog] 请求处理失败", err);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end(`NekoLog 启动失败：${String(err.message || err).slice(0, 400)}\n\n请检查数据库配置（环境变量 NEKOLOG_DB_URL 或 data/nekolog.config.json），或访问 /setup 运行安装向导。`);
    }
  }
}

if (process.env.NEKOLOG_ENTRY !== "false") {
  const server = createServer(handle);
  server.listen(port, () => {
    console.log(`\n  NekoLog 已启动  http://localhost:${port}\n  未完成安装时会自动进入 /setup 向导\n`);
  });
  const bye = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on("SIGINT", bye);
  process.on("SIGTERM", bye);
}
