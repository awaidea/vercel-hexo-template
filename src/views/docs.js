// NekoLog / views / docs.js
// 后台「文档」分区的正文。设置项参考表由 defaults.js 自动生成，不在此重复；
// 这里只写人工维护的指南，且只出现在后台，不会渲染到前台任何页面。

export const DOC_PAGES = [
  {
    id: "start",
    title: "上手与部署",
    icon: "rocket_launch",
    md: `## 部署到 Vercel（前后端一起上线）

零构建：\`npm run build:serverless\` 只是把 \`public/\` 的静态资源、\`src/\`、两个平台入口组装成 \`dist/\`，不做打包编译。

\`\`\`bash
npm i -g vercel          # 或 npx vercel
vercel link
vercel env add NEKOLOG_SECRET production
vercel env add POSTGRES_URL production      # Neon 集成会自动注入这个变量
vercel --prod
\`\`\`

\`vercel.json\` 已配好：\`framework: null\`、\`buildCommand: npm run build:serverless\`、\`outputDirectory: dist\`、\`functions["api/index.js"].runtime = nodejs22.x\`，并用 \`rewrites\` 的负向匹配 \`/((?!_nk/).*)\` 让 \`/_nk/*\` 静态资源直接由边缘返回、不进函数。

数据库连接串可按平台习惯注入，应用按下列顺序取第一个非空值：\`NEKOLOG_DB_URL\` → \`DATABASE_URL\` → \`POSTGRES_URL\` → \`PRISMA_DATABASE_URL\` → \`SUPABASE_DB_URL\` → \`TIDB_URL\` → \`MYSQL_URL\` → \`TURSO_DATABASE_URL\`（所以接 Neon 时什么都不用改，Vercel 注入的 \`POSTGRES_URL\` 就会被识别为 pg 方言并自动开 TLS）。

务必注意：Vercel 的函数文件系统只读、实例间不共享，首次请求会跳 \`/setup\` 完成安装。**不要**用 SQLite；媒体上传需要把 \`storage.driver\` 设为 \`s3\`（R2 / OSS / COS 均可），请求体上限 4.5MB。

## 部署到 EdgeOne Makers

Makers 的 Node 云函数是「文件即路由」：项目根目录的 \`cloud-functions/[[default]].js\` 捕获所有未命中静态资源的路径（含 \`/post/x/\`、\`/api/v1/*\`、\`/admin/*\`），返回标准 \`Response\`；\`cloud-functions/index.js\` 负责根路径。平台规则是**静态资源优先于函数路由**，所以 \`/_nk/*\` 由边缘直出、不进函数 —— 这正是「前后端一起上线」想要的分工。

\`\`\`bash
npm run build:serverless            # 产物 dist/ 只含 _nk 静态资源
npx --yes edgeone@latest makers deploy
npx --yes edgeone@latest makers deploy --anonymous   # 匿名预览，60 分钟内 makers claim 认领
\`\`\`

必须给项目配置环境变量（\`makers env set\` 需要平台 token，因此只能由你在登录态下执行）：

| 变量 | 说明 |
| --- | --- |
| \`NEKOLOG_DB_URL\` | Neon / PostgreSQL / TiDB / Turso 连接串。**不填就报 503 并给出提示**，不会退回 SQLite 悄悄丢数据 |
| \`NEKOLOG_SECRET\` | 会话与 CSRF 签名密钥；留空则由应用首次启动时生成并写进数据库 |
| \`NEKOLOG_DATA\` | 只读文件系统上指向 \`/tmp\`；生产请直接把媒体放对象存储 |
| \`NEKOLOG_MAX_BODY\` | 请求体上限，配合平台限制设置 |
| \`NEKOLOG_DB_DIALECT\` / \`NEKOLOG_DB_TOKEN\` / \`NEKOLOG_DB_SSL\` | 方言覆盖、libSQL 令牌、强制 TLS |
| \`NEKOLOG_BOOTSTRAP\` | 置 \`1\` 时 OOBE 不出现表单，直接用下述变量完成安装并跳转后台 |
| \`NEKOLOG_SITE_TITLE\` / \`NEKOLOG_SITE_SUBTITLE\` / \`NEKOLOG_SITE_URL\` / \`NEKOLOG_SITE_LANGUAGE\` | 站点信息预填（无人值守时即最终值） |
| \`NEKOLOG_ADMIN_USERNAME\` / \`NEKOLOG_ADMIN_EMAIL\` / \`NEKOLOG_ADMIN_NAME\` / \`NEKOLOG_ADMIN_PASSWORD\` | 管理员账号；密码仍受强度规则约束（≥10 位、不等于登录名、非常见弱口令） |
| \`NEKOLOG_SEED_DEMO\` | 置 \`0\` 跳过示例文章/分类/说说，得到完全空白的站点 |
| \`NEKOLOG_S3_*\` / \`NEON_*\` / \`R2_*\` / \`AWS_*\` | 平台托管对象存储自动接入，上传不依赖可写磁盘 |

\`edgeone.json\` 要点（已用官方 CLI 校验通过）：\`installCommand: "npm install"\`（**不能加 \`--omit=dev\`**：构建期需要 esbuild）、\`buildCommand: "npm run build:serverless"\`、\`outputDirectory: "dist"\`、\`nodeVersion: "22.21.1"\`、新版字段 \`cloudFunctions.regions.{mainland,overseas}\` 与 \`maxDuration\`、以及把动态加载的驱动列入 \`externalNodeModules\`。

入口桥接在 \`src/entries/makers.js\`：把 \`context.request\` 还原成 Node 的 \`(req, res)\` 交给 \`dispatch\`，再组装回 \`Response\`；\`context.clientIp\` 写入 \`x-forwarded-for\`（否则限流会把所有访客算成一个 IP），\`context.env\` 补空值并入 \`process.env\`；多值 \`Set-Cookie\`、二进制响应、HEAD 都处理过。\`tests/06-serverless.test.js\` 用平台规定的调用形状验证这些行为，不需要真实部署。

两个实测注意点：

1. **函数源码不要放进静态输出**。早期版本把 \`src/\` 拷进 \`dist/\`，匿名预览的静态根直接把这些文件列成可访问清单（源码泄露）。现在 \`build:serverless\` 用 esbuild 把函数打成一个自包含 bundle 放在项目根的 \`cloud-functions/\`，\`dist/\` 只剩 \`_nk/*\`；测试里有断言守住这一点（产物中不得出现 \`src/\`、\`cloud-functions/lib/\`、\`.env\`）。若你走「直接上传整个产物目录」，可用 \`NEKOLOG_INLINE_FUNCTIONS=1\` 把单文件 bundle 一并放进 \`dist/\`。
2. **匿名预览站的根路径会先命中平台的静态目录清单**（因为没有 \`index.html\`）。认领到自己的项目、并用 Git 仓库方式部署后即恢复正常；需要纯静态根时也可用 \`npm run export\` 生成含 \`index.html\` 的整站快照。

媒体上传同样不能依赖本地盘：把 \`storage.driver\` 设为 \`s3\`，端点填 R2 / COS / OSS 等 S3 兼容地址，并设置 \`storage.public_base\` 走 CDN。

若平台已经注入了对象存储环境变量（Neon 的 \`neon deploy\` 会给出 \`AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_ENDPOINT_URL_S3 / NEON_BUCKET_*\`，Cloudflare R2 常用 \`R2_*\`），应用会自动识别，后台「集成 → 连接自检」会显示来源变量名（只显示名字，不回显密钥）。此时媒体地址统一走 \`/uploads/<key>\` 由**服务端代理回源**：私有桶不需要公开读策略，浏览器也接触不到凭证与桶地址；删除文件时代理缓存会立即失效。需要走 CDN 时再填 \`storage.public_base\` 覆盖。

## 静态导出（WindRelease 式：边缘静态 + 远端后端）

适合"内容读多写少、想把渲染压力放到 CDN"的形态，思路与 WindRelease 的 \`assets + run_worker_first\` 一致：静态资源直接由边缘托管，只有 \`/api\` 这类动态请求打到函数。

\`\`\`bash
npm run export            # 导出到 dist/，或 node scripts/export-static.js ../my-pages
\`\`\`

导出内容：首页与分页、全部文章/页面/分类/标签/归档/说说/友链、\`feeds/*\`、\`sitemap.xml\`、\`robots.txt\`、\`manifest.webmanifest\`、\`_nk/\` 前端资源、\`data/*.json\` 只读快照，以及设置 \`site.cname\` 时生成的 CNAME 文件。导出器不重复实现渲染逻辑——它把路径列表喂给应用自身的路由，所以产物与在线页面逐字节一致，并会写 \`nekolog-export.json\` 清单便于核对。

三步走：

1. 后端照常部署（Vercel / EdgeOne Makers），在「站点 → 后端 API 地址」填后端根地址，例如 \`https://panel.example.com\`；导出前设置好，导出后的页面会把评论、搜索、点赞、友链申请指向它。
2. 在「集成 → API 允许的跨域来源」加上前端域名（分域时必填，否则浏览器会被 CORS 拦住；同源部署留空）。
3. \`dist/\` 交给 EdgeOne Pages / Vercel 静态托管 / 对象存储 + CDN，用 CNAME 绑域。

限制：静态产物是导出时刻的快照，发新文章需要重新导出（后台「工具 → 静态导出」可点，也可挂 CI）；受密码保护的文章不会导出正文；评论审核等仍需进入后台。

## 部署到 EdgeOne Makers

1. 运行时选 Node.js 22+，入口 \`src/edgeone.js\`。
2. \`vercel.json\` 中的函数式路由与 EdgeOne 的页面/函数规则都用同一份 \`routeTable\`（\`src/core/routes-table.js\`），避免两处维护。
3. 数据库与对象存储同样走环境变量；EdgeOne 的对象存储支持 S3 兼容协议，填 \`storage.endpoint\` 即可。
4. 冷启动：连接池在模块作用域缓存，同实例内的后续调用不会重复建连。

## 本地开发

\`\`\`bash
npm i && npm run dev      # http://localhost:3000
\`\`\`

首次访问会跳到 \`/setup\` OOBE（开箱引导）：数据库**不在表单里填**，只读环境变量；OOBE 只做自检与一次性的站点/账号提交。SQLite 走 Node 内置 \`node:sqlite\`，零原生依赖。

## 备份与迁移

后台 → 工具 → 导出：全量 JSON（含设置、文章、评论、媒体索引）与 Hexo 兼容的 Markdown 打包。
数据库自身迁移只需换 \`NEKOLOG_DB_URL\` 再执行 \`/setup/recheck\` 测试连接，表结构会自动创建（当前 schema v1）。\`,
  },
  {
    id: "data",
    title: "数据库与存储",
    icon: "storage",
    md: \`## 支持的方言（推荐顺序：Neon/PostgreSQL → TiDB/MySQL → libSQL → SQLite）

| 方言 | 驱动 | 连接串示例 | 说明 |
|---|---|---|---|
| sqlite | 内置 \`node:sqlite\` | 文件路径，如 \`./data/nekolog.db\` | 单机/容器首选，Serverless 不适用 |
| libsql | \`@libsql/client\` | \`libsql://x.turso.io\` | Turso / libSQL 云服务，需 \`AUTH_TOKEN\` |
| pg | \`pg\` | \`postgresql://u:p@ep-x.neon.tech/db?sslmode=require\` | **首选**：Neon、Supabase、自建 PostgreSQL |
| mysql | \`mysql2\` | \`mysql://u:p@host:4000/db\` | **次选**：TiDB、MySQL 8、MariaDB（同协议） |

跨方言的处理策略：统一使用 \`?\` 占位符（pg 侧自动改写为 \`$n\`）；标识符统一反引号（pg 转双引号）；布尔存 0/1（MySQL 侧 TINYINT 读回强制转数字，模板不会出现 \`true/false\`）；时间存 UTC ISO-8601 字符串，因此 \`ORDER BY date\` 在所有方言都成立；不使用 \`RETURNING\`、自增主键与方言专有函数，ID 由应用生成。

### Neon（PostgreSQL，首选）

- 连接串用带 \`-pooler\` 的 pooled 端点配合 serverless 函数（事务池端口 6543），需要会话级特性再用 5432。
- host 命中 \`.neon.tech\` / \`.supabase.co\`，或 URL 里带 \`sslmode=require\`，会自动启用 TLS（默认 \`rejectUnauthorized:false\`，可用环境变量 \`NEKOLOG_DB_SSL\` 与连接配置收紧）。
- schema 可导出为可读 SQL：\`npm run db:sql\` 生成 \`migrations/<版本>_pg.sql\`，便于审阅或让 DBA 手工执行；\`npm run db:migrate\` 则直接连库执行。
- 无需任何扩展；建表全部 \`CREATE TABLE IF NOT EXISTS\`。

### TiDB / MySQL / MariaDB

- 建表统一 \`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4\`。
- **索引键上限 3072 字节**：utf8mb4 下一个 VARCHAR(512) 已占 2048 字节，多列唯一索引会直接超限。因此凡是参与索引的短串列（slug / kind / status / username / email / token_hash / group_name 等）都归入 \`key\` 类型 → VARCHAR(150)；长文本（正文、渲染 HTML、URL、设置值）归入 \`long\` → LONGTEXT，且绝不出现在索引里。\`npm test\` 里有专门的预算校验（\`indexBudgetIssues\`）。
- upsert 走 \`ON DUPLICATE KEY UPDATE ... VALUES(col)\`，不依赖 PostgreSQL 的 \`ON CONFLICT\`。
- 端口惯例：TiDB 走 4000、MySQL 3306；连接串 \`mysql://user:pw@host:4000/db\` 即可，\`mariadb://\`、\`tidb://\` 同样识别为 MySQL 协议。

## 对象存储

- \`local\`：写入 \`data/uploads/\`，前台通过 \`/uploads/*\` 回源。
- \`s3\`：任何 S3 兼容服务（AWS S3、Cloudflare R2、阿里云 OSS 私有桶+CDN、MinIO、又拍云）。非 AWS 端点会自动启用 path-style。
- 上传限制由 \`storage.max_mb\` 控制，但真正的天花板是平台：Vercel 请求体 ≤ 4.5MB。若需更大文件，建议直传（后端签名）——该能力在路线图上，当前请在集成里配置较小的上限。

## Redis

启用后用于：API/评论限流计数、登录失败锁定、渲染上下文缓存（60s）、验证码答案。未启用则退化为进程内 Map，Serverless 下每实例独立、冷启动清零——这不影响正确性，只影响限流精度。`,
  },
  {
    id: "comment",
    title: "评论、身份与头像",
    icon: "chat_bubble",
    md: `## 两种模式

- **native**：NekoLog 自带评论，数据在自己库里，样式完全服从主题变量。
- **external**：接入 Waline / Artalk / Twikoo / Giscus 等。填写脚本地址、CSS 地址与初始化 JS，前端预留 \`#comment-mount\` 容器与 \`window.NekoLogComments.mountExternal()\` 钩子。

## 身份

- 游客：昵称 + 邮箱（可强制）+ 网站（可选）。邮箱不会公开输出，只有 Gravatar 哈希与用于「记住我」的本地存储。
- 登录：管理员登录后评论自动带 \`博主\` 徽章并直接通过审核。
- 「必须登录」优先级高于「允许游客评论」。

## 审核策略

\`先审后发\` 有 none / all / first（每位访客首条待审）/ guest-only 四档，叠加反垃圾的判定结果取**更严格**的一方。被标为 spam/junk 的评论对游客完全不可见，仅在后台对应状态分类里可查。

## 头像解析顺序

按 \`comment.avatar_priority\`（默认 \`qq,gravatar,site\`）逐个尝试：

1. **qq**：从昵称/邮箱/qzone 链接里提取 QQ 号，走 \`comment.qq_avatar_api\`（默认 \`q1.qlogo.cn\`，可换自建接口，模板占位符 \`{qq}\` / \`{s}\`）。
2. **gravatar**：邮箱 md5，可换国内镜像（\`comment.gravatar_base\` 支持 \`{md5}\` / \`{size}\` / \`{d}\` 占位符），兜底样式与分级沿用 Gravatar 参数。
3. **site**：用户填写的站点域名派生的头像服务，或站点自定义。
4. 全部落空 → 输出昵称首字符的**纯 CSS** 色块（色相由名字哈希得到），不会生成或请求任何图片文件。

图片加载失败时前端自动回退到该色块（\`onerror\` 标记），不会出现破图。

## Qexo 友链对接

NekoLog 可以把 Qexo 当作友链数据源，两种用法互补：

**A. 运行时直连（不入库）** —— 「布局与页面 → 友链数据源」

| 取值 | 行为 |
|---|---|
| local | 只用后台维护的本地友链表（默认）|
| qexo | 只展示 Qexo \`/pub/friends\` 返回的友链 |
| merge | 以 Qexo 为主体，叠加本地记录；**同 URL 时本地字段优先**（名称、简介、分组、颜色、排序都是你改过的生效），本地独有的条目一并保留 |

端点由「集成 → Qexo 端点」提供（填 \`https://panel.catp.cc\` 或直接把文档里的 \`/pub/friends\` 地址贴进来都行，会自动归一）。可选填 Token 后改走 \`/pub/get_friends\`，能读到隐藏项。\`qexo.cache_secs\` 控制缓存；上游挂了会自动降级成 local，后台账号在友链页会看到降级提示，访客看不到。

**B. 一次性导入落库** —— 「内容 → 友链 → Qexo 友链同步」

先「预览差异」（只读，不写库），确认后再「执行导入」：

- create：只新增本地没有的条目，已有条目一律不动；
- merge：更新源站字段（名称/头像/简介/状态），但保留你设定的分组、排序与颜色；
- 隐藏项默认跳过，勾选后会以 \`hidden\` 落库；
- 幂等：再点一次导入是 \`新增 0 条\`；
- 每条都会记下 \`external_id\`（Qexo 的 \`time\` 主键），便于回写与排重。

实现位置：\`src/services/qexo.js\`（客户端与容错）、\`src/services/link-sync.js\`（计划、导入、数据源决议）。去重按归一化 URL（忽略协议、\`www.\`、末尾斜杠、大小写）；Qexo 常见的脏数据（缺协议、\`//\` 开头头像、无名称、\`time\` 带小数秒）都在映射层处理。写操作只接受管理员会话 + CSRF，测试见 \`tests/05-qexo.test.js\`。

回写（在 NekoLog 改友链后同步到 Qexo 的 \`add_friend\` / \`edit_friend\` / \`del_friend\`）当前未实现：需要 Qexo 端 token 具备写权限、且要做失败补偿与冲突策略，避免两边数据打架。要的话按 \`POST /pub/*\` + 表单 token 的方式接进 \`link-sync.js\` 即可。

## 通知

评论邮件通知、企业微信/Telegram 机器人推送在路线图上，当前版本不内置。若要接入，可在后台「高级 → 自定义 JS」或 Worker 侧监听 \`POST /api/v1/comments\` 的响应结果。`,
  },
  {
    id: "security",
    title: "人机验证与反垃圾",
    icon: "shield",
    md: `## 人机验证

| provider | 说明 | 私钥位置 |
|---|---|---|
| off | 不做验证 | — |
| local | 本机出题与判卷：算术 / 字符 / 点选，全部为服务端生成的 SVG，无外部请求 | 服务端 |
| turnstile | Cloudflare Turnstile | 服务端，或经 \`captcha.verify_endpoint\` 交给 Worker |
| hcaptcha / recaptcha | 外部服务 | 同上 |
| custom | 把 \`site_key\` 当作第三方脚本地址，自行在 \`comment\` 表单里注入 | 自定 |

**触发时机** \`captcha.position\`：\`all\` 每次都验；\`guest\` 只验游客；\`smart\` 先跑一遍本地规则，只有非“直接通过”的提交才要求验证——日常体验无感，遇到机器时补一发。

**把私钥挪出主后端**：填 \`captcha.verify_endpoint\`（或 \`ext.worker_base\`）后，NekoLog 会把 \`{token, secret, remoteip}\` POST 到你的 Worker，由 Worker 保管密钥并向服务商校验。适合前端静态托管 / 出网受限的平台。

## 反垃圾流水线

1. 蜜罐字段 \`_hp\`（对真人不可见）→ 命中即静默丢弃并记垃圾。
2. 白名单关键词 → 命中直接通过。
3. 本地规则打分：关键词黑名单（支持 \`*\`）、邮箱域名黑名单、IP 黑名单/前缀、外链数量、纯链接内容、内容过短、连续无意义串、灰产话术、重复内容指纹、同 IP 提交频率。
4. Akismet（可选，可走 Worker 代理）→ 判垃圾则加分。
5. 分数映射：≥85 junk，≥60 spam，≥30 pending，其余 approved，然后再与「先审后发」策略取更严格者。

所有得分与命中的原因都会写进评论记录的 \`reason\` 字段，后台可核对，避免误杀时无法追溯。

## 会话与安全边界

- 会话是 HMAC 签名的 Cookie（无服务端存储），改密会把 \`pwd_version\` 自增，旧 Cookie 立即失效。
- 所有写操作校验 CSRF 双提交；Bearer Token 调用 API 免于 CSRF 但仍受作用域限制。
- \`security.admin_path\` 只是路径混淆，真正的权限判定在服务端每个请求里做。
- 富文本一律过白名单清洗：脚本、iframe、表单、\`on*\` 事件、\`javascript:\` 协议都会被剔除，自定义 CSS 里的 \`expression\` / \`url()\` 也会剥掉。
- 「高级」分区里的自定义 CSS/JS 是站长可信输入，只注入到受登录保护或明确开启的位置。`,
  },
  {
    id: "hexo",
    title: "从 Hexo 迁移",
    icon: "move_up",
    md: `## 导入位置

后台 → 工具 → 从 Hexo 迁移：支持多选 \`.md\` 文件、上传 \`_posts\` 的 zip，或填写服务器上已有仓库的绝对路径（本仓库的 \`source/_posts\` 就是这样被处理的）。

## front-matter 对照

| Hexo | NekoLog | 说明 |
|---|---|---|
| \`title\` | \`posts.title\` | 空则取文件名 |
| \`date\` / \`updated\` | \`date\` / \`updated_at\` | 统一转 UTC ISO |
| \`tags[]\` / \`categories[]\` | \`nk_terms\` + \`nk_post_terms\` | 支持 Butterfly 的多级分类数组 \`[[a,b]]\`，取最后一级 |
| \`permalink\` / \`abbrlink\` / \`id\` | \`slug\` | 按此优先级取短链名；都没有时用**文件名**（与 Hexo 一致，因此旧 URL 不变） |
| \`cover\` / \`photo\` / \`top_img\` | \`cover\` | 取第一个非空 |
| \`comment: false\` | \`allow_comment=0\` | — |
| \`sticky\` / \`topo\` | \`sticky\` | 首页置顶 |
| \`password\` | \`password\` | 文章访问密码 |
| \`toc\` / \`abbr\` / \`math\` / \`aplayer\` 等 | \`meta.hexo\` | 原样保留，便于二次迁移与主题读取 |
| \`layout\` / \`type\` | \`layout\` / \`kind\` | \`type: page\` 直接落到自定义页面 |
| 正文 \`<!-- more -->\` | \`summary\` | 之前的内容自动生成摘要 |
| \`{% note %}\` / \`{% btn %}\` / \`{% hide %}\` / \`{% folding %}\` / \`{% quot %}\` / \`{% asset_img %}\` / \`{% asset_link %}\` / \`{% asset_path %}\` / \`{% inlineImg %}\` / \`{% tabs %}\` / \`{% flink %}\` / \`{% math %}\` | 等价 HTML/Markdown | 在渲染阶段转换，原正文不被改写；\`{% iframe %}\` / \`{% bilibili %}\` 等外嵌降级为可点击引用块（前台白名单不允许 iframe） |

## 链接不断

想把旧站直接接上：把 \`page.post_prefix\`、\`page.post_permalink\`、\`page.category_base\`、\`page.tag_base\`、\`page.archive_path\` 配成与 Hexo \`\_config.yml\` 里 \`permalink\` / \`category_dir\` / \`tag_dir\` 一致，旧 URL 就能原样命中。若原站是 \`\:year/\:month/\:title/\`，选 \`yyyy/mm/slug\` 即可。

## 图片资源

\`adv.hexo.asset_mode\`：

- \`skip\`：完全不动正文里的地址。
- \`reference\`（默认）：把站内绝对路径（\`/images/x.png\`）按 \`storage.public_base\` 重写，别的保持原样。
- \`import-uploads\`：额外尝试把 \`source/uploads\` 目录导入媒体库（本地路径可读时）。`,
  },
  {
    id: "api",
    title: "开放 API",
    icon: "terminal",
    md: `## 只读端点

\`\`\`text
GET  /api/v1/site                站点信息、统计、导航、可用特性
GET  /api/v1/posts?limit&page&tag&category&year&q
GET  /api/v1/posts/:slug         单篇（含 html 与 toc）
GET  /api/v1/pages/:slug
GET  /api/v1/notes?limit&page
GET  /api/v1/links
GET  /api/v1/terms
GET  /api/v1/comments?target=
GET  /api/v1/search?q=
GET  /feeds/rss.xml  /feeds/atom.xml  /sitemap.xml
\`\`\`

## 写入端点

\`\`\`text
POST /api/v1/captcha            取本机验证题（provider=local）
POST /api/v1/comments           发表评论（游客或 Bearer 登录）
POST /api/v1/comments/:id/like  点赞
POST /api/v1/notes/:id/like
POST /api/v1/links/apply        友链申请
\`\`\`

内容接口（文章/页面/说说/友链的增删改）在后台专用命名空间 \`{admin_path}/api/*\` 下，复用同一套数据模型，须管理员会话或 \`write\` 作用域令牌。

## 鉴权与限流

\`\`\`bash
curl -H "Authorization: Bearer nlk_xxx" https://your.site/api/v1/posts?limit=5
\`\`\`

令牌在「集成 → API 令牌」生成，只显示一次。\`api.rate_limit\` 按 IP 每分钟计数，超限返回 429；响应头带 \`x-ratelimit-remaining\`。设置类接口永不通过公开 API 暴露，密钥字段在任何返回里都是脱敏的。`,
  },
  {
    id: "theme",
    title: "主题与自定义",
    icon: "palette",
    md: `## 动态取色

从 \`theme.seed\`（浅色种子）推导 OKLCH tonal palette，生成 M3 的全部颜色角色（primary/on-primary/…/surface_container_highest/outline…），亮暗各一套。改一个值，全站跟着变。系统级 Material You取色由访问者的操作系统/浏览器决定，站点提供的是种子色与手动色。

\`theme.contrast\` 与 \`theme.radius\` 对应 Expressive 的 contrast / shape 变体；\`theme.motion\` 控制弹性缓动，\`reduced\` / \`off\` 会同时尊重 \`prefers-reduced-motion\`。

## 背景与玻璃

- \`theme.bg_image\` 支持任意 URL，默认使用 \`http://t.alcy.cc/fj\` 作为测试底图；\`theme.bg_random\` 打开时会在 URL 上加时间戳，切页时淡入换图。
- \`theme.bg_opacity\` / \`theme.bg_blur\` 控制底图显现程度与模糊；\`theme.glass*\` 控制面板不透明度与 \`backdrop-filter\` 半径。低端设备或长列表建议 \`glass=off\`。

## 排版

\`theme.font_body / font_display / font_mono\` 接收任意 CSS font-family；\`theme.font_scale\` 缩放整套 M3 Type Scale；\`theme.font_cdn\` 留空即完全使用系统字体（国内访问推荐）。

## 注入点

| 位置 | 设置项 | 说明 |
|---|---|---|
| \`<style>\` | \`theme.custom_css\` | 可覆盖任何变量与组件 |
| \`<script>\` | \`theme.custom_js\` | 站内脚本，注意自己承担 XSS 风险 |
| \`<head>\` | \`theme.head_extra\` | 统计、preconnect、站点验证 |
| body 结束前 | \`ext.analytics\` | 与 head 注入分开，便于控制阻塞 |

## 图标与品牌资源

界面图标改为**内置 SVG 精灵**：\`src/views/icons.js\` 定义字形（24 栅格、圆角线帽的线性风格），\`npm run icons\` 生成 \`public/icons.svg\`，模板通过 \`<svg class="nk-ic"><use href="/_nk/icons.svg#nk-i-名字"/></svg>\` 引用。好处是零外链、离线可用、不受 Google Fonts 连通性影响，也不再需要 \`fonts.googleapis.com\` 的 Material Symbols 字体。

可调项（「外观」分区）：

| 设置项 | 作用 |
| --- | --- |
| \`icon.sprite\` | 精灵地址，默认 \`/_nk/icons.svg\`（带内容指纹，可换自建 CDN） |
| \`icon.strength\` | 线宽 stroke-width，默认 1.8；深色背景可提到 1.9-2.2 |
| \`icon.scale\` | 尺寸百分比，边长 = 文本字号 × 系数，因此跟随 M3 字阶缩放 |
| \`icon.offset\` | 基线微调（相对行高的百分比），中文正文建议 -10%~-14% |
| \`icon.caps\` | 线帽 round / square / butt |
| \`icon.fill\` | none 纯线性；soft 时对心形、书签类做低透明度填充 |

 新增图标：在 \`src/views/icons.js\` 的 \`ICONS\` 里加一条 path（\`ALIAS\` 可做同义归一），然后跑 \`npm run icons\`。

 一个容易踩的坑：服务端 \`icon()\` 会经 \`ALIAS\` 归一，但前端 \`nkIcon("name")\` 是直接拼 \`#nk-i-<name>\`，**别名在浏览器里等于引用不存在的 symbol，图标会静默空白**（曾出现在评论点赞按钮上）。所以前端只准写 \`ICONS\` 里的真实字形名；\`npm run icons\` 与契约测试都会硬校验这一点。

 测试还会校验**模板引用的每个图标名都有字形**，写错会直接测出来。

品牌资源（站点图标、Logo、头像、打赏二维码）依旧**不自动生成、不放占位图**，需在「外观 → 品牌图片」自行上传。

## 界面组件库（MDUI 2.x）

\`theme.ui_lib\` 决定控件外壳由谁提供，默认 \`nekolog\`（内置自研 M3 Expressive 组件）。切到 \`mdui\` 后：

- 资源**全部自托管**：\`npm run ui\` 用 esbuild 从 \`src/ui/entry.js\` 打包所选组件，产出 \`public/mdui.js\`（gzip 约 36 KB）与 \`public/mdui.css\`（gzip 约 3.5 KB），经 \`/_nk/\` 分发；页面里不会出现 \`unpkg.com\` 等 CDN 引用。
- 按需引入：只打 16 个组件（button / button-icon / card / dialog / divider / list / list-item / menu / menu-item / snackbar / linear-progress / tabs / tab / tab-panel / navigation-drawer + snackbar 函数），不是 46 个全量（全量 358 KB）。
- 颜色/形状/动效由 \`mduiBridgeVars()\` 桥接：mdui 的颜色变量是 \`r,g,b\` 三元组，与我们的 OKLCH token 形式不同，因此做一次转换（往返偏差实测为 0）；只发 mdui 认识的 37 个角色，我们多出的 success / warning 角色不会写进 CSS。改 \`theme.seed\` 仍然全站生效。
- **表单控件保持原生** \`input\`textarea\`：mdui 的自定义元素在 JS 到位前不渲染内容，用原生控件才能保证无 JS 也能提交、\`FormData\` 逻辑不变；mdui 只负责容器与交互外壳。
- 暗色联动：\`theme.mode\` 会映射成 \`mdui-theme-dark\` / \`mdui-theme-auto\` 类（mdui 用类名而非 \`data-theme\`）。
- 未定义兜底只覆盖浮层组件（dialog / menu / drawer / snackbar），正文与卡片照常渲染，避免拖累 LCP 与无 JS 可读性。

已知取舍（来自 MDUI v2 现状，需知悉）：官方没有 SSR/hydration 文档；默认图标走 Google Fonts 的 Material Icons 字体，我们**不启用**（继续用内置 SVG 精灵，零外部字体）；v2 是经典 M3 而非 M3 Expressive，blob/leaf 形状靠 token 覆盖近似；作者已在开发基于 M3 Expressive 的 v3。已知缺陷可关注 #398（list-item / navigation-bar-item 键盘 Enter/Space 不触发）与 #424（\`tabindex\` 在 mdui-button 上失效）。

## 混合 UI：mdui 在外、MUI 在后台

两套库各司其职，**颜色只有一个真源** \`theme.seed\`：

- **前台（公开页）→ mdui 2.x**：Lit 自定义元素，写在服务端 HTML 里即可，无框架运行时；\`npm run ui\` 产 \`public/mdui.js\`（gzip 36.4 KB）与 \`public/mdui.css\`（gzip 3.5 KB）。开关 \`theme.ui_lib\`（或环境变量 \`NEKOLOG_UI_LIB\`）。
- **后台（重交互）→ MUI 9（React 19 + Emotion）**：实验页 \`/{admin}/next\` 用 MUI 的 Table / Chip / Button 渲染评论审核，**服务端 renderToString + 关键样式内联**，客户端只做 hydration（\`npm run islands\` → \`public/admin-islands.js\`，gzip 120 KB）。
- 两侧取色都从 \`colorRoles()\` 推导：mdui 走 \`mduiBridgeVars()\`（\`r,g,b\` 三元组），MUI 走 \`muiThemeOptions()\`（\`palette.primary.main\` 等）。改种子色两边同时变，不会出现「换库换色」。
- 约束与降级：MUI 岛每行操作都是真实 \`form POST\` + CSRF，**禁用 JS 也能审核**；\`?fallback=1\` 或 react/@mui 缺失时自动退回原评论页，不会 500；hydration 复用同一 \`@emotion/cache\` key 与主题选项，样式只内联一份。
- 已知代价：MUI 客户端包明显大于 mdui（120 KB vs 36 KB gzip），所以只在后台表格类页面启用；mdui 的已知缺陷见上节（#398 键盘、#424 tabindex）。

## 形状尺度

圆角取 Material 3 原始尺度的一半（xs 7 / sm 10 / md 15 / lg 21 / xl 28 / xxl 36 px），按钮与芯片仍为胶囊形；\`icon.scale\` 与 \`theme.radius_scale\` 可在此基础上再缩放，\`theme.radius\` 决定形状族。低分辨率（≤900px）下导航与抽屉改为**文字靠左、图标靠右**，节省横向空间也更贴合单手阅读顺序。

## 结构

\`public/\` 下三件套：\`site.css\`（前台组件样式，读 CSS 变量）、\`site.js\`（换肤/抽屉/评论/懒加载/快捷键）、\`admin.css\` / \`admin.js\`（后台）。改主题优先改变量，不要直接改组件规则。`,
  },
];

export const docById = (id) => DOC_PAGES.find((x) => x.id === id) || DOC_PAGES[0];
