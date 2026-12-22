// NekoLog / ui / theme.js
// 把我们的 M3 角色色映射成 MUI 主题。站点只有一个颜色真源（theme.seed）：
// 自研 CSS、mdui 桥、MUI 主题都从同一套 OKLCH 角色推导，否则换库就换色。

import { createTheme, alpha } from "@mui/material/styles";
import { colorRoles, toRgbTriplet } from "../core/theme.js";

const hex = (color) =>
  "#" +
  toRgbTriplet(color)
    .split(",")
    .map((n) => String(Math.max(0, Math.min(255, Number(n) | 0)).toString(16).padStart(2, "0")))
    .join("");

/** MUI 用 main/contrastText，我们的 token 是 primary / on_primary，需要一次改名 */
function groupPalette(roles, group) {
  const out = {};
  if (roles[group]) out.main = hex(roles[group]);
  if (roles[`on_${group}`]) out.contrastText = hex(roles[`on_${group}`]);
  if (roles[`${group}_container`]) out.container = hex(roles[`${group}_container`]);
  if (roles[`on_${group}_container`]) out.onContainer = hex(roles[`on_${group}_container`]);
  return out;
}

const GROUPS = ["primary", "secondary", "error", "info", "success", "warning"];

const round = (v, fallback) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : fallback);

/**
 * 返回**纯数据**的主题选项：服务端 createTheme 与客户端 hydration 必须用同一份输入，
 * 否则 Emotion 的哈希类名不一致，hydrateRoot 会整棵子树重渲染。
 * @param {object} settings Settings 实例
 * @param {"light"|"dark"} mode
 * @param {object|null} shape 我们的圆角尺度（xs..xxl，px）
 * @param {number} radiusScale theme.radius_scale / 100
 */
export function muiThemeOptions(settings, mode = "light", shape = null, radiusScale = 1) {
  const roles = colorRoles(settings.get("theme.seed") || "#6750A4", settings.get("theme.seed_dark"));
  const map = mode === "dark" ? roles.dark : roles.light;
  const scale = Number.isFinite(radiusScale) && radiusScale > 0 ? radiusScale : 1;

  const palette = {
    mode,
    background: { default: hex(map.background || map.surface), paper: hex(map.surface_container || map.surface) },
    text: { primary: hex(map.on_surface), secondary: hex(map.on_surface_variant) },
    divider: hex(map.outline_variant),
    // MUI 没有 outline / surface-container 等角色名，取最接近的语义
    action: {
      disabled: alpha(hex(map.on_surface), 0.38),
      disabledBackground: alpha(hex(map.on_surface), 0.12),
    },
  };
  for (const g of GROUPS) {
    const grp = groupPalette(map, g);
    if (Object.keys(grp).length) palette[g] = grp;
  }

  const r = (key, fb) => round(shape?.[key] * scale, fb);

  return {
    palette,
    shape: { borderRadius: Math.min(r("md", 12), 24) },
    typography: {
      // 字体族交给 CSS 变量，保持与前台同一份字体设置
      fontFamily: "var(--md-sys-typescale-font, system-ui, sans-serif)",
      h6: { fontWeight: 700 },
      subtitle1: { fontWeight: 600 },
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      // 后台是玻璃拟态面板，去掉 MUI 默认的白渐变与重投影
      MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: "none" } } },
      MuiChip: { defaultProps: { variant: "outlined" }, styleOverrides: { root: { borderRadius: r("sm", 10) } } },
      MuiButton: { styleOverrides: { root: { borderRadius: Math.min(r("full", 999), 999) } } },
      MuiTableCell: { styleOverrides: { root: { borderColor: hex(map.outline_variant) } } },
    },
  };
}

export function muiTheme(settings, mode = "light", shape = null, radiusScale = 1) {
  return createTheme(muiThemeOptions(settings, mode, shape, radiusScale));
}

export { hex as colorHex };
