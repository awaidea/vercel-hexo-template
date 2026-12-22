// NekoLog / ui / comment-board.js
// MUI 版评论审核板（实验页 /admin/next）。刻意用 createElement 而不是 JSX：
// 服务端要能直接 import 同一份组件渲染 HTML，客户端复用同一模块做 hydration，
// 不必为 Node 引入 JSX 转译链，npm test 也不依赖预构建产物。

import { createElement as h } from "react";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Chip from "@mui/material/Chip";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import Alert from "@mui/material/Alert";

const TABS = [
  { id: "pending", label: "待审" },
  { id: "approved", label: "已通过" },
  { id: "spam", label: "垃圾" },
  { id: "junk", label: "废弃" },
  { id: "any", label: "全部" },
];

const TONE = { pending: "warning", approved: "success", spam: "default", junk: "default" };
const CUT = 260;

/** 审核动作：真实 form + 隐藏 CSRF，保证无 JS 也能用，MUI 只管外观 */
function ActionForm({ base, csrf, row, status, label, color }) {
  return h(
    "form",
    { method: "post", action: `${base}/comments/status`, "data-cm-action": status, style: { display: "inline" } },
    h("input", { type: "hidden", name: "id", value: row.id }),
    h("input", { type: "hidden", name: "_csrf", value: csrf }),
    h("input", { type: "hidden", name: "status", value: status }),
    h(Button, { type: "submit", size: "small", variant: row.status === status ? "filled" : "outlined", color: color || "primary" }, label)
  );
}

export function CommentBoard({ base, csrf, items = [], counts = {}, filter = "pending", notice = "" }) {
  return h(
    Stack,
    { spacing: 2 },
    notice ? h(Alert, { severity: "success" }, notice) : null,

    // 状态筛选：用链接而非交互状态，服务端渲染即最终态
    h(
      Paper,
      { variant: "outlined", sx: { p: 1.5 } },
      h(
        Stack,
        { direction: "row", spacing: 1, sx: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 } },
        h(Typography, { variant: "h6", sx: { mr: 1 } }, "评论审核"),
        TABS.map((t) =>
          h(
            Link,
            { key: t.id, href: `${base}/next?status=${t.id}`, underline: "none" },
            h(Chip, {
              size: "small",
              label: `${t.label} ${Number(counts[t.id] ?? 0)}`,
              variant: t.id === filter ? "filled" : "outlined",
              color: t.id === filter ? "primary" : "default",
            })
          )
        )
      )
    ),

    h(
      Paper,
      { variant: "outlined", sx: { overflowX: "auto" } },
      h(
        Table,
        { size: "small" },
        h(
          TableHead,
          null,
          h(
            TableRow,
            null,
            h(TableCell, { sx: { width: 190 } }, "作者 / 时间"),
            h(TableCell, null, "内容"),
            h(TableCell, { sx: { width: 160 } }, "来源"),
            h(TableCell, { sx: { width: 100 } }, "状态"),
            h(TableCell, { align: "right", sx: { width: 260 } }, "操作")
          )
        ),
        h(
          TableBody,
          null,
          items.length === 0
            ? h(
                TableRow,
                null,
                h(TableCell, { colSpan: 5 }, h(Typography, { variant: "body2", color: "text.secondary" }, "这个筛选下没有评论。"))
              )
            : items.map((row) =>
                h(
                  TableRow,
                  { key: row.id, sx: { verticalAlign: "top" } },
                  h(
                    TableCell,
                    null,
                    h(Typography, { variant: "body2", sx: { fontWeight: 600 } }, row.author || "匿名"),
                    row.email ? h(Typography, { variant: "caption", color: "text.secondary" }, String(row.email).slice(0, 40)) : null,
                    h("br", null),
                    h(Typography, { variant: "caption", color: "text.secondary" }, new Date(row.created_at).toLocaleString())
                  ),
                  h(
                    TableCell,
                    null,
                    h(
                      Typography,
                      { variant: "body2", sx: { maxWidth: 460, whiteSpace: "pre-wrap", overflowWrap: "anywhere" } },
                      String(row.content || "").slice(0, CUT)
                    )
                  ),
                  h(
                    TableCell,
                    null,
                    h(
                      Link,
                      { href: row.target_link || "#", underline: "hover", variant: "body2" },
                      String(row.target_title || row.target_id || "").slice(0, 24)
                    )
                  ),
                  h(TableCell, null, h(Chip, { size: "small", label: row.status, color: TONE[row.status] || "default" })),
                  h(
                    TableCell,
                    { align: "right" },
                    h(
                      Stack,
                      { direction: "row", spacing: 0.75, sx: { justifyContent: "flex-end", flexWrap: "wrap", gap: 0.75 } },
                      h(ActionForm, { base, csrf, row, status: "approved", label: "通过", color: "success" }),
                      h(ActionForm, { base, csrf, row, status: "pending", label: "退回" }),
                      h(ActionForm, { base, csrf, row, status: "spam", label: "垃圾" }),
                      h(ActionForm, { base, csrf, row, status: "junk", label: "废弃" })
                    )
                  )
                )
              )
        )
      )
    ),
    h(Typography, { variant: "caption", color: "text.secondary" }, `当前列表 ${items.length} 条 · 总计 ${Number(counts.any ?? items.length)} 条`)
  );
}
