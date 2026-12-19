// NekoLog / core / schema.js
// 逻辑表结构：column 类型由 db.js 按方言映射（id/text/long/int/bool/ts）。
// 时间戳统一存 ISO-8601 字符串，字典序 == 时间序，跨方言可用。

export const SCHEMA_VERSION = 1;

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
      ["sgroup", "text", "NOT NULL"],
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
      ["username", "text", "NOT NULL"],
      ["email", "text", ""],
      ["password", "text", ""],
      ["display_name", "text", ""],
      ["avatar", "text", ""],
      ["bio", "text", ""],
      ["role", "text", "NOT NULL"],
      ["provider", "text", ""],
      ["status", "text", "NOT NULL"],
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
      ["kind", "text", "NOT NULL"], // post | page
      ["title", "text", "NOT NULL"],
      ["slug", "text", "NOT NULL"],
      ["content", "long", ""],
      ["summary", "text", ""],
      ["cover", "text", ""],
      ["status", "text", "NOT NULL"], // publish | draft | hidden
      ["date", "ts", "NOT NULL"],
      ["updated_at", "ts", "NOT NULL"],
      ["author_id", "id", ""],
      ["password", "text", ""],
      ["allow_comment", "bool", "NOT NULL"],
      ["allow_ping", "bool", "NOT NULL"],
      ["featured", "bool", "NOT NULL"],
      ["sticky", "bool", "NOT NULL"],
      ["views", "int", "NOT NULL"],
      ["layout", "text", ""],
      ["fmt", "text", ""], // markdown | html
      ["color", "text", ""],
      ["lang", "text", ""],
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
      ["name", "text", "NOT NULL"],
      ["slug", "text", "NOT NULL"],
      ["kind", "text", "NOT NULL"], // category | tag
      ["description", "text", ""],
      ["color", "text", ""],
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
      ["kind", "text", "NOT NULL"],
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
      ["mood", "text", ""],
      ["weather", "text", ""],
      ["location", "text", ""],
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
      ["name", "text", "NOT NULL"],
      ["url", "text", "NOT NULL"],
      ["avatar", "text", ""],
      ["description", "text", ""],
      ["group_name", "text", ""],
      ["color", "text", ""],
      ["sort", "int", "NOT NULL"],
      ["status", "text", "NOT NULL"], // active | hidden | pending | broken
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
      ["name", "text", "NOT NULL"],
      ["url", "text", "NOT NULL"],
      ["avatar", "text", ""],
      ["description", "text", ""],
      ["email", "text", ""],
      ["reason", "text", ""],
      ["status", "text", "NOT NULL"],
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
      ["target_type", "text", "NOT NULL"], // post | page | note
      ["target_id", "id", "NOT NULL"],
      ["parent_id", "id", ""],
      ["user_id", "id", ""],
      ["author", "text", "NOT NULL"],
      ["email", "text", ""],
      ["site", "text", ""],
      ["content", "long", "NOT NULL"],
      ["html", "long", ""],
      ["status", "text", "NOT NULL"], // pending | approved | spam | junk
      ["reason", "text", ""],
      ["score", "int", "NOT NULL"],
      ["is_admin", "bool", "NOT NULL"],
      ["top", "bool", "NOT NULL"],
      ["likes", "int", "NOT NULL"],
      ["ip", "text", ""],
      ["ua", "text", ""],
      ["fingerprint", "text", ""],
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
      ["filename", "text", "NOT NULL"],
      ["mime", "text", ""],
      ["ext", "text", ""],
      ["size", "int", "NOT NULL"],
      ["storage", "text", "NOT NULL"], // local | s3
      ["object_key", "text", ""],
      ["public_url", "text", ""],
      ["width", "int", ""],
      ["height", "int", ""],
      ["alt", "text", ""],
      ["hash", "text", ""],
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
      ["token_hash", "text", "NOT NULL"],
      ["prefix", "text", ""],
      ["scopes", "text", ""],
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
      ["level", "text", "NOT NULL"],
      ["actor", "text", ""],
      ["action", "text", "NOT NULL"],
      ["detail", "long", ""],
      ["ip", "text", ""],
      ["created_at", "ts", "NOT NULL"],
    ],
    pk: ["id"],
    indexes: [{ name: "ix_act_created", cols: ["created_at"] }],
  },
];

/** 评论状态 / 文章状态等枚举，前后端共用 */
export const ENUMS = {
  post_status: ["publish", "draft", "hidden"],
  post_kind: ["post", "page"],
  comment_status: ["pending", "approved", "spam", "junk"],
  link_status: ["active", "hidden", "pending", "broken"],
  user_role: ["owner", "admin", "editor", "reader"],
  storage: ["local", "s3"],
};
