// NekoLog / views / icons.js
// 内置图标：不再依赖任何图标字体或外部 CDN（原 Material Symbols 方案已移除）。
// 统一按 24×24 栅格、圆角线帽的线性风格绘制，观感延续 M3，但零网络请求、离线可用。
//
// 说明：这里只提供界面功能性图标。站点 Logo / favicon / 头像 / 二维码这类品牌资源
// 不在本文件范围内，也不得由系统生成——保持「交由用户上传」的策略。

export const ICONS = {
  add: "M12 5v14M5 12h14",
  article: "M7 5h10M7 9h10M7 13h7M5 3h14a1 1 0 011 1v16a1 1 0 01-1 1H5a1 1 0 01-1-1V4a1 1 0 011-1z",
  auto_awesome: "M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9L18 15z",
  block: "M12 3a9 9 0 100 18 9 9 0 000-18zM5.6 5.6l12.8 12.8",
  bold: "M7 4h6a4 4 0 010 8H7zM7 12h7a4 4 0 010 8H7z",
  italic: "M15 4h-6M14 4l-4 16M15 20H9",
  build: "M14.7 6.3a4 4 0 005.2 5.2L15 11l-2-2 1.7-2.7zM9.3 9.3L4 14.6a2 2 0 102.8 2.8L12 12M9.3 9.3l2.4 2.4",
  calendar_month: "M5 6h14a1 1 0 011 1v12a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1zM8 3v4M16 3v4M4 11h16",
  campaign: "M4 10v4a1 1 0 001 1h2l7 4V5L7 9H5a1 1 0 00-1 1zM18 8a5 5 0 010 8",
  category: "M4 6h6l2 2h8a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V7a1 1 0 011-1z",
  chat_bubble: "M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1H9l-4 4V6a1 1 0 011-1z",
  check: "M5 13l4 4L19 7",
  check_small: "M7 12.5l3 3 7-7",
  chevron_left: "M15 5l-7 7 7 7",
  chevron_right: "M9 5l7 7-7 7",
  close: "M6 6l12 12M18 6L6 18",
  cloud_upload: "M7 17a4 4 0 010-8 5 5 0 019.6-1.4A3.5 3.5 0 0117 17M12 12v7M9 15l3-3 3 3",
  code: "M9 7l-5 5 5 5M15 7l5 5-5 5",
  content_copy: "M9 9h9a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1v-9a1 1 0 011-1zM6 15H5a1 1 0 01-1-1V5a1 1 0 011-1h9a1 1 0 011 1v1",
  dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  data_object: "M12 3c4.4 0 8 4 8 9s-3.6 9-8 9-8-4-8-9 3.6-9 8-9zM4 12h16",
  dark_mode: "M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z",
  light_mode: "M12 7a5 5 0 100 10 5 5 0 000-10zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19",
  delete: "M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13M10 11v6M14 11v6",
  description: "M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zM14 3v5h5M9 13h7M9 17h7",
  dns: "M4 5h16v5H4zM4 14h16v5H4zM7 7.5h.01M7 16.5h.01",
  done_all: "M2 13l3 3 6-7M9 14l1 2 5-6M14 8l1 2 6-7",
  download: "M12 4v10M8 11l4 4 4-4M5 19h14",
  edit: "M5 17.5L16.5 6l2 2L7 19.5H5v-2zM18 4.5l2 2",
  edit_note: "M4 5h11M4 9h8M4 13h6M17 13l4 4-6 6h-4v-4l6-6z",
  email: "M4 6h16a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V7a1 1 0 011-1zM3.5 7L12 13l8.5-6",
  error: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 8v5M12 16h.01",
  expand_more: "M6 9l6 6 6-6",
  expand_less: "M6 15l6-6 6 6",
  extensions: "M9 4h3a2 2 0 114 0h3v3a2 2 0 110 4v3h-3a2 2 0 10-4 0H9v-3a2 2 0 100-4V4z",
  fact_check: "M4 6h9M4 12h7M4 18h5M15 11l3 3 6-6",
  favorite: "M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0112 8.6a4.1 4.1 0 017.5 2c0 4.8-7.5 9.4-7.5 9.4z",
  flip_to_front: "M4 7h10a2 2 0 012 2v9M6 5L4 7l2 2M20 17H10a2 2 0 01-2-2V6",
  folder_open: "M3 7a1 1 0 011-1h4l2 2h8a1 1 0 011 1v1H6L3 18V7zM6 10h13a1 1 0 011 1l-2 7H5l1-8z",
  format_list_numbered: "M4 6h.5V10M4 14h1.5M4 18h1M9 6h11M9 12h11M9 18h11",
  format_quote: "M9 6c-2.8 0-5 2.2-5 5s2.2 5 5 5c0-3 1-4 3-5M20 6c-2.8 0-5 2.2-5 5s2.2 5 5 5c0-3 1-4 3-5",
  horizontal_rule: "M4 12h16M6 6h12M6 18h12",
  group: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M17 5.5a3 3 0 010 6M18 14a6 6 0 013.5 5",
  handshake: "M7 12l3-3 3 2 2-2 4 3M4 11l3-3 3 3M4 11v4a1 1 0 001 1h1M20 12v3a1 1 0 01-1 1h-1M9 14l2 2M12 16l2-2",
  history: "M12 7a5 5 0 11-4.9 6M4 8V4M4 8h4M12 9v3.5l2.5 1.5",
  home: "M4 11l8-7 8 7v8a1 1 0 01-1 1h-5v-6H10v6H5a1 1 0 01-1-1v-8z",
  hourglass_top: "M7 4h10M7 20h10M8 4v3l4 4 4-4V4M8 20v-3l4-4 4 4v3",
  image: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM9 11a2 2 0 100-4 2 2 0 000 4zM4 17l5-4 4 3 3-2 4 3",
  perm_media: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM12 11a2 2 0 100 4 2 2 0 000-4z",
  import_export: "M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4M4 12h4M16 12h4",
  inbox: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM3 14h5l1 2h6l1-2h5",
  info: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 8h.01",
  key: "M15 9a4 4 0 10-3.5 3.96L9 15.5 7.5 14 6 15.5 4.5 14 3 15.5V21h5.5l8-8A4 4 0 0015 9z",
  keyboard_arrow_up: "M6 15l6-6 6 6",
  keyboard_arrow_down: "M6 9l6 6 6-6",
  link: "M10 14a4 4 0 010-5.7l2-2a4 4 0 015.7 5.7l-1 1M14 10a4 4 0 010 5.7l-2 2A4 4 0 016.3 12l1-1",
  list: "M4 6h1.5M4 12h1.5M4 18h1.5M9 6h11M9 12h11M9 18h11",
  list_alt: "M4 6h1.5M4 12h1.5M4 18h1.5M9 5h11a1 1 0 011 1v12a1 1 0 01-1 1H9a1 1 0 01-1-1V6a1 1 0 011-1z",
  location_on: "M12 3a6.5 6.5 0 016.5 6.5C18.5 15 12 21 12 21S5.5 15 5.5 9.5A6.5 6.5 0 0112 3zM12 11.5a2 2 0 100-4 2 2 0 000 4z",
  lock: "M7 11V8a5 5 0 0110 0v3M5 11h14a1 1 0 011 1v7a1 1 0 01-1 1H5a1 1 0 01-1-1v-7a1 1 0 011-1zM12 14.5v2.5",
  logout: "M10 5H5a1 1 0 00-1 1v12a1 1 0 001 1h5M15 8l4 4-4 4M9 12h10",
  menu: "M4 7h16M4 12h16M4 17h16",
  menu_book: "M12 6c-2-1.6-4.5-2-8-2v14c3.5 0 6 .4 8 2 2-1.6 4.5-2 8-2V4c-3.5 0-6 .4-8 2zM12 6v14",
  mode_comment: "M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1H9l-4 4V6a1 1 0 011-1zM8 9h8M8 12h5",
  monitor_heart: "M4 5h16a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM8 19h8M12 8.5c.8-1.4 3-1 3 .8 0 1.6-3 3.2-3 3.2s-3-1.6-3-3.2c0-1.8 2.2-2.2 3-.8z",
  mood: "M12 3a9 9 0 100 18 9 9 0 000-18zM9 14.5s1 1.5 3 1.5 3-1.5 3-1.5M9 10h.01M15 10h.01",
  more_horiz: "M6 12h.01M12 12h.01M18 12h.01",
  more_vert: "M12 6h.01M12 12h.01M12 18h.01",
  open_in_new: "M14 4h6v6M20 4l-9 9M18 13v6a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h6",
  palette: "M12 3c5 0 9 3.6 9 8 0 3-2.2 4.5-4.5 4.5H15a2 2 0 00-1.5 3.3A2 2 0 0112 20c-5 0-9-3.6-9-8.5C3 7 7 3 12 3zM7.5 12a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM11 9.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM15.5 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  person: "M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20a7.5 7.5 0 0115 0",
  person_add: "M10 12a4 4 0 100-8 4 4 0 000 8zM3 20a7 7 0 0112-5M18 13v6M15 16h6",
  public: "M12 3a9 9 0 100 18 9 9 0 000-18zM3.5 9h17M3.5 15h17M12 3c2.5 2.4 2.5 15.6 0 18M12 3c-2.5 2.4-2.5 15.6 0 18",
  publish: "M12 16V5M8 9l4-4 4 4M5 19h14",
  push_pin: "M12 15v6M9 3h6l-1 6 3 3H7l3-3-1-6z",
  refresh: "M20 12a8 8 0 11-2.3-5.7M20 4v4h-4",
  reply: "M9 10L4 14l5 4M4 14h9a7 7 0 017 7v-1",
  rocket_launch: "M12 3c3.5 2 5.5 5.5 5.5 9.5L15 19H9l-2.5-6.5C6.5 8.5 8.5 5 12 3zM12 12a1.8 1.8 0 100-3.6A1.8 1.8 0 0012 12zM7 19l-2 2M17 19l2 2M10 19v2M14 19v2",
  save: "M5 4h11l3 3v12a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM8 4v5h7V4M8 20v-6h8v6",
  schedule: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5.5l3.5 2",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM16.5 16.5L21 21",
  sell: "M5 8h14l1 11H4L5 8zM8.5 8V6a3.5 3.5 0 017 0v2",
  send: "M4 12l16-8-6 16-3-6-7-2z",
  settings: "M12 15a3 3 0 100-6 3 3 0 000 6zM12 3l1 2.5 2.7-.6 1.4 2.3-1.7 2.2 1.7 2.2-1.4 2.3-2.7-.6L12 21l-1-2.5-2.7.6L6.9 17 8.6 14.8 6.9 12.6l1.4-2.3 2.7.6L12 3z",
  shield: "M12 3l8 3v6c0 4.4-3.2 8-8 9-4.8-1-8-4.6-8-9V6l8-3zM9 12l2 2 4-4",
  stream: "M6 6h12M6 12h12M6 18h8",
  task_alt: "M12 3a9 9 0 100 18 9 9 0 000-18zM8.5 12.5l2.5 2.5 5-5",
  terminal: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM7 10l2.5 2L7 14M12.5 15H17",
  text_snippet: "M6 4h9l3 3v13H6zM19 11h-4M9 9h4M9 14h6",
  tips_and_updates: "M12 3a6 6 0 014 10.5V16H8v-2.5A6 6 0 0112 3zM9 19h6M10 21h4",
  toggle_on: "M8 7h8a5 5 0 010 10H8a5 5 0 010-10zM16 10a2 2 0 100 4 2 2 0 000-4z",
  tune: "M4 8h8M16 8h4M4 16h4M12 16h8M14 5v6M8 13v6",
  update: "M20 12a8 8 0 11-2.3-5.7M20 4v4h-4M12 8v4.5l3 1.5",
  verified: "M12 3l7 3v5c0 4-2.8 7.5-7 9-4.2-1.5-7-5-7-9V6l7-3zM9 12l2 2 4-4",
  view_quilt: "M4 4h16v16H4zM14 4v16M4 10h10M4 15h10",
  visibility: "M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12S18 17.5 12 17.5 2.5 12 2.5 12zM12 14.8a2.8 2.8 0 100-5.6 2.8 2.8 0 000 5.6z",
  volunteer_activism: "M12 8.5c-1-2-4.5-2-5 .5-.4 2.2 2.4 4.5 5 6.5 2.6-2 5.4-4.3 5-6.5-.5-2.5-4-2.5-5-.5zM4 20h16",
  vpn_key: "M14 8a4 4 0 10-3.5 4L8 14.5 6.5 13 5 14.5 3.5 13V18H8l7-7a4 4 0 00-.9-3.9z",
  warning: "M12 4l9 16H3l9-16zM12 10v4M12 17h.01",
  weather: "M7 16a4 4 0 010-8 5 5 0 019.6-1.2A3.6 3.6 0 0117 16H7zM9 19l-1 2M13 19l-1 2M17 19l-1 2",
  dot: "M12 12m-2.5 0a2.5 2.5 0 105 0 2.5 2.5 0 10-5 0",
};

/** 同义/近义名归一，避免为同一图形重复绘制 */
export const ALIAS = {
  a: "dot", action: "list", actor: "person", add_a_photo: "perm_media", add_circle: "add",
  add_circle_outline: "add", add_photo_alternate: "perm_media", allow_comment: "mode_comment",
  allow_ping: "link", alt: "description", article: "description", author: "person",
  author_id: "person", avatar: "person", bio: "description", brand: "palette",
  cat_off: "category", category: "category", celebration: "auto_awesome", chat: "chat_bubble",
  check_small: "check", check_circle: "task_alt", circle: "dot", clicks: "visibility", color: "palette", comment: "mode_comment",
  content: "description", copy: "content_copy", cover: "image", created_at: "schedule",
  date: "schedule", default: "tune", detail: "description", display_name: "person",
  doc: "description", draft: "edit_note", email: "email", enabled: "toggle_on",
  ext: "extensions", featured: "verified", filename: "description", fingerprint: "fingerprint",
  fmt: "code", group_name: "group", hash: "data_object", height: "expand_less",
  html: "code", id: "tag", images: "perm_media", ip: "dns", is_admin: "verified",
  key_name: "key", kind: "category", lang: "translate", last_login: "history",
  last_used: "history", layout: "view_quilt", level: "signal", likes: "favorite",
  link_url: "link", more: "more_horiz", name: "label", object_key: "data_object",
  order: "sort", parent: "call_split", parent_id: "call_split", password: "lock",
  pending: "hourglass_top", permission: "shield", phone: "phone", post: "description",
  post_id: "article", prefix: "label", privacy: "lock", provider: "dns", public_url: "link",
  pwd_version: "lock", reason: "description", role: "admin", scopes: "key", score: "signal",
  sgroup: "group", site: "public", size: "aspect_ratio", skey: "key", slug: "label",
  sort: "sort", spam: "block", svalue: "data_object", status: "toggle_on", storage: "dns",
  sticky: "push_pin", summary: "article", target_id: "link", target_type: "category",
  term_id: "tag", text: "article", title: "article", token_hash: "key",
  top: "keyboard_arrow_up", ua: "description", updated_at: "update", url: "link",
  user: "person", user_id: "person", username: "person", views: "visibility",

  arrow_back: "chevron_left", arrow_forward: "chevron_right", arrow_upward: "keyboard_arrow_up",
  arrow_downward: "keyboard_arrow_down", bolt: "flash_on", build_circle: "build",
  calendar_today: "calendar_month", category_outlined: "category", chat_bubble_outline: "chat_bubble",
  cloud: "weather", cog: "settings", danger: "block", database: "dns",
  delete_outline: "delete", dns: "dns", editor: "edit", expand: "unfold_more",
  favorite_border: "heart", feedback: "campaign", file: "description", filter_alt: "filter",
  flag: "flag", function: "data_object", gear: "settings", help: "info",
  hourglass_empty: "hourglass_top", https: "lock", inbox: "inbox", label: "label",
  labels: "label", languages: "translate", library_books: "menu_book", lightbulb: "tips_and_updates",
  line_style: "horizontal_rule", list_alt: "list", local_offer: "tag", lock_open: "lock",
  mail: "email", manage_accounts: "person", memory: "dns", menu_open: "menu",
  message: "chat_bubble", news: "description", note: "description", notes: "article",
  notifications: "campaign", palette: "palette", pin: "push_pin", ping: "link",
  policy: "shield", print: "description", push_pin: "push_pin", quote: "format_quote",
  rate_review: "tips_and_updates", receipt: "description", redo: "update",
  remove: "remove", rocket: "rocket_launch", rss: "rss", rule: "fact_check",
  segment: "list", share: "share", shell: "terminal", show_chart: "insights",
  style: "palette", subject: "article", swap_horiz: "import_export", swap_vert: "sort",
  sync: "refresh", tab: "browser", table_chart: "grid_on", tag: "tag", task: "task_alt",
  thumb_up: "favorite", timeline: "insights", topic: "category", translate: "translate",
  trending_up: "insights", type: "article", undo: "reply", upload: "cloud_upload",
  usage: "insights", user: "person", widgets: "grid_on", wrap_text: "article",
};

/** 额外补齐别名里引用但未绘制的字形 */
Object.assign(ICONS, {
  tag: "M4 6h8l8 8-6 6-8-8V6z",
  label: "M4 6h9l7 6-7 6H4z",
  translate: "M4 6h8M8 4v2c0 5-2.5 8-5 9M6 11c1.5 3 4 5 6 5M13 20l4-10 4 10M15 16h4",
  "call_split": "M16 4v4a3 3 0 01-3 3H8M8 11l3-3M8 11l3 3M16 20v-4",
  sort: "M7 4v16M7 20l-3-3M7 4l3 3M17 20V4M17 4l3 3M17 20l-3-3",
  insights: "M4 19h16M7 16V9M12 16V6M17 16v-4",
  admin: "M12 3l7 3v5c0 4-2.8 7.5-7 9-4.2-1.5-7-5-7-9V6l7-3zM12 10v3",
  grid_on: "M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16",
  aspect_ratio: "M4 7h16v10H4zM8 10v4M16 10v4",
  browser: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM3 9h18M6 7h.01M8.5 7h.01",
  flash_on: "M13 3L6 13h5l-1 8 7-10h-5l1-8z",
  filter: "M4 5h16l-6 7v6l-4-2v-4L4 5z",
  flag: "M6 4v17M6 5h11l-2 4 2 4H6",
  fullscreen: "M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4",
  function: "M8 20c2 0 2-4 2-8s0-8 2-8M7 11h6",
  "unfold_more": "M8 9l4-4 4 4M8 15l4 4 4-4",
  remove: "M6 12h12",
  rss: "M5 5a14 14 0 0114 14M5 11a8 8 0 018 8M6 20h.01",
  share: "M15 8a3 3 0 100-6 3 3 0 000 6zM17 16.5a3 3 0 100 6 3 3 0 000-6zM7 13.5a3 3 0 100-6 3 3 0 000 6zM9.5 10.5l6-2.5M9.5 13l6 2.5",
  signal: "M5 19h.01M10 19V9M15 19V5M20 19v-8",
  swim: "M4 18c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2M14 9a2 2 0 100-4 2 2 0 000 4z",
  table: "M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14",
  time: "schedule",
  traffic: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5",
  "grid_view": "grid_on",
  heart: "M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0112 8.6a4.1 4.1 0 017.5 2c0 4.8-7.5 9.4-7.5 9.4z",
  folder: "M3 7a1 1 0 011-1h5l2 2h9a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V7z",
  fingerprint: "M12 4a8 8 0 00-8 8M12 4a8 8 0 018 8M12 8a4 4 0 00-4 4v3M12 8a4 4 0 014 4v1M12 12v7M9.5 20c.6-1.4.9-3 .9-4.5a1.6 1.6 0 013.2 0c0 1.2.2 2.6.7 3.8",
  phone: "M6 3h3l1.5 4-2 1.5a11 11 0 005 5L15 11.5 19 13v3a2 2 0 01-2.2 2A14.5 14.5 0 014.5 7.2 2 2 0 016.5 5z",
  mark_chat_unread: "M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1H9l-4 4V6a1 1 0 011-1zM9 10h.01M12 10h.01M15 10h.01",
  move_up: "M12 20V6M6 12l6-6 6 6M4 3h16",
  unfold_more: "M8 9l4-4 4 4M8 15l4 4 4-4",
});

export {
  iconTag as icon,
};

/** 允许用户在设置里手填图标名，给常见拼写做别名兜底（单复数、近义词） */
Object.assign(ALIAS, {
  account: "person", accounts: "group", apps: "grid_on", attachment: "link",
  bag: "sell", bandage: "health", books: "menu_book", bulb: "tips_and_updates",
  calendar: "calendar_month", card: "credit_card", cards: "credit_card", cash: "payments",
  chart: "insights", chart_line: "insights", chat: "chat_bubble", chats: "chat_bubble",
  cloud: "weather", coins: "volunteer_activism", comments: "chat_bubble", compose: "edit",
  config: "settings", control: "tune", controls: "tune", credit: "credit_card",
  cube: "dns", dark: "dark_mode", dash: "dashboard", database: "dns", db: "dns",
  design: "palette", devices: "dns", disk: "dns", dollar: "payments", donate: "volunteer_activism",
  edit2: "edit_note", engine: "dns", entry: "logout", expand: "unfold_more",
  extension: "extensions", extensions_outlined: "extensions", eye: "visibility",
  feed: "rss", gamepad: "sports_esports", gift: "redeem", globe: "public",
  gear: "settings", grid: "grid_view", health: "monitor_heart", heart: "favorite",
  house: "home", ideas: "tips_and_updates", inbox_in: "download", items: "category",
  key2: "vpn_key", lamp: "tips_and_updates", light: "light_mode", list_view: "view_list",
  log: "history", login: "logout", logs: "article", mail: "email", moon: "dark_mode",
  motion: "insights", note: "article", notes: "article", package: "category",
  paint: "palette", paper: "article", password2: "lock", payment: "payments",
  photo: "image", photos: "perm_media", pin: "push_pin", plane: "flight",
  plug: "dns", plugin: "extensions", posts: "article", pricetag: "sell",
  privacy2: "shield", prod: "dns", quote: "format_quote", react: "favorite",
  region: "public", release: "rocket_launch", reports: "description", rocket: "rocket_launch",
  sales: "sell", server: "dns", settings2: "settings_applications", shop: "sell",
  snake: "pest_control", social: "group", soft: "extensions", star: "star",
  stars: "star", stats: "insights", storage2: "dns", store: "sell", sun: "light_mode",
  talk: "chat_bubble", tags: "sell", tasks: "task_alt", tools: "build", topics: "category",
  trash: "delete", truck: "local_shipping", ui: "palette", ui2: "design_services",
  user2: "account_circle", users: "group", verify: "verified", wallet: "payments",
  widget: "widgets", widgets_alt: "grid_view", writing: "edit_note",
});

/** 再补齐这些别名指向的字形 */
Object.assign(ICONS, {
  payments: "M3 6h18v12H3zM3 10h18M16.5 14h2",
  credit_card: "M3 6h18a1 1 0 011 1v10a1 1 0 01-1 1H3a1 1 0 01-1-1V7a1 1 0 011-1zM2 10h20M6 14h4",
  redeem: "M4 8h16v11H4zM4 8l2-4h12l2 4M12 8v11M9.5 11.5c-1.6 0-2.5-2 0-2.5s3 2.5 0 2.5z",
  "sports_esports": "M7 10h10a4 4 0 014 4v1a2 2 0 01-3.5 1.3L16 15H8l-1.5 1.3A2 2 0 013 15v-1a4 4 0 014-4zM7 7v3M5.5 8.5h3M16 9h.01M18 11h.01",
  local_shipping: "M3 7h11v9H3zM14 11h4l3 3v2h-7zM7 19a1.8 1.8 0 100-3.6A1.8 1.8 0 007 19zM18 19a1.8 1.8 0 100-3.6A1.8 1.8 0 0018 19z",
  flight: "10 20l2-6 6 2-1 1-4-1-1 4zM4 15l16-6-2-2-6 1-4-4-2 1 2 4-4 1z".replace(/^10 /, "M10 "),
  pest_control: "M12 6a3 3 0 100 6 3 3 0 000-6zM6 20c0-4 2.5-7 6-7s6 2.6 6 6M8 8L5 5M16 8l3-3M12 3V1.5",
  "design_services": "M6 3v18M6 3l4 4-4 4M14 21a4 4 0 014-4M18 17l-6 6",
  view_list: "M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h11",
  account_circle: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 8.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM7.5 17.5a5 5 0 019 0",
  "settings_applications": "M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v5H4zM17 13.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z",
  widgets: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14v6M14 17h6",
  star: "M12 3.5l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-2.9L6.7 20l1.1-6-4.4-4.2 6-.8L12 3.5z",
  inventory_2: "M3 8l2-4h14l2 4M3 8h18v11a1 1 0 01-1 1H4a1 1 0 01-1-1V8zM9 12h6",
  health: "M12 4v16M4 12h16",
  bandage: "M6 4h12v16H6zM9 9.5h.01M12 9.5h.01M15 9.5h.01M9 14.5h.01M12 14.5h.01M15 14.5h.01",
});

/** 解析图标名：别名归一 + 未知名兜底为通用点，并容忍空格/大写 */
export function resolveIcon(name) {
  const raw = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
  if (!raw) return "dot";
  if (ICONS[raw]) return raw;
  const viaAlias = ALIAS[raw];
  if (viaAlias && ICONS[viaAlias]) return viaAlias;
  return "dot";
}

let SPRITE = "";
/** sprite 地址（由 core/app.js 在启动时注入带指纹的 URL；未注入则退回默认路径） */
export function setSpriteUrl(url) {
  SPRITE = String(url || "").replace(/#.*$/, "");
}
export function spriteUrl() {
  return SPRITE || "/_nk/icons.svg";
}

/**
 * 渲染图标。标签同时带上历史类名 .ms，使既有尺寸规则依旧生效
 * （字号驱动图标大小：.nk-ic 的宽高为 1em）。
 */
export function iconTag(name, cls = "", attrs = "") {
  const n = resolveIcon(name);
  // class 同时给出 .nk-ic 与历史类名 .ms，使既有按字号调尺寸的规则继续生效
  const classes = ["nk-ic", "ms", cls].filter(Boolean).join(" ");
  return `<svg class="${classes}" aria-hidden="true" focusable="false"${attrs ? " " + attrs : ""}><use href="${spriteUrl()}#nk-i-${n}"></use></svg>`;
}

/** 生成 sprite；只为真正用到的名字产出符号，控制体积 */
export function buildSprite(used = []) {
  const set = new Set(["dot"]);
  for (const u of used) set.add(resolveIcon(u));
  const symbols = [...set]
    .filter((n) => ICONS[n])
    .map((n) => `<symbol id="nk-i-${n}" viewBox="0 0 24 24"><path d="${ICONS[n]}"/></symbol>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" class="nk-sprite" aria-hidden="true" focusable="false">${symbols}</svg>`;
}

/** 独立 sprite 文件内容（含全部字形，供 /_nk/icons.svg 使用） */
export function buildSpriteFile() {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute">',
    Object.keys(ICONS)
      .sort()
      .map((n) => `<symbol id="nk-i-${n}" viewBox="0 0 24 24"><path d="${ICONS[n]}"/></symbol>`)
      .join(""),
    "</svg>",
    "",
  ].join("\n");
}
