// NekoLog / tests / helpers / app.js
// 为每个测试组建立独立的临时数据库应用实例（sqlite），避免用例互相污染。

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/core/app.js";

// 这些变量会把应用指向外部数据库，测试期间必须屏蔽，否则用例会互相/对真实库串数据
const DB_ENVS = ["NEKOLOG_DB_URL", "NEKOLOG_DB_DIALECT", "NEKOLOG_DB_TOKEN", "DATABASE_URL", "POSTGRES_URL", "PRISMA_DATABASE_URL", "SUPABASE_DB_URL", "TIDB_URL", "MYSQL_URL", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "VERCEL", "AWS_LAMBDA_FUNCTION_VERSION"];

export async function makeApp(tag = "t") {
  const dir = await mkdtemp(join(tmpdir(), `nk-${tag}-`));
  // 每个实例拥有独立的数据目录与配置文件，避免污染仓库或互相串数据
  const saved = { data: process.env.NEKOLOG_DATA, cfg: process.env.NEKOLOG_CONFIG };
  for (const k of DB_ENVS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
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
    for (const [k, v] of Object.entries(app._restoreEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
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
