// NekoLog / core / schema.js
// 逻辑表结构：column 类型由 db.js 按方言映射（id/text/long/int/bool/ts）。
// 时间戳统一存 ISO-8601 字符串，字典序 == 时间序，跨方言可用。

export const SCHEMA_VERSION = 3;

export const DATABASE_SCHEMA = [
  {
    name: "nk_meta",
    columns: [["mkey", "id", "NOT NULL"], ["mvalue", "long", ""]],
    pk: ["mkey"],
  },
  {
    name: "nk_settings",
    columns: [
      ["skey", "id", "NOT NULL"],
      ["sgroup", "key", "NOT NULL"],
      ["svalue", "long", ""],
      ["updated_at", "ts", "NOT NULL"],
    ],
    pk: ["skey"],
    indexes: [{ name: "ix_settings_group", cols: ["sgroup"] }],
  },
  {
    name: "nk_users",
    columns: [
      ["id", "id", "NOT NULL"],
      ["username", "key", "NOT NULL"],
      ["email", "key", ""],
      ["password", "long", ""],
      ["display_name", "text", ""],
      ["avatar", "text", ""],
      ["bio", "text", ""],
      ["role", "key", "NOT NULL"],
      ["provider", "key", ""],
      ["status", "key", "NOT NULL"],
      ["pwd_version", "int", "NOT NULL"],
      ["created_at", "ts", "NOT NULL"],
      ["last_login", "ts", ""],
    ],
    pk: ["id"],
    indexes: [
      { name: "ix_users_username", cols: ["username"], unique: true },
      { name: "ix_users_role", cols: ["role"] },
    ],
  },
  {
    name: "nk_posts",
    columns: [
      ["id", "id", "NOT NULL"],
      ["kind", "key", "NOT NULL"], // post | page
      ["title", "text", "NOT NULL"],
      ["slug", "key", "NOT NULL"],
      ["content", "long", ""],
      ["summary", "long", ""],
      ["cover", "key", ""],
      ["status", "key", "NOT NULL"], // publish | draft | hidden
      ["date", "ts", "NOT NULL"],
      ["updated_at", "ts", "NOT NULL"],
      ["author_id", "id", ""],
      ["password", "key", ""],
      ["allow_comment", "bool", "NOT NULL"],
      ["allow_ping", "bool", "NOT NULL"],
      ["featured", "bool", "NOT NULL"],
      ["sticky", "bool", "NOT NULL"],
      ["views", "int", "NOT NULL"],
      ["layout", "key", ""],
      ["fmt", "key", ""], // markdown | html
      ["color", "key", ""],
      ["lang", "key", ""],
      ["meta", "long", ""], // JSON 扩展位（Butterfly/Hexo 别名等）
    ],
    pk: ["id"],
    indexes: [
      { name: "ix_posts_slug", cols: ["slug"], unique: true },
      { name: "ix_posts_kind_status", cols: ["kind", "status"] },
      { name: "ix_posts_date", cols: ["date"] },
    ],
  },
  {
    name: "nk_terms",
    columns: [
      ["id", "id", "NOT NULL"],
      ["name", "key", "NOT NULL"],
      ["slug", "key", "NOT NULL"],
      ["kind", "key", "NOT NULL"], // category | tag
      ["description", "long", ""],
      ["color", "key", ""],
      ["parent", "id", ""],
      ["sort", "int", "NOT NULL"],
      ["created_at", "ts", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [
      { name: "ix_terms_kind_slug", cols: ["kind", "slug"], unique: true },
      { name: "ix_terms_kind_sort", cols: ["kind", "sort"] },
    ],
  },
  {
    name: "nk_post_terms",
    columns: [
      ["id", "id", "NOT NULL"],
      ["post_id", "id", "NOT NULL"],
      ["term_id", "id", "NOT NULL"],
      ["kind", "key", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [
      { name: "ix_pt_post", cols: ["post_id"] },
      { name: "ix_pt_term", cols: ["term_id"] },
      { name: "ix_pt_pair", cols: ["post_id", "term_id"], unique: true },
    ],
  },
  {
    name: "nk_notes",
    columns: [
      ["id", "id", "NOT NULL"],
      ["content", "long", ""],
      ["images", "long", ""], // JSON 数组
      ["privacy", "int", "NOT NULL"], // 0 公开 1 私密 2 登录可见
      ["mood", "key", ""],
      ["weather", "key", ""],
      ["location", "key", ""],
      ["top", "bool", "NOT NULL"],
      ["likes", "int", "NOT NULL"],
      ["allow_comment", "bool", "NOT NULL"],
      ["created_at", "ts", "NOT NULL"],
      ["updated_at", "ts", ""],
    ],
    pk: ["id"],
    indexes: [{ name: "ix_notes_created", cols: ["created_at"] }],
  },
  {
    name: "nk_links",
    columns: [
      ["id", "id", "NOT NULL"],
      ["name", "key", "NOT NULL"],
      ["url", "long", "NOT NULL"],
      ["avatar", "long", ""],
      ["description", "text", ""],
      ["group_name", "key", ""],
      ["color", "key", ""],
      ["external_id", "key", ""], // 外部数据源主键（Qexo 的 time 字段），用于同步去重与回写
      ["sort", "int", "NOT NULL"],
      ["status", "key", "NOT NULL"], // active | hidden | pending | broken
      ["clicks", "int", "NOT NULL"],
      ["created_at", "ts", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [{ name: "ix_links_status", cols: ["status", "sort"] }],
  },
  {
    name: "nk_link_requests",
    columns: [
      ["id", "id", "NOT NULL"],
      ["name", "key", "NOT NULL"],
      ["url", "long", "NOT NULL"],
      ["avatar", "long", ""],
      ["description", "text", ""],
      ["email", "key", ""],
      ["reason", "text", ""],
      ["status", "key", "NOT NULL"],
      ["ip", "text", ""],
      ["created_at", "ts", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [{ name: "ix_lreq_status", cols: ["status"] }],
  },
  {
    name: "nk_comments",
    columns: [
      ["id", "id", "NOT NULL"],
      ["target_type", "key", "NOT NULL"], // post | page | note
      ["target_id", "id", "NOT NULL"],
      ["parent_id", "id", ""],
      ["user_id", "id", ""],
      ["author", "key", "NOT NULL"],
      ["email", "key", ""],
      ["site", "long", ""],
      ["content", "long", "NOT NULL"],
      ["html", "long", ""],
      ["status", "key", "NOT NULL"], // pending | approved | spam | junk
      ["reason", "text", ""],
      ["score", "int", "NOT NULL"],
      ["is_admin", "bool", "NOT NULL"],
      ["top", "bool", "NOT NULL"],
      ["likes", "int", "NOT NULL"],
      ["ip", "key", ""],
      ["ua", "text", ""],
      ["fingerprint", "key", ""],
      ["created_at", "ts", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [
      { name: "ix_cm_target", cols: ["target_type", "target_id"] },
      { name: "ix_cm_status", cols: ["status", "created_at"] },
      { name: "ix_cm_email", cols: ["email"] },
    ],
  },
  {
    name: "nk_media",
    columns: [
      ["id", "id", "NOT NULL"],
      ["name", "text", "NOT NULL"],
      ["filename", "key", "NOT NULL"],
      ["mime", "key", ""],
      ["ext", "key", ""],
      ["size", "int", "NOT NULL"],
      ["storage", "key", "NOT NULL"], // local | s3
      ["object_key", "key", ""],
      ["public_url", "long", ""],
      ["width", "int", ""],
      ["height", "int", ""],
      ["alt", "text", ""],
      ["hash", "key", ""],
      ["created_at", "ts", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [{ name: "ix_media_created", cols: ["created_at"] }],
  },
  {
    name: "nk_tokens",
    columns: [
      ["id", "id", "NOT NULL"],
      ["name", "text", "NOT NULL"],
      ["token_hash", "key", "NOT NULL"],
      ["prefix", "key", ""],
      ["scopes", "key", ""],
      ["enabled", "bool", "NOT NULL"],
      ["last_used", "ts", ""],
      ["created_at", "ts", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [{ name: "ix_tok_hash", cols: ["token_hash"], unique: true }],
  },
  {
    name: "nk_activity",
    columns: [
      ["id", "id", "NOT NULL"],
      ["level", "key", "NOT NULL"],
      ["actor", "key", ""],
      ["action", "key", "NOT NULL"],
      ["detail", "long", ""],
      ["ip", "key", ""],
      ["created_at", "ts", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [{ name: "ix_act_created", cols: ["created_at"] }],
  },
];

/**
 * 列类型语义（由 core/db.js 按方言映射）：
 *  id    主键/外键短串        pg·mysql VARCHAR(64) / sqlite TEXT
 *  key   参与索引的短串        pg·mysql VARCHAR(150) / sqlite TEXT
 *  text  普通短文本            pg·mysql VARCHAR(512)
 *  long  长文本 / 大文本       pg·mysql LONGTEXT·TEXT
 *  int   整数（含计数、排序）
 *  bool  布尔（统一存 0/1）
 *  ts    ISO-8601 字符串（字典序==时间序，跨方言可排序）
 */
export const TYPE_DOC = { id: 64, key: 150, text: 512 };

/** 评论状态 / 文章状态等枚举，前后端共用 */
export const ENUMS = {
  post_status: ["publish", "draft", "hidden"],
  post_kind: ["post", "page"],
  comment_status: ["pending", "approved", "spam", "junk"],
  link_status: ["active", "hidden", "pending", "broken"],
  user_role: ["owner", "admin", "editor", "reader"],
  storage: ["local", "s3"],
};
