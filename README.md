# NekoLog

Material You / M3 Expressive 语言的**前后端一体化**博客框架。单进程 Node 应用，可直接跑在容器里，也可部署到 Vercel / 腾讯云 EdgeOne Makers；自带安装向导、管理后台、开放 API、评论系统与 Hexo 迁移工具。

> 本仓库的 `main` 分支是原来的 Hexo + Vercel 模板，`NekoLog` 分支是重写后的框架。

---

## 快速开始

```bash
npm install
npm run dev            # http://localhost:3000
npm test               # 203 个用例
```

演示与自测脚本：

```bash
scripts/dev-server.sh start [port]      # 独立数据目录(.testrun/)拉起实例
scripts/smoke.sh [base-url] [_posts目录] # 端到端冒烟：安装→导入→CRUD→评论→导出
scripts/dev-server.sh stop
```

首次访问会自动进入 `/setup` 安装向导（环境自检 → 数据库 → 站点信息 → 管理员 → 完成）。安装完成后 `/setup` 对未登录访客关闭。

依赖策略：**运行时零构建、零必需外部依赖**。Markdown 渲染用 `marked`，front-matter 用 `js-yaml`；其余全部可选，按需安装：

**数据库优先级：Neon(PostgreSQL) → TiDB(MySQL 协议) → libSQL/Turso → SQLite（仅本机/容器）。**

| 能力 | 需要的包 | 说明 |
| --- | --- | --- |
| PostgreSQL / Neon / Supabase | `pg` | **首选**： pooled 端点 + 自动 TLS |
| TiDB / MySQL / MariaDB | `mysql2` | **次选**：utf8mb4 + InnoDB，索引键预算受 3072 字节约束 |
| libSQL / Turso | `@libsql/client` | 也可写 `file:./x.db` |
| SQLite | 无（Node ≥ 22 内置 `node:sqlite`） | 需要可写本地盘；NFS/只读文件系统不适用 |
| Turso / libSQL | `@libsql/client` | 云平台友好的托管 SQLite |
| PostgreSQL / Supabase / Neon | `pg` | |
| MySQL / MariaDB / TiDB | `mysql2` | |
| 对象存储（S3/R2/OSS/MinIO） | `@aws-sdk/client-s3` | |
| Redis 缓存与限流 | `ioredis` | 不装则退化为进程内缓存 |

推荐用 optionalDependencies 安装（`npm i -D` 会被平台裁掉，部署前请把要用的驱动移入 `dependencies`）。

---

## 部署（Vercel / EdgeOne Makers，前后端一起上线）

统一形态：**静态资源由边缘直出，动态请求进函数**。零构建——`npm run build:serverless` 只是把 `public/` 静态资源、`src/` 源码与两个平台入口组装成 `dist/`。

```bash
# Vercel（推荐配 Neon：Vercel 注入的 POSTGRES_URL 会被自动识别）
npx vercel link && npx vercel --prod

# EdgeOne Makers（已登录）
npx --yes edgeone@latest makers deploy

# Makers 项目环境变量（需平台 token，登录态下执行）
npx --yes edgeone@latest makers env set NEKOLOG_DB_URL="<neon 连接串>" NEKOLOG_SECRET="<随机串>"

# EdgeOne Makers 匿名预览（无需账号，60 分钟内 makers claim 认领）
npm run deploy:edgeone:anon
```

连接串按顺序取第一个非空：`NEKOLOG_DB_URL` → `DATABASE_URL` → `POSTGRES_URL` → `PRISMA_DATABASE_URL` → `SUPABASE_DB_URL` → `TIDB_URL` → `MYSQL_URL` → `TURSO_DATABASE_URL`；`NEKOLOG_DB_DIALECT` 可强制方言。Neon / Supabase 主机会自动启用 TLS。Serverless 环境没有可持久磁盘：**必须用服务端数据库**（Neon / TiDB / Turso），媒体请配 `storage.driver=s3`；缺配置时应用会明确报错而不是悄悄退回 SQLite。

| 平台 | 入口 | 路由约定 |
| --- | --- | --- |
| Vercel | `api/index.js` → `src/entries/vercel.js` | `rewrites` 负向匹配 `/_nk/`，静态直出 |
| EdgeOne Makers | `cloud-functions/{index,[[default]]}.js` → `src/entries/makers.js` | 文件即路由 + `onRequest(context) → Response`；静态资源天然优先于函数；`dist/` 只输出静态资源，函数由 esbuild 预打包成单文件以免源码被静态暴露 |
| 容器 / 裸机 | `server.js` | `node server.js` |
| 静态托管 + 远端后端 | `npm run export` | WindRelease 式：内容在边缘，`site.api_base` 指向后端 |

Makers 侧的 `edgeone.json` 使用新版字段（`cloudFunctions.regions` / `maxDuration` / `externalNodeModules`），已通过官方 CLI 的 `edgeone validate`（`none error in configuration file`）。因为大量使用运行时 `await import()`，`marked`、`js-yaml`、`pg`、`mysql2`、`@libsql/client`、`@aws-sdk/client-s3`、`ioredis` 必须留在 `externalNodeModules`，否则打包后运行时找不到。

平台桥接（真实部署已验证：函数在 Makers 上运行、静态资源边缘直出且命中 `cache-control: immutable`）。

平台桥接（`context.request` ↔ Node `req/res`、多值 `Set-Cookie`、`context.env` 并入 `process.env`、`context.clientIp` 写入 `x-forwarded-for` 以保证限流按真实访客计数）由 `tests/06-serverless.test.js` 按平台规定的调用形状直接验证，无需真实部署即可回归。

## 功能地图

| 需求 | 落地方式 |
| --- | --- |
| M3 / Material You / Expressive | `src/core/theme.js` 从种子色推导 OKLCH tonal palette，输出全套 M3 颜色/形状/字阶/动效 token；形状族含非对称花形（blob/leaf） |
| 响应式（屏幕尺寸优先） | `public/site.css` 断点 1080 / 880 / 640，侧栏按宽度下沉，`prefers-reduced-motion` 与打印样式 |
| 管理后台分区 | 概览 / 内容 / 外观 / 布局 / 评论 / 安全 / 集成 / 高级 / 文档，见 `src/routes/admin.js` |
| 类 Hexo 页面系统 | 文章、自定义页面、归档、分类、标签、说说、友链、搜索，路径前缀全部可配置，可与原 Hexo permalink 对齐 |
| Hexo 无缝迁移 | 后台「工具」支持多选 `.md`、`_posts` zip、服务器目录路径；front-matter 别名与 `<!-- more -->` 摘要保留；Butterfly tag plugins（note/btn/hide/folding/quot/asset_*/tabs/flink/iframe 等）自动转换 |
| 说说 | `nk_notes`，图片、心情/天气/位置、隐私级别、点赞、内联评论 |
| 友链 | `nk_links` + 申请队列（前台申请表 → 后台审核），卡片/列表/轮播三种布局；可对接 **Qexo** 数据源（`local` / `qexo` / `merge` 三模式或一次性导入落库，幂等、本地字段优先、上游挂掉自动降级） |
| 评论 | 本机系统（嵌套、审核、Markdown、点赞、站长回复）或外部系统（Waline/Artalk/Twikoo/Giscus 等，注入脚本 + `#comment-mount`） |
| 身份与头像 | 游客（昵称 + 邮箱 + 网站可选）或登录；头像按 `qq,gravatar,site` 优先级解析，Gravatar 源可换成国内镜像，全部落空时用纯 CSS 首字母色块 |
| 反垃圾 | 蜜罐、关键词/域名/IP 黑名单、外链阈值、指纹去重、频率限制、Akismet（可经 Worker 代理），带评分与原因留痕 |
| 人机验证 | `off` / `local`（服务端生成 SVG 题目，零外部请求）/ Turnstile / hCaptcha / reCAPTCHA / 自定义；触发时机可选 `all`/`guest`/`smart` |
| 高度自定义 | 全站字体与字号、背景图（默认测试源 `http://t.alcy.cc/fj`，可随机轮换）、背景/面板透明度与模糊、形状尺度、动效曲线、验证 UI 主题与尺寸、自定义 CSS/JS/head 注入、外接服务清单 |
| 页脚与公告 | 支持 HTML/Markdown，经白名单清洗并套用全局主题变量 |
| 开放 API | `GET /api/v1/*` 只读；评论/点赞/友链申请可写；Bearer 令牌 + 作用域 + 速率限制；RSS / Atom / sitemap 内置 |
| 图标策略 | **不再使用图标字体**：界面图标是内置 SVG 精灵（24 栅格线性风格，`npm run icons` 生成），零外链、离线可用；线宽 / 尺寸 / 基线 / 线帽 / 填充均可在「外观」调。**站点图标 / Logo / 头像 / 二维码不会自动生成**，未上传时前台只留文字或空白，需在「外观 → 品牌图片」自行上传 |
| 文档 | 后台「文档」分区：人工维护的 7 篇指南 + 由设置定义自动生成的全量设置项参考表；这些内容不会出现在前台任何页面 |

---

## 测试

```bash
npm test                 # 193 个用例，约 5 秒
npm run test:verbose     # 打印每条用例耗时
node tests/run.js --filter=评论      # 只跑匹配的组
node tests/run.js --only="http / API"
```

零测试框架依赖（`tests/harness.js` 自带注册器、断言、进程内 HTTP 客户端与 multipart 构造），因此本地、CI、平台流水线都能直接跑。用例退出时会显式 `process.exit`，即使有测试遗留连接也不会挂住 CI。

覆盖分组：

| 部署形态 | 命令 | 说明 |
| --- | --- | --- |
| 单体 serverless（Vercel） | `npm run deploy:vercel` | Node 22 运行时，`vercel.json` catch-all |
| 单体 serverless（EdgeOne Makers / SCF） | `npm run deploy:edgeone` | `src/entries/edgeone.js` 兼容三种运行时形态 |
| 静态托管 + 远端后端 | `npm run export` | WindRelease 式：边缘静态 + `/api` 打到后端 |
| 容器 / 裸机 | `npm start` | `node server.js`，SQLite 需可写本地盘 |

| 组 | 数量 | 关注点 |
| --- | --- | --- |
| util | 33 | HTML 白名单（8 类 XSS 载荷）、实体不二次转义、Markdown/锚点/TOC、frontmatter、slug、时区、口令散列 |
| theme | 7 | OKLCH 取色、色阶单调、token 齐全、异常输入不产出 NaN、亮/暗面板透明度下限 |
| db | 5 | 连接串→方言判定、`?`→`$n` 改写、跨方言 upsert 语句、DDL 生成 |
| defaults 契约 | 10 | 键唯一、类型合法、默认值在选项内、分区一致、密钥不得 public、图标字段不得预置地址 |
| services | 57 | 头像优先级与镜像源、本机验证出题/消费/失败关闭、反垃圾 11 条规则与 Akismet 代理、存储类型与体积与文件名消毒、Hexo 导入（文件/目录/zip/跳过/round-trip）、tag plugin 转换、模型统计 |
| http | 72 | 安装向导全链路与令牌校验、登录/锁定/改密失效/伪造 Cookie、路径改名、文章页面说说友链媒体 CRUD、评论审核与嵌套与关闭、外部评论注入、CSRF、密钥不回显、路径前缀即时生效、密码文章解锁、API 过滤与限流与令牌边界、RSS/sitemap、状态码与响应头、libsql 真实方言 |
| serverless | 14 | Makers onRequest→Response 桥接（SSR / 404 / POST body / Set-Cookie / 静态兜底 / clientIp）、Vercel (req,res)、dist 产物完整性、edgeone.json 字段合法 |
| qexo | 24 | Qexo 端点归一、字段映射与脏数据容错、鉴权/超时/负缓存、create·merge·幂等导入、local/qexo/merge 三模式、后台端点的 CSRF 与密钥不外泄 |
| deploy/contract/runtime/export | 20 | 新增：静态导出产物与清单、CORS 精确放行与预检、migrations SQL 与 DDL 同源、CLI 迁移 | vercel.json 与入口、edgeone 三种运行时形态、依赖布局、CSS 变量契约（无未定义变量）、运行时路由表与前端调用一一对应、真实 http 服务启动、渲染性能基线 |

## 代码结构

```
server.js                 本地/容器入口（node server.js）
api/index.js              Vercel 入口
src/entries/edgeone.js    EdgeOne Makers / SCF 入口（三种运行时形态自适应）
src/core/
  http.js                 零依赖微框架：路由、上下文、body/multipart 解析、CSP、分发
  db.js  schema.js        多方言 DAO（? 占位符 → 方言改写、跨方言建表、upsert、Repo、
                          索引键 3072 字节预算校验：兼容 Neon 与 TiDB）
  settings.js defaults.js 设置读写与环境变量覆盖；FIELDS 是设置项的唯一定义源
  theme.js                种子色 → M3 token → CSS 变量（形状尺度为 M3 原值一半）
  models.js               文章/页面/分类标签/说说/友链/评论/媒体/统计
  auth.js                 签名 Cookie 会话、CSRF、登录锁定、API 令牌
  app.js                  装配与实例复用（配置变化自动重建）
src/services/             cache(Redis) / storage(S3|本地) / avatar / captcha / spam
                          qexo.js(Qexo 客户端) / link-sync.js(友链同步与数据源决议)
                          importer(Hexo 迁移 + ZIP) / exporter / hexo-tags(标签插件转换)
src/routes/               assets / public / api / admin / admin-content / installer
src/views/                layout / components / site / admin* / docs / installer
                          icons.js —— 内置 SVG 图标定义与别名归一（替代图标字体方案）
public/                   site.css · site.js · comments.js · admin.css · admin.js
                          icons.svg —— 由 `npm run icons` 从 icons.js 生成，勿手改
scripts/                  export-static.js · migrate.js · build-icons.js · dev-server.sh · smoke.sh
migrations/               `npm run db:sql` 导出的各方言建表 SQL
```

---

## 已知边界（没有假装做完的部分）

- 评论邮件通知、Telegram/Matrix 同步、订阅推送：尚未实现，接口位置已预留（`ext.comment_bridge`）。
- 图片直传（预签名 PUT）未实现，大文件受平台请求体限制。
- 尚未提供 Cloudflare Workers(isolates) 运行时移植：核心依赖 `node:crypto` 的同步接口（scrypt / HMAC）、`node:sqlite` 与 `node:fs`，搬到 Workers 需要把签名与口令散列改为 WebCrypto 异步、数据库换 D1、媒体换 R2 绑定。当前 Workers 场景建议用 Cloudflare 上的 Node 容器/兼容运行时，或按 WindRelease 形态把静态产物放边缘、后端放 Vercel / Ed
### OOBE 与环境变量（首次运行）

访问 `/setup` 即进入开箱引导：**数据库连接串只在环境变量里给**，OOBE 不再提供输入框。

| 变量 | 用途 |
| --- | --- |
| `NEKOLOG_DB_URL` | 连接串（也识别 `DATABASE_URL` / `POSTGRES_URL` / `SUPABASE_DB_URL` / `TIDB_URL` / `MYSQL_URL` / `TURSO_DATABASE_URL`，按此顺序取第一个非空） |
| `NEKOLOG_DB_DIALECT` / `NEKOLOG_DB_TOKEN` / `NEKOLOG_DB_SSL` | 方言覆盖、libSQL 令牌、强制 TLS |
| `NEKOLOG_SECRET` | 会话与 CSRF 签名密钥；留空则由应用生成后写入数据库 |
| `NEKOLOG_S3_*` / `NEON_*` / `R2_*` / `AWS_*` | 平台托管对象存储自动接入（上传不再依赖可写磁盘） |
| `NEKOLOG_DATA` / `NEKOLOG_CONFIG` | 数据目录与配置文件位置（只读文件系统下配置写入数据库） |

**无人值守**（CI / 一键部署）额外支持：`NEKOLOG_BOOTSTRAP=1`、`NEKOLOG_SITE_TITLE`、`NEKOLOG_SITE_SUBTITLE`、`NEKOLOG_SITE_URL`、`NEKOLOG_ADMIN_USERNAME`、`NEKOLOG_ADMIN_EMAIL`、`NEKOLOG_ADMIN_PASSWORD`、`NEKOLOG_ADMIN_PATH`、`NEKOLOG_SEED_DEMO=0`。带上这些环境变量访问 `/setup` 会直接完成安装并跳转后台；缺项或校验不过则回落到自检页并说明原因。管理员密码沿用同一套强度规则（≥10 位、不等于登录名、非常见弱口令）。

geOne。
- 前端未做水合框架（无 React/Vue），因此超复杂交互组件需通过「自定义 JS」或外部系统接入。
- 代码高亮是内置的轻量近似（关键字/字符串/注释），非完整语法树；不做服务端渲染缓存之外的静态化输出。
- 主题当前内置一套 M3 Expressive（形状尺度取 M3 原值一半），未做第三方主题装载机制。
- Makers 匿名预览（无账号 token 时）静态根没有 index.html，会被平台列成文件清单占掉 `/`；改用 Git 仓库部署并配置项目环境变量后正常，纯静态场景可用 `npm run export`
- 未提供 Cloudflare Workers（isolates）运行时移植：核心依赖 `node:crypto` 的同步接口、`node:sqlite` 与 `node:fs`。要上 Workers 需把签名/口令散列改为 WebCrypto 异步、数据库换 D1、媒体换 R2 绑定；当前 Workers 场景建议按静态导出形态把内容放边缘、后端放 Vercel / EdgeOne。

### 界面组件库（可选 MDUI 2.x）

\`后台 → 外观 → 界面组件库\`（设置项 \`theme.ui_lib\`）可在 \`nekolog\`（内置自研 M3 Expressive 组件）与 \`mdui\`（MDUI 2.x，Material Design 3）之间切换。

\`\`\`bash
npm run ui    # esbuild 按需打包 → public/mdui.js (gzip≈36KB) + public/mdui.css (gzip≈3.5KB)
\`\`\`

- 全部自托管在 \`/_nk/\` 下，不引用 CDN、不引入图标字体（继续用内置 SVG 精灵）
- 颜色/形状/动效通过 \`mduiBridgeVars()\` 桥接，仍由 \`theme.seed\` 等设置统一驱动
- 表单控件保留原生 \`input\`textarea\`，确保无 JS 也能提交

### 混合 UI（mdui + MUI）

- 前台：`theme.ui_lib=mdui`（或环境变量 `NEKOLOG_UI_LIB`）→ mdui 2.x 自定义元素，`npm run ui`，gzip ≈ 36.4 KB（js）+ 3.5 KB（css）
- 后台：`/{admin}/next` 实验页 → MUI 9（React 19 + Emotion）服务端渲染 + 客户端 hydration，`npm run islands`，gzip ≈ 120 KB
- 两侧共用 `theme.seed` 推导的配色与圆角；MUI 页面每行操作都是真实 `form POST` + CSRF，禁 JS 仍可审核；依赖缺失或 `?fallback=1` 自动退回原评论页
