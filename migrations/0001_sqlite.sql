-- NekoLog schema v1 · 方言 sqlite
-- 由 npm run db:sql 生成，请勿手改（改动请修改 src/core/schema.js 后重新导出）

CREATE TABLE IF NOT EXISTS "nk_meta" (
  "mkey" TEXT NOT NULL,
  "mvalue" TEXT,
  PRIMARY KEY ("mkey")
);
CREATE TABLE IF NOT EXISTS "nk_settings" (
  "skey" TEXT NOT NULL,
  "sgroup" TEXT NOT NULL,
  "svalue" TEXT,
  "updated_at" TEXT NOT NULL,
  PRIMARY KEY ("skey")
);
CREATE TABLE IF NOT EXISTS "nk_users" (
  "id" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "email" TEXT,
  "password" TEXT,
  "display_name" TEXT,
  "avatar" TEXT,
  "bio" TEXT,
  "role" TEXT NOT NULL,
  "provider" TEXT,
  "status" TEXT NOT NULL,
  "pwd_version" INTEGER NOT NULL,
  "created_at" TEXT NOT NULL,
  "last_login" TEXT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_posts" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "content" TEXT,
  "summary" TEXT,
  "cover" TEXT,
  "status" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "author_id" TEXT,
  "password" TEXT,
  "allow_comment" INTEGER NOT NULL,
  "allow_ping" INTEGER NOT NULL,
  "featured" INTEGER NOT NULL,
  "sticky" INTEGER NOT NULL,
  "views" INTEGER NOT NULL,
  "layout" TEXT,
  "fmt" TEXT,
  "color" TEXT,
  "lang" TEXT,
  "meta" TEXT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_terms" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "description" TEXT,
  "color" TEXT,
  "parent" TEXT,
  "sort" INTEGER NOT NULL,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_post_terms" (
  "id" TEXT NOT NULL,
  "post_id" TEXT NOT NULL,
  "term_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_notes" (
  "id" TEXT NOT NULL,
  "content" TEXT,
  "images" TEXT,
  "privacy" INTEGER NOT NULL,
  "mood" TEXT,
  "weather" TEXT,
  "location" TEXT,
  "top" INTEGER NOT NULL,
  "likes" INTEGER NOT NULL,
  "allow_comment" INTEGER NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_links" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "avatar" TEXT,
  "description" TEXT,
  "group_name" TEXT,
  "color" TEXT,
  "sort" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "clicks" INTEGER NOT NULL,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_link_requests" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "avatar" TEXT,
  "description" TEXT,
  "email" TEXT,
  "reason" TEXT,
  "status" TEXT NOT NULL,
  "ip" TEXT,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_comments" (
  "id" TEXT NOT NULL,
  "target_type" TEXT NOT NULL,
  "target_id" TEXT NOT NULL,
  "parent_id" TEXT,
  "user_id" TEXT,
  "author" TEXT NOT NULL,
  "email" TEXT,
  "site" TEXT,
  "content" TEXT NOT NULL,
  "html" TEXT,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "score" INTEGER NOT NULL,
  "is_admin" INTEGER NOT NULL,
  "top" INTEGER NOT NULL,
  "likes" INTEGER NOT NULL,
  "ip" TEXT,
  "ua" TEXT,
  "fingerprint" TEXT,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_media" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "filename" TEXT NOT NULL,
  "mime" TEXT,
  "ext" TEXT,
  "size" INTEGER NOT NULL,
  "storage" TEXT NOT NULL,
  "object_key" TEXT,
  "public_url" TEXT,
  "width" INTEGER,
  "height" INTEGER,
  "alt" TEXT,
  "hash" TEXT,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_tokens" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "token_hash" TEXT NOT NULL,
  "prefix" TEXT,
  "scopes" TEXT,
  "enabled" INTEGER NOT NULL,
  "last_used" TEXT,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "nk_activity" (
  "id" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "actor" TEXT,
  "action" TEXT NOT NULL,
  "detail" TEXT,
  "ip" TEXT,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("id")
);

CREATE INDEX "ix_settings_group" ON "nk_settings" ("sgroup");
CREATE UNIQUE INDEX "ix_users_username" ON "nk_users" ("username");
CREATE INDEX "ix_users_role" ON "nk_users" ("role");
CREATE UNIQUE INDEX "ix_posts_slug" ON "nk_posts" ("slug");
CREATE INDEX "ix_posts_kind_status" ON "nk_posts" ("kind", "status");
CREATE INDEX "ix_posts_date" ON "nk_posts" ("date");
CREATE UNIQUE INDEX "ix_terms_kind_slug" ON "nk_terms" ("kind", "slug");
CREATE INDEX "ix_terms_kind_sort" ON "nk_terms" ("kind", "sort");
CREATE INDEX "ix_pt_post" ON "nk_post_terms" ("post_id");
CREATE INDEX "ix_pt_term" ON "nk_post_terms" ("term_id");
CREATE UNIQUE INDEX "ix_pt_pair" ON "nk_post_terms" ("post_id", "term_id");
CREATE INDEX "ix_notes_created" ON "nk_notes" ("created_at");
CREATE INDEX "ix_links_status" ON "nk_links" ("status", "sort");
CREATE INDEX "ix_lreq_status" ON "nk_link_requests" ("status");
CREATE INDEX "ix_cm_target" ON "nk_comments" ("target_type", "target_id");
CREATE INDEX "ix_cm_status" ON "nk_comments" ("status", "created_at");
CREATE INDEX "ix_cm_email" ON "nk_comments" ("email");
CREATE INDEX "ix_media_created" ON "nk_media" ("created_at");
CREATE UNIQUE INDEX "ix_tok_hash" ON "nk_tokens" ("token_hash");
CREATE INDEX "ix_act_created" ON "nk_activity" ("created_at");
