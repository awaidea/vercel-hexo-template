#!/usr/bin/env node
// NekoLog / scripts / migrate.js
// 参考 WindRelease 的 migrations 流程：
//   npm run db:sql     -> 依据当前方言把建表/索引语句导出为 migrations/<dialect>_<version>.sql（可提交仓库、可交 DBA 审阅）
//   npm run db:migrate -> 直接对配置的数据库执行迁移（无需应用先起来）
import { writeFile, mkdir } from "node:fs/promises";
import { createDb, migrate, createStatements, dialectOf } from "../src/core/db.js";
import { SCHEMA_VERSION } from "../src/core/schema.js";

const mode = process.argv[2] || "migrate";
const url = String(process.env.NEKOLOG_DB_URL || "").trim();
const dialect = process.env.NEKOLOG_DB_DIALECT || (url ? dialectOf(url) : "sqlite");
const path = url || "./data/nekolog.db";

if (mode === "sql") {
  await mkdir("migrations", { recursive: true });
  const ddl = createStatements(dialect);
  const body = [
    `-- NekoLog schema v${SCHEMA_VERSION} · 方言 ${dialect}`,
    `-- 由 npm run db:sql 生成，请勿手改（改动请修改 src/core/schema.js 后重新导出）`,
    "",
    ...ddl.tables.map((t) => t.sql.replace(/`/g, dialect === "mysql" ? "`" : '"') + ";"),
    "",
    ...ddl.indexes.map((i) => i.sql.replace(/`/g, dialect === "mysql" ? "`" : '"') + ";"),
    "",
  ].join("\n");
  const file = `migrations/${String(SCHEMA_VERSION).padStart(4, "0")}_${dialect}.sql`;
  await writeFile(file, body, "utf8");
  console.log(`已导出 ${file}（${ddl.tables.length} 表 / ${ddl.indexes.length} 索引）`);
  process.exit(0);
}

try {
  const db = await createDb({ dialect, url: url || path, path });
  const r = await migrate(db);
  console.log(`迁移完成：${db.dialect} · v${r.from} → v${r.to} · ${r.tables.length} 张表`);
  await db.close?.();
  process.exit(0);
} catch (err) {
  console.error("迁移失败：", String(err.message).slice(0, 300));
  process.exit(1);
}
