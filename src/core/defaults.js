// NekoLog / core / defaults.js
// 全站设置项的唯一来源：后台表单、前台主题变量、以及后台「文档」分区都由它生成。
// public=true 的项会下发到前台运行时；false 的项只在服务端使用（密钥、开关等，绝不出现在公开接口）。

export const PRODUCT = {
  name: "NekoLog",
  codename: "NekoLog",
  version: "0.1.0",
  spec: "Material You / M3 / M3 Expressive",
  tablePrefix: "nk_",
};

/** 后台分区（左侧导航按此分组） */
export const SECTIONS = [
  { id: "dashboard", label: "概览", icon: "dashboard", desc: "站点状态、内容统计、待办事项" },
  { id: "site", label: "站点", icon: "settings", desc: "名称、地址、语言、分页、页脚、公告" },
  { id: "content", label: "内容", icon: "article", desc: "文章、页面、说说、友链、分类标签、媒体库" },
  { id: "appearance", label: "外观", icon: "palette", desc: "主题色、字体、背景、玻璃质感、圆角、动效、卡片" },
  { id: "layout", label: "布局", icon: "view_quilt", desc: "首页形态、导航、侧栏组件、横幅、目录、归档" },
  { id: "comment", label: "评论", icon: "chat_bubble", desc: "评论开关、审核、身份与头像源、通知" },
  { id: "security", label: "安全", icon: "shield", desc: "登录、会话、人机验证、反垃圾、访问控制" },
  { id: "integrations", label: "集成", icon: "extensions", desc: "数据库、对象存储、Redis、外部服务、API、CDN" },
  { id: "advanced", label: "高级", icon: "code", desc: "自定义 CSS/JS、注入、Feature Flag、迁移与重置" },
  { id: "docs", label: "文档", icon: "menu_book", desc: "全部设置项与功能说明（仅后台可见）" },
];

/**
 * 字段定义
 * type: text | textarea | markdown | url | color | number | switch | select | multiselect | image | code | list | json | secret
 */
export const FIELDS = [
  /* ---------------- 站点 ---------------- */
  { key: "site.title", section: "site", label: "站点名称", type: "text", default: "NekoLog", public: true, help: "浏览器标题、导航 Logo 文案与 Open Graph 站点名。" },
  { key: "site.subtitle", section: "site", label: "站点副标题", type: "text", default: "说时依旧，有泪如倾", public: true, help: "展示在首页横幅与文章页顶部，支持纯文本。" },
  { key: "site.description", section: "site", label: "站点描述", type: "textarea", default: "", public: true, help: "用于 meta description 与 RSS 摘要。" },
  { key: "site.api_base", section: "site", label: "后端 API 地址", type: "url", default: "", public: true, help: "静态导出（WindFlame 式：边缘静态托管 + 远程后端）时填写已部署的 serverless 后端地址，例如 https://panel.example.com；同源部署留空。设置后前端的评论、搜索、点赞、友链申请都会打到这个地址。" },
  { key: "site.cname", section: "site", label: "CNAME（静态托管域名）", type: "text", default: "", public: false, help: "导出静态站点时会写入根目录 CNAME 文件，供 EdgeOne Pages / GitHub Pages 之类静态托管绑定自定义域名；不填则不生成。" },
  { key: "site.url", section: "site", label: "站点地址", type: "url", default: "", public: true, help: "务必带协议且结尾不带 /，用于 canonical、RSS、sitemap、Gravatar 默认图片回退。留空则按请求 Host 推断。" },
  { key: "site.keywords", section: "site", label: "关键词", type: "list", default: [], public: true, help: "每行一个，输出到 meta keywords（多数搜索引擎已忽略）。" },
  { key: "site.language", section: "site", label: "界面语言", type: "select", options: ["zh-CN", "zh-TW", "en", "ja", "ko"], default: "zh-CN", public: true, help: "决定内置词条与 html lang 属性。" },
  { key: "site.timezone", section: "site", label: "时区偏移", type: "number", default: 8, min: -12, max: 14, public: true, help: "用于日期展示与归档分组。存库仍使用 UTC ISO 字符串，避免夏令时问题。" },
  { key: "site.posts_per_page", section: "site", label: "每页文章数", type: "number", default: 8, min: 1, max: 60, public: true, help: "首页、分类、标签、归档共用。" },
  { key: "site.notes_per_page", section: "site", label: "每页说说数", type: "number", default: 20, min: 1, max: 100, public: true, help: "说说流按月份分组后分页。" },
  { key: "site.start_year", section: "site", label: "建站年份", type: "number", default: 2024, public: true, help: "页脚版权区间起点。" },
  { key: "site.footer", section: "site", label: "页脚", type: "markdown", default: "Powered by [NekoLog](https://github.com/awaidea/vercel-hexo-template)", public: true, help: "支持 HTML/Markdown，经白名单清洗后渲染，并套用全站主题变量。" },
  { key: "site.notice", section: "site", label: "全站公告", type: "markdown", default: "", public: true, help: "非空时在首页顶部显示可关闭的公告条；支持 HTML/Markdown，本地存储记录关闭状态。" },
  { key: "site.notice_level", section: "site", label: "公告强调度", type: "select", options: ["info", "warning", "success", "neutral"], default: "info", public: true, help: "对应 M3 语义色：primary / tertiary / secondary / surface。" },
  { key: "site.icp", section: "site", label: "ICP 备案", type: "text", default: "", public: true, help: "在页脚展示并链接到 beian.miit.gov.cn。" },
  { key: "site.police", section: "site", label: "公安备案", type: "text", default: "", public: true, help: "原样展示文本（可填编号），如带图片请在页脚自定义 HTML 中写入。" },
  { key: "site.author", section: "site", label: "默认作者", type: "text", default: "", public: true, help: "文章未指定作者时使用，同时用于 schema.org 结构化数据。" },
  { key: "site.social", section: "site", label: "社交链接", type: "json", default: [], public: true, help: '数组，元素形如 {"name":"GitHub","url":"https://github.com/x","icon":"code"}；icon 取 Material Symbols 名称。' },
  { key: "site.search_enabled", section: "site", label: "站内搜索", type: "switch", default: true, public: true, help: "开启后导航显示搜索入口，使用数据库 LIKE 检索标题/摘要/正文。" },
  { key: "site.rss_enabled", section: "site", label: "RSS / Atom", type: "switch", default: true, public: true, help: "/feeds/rss.xml 与 /feeds/atom.xml。" },
  { key: "site.sitemap_enabled", section: "site", label: "sitemap.xml", type: "switch", default: true, public: true, help: "/sitemap.xml，包含文章、页面、分类、标签。" },
  { key: "site.robot", section: "site", label: "robots.txt", type: "textarea", default: "User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /setup", public: false, help: "直接输出到 /robots.txt。" },

  /* ---------------- 外观 ---------------- */
  { key: "theme.mode", section: "appearance", label: "配色模式", type: "select", options: ["auto", "light", "dark"], default: "auto", public: true, help: "auto 跟随系统 prefers-color-scheme，用户可在导航手动切换并持久化。" },
  { key: "theme.seed", section: "appearance", label: "主题色（浅色）", type: "color", default: "#6750A4", public: true, help: "M3 动态取色的种子。系统取色（Material You）由访问者浏览器/系统决定，站点提供此兜底色与手动取色。" },
  { key: "theme.seed_dark", section: "appearance", label: "主题色（深色）", type: "color", default: "#D0BCFF", public: true, help: "深色模式下的主色，留空则自动从浅色种子推导。" },
  { key: "theme.contrast", section: "appearance", label: "对比度等级", type: "select", options: ["default", "high", "highest"], default: "default", public: true, help: "对应 M3 Expressive 的 contrast 变体 token。" },
  { key: "theme.font_body", section: "appearance", multiline: true, label: "正文字体", type: "text", default: "'Roboto Flex','Noto Sans SC','PingFang SC','Microsoft YaHei',system-ui,sans-serif", public: true, help: "全站默认字体族，可填任意 CSS font-family 值。" },
  { key: "theme.font_display", section: "appearance", multiline: true, label: "标题字体", type: "text", default: "'Roboto Flex','Noto Serif SC',serif", public: true, help: "用于 Display/Headline 级排版；未填则回退正文字体。" },
  { key: "theme.font_mono", section: "appearance", multiline: true, label: "等宽字体", type: "text", default: "'JetBrains Mono','SFMono-Regular',Consolas,monospace", public: true, help: "代码块与行内代码。" },
  { key: "theme.font_scale", section: "appearance", label: "字号缩放", type: "number", default: 100, min: 80, max: 140, public: true, help: "百分比；配合 M3 Typography Scale 整体缩放。" },
  { key: "theme.font_cdn", section: "appearance", label: "字体 CDN", type: "url", default: "https://fonts.googleapis.com/css2?family=Roboto+Flex:opsz,wght@8..144,100..1000&display=swap", public: true, help: "留空则不加载外部字体，改用系统字体栈（国内访问建议留空或替换为自建源，如 zeoseven 的 fontsapi 聚合结果）。" },
  { key: "theme.bg_image", section: "appearance", label: "全站背景图", type: "url", default: "http://t.alcy.cc/fj", public: true, help: "支持静态 URL，或形如 url|random 的随机源；随机底图会在每次进入时刷新。留空则用纯色底。" },
  { key: "theme.bg_random", section: "appearance", label: "底图随机", type: "switch", default: true, public: true, help: "开启后为背景 URL 追加时间戳参数，并按导航切换淡入更换。" },
  { key: "theme.bg_opacity", section: "appearance", label: "背景透明度", type: "number", default: 22, min: 0, max: 100, public: true, help: "暗色遮罩之上背景图的可见度（%）。" },
  { key: "theme.bg_blur", section: "appearance", label: "背景模糊", type: "number", default: 0, min: 0, max: 40, public: true, help: "px；对背景层做高斯模糊，低端设备建议 ≤ 12。" },
  { key: "theme.surface_tint", section: "appearance", label: "表面着色强度", type: "number", default: 8, min: 0, max: 60, public: true, help: "M3 surface tint：卡片/导航从主色取色的比例（%），影响整体氛围。" },
  { key: "theme.glass", section: "appearance", label: "玻璃质感", type: "select", options: ["off", "soft", "strong"], default: "soft", public: true, help: "对导航栏、侧栏、卡片施加 backdrop-filter。关闭可提升滚动性能。" },
  { key: "theme.glass_opacity", section: "appearance", label: "面板透明度", type: "number", default: 78, min: 20, max: 100, public: true, help: "玻璃面板背景不透明度（%）。" },
  { key: "theme.glass_blur", section: "appearance", label: "面板模糊", type: "number", default: 18, min: 0, max: 40, public: true, help: "backdrop-filter blur 半径（px）。" },
  { key: "theme.ui_lib", section: "appearance", label: "界面组件库", type: "select", options: ["nekolog", "mdui"], default: "nekolog", help: "nekolog = 内置自研 M3 Expressive 组件；mdui = 叠加 MDUI 2.x（Material You）组件外壳。两者共用同一套颜色/形状 token，资源全部自托管在 /_nk/ 下，不引用任何 CDN 与图标字体。" , public: true},
  { key: "theme.radius", section: "appearance", label: "圆角尺度", type: "select", options: ["sharp", "soft", "round", "expressive"], default: "expressive", public: true, help: "M3 Expressive 形状族：full / extra-large / 非对称花形。sharp 接近直角。" },
  { key: "theme.radius_scale", section: "appearance", label: "圆角缩放", type: "number", default: 100, min: 0, max: 200, public: true, help: "百分比，全局缩放形状 token。" },
  { key: "theme.motion", section: "appearance", label: "动效", type: "select", options: ["spring", "standard", "reduced", "off"], default: "spring", public: true, help: "spring 使用 Expressive 弹性缓动；reduced/off 尊重无障碍偏好并降低 GPU 开销。" },
  { key: "icon.sprite", section: "appearance", label: "图标精灵地址", type: "url", default: "/_nk/icons.svg", public: true, help: "内置 SVG symbol 精灵的地址，默认随站点发布、零外链；可换成自建 CDN，留空则回退内置路径。" },
  { key: "icon.strength", section: "appearance", label: "图标线条粗细", type: "number", default: 1.8, min: 1, max: 2.6, public: true, help: "线性图标在 24 栅格下的 stroke-width；深色背景建议 1.9-2.2，正文密集时保持 1.7 以下更清爽。" },
  { key: "icon.scale", section: "appearance", label: "图标大小", type: "number", default: 100, min: 70, max: 160, public: true, help: "百分比。图标边长 = 所在文本字号 × 该系数，因此会跟随 M3 字阶自动缩放，无需逐组件调整。" },
  { key: "icon.offset", section: "appearance", label: "基线偏移", type: "number", default: -12, min: -30, max: 10, public: true, help: "百分比，相对行高的垂直微调；中文正文里 -10%~-14% 视觉最稳。" },
  { key: "icon.caps", section: "appearance", label: "线帽样式", type: "select", options: ["round", "square", "butt"], default: "round", public: true, help: "SVG stroke-linecap；round 与内置图标风格一致，square 更硬朗，butt 端点齐平。" },
  { key: "icon.fill", section: "appearance", label: "部分图标填充", type: "select", options: ["none", "soft"], default: "none", public: true, help: "soft 时对心形/书签等图标做低透明度填充，用于强调激活态；none 为纯线性。" },
  { key: "theme.content_width", section: "appearance", label: "内容最大宽度", type: "number", default: 1180, min: 720, max: 1800, public: true, help: "px，正文容器宽度；断点策略始终优先于该值。" },
  { key: "theme.card_gap", section: "appearance", label: "卡片间距", type: "number", default: 20, min: 0, max: 48, public: true, help: "px；同时用于栅格槽位与版块间距，小屏会自动收紧。" },
  { key: "theme.custom_css", section: "advanced", label: "自定义 CSS", type: "code", default: "", public: false, help: "注入到 </head> 前的 <style>，可覆盖任何主题变量与组件样式。" },
  { key: "theme.custom_js", section: "advanced", label: "自定义 JS", type: "code", default: "", public: false, help: "注入到 </body> 前的 <script>。该字段仅在“高级”分区且需要二次确认，注意 XSS 与供应链风险。" },
  { key: "theme.head_extra", section: "advanced", label: "head 附加 HTML", type: "code", default: "", public: false, help: "统计代码、preconnect、验证文件等。原样输出，请自行保证可信。" },

  /* ---------------- 品牌图片（禁止自动生成） ---------------- */
  { key: "brand.favicon", section: "appearance", label: "站点图标 (favicon)", type: "image", default: "", public: true, help: "必须自行上传（建议 64×64 PNG 或 SVG）。系统绝不生成占位图标；未设置时前台仅输出文本标签。" },
  { key: "brand.logo", section: "appearance", label: "导航 Logo", type: "image", default: "", public: true, help: "需自行上传（建议 SVG/透明 PNG，横向自适应）；未上传则导航只显示站点名称文字。" },
  { key: "brand.logo_dark", section: "appearance", label: "导航 Logo（深色）", type: "image", default: "", public: true, help: "需自行上传，系统不会自动生成或反色处理；未设置时深色模式复用亮色 Logo。" },
  { key: "brand.avatar", section: "appearance", label: "作者头像", type: "image", default: "", public: true, help: "需自行上传，用于文章署名、说说与导航抽屉；系统不会生成默认头像图片。" },
  { key: "brand.og_image", section: "appearance", label: "默认分享图", type: "image", default: "", public: true, help: "需自行上传，作为 Open Graph 兜底分享图；文章自带封面时优先文章封面。" },
  { key: "brand.banner", section: "appearance", label: "首页横幅图", type: "image", default: "", public: true, help: "需自行上传；留空则横幅使用站点主色渐变，不会生成任何图片。" },

  /* ---------------- 布局 ---------------- */
  { key: "layout.home", section: "layout", label: "首页形态", type: "select", options: ["grid", "list", "feature-grid", "waterfall"], default: "grid", public: true, help: "grid 双列卡片；list 单列信息流；feature-grid 首篇大卡 + 网格；waterfall 瀑布（纯 CSS columns）。" },
  { key: "layout.card_style", section: "layout", label: "卡片样式", type: "select", options: ["overlay", "split", "plain"], default: "overlay", public: true, help: "overlay 封面打底；split 图文左右分栏；plain 无封面纯文字。" },
  { key: "layout.card_cover", section: "layout", label: "封面比例", type: "select", options: ["16:9", "4:3", "1:1", "3:4"], default: "16:9", public: true, help: "影响卡片与列表封面的裁剪比例。" },
  { key: "layout.nav", section: "layout", label: "导航项", type: "json", default: [], public: true, help: '数组，元素 {"label":"文章","url":"/","icon":"article","target":"_self"}。留空则自动生成默认导航（首页/文章/分类/标签/说说/友链/关于）。' },
  { key: "layout.nav_style", section: "layout", label: "导航形态", type: "select", options: ["floating", "bar", "drawer"], default: "floating", public: true, help: "floating 顶部悬浮胶囊（Expressive 风）；bar 通栏；drawer 仅侧边抽屉。" },
  { key: "layout.sidebar", section: "layout", label: "侧栏组件", type: "multiselect", options: ["profile", "toc", "categories", "tags", "card-info", "notice", "friends", "stream", "comments"], default: ["profile", "card-info", "categories", "tags"], public: true, help: "宽屏时右侧显示，顺序即数组顺序；窄屏自动折叠到正文下方。" },
  { key: "layout.banner", section: "layout", label: "横幅显示", type: "select", options: ["home-only", "all", "off"], default: "home-only", public: true, help: "横幅 = 标题 + 副标题 + 统计数字。" },
  { key: "layout.banner_stats", section: "layout", label: "横幅统计项", type: "multiselect", options: ["posts", "categories", "tags", "notes", "words", "created", "updated", "visits"], default: ["posts", "categories", "tags", "words"], public: true, help: "words 为全站中文/英文字数合计，created 为建站天数。" },
  { key: "layout.post_meta", section: "layout", label: "文章头部信息", type: "multiselect", options: ["date", "updated", "category", "tag", "author", "views", "comments", "wordage", "reading", "share"], default: ["date", "category", "tag", "views", "comments"], public: true, help: "文章页信息行，顺序按勾选项。" },
  { key: "layout.post_toc", section: "layout", label: "文章目录", type: "switch", default: true, public: true, help: "由 Markdown 标题生成，可被文章 front-matter 的 toc 覆盖。" },
  { key: "layout.post_copyright", section: "layout", label: "版权声明", type: "switch", default: true, public: true, help: "文章底部版权块，链接指向原文。" },
  { key: "layout.post_related", section: "layout", label: "相关推荐", type: "switch", default: true, public: true, help: "按共享标签数排序，取前 N 篇。" },
  { key: "layout.post_reward", section: "layout", label: "打赏", type: "switch", default: false, public: true, help: "开启后需在“品牌图片”上传二维码，配置项：layout.reward_qr_wechat / layout.reward_qr_alipay。" },
  { key: "layout.reward_qr_wechat", section: "layout", label: "打赏二维码（微信）", type: "image", default: "", public: true, help: "需自行上传收款码图片；未上传时前台不显示该入口，也不生成占位。" },
  { key: "layout.reward_qr_alipay", section: "layout", label: "打赏二维码（支付宝）", type: "image", default: "", public: true, help: "需自行上传收款码图片；未上传时前台不显示该入口，也不生成占位。" },
  { key: "layout.pinned_note", section: "layout", label: "置顶说说预览", type: "switch", default: true, public: true, help: "首页顶部展示最新一条置顶说说；关闭后说说仅在 /notes/ 出现。" },
  { key: "layout.note_comments", section: "layout", label: "说说评论", type: "switch", default: true, public: true, help: "说说页可为每条说说开启评论（受全站评论开关与单条 allow_comment 共同约束）。" },
  { key: "layout.archive_mode", section: "layout", label: "归档形态", type: "select", options: ["timeline", "yearly", "simple"], default: "timeline", public: true, help: "时间线 / 按年折叠 / 精简列表。" },
  { key: "layout.scroll_progress", section: "layout", label: "阅读进度条", type: "switch", default: true, public: true, help: "文章页顶部指示阅读进度。" },
  { key: "layout.backtop", section: "layout", label: "返回顶部", type: "switch", default: true, public: true, help: "滚动超过 1 屏后出现的 FAB。" },
  { key: "layout.dark_toggle", section: "layout", label: "深浅色切换按钮", type: "switch", default: true, public: true, help: "关闭后仍可由系统 auto 策略决定配色。" },

  /* ---------------- 页面开关（类 Hexo 页面系统） ---------------- */
  { key: "page.home_slug", section: "layout", label: "首页路径", type: "text", default: "/", public: true, help: "系统路由，自定义页面不可占用。" },
  { key: "page.post_prefix", section: "layout", label: "文章路径前缀", type: "text", default: "/post/", public: true, help: "对应 Hexo permalink 的 :year/:month 组合方式，见 post_permalink。留空或设为 / 时文章仅能通过 permalink 形态访问；修改即时生效。" },
  { key: "page.post_permalink", section: "layout", label: "文章链接形态", type: "select", options: ["slug", "yyyy/mm/slug", "yyyy-mm/slug", "id"], default: "slug", public: true, help: "迁移 Hexo 时选择与原 permalink 一致的形态即可保持链接不变。" },
  { key: "page.category_base", section: "layout", label: "分类路径前缀", type: "text", default: "/category/", public: true, help: "Hexo category_generator 的默认前缀为 category；修改即时生效，旧前缀地址将不再解析。" },
  { key: "page.tag_base", section: "layout", label: "标签路径前缀", type: "text", default: "/tag/", public: true, help: "同 Hexo tag_generator；修改即时生效。" },
  { key: "page.archive_path", section: "layout", label: "归档路径", type: "text", default: "/archive/", public: true, help: "对应 Hexo archive_generator 的归档首页；时间线/按年/精简形态见 layout.archive_mode。" },
  { key: "page.notes_path", section: "layout", label: "说说路径", type: "text", default: "/notes/", public: true, help: "NekoLog 特有；可映射 Hexo 的 memos 页面。" },
  { key: "page.links_path", section: "layout", label: "友链路径", type: "text", default: "/links/", public: true, help: "对应 Butterfly 的 link 页面。" },
  { key: "page.categories_path", section: "layout", label: "分类总览路径", type: "text", default: "/categories/", public: true, help: "汇总所有分类的列表页路径；与单个分类前缀 category_base 不同。" },
  { key: "page.tags_path", section: "layout", label: "标签总览路径", type: "text", default: "/tags/", public: true, help: "标签云页面路径，展示全部标签及其文章数量。" },
  { key: "page.search_path", section: "layout", label: "搜索路径", type: "text", default: "/search/", public: true, help: "搜索结果页；同时提供 /api/v1/search 供前端浮层即时检索。" },
  { key: "page.links_source", section: "layout", label: "友链数据源", type: "select", options: ["local", "qexo", "merge"], default: "local", public: false, help: "local 只用本地友链表；qexo 直接展示 Qexo 的公开友链（不再需要导入）；merge 以 Qexo 为主体、叠加本地记录（本地改过的名称/简介/分组/排序优先）。远程不可达时自动降级为 local 并在页面提示站长。" },
  { key: "page.links_page_style", section: "layout", label: "友链布局", type: "select", options: ["card-grid", "list", "carousel"], default: "card-grid", public: true, help: "卡片网格 / 列表 / 横向轮播。" },
  { key: "page.links_intro", section: "layout", label: "友链页说明", type: "markdown", default: "", public: true, help: "支持 HTML/Markdown；常用于放置申请说明与站长信息。" },
  { key: "page.links_apply", section: "layout", label: "允许友链申请", type: "switch", default: true, public: true, help: "开启后友链页出现申请表，进入后台待审队列。" },
  { key: "page.notes_intro", section: "layout", label: "说说页说明", type: "markdown", default: "", public: true, help: "支持 HTML/Markdown。" },
  { key: "page.notes_media", section: "layout", label: "说说允许图片", type: "switch", default: true, public: true, help: "关闭后仅纯文本。" },

  /* ---------------- 评论 ---------------- */
  { key: "comment.enabled", section: "comment", label: "全站评论", type: "switch", default: true, public: true, help: "单篇可由 front-matter 的 comment: false 覆盖。" },
  { key: "comment.provider", section: "comment", label: "评论系统", type: "select", options: ["native", "external"], default: "native", public: true, help: "native 使用 NekoLog 内置评论；external 走外部系统（Waline/Artalk/Twikoo/Giscus 等），需在下方填脚本地址与容器选择器。" },
  { key: "comment.external_script", section: "comment", label: "外部评论脚本", type: "url", default: "", public: true, help: "例：https://cdn.jsdelivr.net/npm/@waline/client/dist/waline.js" },
  { key: "comment.external_css", section: "comment", label: "外部评论样式", type: "url", default: "", public: true, help: "外部评论系统的 CSS。" },
  { key: "comment.external_init", section: "comment", label: "外部评论初始化 JS", type: "code", default: 'NekoLogComments.mountExternal({ el: "#comment-mount" });', public: true, help: "在脚本加载后执行，可引用 window.Waline 等全局对象。" },
  { key: "comment.guest", section: "comment", label: "允许游客评论", type: "switch", default: true, public: true, help: "游客填昵称 + 邮箱 + 网站（可选）。关闭后必须登录。" },
  { key: "comment.require_login", section: "comment", label: "必须登录", type: "switch", default: false, public: true, help: "与“允许游客评论”互斥，优先级更高。" },
  { key: "comment.field_email", section: "comment", label: "邮箱必填", type: "switch", default: true, public: true, help: "用于 Gravatar 与通知；未填则使用去标识化哈希占位。" },
  { key: "comment.field_site", section: "comment", label: "允许填写网站", type: "switch", default: true, public: true, help: "对外链接自动追加 rel=\"nofollow noopener\"。" },
  { key: "comment.moderate", section: "comment", label: "先审后发", type: "select", options: ["none", "all", "first", "guest-only"], default: "first", public: true, help: "none 直接发布；all 全部待审；first 每位访客首条待审；guest-only 仅游客待审。" },
  { key: "comment.max_depth", section: "comment", label: "最大嵌套层数", type: "number", default: 3, min: 1, max: 6, public: true, help: "超出层级自动扁平为对父级作者的引用。" },
  { key: "comment.max_length", section: "comment", label: "评论字数上限", type: "number", default: 1500, min: 50, max: 8000, public: false, help: "服务端强制截断/拒绝。" },
  { key: "comment.interval", section: "comment", label: "提交间隔（秒）", type: "number", default: 30, min: 0, max: 600, public: false, help: "同 IP 或同邮箱的最小间隔，用于限流。" },
  { key: "comment.markdown", section: "comment", label: "评论支持 Markdown", type: "switch", default: true, public: true, help: "白名单子集：粗斜体、链接、行内代码、代码块、引用、图片（受头像设置约束）。" },
  { key: "comment.close_after", section: "comment", label: "自动关闭评论（天）", type: "number", default: 0, min: 0, max: 3650, public: true, help: "0 表示不按时间关闭。" },
  { key: "comment.show_count", section: "comment", label: "显示评论数", type: "switch", default: true, public: true, help: "卡片与文章头部信息行。" },
  { key: "comment.gravatar_base", section: "comment", label: "Gravatar 源", type: "url", default: "https://www.gravatar.com/avatar/", public: true, help: "可替换为国内镜像（如 weavatar、cravatar），需以 / 结尾且接受 {md5} 作为路径。" },
  { key: "comment.gravatar_default", section: "comment", label: "Gravatar 兜底样式", type: "select", options: ["mp", "identicon", "monsterid", "wavatar", "retro", "blank"], default: "mp", public: true, help: "无对应头像时的回退，遵循 Gravatar 的 d 参数。" },
  { key: "comment.gravatar_rating", section: "comment", label: "Gravatar 分级", type: "select", options: ["g", "pg", "r", "x"], default: "g", public: true, help: "对应 Gravatar 的 r 分级参数，限制可见头像等级（g 最宽松，x 含成人内容）。" },
  { key: "comment.qq_avatar_api", section: "comment", label: "QQ 头像接口", type: "url", default: "https://q1.qlogo.cn/g?b=qq&nk={qq}&s=100", public: true, help: "评论者昵称或邮箱前缀为纯数字 QQ 号时启用；{qq} 会被替换。也可填自建 API。" },
  { key: "comment.avatar_priority", section: "comment", label: "头像优先级", type: "select", options: ["qq,gravatar,site", "gravatar,qq,site", "site,gravatar,qq"], default: "qq,gravatar,site", public: true, help: "site 表示用户自填头像地址；均无时输出首字母色块（由 CSS 生成，不产出图片文件）。" },
  { key: "comment.anonymous_name", section: "comment", label: "匿名昵称", type: "text", default: "猫猫头", public: true, help: "昵称缺失时的展示值。" },
  { key: "comment.pin_label", section: "comment", label: "博主标识", type: "text", default: "博主", public: true, help: "管理员评论徽章。" },

  /* ---------------- 安全 / 反垃圾 / 人机验证 ---------------- */
  { key: "security.session_secret", section: "security", label: "会话密钥", type: "secret", default: "", public: false, help: "用于签名会话 Cookie 与 CSRF Token。留空则从环境变量 NEKOLOG_SECRET 读取，两者都空会自动生成并持久化。" },
  { key: "security.admin_path", section: "security", label: "后台路径", type: "text", default: "/admin", public: false, help: "仅为路径混淆，权限始终由服务端校验。路由在应用启动时注册，修改后需重启或等待实例冷启动生效。" },
  { key: "security.allow_register", section: "security", label: "开放注册", type: "switch", default: false, public: true, help: "关闭时仅可在后台“用户”中创建账号；评论不需要注册。" },
  { key: "security.login_attempts", section: "security", label: "登录失败上限", type: "number", default: 8, min: 3, max: 50, public: false, help: "超出后对该 IP 锁定 15 分钟（内存计数，重启清零；配 Redis 可持久）。" },
  { key: "security.cookie_secure", section: "security", label: "Cookie Secure", type: "switch", default: true, public: false, help: "HTTP 调试环境可关闭；生产必须为开。" },
  { key: "security.csp", section: "security", label: "Content-Security-Policy", type: "code", default: "", public: false, help: "留空使用内置宽松策略（允许 self、data:、https: 图片与字体，strict-origin-when-cross-origin）。填了则完全覆盖。" },
  { key: "captcha.provider", section: "security", label: "人机验证", type: "select", options: ["off", "local", "turnstile", "hcaptcha", "recaptcha", "custom"], default: "local", public: true, help: "local 为本机生成的一次性图形/算术题（服务端出图与校验，零外部依赖）；其余为外部服务。" },
  { key: "captcha.local_style", section: "security", label: "本机验证题型", type: "select", options: ["arith", "chars", "click"], default: "arith", public: true, help: "arith 算术题（SVG 渲染）；chars 扭曲字符；click 按提示点选图形（纯 SVG+JS，不加载外部脚本）。" },
  { key: "captcha.theme", section: "security", label: "验证 UI 主题", type: "select", options: ["auto", "light", "dark"], default: "auto", public: true, help: "外部脚本（如 Turnstile）也会读取该值。" },
  { key: "captcha.size", section: "security", label: "验证组件尺寸", type: "select", options: ["compact", "flexible", "normal"], default: "flexible", public: true, help: "compact 适配移动端，避免溢出容器。" },
  { key: "captcha.site_key", section: "security", label: "验证 Site Key", type: "text", default: "", public: true, help: "外部服务的公钥；custom 模式下填第三方脚本地址。" },
  { key: "captcha.secret_key", section: "security", label: "验证 Secret Key", type: "secret", default: "", public: false, help: "私钥仅服务端持有；若后端受限（如纯静态部署）可改为填写 worker 代理地址。" },
  { key: "captcha.verify_endpoint", section: "security", label: "验证代理地址", type: "url", default: "", public: false, help: "Cloudflare Worker / 自建函数，接收 {token, remoteip} 并返回 {success}。用于把私钥挪出主后端。" },
  { key: "captcha.position", section: "security", label: "验证时机", type: "select", options: ["guest", "all", "smart"], default: "smart", public: true, help: "smart：命中关键词/新访客/高频提交时才要求验证，降低打扰。" },
  { key: "spam.akismet", section: "security", label: "启用 Akismet", type: "switch", default: false, public: false, help: "提交评论时调用 Akismet REST，判为 spam 直接进垃圾箱并在后台留痕。" },
  { key: "spam.akismet_key", section: "security", label: "Akismet Key", type: "secret", default: "", public: false, help: "wordpress.com 分配的 API key。" },
  { key: "spam.words", section: "security", label: "关键词黑名单", type: "list", default: [], public: false, help: "每行一个，命中即标记 spam；支持 * 通配。" },
  { key: "spam.words_white", section: "security", label: "关键词白名单", type: "list", default: [], public: false, help: "命中则跳过所有反垃圾判定直接发布。" },
  { key: "spam.email_block", section: "security", label: "邮箱域名黑名单", type: "list", default: [], public: false, help: "每行一个域名，支持 * 通配。" },
  { key: "spam.link_limit", section: "security", label: "外链数量阈值", type: "number", default: 3, min: 0, max: 20, public: false, help: "超过则转待审。0 表示不检查。" },
  { key: "spam.dup_seconds", section: "security", label: "重复提交抑制（秒）", type: "number", default: 120, min: 0, max: 86400, public: false, help: "同 IP+同内容指纹在该时间内直接拒绝。" },
  { key: "spam.honeypot", section: "security", label: "蜜罐字段", type: "switch", default: true, public: false, help: "表单中放置对用户不可见的 _hp 字段，非空即静默丢弃。" },
  { key: "spam.ip_block", section: "security", label: "IP 黑名单", type: "list", default: [], public: false, help: "每行一个 IP 或 CIDR 前缀。" },

  /* ---------------- 集成 ---------------- */
  { key: "db.dialect", section: "integrations", label: "数据库方言", type: "select", options: ["sqlite", "libsql", "pg", "mysql"], default: "sqlite", public: false, help: "由安装向导写入，运行期只读。改配置需重新执行 /setup 或用环境变量覆盖。" },
  { key: "db.url", section: "integrations", label: "数据库连接串", type: "secret", default: "", public: false, help: "postgres://、mysql://、libsql://、file:./data/nekolog.db；环境变量 NEKOLOG_DB_URL 优先级最高。" },
  { key: "storage.driver", section: "integrations", label: "存储驱动", type: "select", options: ["local", "s3"], default: "local", public: false, help: "local 写入实例磁盘（Serverless 环境会丢失，生产建议 S3/R2）。" },
  { key: "storage.endpoint", section: "integrations", label: "S3 Endpoint", type: "url", default: "", public: false, help: "留空为 AWS；R2 填 https://<account>.r2.cloudflarestorage.com，又拍雨/七牛等填各自兼容端点。" },
  { key: "storage.bucket", section: "integrations", label: "Bucket", type: "text", default: "", public: false, help: "对象存储桶名；与 Access/Secret Key 一起决定能否写入，可在集成页的自检里立即验证。" },
  { key: "storage.region", section: "integrations", label: "Region", type: "text", default: "auto", public: false, help: "R2 可填 auto。" },
  { key: "storage.key", section: "integrations", label: "Access Key", type: "secret", default: "", public: false, help: "建议授予最小权限（仅该桶 PutObject）。" },
  { key: "storage.secret", section: "integrations", label: "Secret Key", type: "secret", default: "", public: false, help: "仅服务端使用，任何公开接口都不会返回。" },
  { key: "storage.prefix", section: "integrations", label: "路径前缀", type: "text", default: "nekolog/", public: false, help: "对象 key 前缀。" },
  { key: "storage.public_base", section: "integrations", label: "资源公网地址", type: "url", default: "", public: true, help: "CDN 或桶的公开访问根地址；留空则用 <endpoint>/<bucket> 拼接。" },
  { key: "storage.max_mb", section: "integrations", label: "上传大小上限(MB)", type: "number", default: 8, min: 1, max: 50, public: false, help: "受运行时限制（Vercel 函数体 ≤ 4.5MB）影响，超限时会给出明确提示。" },
  { key: "storage.image_quality", section: "integrations", label: "图片质量", type: "number", default: 82, min: 40, max: 100, public: false, help: "预留字段：接入图片处理服务时使用。" },
  { key: "redis.enabled", section: "integrations", label: "启用 Redis", type: "switch", default: false, public: false, help: "用于缓存渲染片段、限流计数、会话防重放。未启用则退化为进程内 Map（Serverless 下每实例独立）。" },
  { key: "redis.url", section: "integrations", label: "Redis URL", type: "secret", default: "", public: false, help: "redis://user:pass@host:port/db；Upstash 也支持 redis://。" },
  { key: "redis.prefix", section: "integrations", label: "键前缀", type: "text", default: "nekolog:", public: false, help: "共享实例时用于隔离。" },
  { key: "api.enabled", section: "integrations", label: "开放 API", type: "switch", default: true, public: false, help: "/api/v1 只读端点与评论写入开关。" },
  { key: "api.allow_origin", section: "integrations", label: "API 允许的跨域来源", type: "list", default: [], public: false, help: "静态前端与后端不同源时必须配置：填前端域名（如 https://blog.example.com），支持 * 通配；留空则不下发 CORS 头。仅作用于 /api 与 /feeds。" },
  { key: "api.rate_limit", section: "integrations", label: "API 速率限制/分钟", type: "number", default: 120, min: 0, max: 10000, public: false, help: "按 IP 计；0 表示不限制。" },
  { key: "api.tokens_note", section: "integrations", label: "API 令牌", type: "text", default: "", public: false, help: "在“集成 → API 令牌”中生成，Bearer 方式携带，可限定只读或读写作用域。" },
  { key: "ext.analytics", section: "integrations", label: "统计脚本", type: "code", default: "", public: false, help: "GA/Umami/Plausible 等 <script> 片段，原样注入 body 结束前。" },
  { key: "qexo.endpoint", section: "integrations", label: "Qexo 端点", type: "url", default: "", public: false, help: "友链数据源站点根地址，例如 https://panel.catp.cc；会自动补全 /pub/friends，允许直接粘贴文档里的接口地址。留空表示不启用。" },
  { key: "qexo.token", section: "integrations", label: "Qexo API Token", type: "secret", default: "", public: false, help: "可选。填写后可调用 /pub/get_friends 读取包含隐藏项的全部友链；留空只用公开的 /pub/friends。Token 只存服务端，任何公开接口都不会返回。" },
  { key: "qexo.cache_secs", section: "integrations", label: "友链缓存时长（秒）", type: "number", default: 300, min: 0, max: 86400, public: false, help: "Qexo 结果的缓存时间，避免每次访问友链页都打外部接口；0 表示不缓存。启用 Redis 时为全站共享。" },
  { key: "qexo.group_name", section: "integrations", label: "导入分组名", type: "text", default: "友情链接", public: false, help: "从 Qexo 导入或运行时合并时，源站友链归属的分组；本地已有的分组信息在合并模式下优先。" },
  { key: "ext.worker_base", section: "integrations", label: "Cloudflare Worker 代理", type: "url", default: "", public: false, help: "把人机验证校验、评论反垃圾等出站请求交给 Worker，规避平台出网限制与私钥暴露。" },
  { key: "ext.services", section: "integrations", label: "外接服务清单", type: "json", default: [], public: true, help: '数组，元素 {"name":"RSSHub","url":"...","icon":"rss","enabled":true}；用于在侧栏“卡片信息”展示可配置的外部服务链接。' },
  { key: "ext.comment_bridge", section: "integrations", label: "评论同步目标", type: "multiselect", options: [], default: [], public: false, help: "预留：通过 Worker 把评论同步到 Telegram / Matrix / Mastodon。当前版本在后台标注为“未启用”。" },

  /* ---------------- 高级 ---------------- */
  { key: "adv.feature_flags", section: "advanced", label: "实验特性", type: "multiselect", options: ["edge-cache", "pwa", "view-transition", "code-highlight", "latex", "mermaid"], default: ["code-highlight"], public: true, help: "均为渐进增强：code-highlight 内置无外部依赖；latex/mermaid 走 CDN 懒加载（填 adv.cdn_* 可换镜像）；view-transition 需浏览器支持；edge-cache 为 HTML 响应加 CDN 缓存头；pwa 输出 manifest 链接。" },
  { key: "adv.hexo.keep_frontmatter", section: "advanced", label: "迁移时保留原始 front-matter", type: "switch", default: true, public: false, help: "写入 post.meta.hexo 便于后续二次迁移与调试。" },
  { key: "adv.hexo.asset_mode", section: "advanced", label: "迁移资源处理", type: "select", options: ["skip", "import-uploads", "reference"], default: "reference", public: false, help: "skip 不改写图片地址；reference 仅重写站内绝对路径；import-uploads 尝试把 uploads 目录导入媒体库。" },
  { key: "adv.cdn", section: "advanced", label: "前端 CDN 根地址", type: "url", default: "https://cdn.jsdelivr.net/npm", public: true, help: "KaTeX / Mermaid 等按需加载脚本的 CDN 根地址；国内建议改为 fastly.jsdelivr.net 或自托管镜像。" },
  { key: "adv.backup_note", section: "advanced", label: "备份", type: "text", default: "", public: false, help: "在“工具 → 导出”可下载 JSON 全量备份与 Markdown 打包。" },
];

/** 默认导航（layout.nav 留空时使用） */
export const DEFAULT_NAV = [
  { label: "首页", url: "/", icon: "home" },
  { label: "文章", url: "/post/", icon: "article" },
  { label: "归档", url: "/archive/", icon: "calendar_month" },
  { label: "分类", url: "/categories/", icon: "folder" },
  { label: "标签", url: "/tags/", icon: "sell" },
  { label: "说说", url: "/notes/", icon: "chat_bubble" },
  { label: "友链", url: "/links/", icon: "handshake" },
];

/** 按 section 聚合，供后台表单与文档分区使用 */
export function fieldsBySection(section) {
  return FIELDS.filter((f) => f.section === section);
}
export function fieldMap() {
  const m = {};
  for (const f of FIELDS) m[f.key] = f;
  return m;
}
export function defaultSettings() {
  const out = {};
  for (const f of FIELDS) out[f.key] = structuredClone(f.default);
  return out;
}
export const PUBLIC_KEYS = FIELDS.filter((f) => f.public).map((f) => f.key);
export const SECRET_KEYS = FIELDS.filter((f) => f.type === "secret").map((f) => f.key);
