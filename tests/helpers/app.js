// NekoLog / tests / helpers / app.js
// 为每个测试组建立独立的临时数据库应用实例（sqlite），避免用例互相污染。

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/core/app.js";

export async function makeApp(tag = "t") {
  const dir = await mkdtemp(join(tmpdir(), `nk-${tag}-`));
  // 每个实例拥有独立的数据目录与配置文件，避免污染仓库或互相串数据
  const saved = { data: process.env.NEKOLOG_DATA, cfg: process.env.NEKOLOG_CONFIG };
  process.env.NEKOLOG_DATA = join(dir, "data");
  process.env.NEKOLOG_CONFIG = join(dir, "nkc.json");
  const app = await createApp({ db: { dialect: "sqlite", path: join(dir, "data", "nekolog.db") } });
  app._tmpDir = dir;
  app._configPath = process.env.NEKOLOG_CONFIG;
  app._restoreEnv = saved;
  return app;
}

export async function dispose(app) {
  try {
    await app.db.close?.();
  } catch {
    /* 忽略 */
  }
  if (app._restoreEnv) {
    process.env.NEKOLOG_DATA = app._restoreEnv.data ?? "";
    process.env.NEKOLOG_CONFIG = app._restoreEnv.cfg ?? "";
  }
  if (app._tmpDir) await rm(app._tmpDir, { recursive: true, force: true }).catch(() => {});
}

/** 起一个本地桩服务（模拟 Worker / Akismet / 验证代理） */
export async function stubServer(handler) {
  const { createServer } = await import("node:http");
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const out = await handler({ url: req.url, method: req.method, body, headers: req.headers });
    // 返回 undefined 表示“不响应”，用于测试客户端超时分支
    if (out === undefined || out === null) return;
    res.writeHead(out.status || 200, { "content-type": "application/json" });
    res.end(typeof out.body === "string" ? out.body : JSON.stringify(out.body ?? {}));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}
