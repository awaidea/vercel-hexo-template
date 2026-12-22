// NekoLog / ui / boot.js
// MUI 岛的客户端入口：由 scripts/build-islands.js 打成 public/admin-islands.js。
//
// hydration 的前提是「服务端与客户端用同一份主题选项 + 同一个 Emotion 缓存 key」，
// 否则 Emotion 的哈希类名不同，React 会废弃服务端 DOM 重渲染，白丢 SSR 的意义。

import { createElement as h, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import { CacheProvider } from "@emotion/react";
import { createEmotionCache } from "./emotion.js";
import { CommentBoard } from "./comment-board.js";

const ISLANDS = { comments: CommentBoard };

function boot() {
  const host = document.getElementById("nk-island-comments");
  const raw = document.getElementById("nk-island-comments-props");
  if (!host || !raw) return;

  let payload = null;
  try {
    payload = JSON.parse(raw.textContent || "{}");
  } catch {
    return; // 数据异常时保留服务端 HTML，不做任何破坏性操作
  }
  const { props = {}, themeOptions = null } = payload;
  const Component = ISLANDS[payload.island] || CommentBoard;

  // 样式已经由服务端内联（data-emotion 标记），客户端复用同名缓存避免重复注入
  const cache = createEmotionCache();
  const theme = themeOptions ? createTheme(themeOptions) : null;
  const tree = h(Component, props);

  hydrateRoot(
    host,
    h(StrictMode, null, h(CacheProvider, { value: cache }, theme ? h(ThemeProvider, { theme }, tree) : tree)),
    {
      onRecoverableError(err) {
        // 主题/时间格式化差异等可恢复问题不应打断后台使用
        if (typeof console !== "undefined" && process.env.NODE_ENV !== "production") console.warn("[island]", err);
      },
    }
  );
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
