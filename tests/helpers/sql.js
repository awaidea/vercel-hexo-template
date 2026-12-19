// NekoLog / tests / helpers / sql.js
// 把数据层的 SQL 构造函数以纯函数形式暴露给测试（无数据库即可断言方言差异）

import { createStatements, translate, upsertStatement, dialectOf } from "../../src/core/db.js";

export { translate, createStatements, dialectOf };

export function upsertSqlFor(dialect, table, keys, pk) {
  const row = Object.fromEntries(keys.map((k) => [k, null]));
  return upsertStatement(dialect, table, row, pk);
}

/** 各方言的列类型映射，断言 schema 不会产出非法类型 */
export const TYPE_MAPS = {
  sqlite: { id: "TEXT", text: "TEXT", long: "TEXT", int: "INTEGER", bool: "INTEGER", ts: "TEXT" },
  pg: { id: "VARCHAR(64)", text: "TEXT", long: "TEXT", int: "BIGINT", bool: "INTEGER", ts: "VARCHAR(32)" },
  mysql: { id: "VARCHAR(64)", text: "VARCHAR(512)", long: "LONGTEXT", int: "BIGINT", bool: "TINYINT", ts: "VARCHAR(32)" },
};
