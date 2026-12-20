// NekoLog / core / db.js
// 多驱动数据访问层：node:sqlite / libsql / postgres / mysql。
// 统一使用 `?` 占位符与反引号标识符，写入前按方言翻译；时间戳存 ISO-8601 字符串（可字典序排序）。

import { DATABASE_SCHEMA, SCHEMA_VERSION } from "./schema.js";
import { uid } from "./util.js";

const PG_TYPE = { id: "VARCHAR(64)", key: "VARCHAR(150)", text: "VARCHAR(512)", long: "TEXT", int: "BIGINT", bool: "INTEGER", ts: "VARCHAR(32)" };
// TiDB 与 MySQL 一致：utf8mb4 下单索引键不得超过 3072 字节，因此参与索引的列一律用 key(150)
const MYSQL_TYPE = { id: "VARCHAR(64)", key: "VARCHAR(150)", text: "VARCHAR(512)", long: "LONGTEXT", int: "BIGINT", bool: "TINYINT", ts: "VARCHAR(32)" };
const SQLITE_TYPE = { id: "TEXT", text: "TEXT", long: "TEXT", int: "INTEGER", bool: "INTEGER", ts: "TEXT" };

const SCHEME_DIALECT = {
  postgres: "pg",
  postgresql: "pg",
  mysql: "mysql",
  mariadb: "mysql",
  tidb: "mysql",
  libsql: "libsql",
  file: "sqlite",
};

/** 由连接串推断方言；无协议头视为本地 SQLite 文件路径 */
export function dialectOf(input) {
  const raw = String(input || "").trim();
  const m = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw);
  if (m) {
    const scheme = m[1].toLowerCase();
    if (SCHEME_DIALECT[scheme]) return SCHEME_DIALECT[scheme];
    if (scheme === "http" || scheme === "https") return "libsql";
    return "sqlite";
  }
  if (/^file:/i.test(raw)) return "sqlite";
  return "sqlite";
}

/** 建立数据库连接并返回统一接口 */
/* 只读短缓存的写世代号：安装向导完成后应用会用新的数据库配置重建实例，
   若只在本实例内失效，旧实例仍可能返回写前的行。用一个进程级计数器，
   任何写操作都让它自增，跨实例也能立即失效。 */
let writeGen = 0;
function bumpWriteGen() {
  writeGen += 1;
}

export async function createDb(cfg = {}) {
  const dia = cfg.dialect || dialectOf(cfg.url);
  const driver = await loadDriver(dia, cfg);
  /* ---- 只读结果短缓存 ----
     一次渲染里，计数 / 术语 / 友链这类 SELECT 会被重复触发（实测首页 27 条 SQL 中近一半
     是重复的），而跨区域数据库单程就是几百毫秒，重复读直接变成首字节的秒数。
     缓存只作用于只读语句，任何写语句（含 upsert / delete / exec）立刻清空，
     因此「保存后马上再读」仍然拿到新值。NEKOLOG_READ_MEMO_MS=0 可关闭。 */
  const MEMO_MS = (() => {
    const v = Number(process.env.NEKOLOG_READ_MEMO_MS);
    return Number.isFinite(v) && v >= 0 ? v : 600;
  })();
  const memo = new Map();
  const isRead = (sql) => /^\s*(SELECT|WITH)\b/i.test(String(sql));
  const execSql = async (sql, params) => {
    if (!MEMO_MS || !isRead(sql)) {
      bumpWriteGen(); // 写操作：整个进程内的只读缓存立刻作废
      if (memo.size) memo.clear();
      return run(driver, dia, sql, params);
    }
    const k = `${sql}\u00b6${JSON.stringify(params ?? null)}`;
    const hit = memo.get(k);
    if (hit && hit.gen === writeGen && Date.now() - hit.at < MEMO_MS) return hit.raw;
    const raw = await run(driver, dia, sql, params);
    if (memo.size > 500) memo.clear();
    memo.set(k, { at: Date.now(), gen: writeGen, raw });
    return raw;
  };

  const db = {
    dialect: dia,
    driver,
    ready: true,
    version: 0,
    query: (sql, params) => execSql(sql, params), // -> { rows, changes }
    all: async (sql, params) => rows(await execSql(sql, params), dia),
    get: async (sql, params) => rows(await execSql(sql, params), dia)[0] || null,
    count: async (sql, params) => {
      const r = await db.get(sql, params);
      return Number(r?.n ?? r?.total ?? 0) || 0;
    },
    exec: (sql) => execSql(sql, []),
    /** 方言感知的存在则更新 */
    upsert: (table, row, pk) => {
      const keys = Object.keys(row);
      const cols = keys.map((k) => `\`${k}\``).join(", ");
      const ph = keys.map(() => "?").join(", ");
      const others = keys.filter((k) => k !== pk);
      const touch = others.length ? others : [pk];
      let sql = `INSERT INTO \`${table}\` (${cols}) VALUES (${ph})`;
      if (dia === "mysql") {
        sql += " ON DUPLICATE KEY UPDATE " + touch.map((k) => (k === pk ? `\`${k}\` = \`${k}\`` : `\`${k}\` = VALUES(\`${k}\`)`)).join(", ");
      } else {
        sql += ` ON CONFLICT (\`${pk}\`) DO UPDATE SET ` + touch.map((k) => `\`${k}\` = EXCLUDED.\`${k}\``).join(", ");
      }
      return execSql(sql, keys.map((k) => row[k]));
    },
    transaction: (fn) => withTransaction(driver, dia, fn),
    close: () => driver.close?.(),
  };

  return db;
}

async function loadDriver(dialect, cfg) {
  if (dialect === "sqlite") {
    let mod;
    try {
      mod = await import("node:sqlite");
    } catch (err) {
      // Vercel / Makers 等无 SQLite 内建模块、且磁盘只读：必须说人话并指向正确配置
      const e = dbError(
        "当前运行时没有 node:sqlite（或数据库文件不可写）。请在平台环境变量中配置 NEKOLOG_DB_URL，" +
          "填 Neon(PostgreSQL) / TiDB(MySQL) / Turso(libSQL) 连接串，或让应用运行在有可写磁盘的 Node ≥ 22 环境。" +
          `底层错误：${String(err.message || err).slice(0, 90)}`,
        503,
        "db_not_configured"
      );
      throw e;
    }
    const { DatabaseSync } = mod;
    const file = cfg.path || cfg.url || "./data/nekolog.db";
    await ensureDir(file);
    try {
      const handle = new DatabaseSync(file);
      return { kind: "sqlite", handle };
    } catch (err) {
      const e = dbError(`无法打开 SQLite 文件 ${file}（只读文件系统或缺少写权限）：${String(err.message || err).slice(0, 120)}`, 503, "db_not_writable");
      throw e;
    }
  }
  if (dialect === "libsql") {
    const mod = await importEq("@libsql/client");
    if (!mod) throw dbError("缺少依赖 @libsql/client，请先 npm i @libsql/client", 500, "missing_dependency");
    // Turso 的鉴权 token 常由平台单独注入（TURSO_AUTH_TOKEN），因此也读设置项与环境变量
    const token = cfg.authToken || cfg.token || process.env.NEKOLOG_DB_TOKEN || process.env.TURSO_AUTH_TOKEN || "";
    const client = mod.createClient({ url: cfg.url, authToken: String(token).trim() || undefined });
    return { kind: "libsql", client };
  }
  if (dialect === "pg") {
    const mod = await importEq("pg");
    if (!mod) throw dbError("缺少依赖 pg，请先 npm i pg", 500, "missing_dependency");
    // node-postgres 会忽略并警告 libpq 专有的 sslmode / channel_binding，
    // 因此必须自己翻译成 driver 选项，否则 Neon 强制 TLS 的连接会失败。
    const cleaned = normalizePgUrl(cfg.url);
    const forceOff = cfg.ssl === false || /^(0|false|disable)$/i.test(String(process.env.NEKOLOG_DB_SSL || ""));
    const useSsl = !forceOff && (Boolean(cfg.ssl) || Boolean(cleaned.sslmode) || needsTls(cleaned.url) || /^(1|true|require)$/i.test(String(process.env.NEKOLOG_DB_SSL || "")));
    const pool = new mod.Pool({
      connectionString: cleaned.url,
      max: Number(cfg.pool || 8),
      idleTimeoutMillis: Number(cfg.idle || 30000),
      connectionTimeoutMillis: Number(cfg.timeout || 10000),
      ssl: useSsl ? { rejectUnauthorized: cfg.sslStrict === true } : undefined,
      application_name: "nekolog",
    });
    return { kind: "pg", pool };
  }
  if (dialect === "mysql") {
    const mod = await importEq("mysql2/promise");
    if (!mod) throw dbError("缺少依赖 mysql2，请先 npm i mysql2", 500, "missing_dependency");
    const pool = mod.createPool({ uri: cfg.url, connectionLimit: Number(cfg.pool || 8), charset: "utf8mb4" });
    return { kind: "mysql", pool };
  }
  throw dbError(`不支持的数据库方言: ${dialect}`, 500, "bad_dialect");
}

async function importEq(name) {
  try {
    const m = await import(name);
    return m?.default ?? m;
  } catch {
    return null;
  }
}
async function ensureDir(file) {
  const { mkdir } = await import("node:fs/promises");
  const { dirname, resolve } = await import("node:path");
  try {
    await mkdir(dirname(resolve(file)), { recursive: true });
  } catch {
    /* ignore */
  }
}
/**
 * DDL 兼容性自检：MySQL / TiDB 在 utf8mb4 下单个索引键上限 3072 字节，
 * 参与索引的字符串列必须有长度上限（VARCHAR(150) -> 600 字节，VARCHAR(512) -> 2048 字节）。
 * 返回超限的索引描述列表（应为空），用于迁移前校验与测试断言。
 */
export function indexBudgetIssues(dialect) {
  const types = { sqlite: SQLITE_TYPE, libsql: SQLITE_TYPE, pg: PG_TYPE, mysql: MYSQL_TYPE }[dialect] || SQLITE_TYPE;
  const utf8mb4 = dialect === "mysql" || dialect === "pg";
  const problems = [];
  for (const table of DATABASE_SCHEMA) {
    const width = {};
    for (const [name, type] of table.columns) {
      const decl = types[type] || "TEXT";
      const m = /VARCHAR\((\d+)\)/i.exec(decl);
      width[name] = m ? Number(m[1]) : null;
    }
    const groups = [table.pk ? [`${table.name}.PK(${table.pk.join("+")})`, table.pk] : null, ...(table.indexes || []).map((i) => [`${table.name}.${i.name}`, i.cols])].filter(Boolean);
    for (const [label, cols] of groups) {
      let bytes = 0;
      for (const c of cols) {
        if (width[c] == null) continue; // TEXT / 数值 / 时间戳不计入字符串前缀预算
        bytes += width[c] * (utf8mb4 ? 4 : 1);
      }
      if (bytes > 3072) problems.push(`${label} = ${bytes} bytes`);
    }
  }
  return problems;
}

/**
 * 把 libpq 风格参数翻译成 node-postgres 能接受的形式：
 * sslmode 提取出来交给 ssl 选项，channel_binding 剔除（pg 的 SCRAM 默认已启用）。
 * 这是"Neon 连接串原样贴进来就能用"的前提。
 */
export function normalizePgUrl(input) {
  const raw = String(input || "");
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { url: raw, sslmode: "" };
  }
  let sslmode = "";
  const keep = [];
  for (const [k, v] of url.searchParams.entries()) {
    if (k === "sslmode") {
      if (!/^disable$/i.test(v)) sslmode = v;
      continue;
    }
    if (k === "channel_binding") continue;
    keep.push([k, v]);
  }
  url.search = "";
  for (const [k, v] of keep) url.searchParams.append(k, v);
  return { url: url.toString(), sslmode };
}

/** Neon / Supabase 等托管 PG 强制 TLS：URL 里带 sslmode=require 或域名可识别时自动开启 */
export function needsTls(url) {
  const u = String(url || "");
  if (/sslmode=(require|verify-full|verify-ca)/i.test(u)) return true;
  return /\.(neon\.tech|neon\.database|supabase\.co|supabase\.com|render\.com|timing\.cloud|tencentcloudapi\.com)/i.test(u);
}

function dbError(message, status = 500, code = "db_error") {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

/* ---------------- SQL 翻译 ---------------- */
export function translate(sql, dialect) {
  let out = String(sql).trim().replace(/;\s*$/, "");
  if (dialect === "pg") {
    let i = 0;
    out = out.replace(/\?/g, () => `$${++i}`);
    out = out.replace(/`/g, '"');
    out = out.replace(/IFNULL\(/gi, "COALESCE(");
    out = out.replace(/GROUP_CONCAT\(([^)]*)\)/gi, "STRING_AGG($1, ',')");
  } else if (dialect === "mysql") {
    out = out.replace(/\?/g, "?");
    out = out.replace(/`/g, "`");
    out = out.replace(/IFNULL\(/gi, "IFNULL(");
  } else {
    out = out.replace(/`/g, "`");
  }
  return out;
}

async function run(driver, dialect, sql, params = []) {
  const text = translate(sql, dialect);
  const args = (params || []).map((v) => normalizeValue(v, dialect));
  try {
    if (driver.kind === "sqlite") {
      const st = driver.handle.prepare(text);
      if (/^\s*(select|pragma|with)/i.test(text)) return { rows: st.all(...args), changes: 0 };
      const r = runSync(st, args);
      return { rows: null, changes: r.changes, insertId: r.insertId };
    }
    if (driver.kind === "libsql") {
      const r = await driver.client.execute({ sql: text, args });
      return { rows: r_rows(r), changes: Number(r.rowCount ?? 0) };
    }
    if (driver.kind === "pg") {
      const r = await driver.pool.query(text, args);
      return { rows: r.rows, changes: Number(r.rowCount ?? 0) };
    }
    if (driver.kind === "mysql") {
      const [result] = await driver.pool.execute(text, args);
      const isSelect = Array.isArray(result);
      return { rows: isSelect ? result : null, changes: Number(result?.affectedRows ?? 0), insertId: result?.insertId };
    }
  } catch (err) {
    throw dbError(`${err.message || err}｜SQL: ${text.slice(0, 200)}`, 500, "query_failed");
  }
  return { rows: null, changes: 0 };
}
function runSync(st, args) {
  const r = st.run(...args);
  return { changes: Number(r?.changes ?? 0), insertId: r?.lastInsertRowid };
}
/** 写入前的值归一：布尔统一为 0/1（TiDB/MySQL 无原生布尔列语义差异） */
export function normalizeValue(v, dialect) {
  if (typeof v === "boolean") return dialect === "pg" ? v : v ? 1 : 0;
  if (v === undefined) return null;
  if (v !== null && typeof v === "object" && !(v instanceof Date)) return JSON.stringify(v);
  return v;
}
function r_rows(r) {
  const v = r?.rows;
  return Array.isArray(v) ? v : null;
}
function rows(result, dialect) {
  if (!result) return [];
  const v = result.rows ?? result;
  if (!Array.isArray(v)) return [];
  return v.map((r) => (r && typeof r === "object" ? { ...r } : r));
}
async function withTransaction(driver, dialect, fn) {
  if (driver.kind === "sqlite") {
    driver.handle.exec("BEGIN");
    try {
      const out = await fn();
      driver.handle.exec("COMMIT");
      return out;
    } catch (e) {
      driver.handle.exec("ROLLBACK");
      throw e;
    }
  }
  // 其余方言使用会话连接（libsql/pg/mysql 的 pool 均可直接顺序执行）
  return fn();
}

/** 纯函数形式暴露 upsert SQL，便于无数据库环境下做方言断言 */
export function upsertStatement(dia, table, row, pk) {
  const keys = Object.keys(row);
  const cols = keys.map((k) => `\`${k}\``).join(", ");
  const ph = keys.map(() => "?").join(", ");
  const others = keys.filter((k) => k !== pk);
  const touch = others.length ? others : [pk];
  let sql = `INSERT INTO \`${table}\` (${cols}) VALUES (${ph})`;
  if (dia === "mysql") {
    sql += " ON DUPLICATE KEY UPDATE " + touch.map((k) => (k === pk ? `\`${k}\` = \`${k}\`` : `\`${k}\` = VALUES(\`${k}\`)`)).join(", ");
  } else {
    sql += ` ON CONFLICT (\`${pk}\`) DO UPDATE SET ` + touch.map((k) => `\`${k}\` = EXCLUDED.\`${k}\``).join(", ");
  }
  return translate(sql, dia);
}

/** 按方言生成建表/索引语句（迁移与测试共用同一份定义） */
export function createStatements(dialect) {
  const types = { sqlite: SQLITE_TYPE, libsql: SQLITE_TYPE, pg: PG_TYPE, mysql: MYSQL_TYPE }[dialect] || SQLITE_TYPE;
  const tables = [];
  const indexes = [];
  for (const table of DATABASE_SCHEMA) {
    const cols = table.columns.map(([name, type, extra]) => `  \`${name}\` ${types[type] || "TEXT"}${extra ? " " + extra : ""}`).join(",\n");
    const pk = table.pk ? `,\n  PRIMARY KEY (${table.pk.map((k) => `\`${k}\``).join(", ")})` : "";
    const engine = dialect === "mysql" ? " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4" : "";
    tables.push({ name: table.name, sql: `CREATE TABLE IF NOT EXISTS \`${table.name}\` (\n${cols}${pk}\n)${engine}` });
    for (const idx of table.indexes || []) {
      indexes.push({
        table: table.name,
        unique: !!idx.unique,
        sql: `${idx.unique ? "CREATE UNIQUE INDEX" : "CREATE INDEX"} \`${idx.name}\` ON \`${table.name}\` (${idx.cols.map((c) => `\`${c}\``).join(", ")})`,
      });
    }
  }
  return { tables, indexes };
}

/* ---------------- 建表 / 迁移 ---------------- */
export async function migrate(db, log = () => {}) {
  const t0 = Date.now();
  const ddl = createStatements(db.dialect);
  // 逐表逐索引探测在远端数据库上会变成几十次串行往返（实测 Neon 上迁移要 14 秒），
  // 而云函数每个新实例都要迁移一次，首字节就被拖死。这里改成整库一次探测 + 已存在即跳过。
  const before = await inspect(db);
  let created = 0;
  for (const t of ddl.tables) {
    if (before.tables.has(t.name) || before.tables.has(t.name.toLowerCase())) continue;
    await db.exec(t.sql);
    created++;
    log(`table ${t.name}`);
  }
  const ies = dialectHasIfNotExists(db.dialect) ? " IF NOT EXISTS" : "";
  let idxCreated = 0;
  for (const idx of ddl.indexes) {
    const iname = indexNameOf(idx.sql);
    if (before.indexes.has(iname) || before.indexes.has(iname.toLowerCase())) continue;
    try {
      await db.exec(idx.sql.replace(/CREATE (UNIQUE )?INDEX/, (m) => m + ies));
      idxCreated++;
    } catch {
      /* 并发实例或 MySQL 无 IF NOT EXISTS 时的重复索引报错可忽略 */
    }
  }

  const meta = await db.get("SELECT `mvalue` FROM `nk_meta` WHERE `mkey` = ?", ["schema_version"]);
  db.version = Number(meta?.mvalue || 0) || SCHEMA_VERSION;
  if (!meta) await db.query("INSERT INTO `nk_meta` (`mkey`, `mvalue`) VALUES (?, ?)", ["schema_version", String(SCHEMA_VERSION)]);
  else if (db.version < SCHEMA_VERSION) await db.query("UPDATE `nk_meta` SET `mvalue` = ? WHERE `mkey` = ?", [String(SCHEMA_VERSION), "schema_version"]);
  return { from: db.version, to: SCHEMA_VERSION, tables: ddl.tables.map((t) => t.name), created, idxCreated, ms: Date.now() - t0 };
}

/** 索引名（用于跳过已存在的索引） */
function indexNameOf(sql) {
  return String(sql).match(/CREATE (?:UNIQUE )?INDEX(?: IF NOT EXISTS)? [`"]?([a-z0-9_]+)/i)?.[1] || "";
}

/** 一次性列出库内已有的表名与索引名 */
async function inspect(db) {
  const tables = new Set();
  const indexes = new Set();
  // 注意：索引名不是 nk_ 前缀（实际是 ix_posts_status 这类），必须按**表名**筛索引，
  // 否则探测永远命中不到，每次冷启动都会把 20 条 CREATE INDEX 重跑一遍。
  const sql = {
    sqlite:
      "SELECT name, type FROM sqlite_master WHERE type = 'table' AND name LIKE 'nk\\_%' ESCAPE '\\'" +
      " UNION ALL SELECT name, 'index' FROM sqlite_master WHERE type = 'index' AND tbl_name LIKE 'nk\\_%' ESCAPE '\\'",
    pg:
      "SELECT tablename AS name, 'table' AS type FROM pg_tables WHERE schemaname = current_schema() AND tablename LIKE 'nk\\_%' ESCAPE '\\'" +
      " UNION ALL SELECT indexname, 'index' FROM pg_indexes WHERE schemaname = current_schema() AND tablename LIKE 'nk\\_%' ESCAPE '\\'",
    mysql:
      "SELECT table_name AS name, 'table' AS type FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'nk\\_%'" +
      " UNION ALL SELECT DISTINCT index_name, 'index' FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name LIKE 'nk\\_%'",
  }[db.dialect];
  try {
    const rows = await db.all(sql);
    for (const r of rows || []) {
      const n = String(r.name ?? "").toLowerCase();
      if (!n) continue;
      (String(r.type) === "index" ? indexes : tables).add(n);
    }
  } catch {
    /* 探测失败就退回逐条建表：CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS 是幂等的 */
  }
  return { tables, indexes };
}

function dialectHasIfNotExists(d) {
  return d === "sqlite" || d === "libsql" || d === "pg";
}


/* ---------------- 表存在性检测 ---------------- */
async function tableExists(db, name) {
  try {
    if (db.dialect === "mysql") {
      const r = await db.get("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_name = ? AND table_schema = DATABASE()", [name]);
      return Number(r?.n) > 0;
    }
    if (db.dialect === "pg") {
      const r = await db.get("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_name = ?", [name]);
      return Number(r?.n) > 0;
    }
    const r = await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name = ?", [name]);
    return !!r?.name;
  } catch {
    return false;
  }
}

/* ---------------- 仓储助手 ---------------- */
export class Repo {
  constructor(db, table, { idLen = 14 } = {}) {
    this.db = db;
    this.table = table;
    this.idLen = idLen;
  }
  cols(list) {
    return list.map((c) => `\`${c}\``).join(", ");
  }
  async insert(data, id) {
    const row = { id: id || data.id || uid(this.idLen), ...data };
    const keys = Object.keys(row);
    await this.db.query(`INSERT INTO \`${this.table}\` (${this.cols(keys)}) VALUES (${keys.map(() => "?").join(", ")})`, keys.map((k) => row[k]));
    return row.id;
  }
  async update(id, patch) {
    const keys = Object.keys(patch).filter((k) => k !== "id");
    if (!keys.length) return 0;
    const r = await this.db.query(
      `UPDATE \`${this.table}\` SET ${keys.map((k) => `\`${k}\` = ?`).join(", ")} WHERE \`id\` = ?`,
      [...keys.map((k) => patch[k]), id]
    );
    return Number(r?.changes ?? 0);
  }
  async remove(id) {
    const r = await this.db.query(`DELETE FROM \`${this.table}\` WHERE \`id\` = ?`, [id]);
    return Number(r?.changes ?? 0);
  }
  async find(where = {}, opts = {}) {
    const { sql, params } = buildWhere(where);
    const order = opts.order
      ? ` ORDER BY ${opts.order}`
      : opts.sort
      ? ` ORDER BY \`${opts.sort}\` ${opts.dir === "asc" ? "ASC" : "DESC"}`
      : "";
    const limit = opts.limit ? ` LIMIT ${Number(opts.limit)}${opts.offset ? ` OFFSET ${Number(opts.offset)}` : ""}` : "";
    return this.db.all(`SELECT * FROM \`${this.table}\` WHERE ${sql || "1=1"}${order}${limit}`, params);
  }
  async findOne(where = {}, opts = {}) {
    const list = await this.find(where, { ...opts, limit: opts.limit || 1 });
    return list[0] || null;
  }
  async all(sql, params) {
    return this.db.all(`SELECT * FROM \`${this.table}\` ${sql}`, params);
  }
}

export function buildWhere(where) {
  const parts = [];
  const params = [];
  for (const [k, v] of Object.entries(where || {})) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      if (!v.length) {
        parts.push("1=0");
        continue;
      }
      parts.push(`\`${k}\` IN (${v.map(() => "?").join(",")})`);
      params.push(...v);
    } else if (v && typeof v === "object" && v.op) {
      if (v.op === "like") {
        parts.push("LOWER(`" + k + "`) LIKE ?");
        params.push(`%${String(v.value).toLowerCase()}%`);
      } else if (v.op === "raw") {
        parts.push(v.sql);
        params.push(...(v.params || []));
      } else {
        parts.push(`\`${k}\` ${v.op} ?`);
        params.push(v.value);
      }
    } else {
      parts.push(`\`${k}\` = ?`);
      params.push(v);
    }
  }
  return { sql: parts.join(" AND "), params };
}
