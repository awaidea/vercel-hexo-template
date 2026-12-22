// NekoLog / ui / render-island.js
// 服务端渲染一个 MUI 岛：返回可插入后台外壳的 HTML、需要内联的关键样式，
// 以及供客户端 hydration 使用的序列化 props。
//
// 约定：
//  · 样式内联进 <head>，否则首帧是未加样式的 MUI 结构（FOUC）；
//  · props 放在 <script type="application/json">，不使用内联事件处理器，兼容 CSP；
//  · 即使客户端包缺失或 JS 被禁用，服务端 HTML 仍然可用——每行审核操作都是真实 form POST。

import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { CacheProvider } from "@emotion/react";
import createEmotionServer from "@emotion/server/create-instance";
import { ThemeProvider } from "@mui/material/styles";
import { createEmotionCache } from "./emotion.js";

/** 文本节点转义：Emotion 生成的 css 里可能出现 </style> 之类的序列 */
const escText = (v) => String(v).replace(/</g, "\\3c ").replace(/>/g, "\\3e ").replace(/&/g, "\\26 ");

/** props 内嵌 JSON 时避免 </script> 提前闭合标签 */
const escJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/**
 * @param {(props:any)=>any} Component 纯函数组件（createElement 书写，无需 JSX 转译）
 * @param {{props:object, theme?:object}} opts theme 为 MUI createTheme 结果
 */
export function renderIsland(Component, { name = "island", props = {}, theme = null, themeOptions = null } = {}) {
  const cache = createEmotionCache();
  const { extractCriticalToChunks } = createEmotionServer(cache);

  const tree = theme ? h(ThemeProvider, { theme }, h(Component, props)) : h(Component, props);
  const html = renderToString(h(CacheProvider, { value: cache }, h("div", { id: `nk-island-${name}`, "data-island": name }, tree)));
  const chunks = extractCriticalToChunks(html);
  const css = chunks.styles
    .map((x) => `<style data-emotion="${x.key} ${x.ids.join(" ")}">${escText(x.css)}</style>`)
    .join("\n");

  // hydration 需要与服务端完全一致的主题输入，因此把主题选项一起交给客户端
  const payload = escJson({ island: name, props, themeOptions });
  return { html, css, mountId: `nk-island-${name}`, propsTag: `<script type="application/json" id="nk-island-${name}-props">${payload}</script>` };
}
