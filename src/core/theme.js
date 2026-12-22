// NekoLog / core / theme.js
// 由种子色推导 Material You / M3 tonal palette，输出 CSS 变量。
// 使用 OKLCH 感知均匀色空间（浏览器原生支持），实现"改一个颜色 -> 全站换肤"。

/* ---------- sRGB -> OKLCH ---------- */
function hexToRgb(hex) {
  const h = String(hex || "").trim().replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6).padEnd(6, "0");
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function hexToOklch(hex) {
  const [r, g, b] = hexToRgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757873 * s;
  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H };
}
/** tone(0..100) -> oklch() 颜色字符串 */
export function tone(seed, t, chromaMul = 1) {
  const L = Math.min(1, Math.max(0, t / 100));
  const fade = Math.min(1, L * 2.2) * Math.min(1, (1 - L) * 2.6);
  const C = seed.C * chromaMul * (0.35 + 0.65 * fade);
  return `oklch(${(L * 100).toFixed(2)}% ${Math.min(C, 0.33).toFixed(4)} ${seed.H.toFixed(2)})`;
}
const hue = (seed, deg) => ({ ...seed, H: (seed.H + deg + 360) % 360 });

/**
 * 生成 M3 颜色角色（light / dark 两套）
 * @param {string} seedHex 浅色种子
 * @param {string} darkHex 深色种子（可空）
 */
export function colorRoles(seedHex, darkHex) {
  const p = limitSat(hexToOklch(seedHex || "#6750A4"));
  const pd = limitSat(hexToOklch(darkHex || seedHex || "#6750A4"));
  const neutral = { ...p, C: Math.min(p.C, 0.012) };
  const neutralVar = { ...p, C: Math.min(p.C * 0.34, 0.028) };
  const secondary = { ...p, C: Math.min(p.C * 0.42, 0.12) };
  const tertiary = { ...hue(p, 72), C: Math.min(p.C * 0.68, 0.16) };
  const err = hexToOklch("#B3261E");

  const L = {
    primary: tone(p, 43),
    on_primary: tone(p, 100),
    primary_container: tone(p, 92),
    on_primary_container: tone(p, 24),
    secondary: tone(secondary, 42),
    on_secondary: tone(secondary, 100),
    secondary_container: tone(secondary, 92),
    on_secondary_container: tone(secondary, 22),
    tertiary: tone(tertiary, 44),
    on_tertiary: tone(tertiary, 100),
    tertiary_container: tone(tertiary, 92),
    on_tertiary_container: tone(tertiary, 24),
    error: tone(err, 45),
    on_error: tone(err, 100),
    error_container: tone(err, 94),
    on_error_container: tone(err, 28),
    success: tone(hue(p, 140), 40),
    on_success: "oklch(100% 0 0)",
    success_container: tone(hue(p, 140), 93),
    on_success_container: tone(hue(p, 140), 24),
    warning: tone(hue(p, 40), 48),
    on_warning: "oklch(100% 0 0)",
    warning_container: tone(hue(p, 40), 93),
    on_warning_container: tone(hue(p, 40), 26),
    background: tone(neutral, 99),
    on_background: tone(neutral, 12),
    surface: tone(neutral, 98),
    on_surface: tone(neutral, 12),
    surface_dim: tone(neutral, 87),
    surface_bright: tone(neutral, 99),
    surface_container_lowest: tone(neutral, 100),
    surface_container_low: tone(neutral, 96),
    surface_container: tone(neutral, 94.5),
    surface_container_high: tone(neutral, 92),
    surface_container_highest: tone(neutral, 90),
    surface_variant: tone(neutralVar, 90),
    on_surface_variant: tone(neutralVar, 32),
    outline: tone(neutralVar, 52),
    outline_variant: tone(neutralVar, 82),
    inverse_surface: tone(neutral, 20),
    inverse_on_surface: tone(neutral, 95),
    inverse_primary: tone(pd, 80),
  };

  const D = {
    primary: tone(pd, 82),
    on_primary: tone(pd, 22),
    primary_container: tone(pd, 30),
    on_primary_container: tone(pd, 92),
    secondary: tone(secondary, 82),
    on_secondary: tone(secondary, 22),
    secondary_container: tone(secondary, 32),
    on_secondary_container: tone(secondary, 92),
    tertiary: tone(tertiary, 82),
    on_tertiary: tone(tertiary, 22),
    tertiary_container: tone(tertiary, 32),
    on_tertiary_container: tone(tertiary, 92),
    error: tone(err, 84),
    on_error: tone(err, 24),
    error_container: tone(err, 32),
    on_error_container: tone(err, 93),
    success: tone(hue(pd, 140), 80),
    on_success: tone(hue(pd, 140), 20),
    success_container: tone(hue(pd, 140), 28),
    on_success_container: tone(hue(pd, 140), 92),
    warning: tone(hue(pd, 40), 80),
    on_warning: tone(hue(pd, 40), 20),
    warning_container: tone(hue(pd, 40), 28),
    on_warning_container: tone(hue(pd, 40), 92),
    background: tone(neutral, 8),
    on_background: tone(neutral, 92),
    surface: tone(neutral, 8),
    on_surface: tone(neutral, 92),
    surface_dim: tone(neutral, 8),
    surface_bright: tone(neutral, 26),
    surface_container_lowest: tone(neutral, 6),
    surface_container_low: tone(neutral, 12),
    surface_container: tone(neutral, 15),
    surface_container_high: tone(neutral, 19),
    surface_container_highest: tone(neutral, 23),
    surface_variant: tone(neutralVar, 32),
    on_surface_variant: tone(neutralVar, 76),
    outline: tone(neutralVar, 58),
    outline_variant: tone(neutralVar, 28),
    inverse_surface: tone(neutral, 94),
    inverse_on_surface: tone(neutral, 18),
    inverse_primary: tone(p, 40),
  };

  return { light: L, dark: D };
}
function limitSat(seed) {
  // 过饱和的种子色在 tone 92 一类浅色上会溢出可显示范围，适度收敛
  return { ...seed, C: Math.min(seed.C, 0.3) };
}

/**
 * M3 Expressive 形状族（非对称花形通过 --shape-* 在组件里组合）
 * 取原始 M3 尺度的一半：保持层次感但视觉上更收敛、信息密度更高。
 * full 仍为胶囊值，用于按钮/芯片，不参与减半。
 */
const HALF = 0.5;
const SHAPES = {
  sharp: { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, full: 32 },
  soft: { xs: 8, sm: 12, md: 18, lg: 24, xl: 30, xxl: 38, full: 44 },
  round: { xs: 12, sm: 18, md: 26, lg: 34, xl: 44, xxl: 56, full: 999 },
  expressive: { xs: 14, sm: 20, md: 30, lg: 42, xl: 56, xxl: 72, full: 999 },
};
export const shapeOf = (family) => {
  const base = SHAPES[family] || SHAPES.expressive;
  const out = {};
  for (const [k, v] of Object.entries(base)) out[k] = k === "full" ? v : v * HALF;
  return out;
};
/** M3 Typography Scale（rem），labelSmall -> displayLarge */
const TYPE = {
  display_large: [3.5625, 4.25, 0],
  display_medium: [2.8275, 3.5, 0],
  display_small: [2.25, 2.75, 0],
  headline_large: [2, 2.5, 0],
  headline_medium: [1.75, 2.25, 0],
  headline_small: [1.5, 2, 0],
  title_large: [1.375, 1.75, 0],
  title_medium: [1, 1.5, 0.125],
  title_small: [0.875, 1.25, 0.1],
  body_large: [1, 1.5, 0.25],
  body_medium: [0.875, 1.25, 0.25],
  body_small: [0.75, 1, 0.25],
  label_large: [0.875, 1.25, 0.1],
  label_medium: [0.75, 1, 0.5],
  label_small: [0.6875, 1, 0.5],
};
const MOTION = {
  spring: "cubic-bezier(0.34, 1.56, 0.64, 1)",
  spring_soft: "cubic-bezier(0.22, 1.2, 0.36, 1)",
  emphasized: "cubic-bezier(0.2, 0, 0, 1)",
  standard: "cubic-bezier(0.2, 0.0, 0.0, 1.0)",
  decelerate: "cubic-bezier(0.05, 0.7, 0.1, 1.0)",
  durations: { short4: 200, short3: 150, medium2: 300, long2: 500, long4: 700 },
};

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 汇总：设置项 -> CSS 变量文本 */
export function themeRoles(s) {
  return colorRoles(s.get("theme.seed"), s.get("theme.seed_dark"));
}

export function buildThemeCss(s) {
  const g = (k) => s.get(k);
  const num = (k, d = 0) => {
    const n = Number(s.get(k));
    return Number.isFinite(n) ? n : d;
  };
  const roles = colorRoles(g("theme.seed") || "#6750A4", g("theme.seed_dark"));
  const scale = clampNum(num("theme.radius_scale", 100), 40, 200, 100) / 100;
  const shape = shapeOf(g("theme.radius"));
  const fontScale = clampNum(num("theme.font_scale", 100), 70, 160, 100) / 100;
  const glass = g("theme.glass");
  const glassOpacity = clampNum(num("theme.glass_opacity", 78), 20, 100, 78) / 100;
  const glassBlur = clampNum(num("theme.glass_blur", 18), 0, 40, 18);
  const tint = clampNum(num("theme.surface_tint", 8), 0, 60, 8) / 100;
  const motion = g("theme.motion");

  const block = (map) =>
    Object.entries(map)
      .map(([k, v]) => `--md-sys-color-${k.replace(/_/g, "-")}: ${v};`)
      .join("\n  ");

  const vars = [
    ...Object.entries(shape).map(([k, v]) => [`--md-sys-shape-${k}`, k === "full" ? `${v}px` : `${(v * scale).toFixed(1)}px`]),
    [`--md-sys-shape-corner-blob`, `${(shape.lg * scale).toFixed(1)}px ${(shape.xl * 0.35 * scale).toFixed(1)}px ${(shape.xxl * scale).toFixed(1)}px ${(shape.md * 0.5 * scale).toFixed(1)}px / ${(shape.xl * scale).toFixed(1)}px ${(shape.md * 0.6 * scale).toFixed(1)}px ${(shape.lg * 0.8 * scale).toFixed(1)}px ${(shape.xxl * 0.5 * scale).toFixed(1)}px`],
    [`--md-sys-shape-corner-leaf`, `${(shape.xxl * scale).toFixed(1)}px ${(shape.md * scale).toFixed(1)}px ${(shape.xxl * scale).toFixed(1)}px ${(shape.md * scale).toFixed(1)}px / ${(shape.md * scale).toFixed(1)}px ${(shape.xxl * scale).toFixed(1)}px ${(shape.md * scale).toFixed(1)}px ${(shape.xxl * scale).toFixed(1)}px`],
    ...Object.entries(TYPE).flatMap(([k, [size, lh, ls]]) => [
      [`--md-sys-typescale-${k.replace(/_/g, "-")}-size`, `calc(${size}rem * ${fontScale})`],
      [`--md-sys-typescale-${k.replace(/_/g, "-")}-line`, `${(lh / size).toFixed(3)}`],
      // 字距单位是 px（M3 规范里第三列是像素值）。这里曾误写成 rem，
      // 于是 body 的 0.25 变成 4px、label 的 0.5 变成 8px，中文之间被推得很开。
      [`--md-sys-typescale-${k.replace(/_/g, "-")}-track`, `${ls}px`],
    ]),
    [`--md-sys-typescale-font`, g("theme.font_body") || "system-ui, sans-serif"],
    [`--md-sys-typescale-font-display`, g("theme.font_display") || g("theme.font_body") || "system-ui, sans-serif"],
    [`--md-sys-typescale-font-mono`, g("theme.font_mono") || "ui-monospace, monospace"],
    [`--md-sys-motion-easing-spring`, MOTION.spring],
    [`--md-sys-motion-easing-emphasized`, motion === "off" ? "linear" : MOTION.emphasized],
    [`--md-sys-motion-easing-standard`, MOTION.standard],
    [`--md-sys-motion-duration-fast`, `${motion === "off" ? 0 : MOTION.durations.short4}ms`],
    [`--md-sys-motion-duration-mid`, `${motion === "off" ? 0 : MOTION.durations.medium2}ms`],
    [`--md-sys-motion-duration-slow`, `${motion === "off" ? 0 : MOTION.durations.long4}ms`],
    [`--nk-glass`, glass === "off" ? "0" : glass === "soft" ? "1" : "2"],
    [`--nk-glass-opacity`, glassOpacity.toFixed(3)],
    [`--nk-panel-a`, glassOpacity.toFixed(3)],
    [`--nk-glass-blur`, `${glass === "off" ? 0 : glassBlur}px`],
    [`--nk-tint`, tint.toFixed(3)],
    [`--nk-bg-image`, g("theme.bg_image") ? `url("${secureUrl(String(g("theme.bg_image")).split("|")[0])}")` : "none"],
    [`--nk-bg-opacity`, (clampNum(num("theme.bg_opacity", 22), 0, 100, 22) / 100).toFixed(3)],
    [`--nk-bg-blur`, `${clampNum(num("theme.bg_blur", 0), 0, 40, 0)}px`],
    [`--nk-content-width`, `${clampNum(num("theme.content_width", 1180), 720, 1900, 1180)}px`],
    [`--nk-icon-size`, `${(clampNum(num("icon.scale", 100), 70, 160, 100) / 100).toFixed(3)}em`],
    [`--nk-icon-offset`, `${(clampNum(num("icon.offset", -12), -30, 10, -12) / 100).toFixed(3)}em`],
    [`--nk-icon-stroke`, clampNum(num("icon.strength", 1.8), 1, 2.6, 1.8).toFixed(2)],
    [`--nk-icon-cap`, ["round", "square", "butt"].includes(g("icon.caps")) ? g("icon.caps") : "round"],
    [`--nk-icon-fill`, g("icon.fill") === "soft" ? "0.14" : "0"],
    [`--nk-card-gap`, `${clampNum(num("theme.card_gap", 20), 0, 56, 20)}px`],
    [`--nk-elev-1`, "0 1px 2px rgba(0,0,0,.14), 0 1px 3px 1px rgba(0,0,0,.08)"],
    [`--nk-elev-2`, "0 1px 2px rgba(0,0,0,.16), 0 2px 6px 2px rgba(0,0,0,.10)"],
    [`--nk-elev-3`, "0 4px 8px 3px rgba(0,0,0,.10), 0 1px 3px rgba(0,0,0,.16)"],
    [`--nk-elev-4`, "0 6px 10px 4px rgba(0,0,0,.11), 0 2px 3px rgba(0,0,0,.18)"],
  ];

  // 面板/遮罩的最小不透明度按明暗分别兜底：亮色下避免与浅色底图糊成一片
  const panelL = Math.max(glassOpacity, 0.9).toFixed(3);
  const panelD = Math.max(glassOpacity * 0.94, 0.74).toFixed(3);
  const veilL = Math.max(glassOpacity, 0.92).toFixed(3);
  const veilD = Math.max(glassOpacity * 0.9, 0.82).toFixed(3);
  const uiLib = g("theme.ui_lib");
  const css = [
    `:root {\n  ${block(roles.light)}${uiLib === "mdui" ? `\n  ${mduiBridgeVars(s)}` : ""}\n  --nk-panel-a: ${panelL};\n  --nk-veil-a: ${veilL};\n  ${vars.map(([k, v]) => `${k}: ${v};`).join("\n  ")}\n  color-scheme: light;\n}`,
    `[data-theme="dark"] {\n  ${block(roles.dark)}\n  --nk-panel-a: ${panelD};\n  --nk-veil-a: ${veilD};\n  color-scheme: dark;\n}`,
    `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]):not([data-theme="dark"]) {\n    ${block(roles.dark).replace(/\n/g, "\n  ")}\n    --nk-panel-a: ${panelD};\n    --nk-veil-a: ${veilD};\n    color-scheme: dark;\n  }\n}`,
  ].join("\n");
  // 启用 mdui 时追加浮层组件的未定义兜底（变量已并入上面的 :root）
  return uiLib === "mdui" ? `${css}\n${mduiFloatingGuard()}` : css;
}

/** mdui 自定义元素注册前的闪烁兜底：只处理浮层类组件，不影响正文可读性与 LCP */
function mduiFloatingGuard() {
  return "mdui-dialog:not(:defined), mdui-menu:not(:defined), mdui-navigation-drawer:not(:defined), mdui-snackbar:not(:defined) { visibility: hidden; }";
}

/** 外部资源统一走 https：站点几乎总是 https 部署，http 图片会被浏览器按混合内容拦截 */
export function secureUrl(u) {
  return String(u || "").trim().replace(/^http:\/\//i, "https://");
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const srgbEncode = (u) => Math.round(255 * (u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(clamp01(u), 1 / 2.4) - 0.055));

/** OKLCH -> "r,g,b" 三元组（OKLab → LMS′ → 线性 sRGB → gamma） */
export function oklchTriplet(Lp, C, H) {
  const L = Lp / 100;
  const a = Math.cos((H * Math.PI) / 180) * C;
  const b = Math.sin((H * Math.PI) / 180) * C;
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(srgbEncode).join(",");
}

/** oklch() / hex / rgb() / hsl() → "r,g,b"：mdui 的颜色变量只接受这种形式 */
export function toRgbTriplet(color) {
  const v = String(color || "").trim().toLowerCase();
  const oc = v.match(/^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+(-?[\d.]+)/);
  if (oc) return oklchTriplet(+oc[1], +oc[2], +oc[3]);
  const hx = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hx) {
    let h = hx[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  const rg = v.match(/^rgba?\(?\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (rg) return `${Math.round(+rg[1])},${Math.round(+rg[2])},${Math.round(+rg[3])}`;
  const hs = v.match(/^hsla?\(?\s*(-?[\d.]+)[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?/);
  if (hs) {
    const h = ((+hs[1] % 360) + 360) % 360;
    const sa = clamp01(+hs[2] / 100);
    const li = clamp01(+hs[3] / 100);
    const c = (1 - Math.abs(2 * li - 1)) * sa;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const mm = li - c / 2;
    const seg = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return seg.map((u) => Math.round((u + mm) * 255)).join(",");
  }
  return "0,0,0";
}

/**
 * mdui token 桥：把我们的 M3 角色色 / 形状 / 动效映射给 mdui。
 * 不桥接的话，mdui 组件会用它默认的紫色种子，与后台选的 theme.seed 完全脱节。
 * mdui 的颜色变量形式是 `r,g,b` 三元组（配合它自己的 rgb(var(--x))），所以这里必须转换一次。
 * 本函数只返回**变量声明**，供主题 CSS 拼进 :root 使用。
 */
export function mduiBridgeVars(s) {
  const roles = colorRoles(s.get("theme.seed") || "#6750A4", s.get("theme.seed_dark"));
  const num = (k, d = 0) => {
    const n = Number(s.get(k));
    return Number.isFinite(n) ? n : d;
  };
  const scale = Math.min(200, Math.max(40, num("theme.radius_scale", 100))) / 100;
  const shape = shapeOf(s.get("theme.radius"));
  const off = s.get("theme.motion") === "off";
  const D = MOTION.durations;

  /**
   * 角色名映射：我们的 token 名与 mdui 的略有差异，且我们的 success/warning
   * 系列在 mdui 里没有对应变量 —— 多余的变量没人消费，只白增体积，因此按白名单输出。
   */
  const MDUI_ROLE_ALIAS = { "surface-tint": "surface-tint-color" };
  const MDUI_ROLES = new Set([
    "background", "error", "error-container", "inverse-on-surface", "inverse-primary", "inverse-surface",
    "on-background", "on-error", "on-error-container", "on-primary", "on-primary-container",
    "on-secondary", "on-secondary-container", "on-surface", "on-surface-variant", "on-tertiary",
    "on-tertiary-container", "outline", "outline-variant", "primary", "primary-container", "scrim",
    "secondary", "secondary-container", "shadow", "surface", "surface-bright", "surface-container",
    "surface-container-high", "surface-container-highest", "surface-container-low",
    "surface-container-lowest", "surface-dim", "surface-tint-color", "surface-variant",
    "tertiary", "tertiary-container",
  ]);

  const colors = [];
  for (const [mode, map] of [["light", roles.light], ["dark", roles.dark]]) {
    for (const [k, v] of Object.entries(map)) {
      const role = MDUI_ROLE_ALIAS[k.replace(/_/g, "-")] || k.replace(/_/g, "-");
      if (!MDUI_ROLES.has(role)) continue;
      colors.push(`--mdui-color-${role}-${mode}: ${toRgbTriplet(v)};`);
    }
  }
  const tokens = [
    "--mdui-shape-corner-none: 0px;",
    `--mdui-shape-corner-extra-small: ${(shape.xs * scale).toFixed(1)}px;`,
    `--mdui-shape-corner-small: ${(shape.sm * scale).toFixed(1)}px;`,
    `--mdui-shape-corner-medium: ${(shape.md * scale).toFixed(1)}px;`,
    `--mdui-shape-corner-large: ${(shape.lg * scale).toFixed(1)}px;`,
    `--mdui-shape-corner-extra-large: ${(shape.xl * scale).toFixed(1)}px;`,
    `--mdui-shape-corner-full: ${(shape.xxl * scale).toFixed(1)}px;`,
    `--mdui-motion-easing-standard: ${off ? "linear" : MOTION.standard};`,
    `--mdui-motion-easing-emphasized: ${off ? "linear" : MOTION.emphasized};`,
    `--mdui-motion-easing-emphasized-decelerate: ${off ? "linear" : MOTION.decelerate};`,
    `--mdui-motion-easing-linear: ${off ? "linear" : MOTION.standard};`,
    `--mdui-motion-duration-short4: ${off ? 0 : D.short4}ms;`,
    `--mdui-motion-duration-medium2: ${off ? 0 : D.medium2}ms;`,
    `--mdui-motion-duration-medium4: ${off ? 0 : D.medium2 * 2}ms;`,
    `--mdui-motion-duration-long4: ${off ? 0 : D.long4}ms;`,
  ];
  return [...colors, ...tokens].join("\n  ");
}

/**
 * 独立可用的 mdui 样式块：变量 + 未定义组件的闪烁兜底。
 * 兜底只覆盖浮层类组件（对话框 / 菜单 / 抽屉 / 轻提示）—— 正文与卡片照常渲染，
 * 否则会拖累无 JS 场景的可读性与 LCP。
 */
export function mduiBridgeCss(s) {
  return `:root {\n  ${mduiBridgeVars(s)}\n}\nmdui-dialog:not(:defined), mdui-menu:not(:defined), mdui-navigation-drawer:not(:defined), mdui-snackbar:not(:defined) { visibility: hidden; }`;
}

/** 输出给前端 runtime 的配置摘要（仅 public 设置派生） */
export function themeRuntimeConfig(s) {
  return {
    mode: s.get("theme.mode"),
    motion: s.get("theme.motion"),
    glass: s.get("theme.glass"),
    bgImage: secureUrl(s.get("theme.bg_image")),
    bgRandom: s.bool("theme.bg_random"),
    sprite: "", // 由视图层注入（带内容指纹）
    iconStroke: Number(s.get("icon.strength")) || 1.8,
    uiLib: s.get("theme.ui_lib") === "mdui" ? "mdui" : "nekolog",
    search: s.bool("site.search_enabled"),
    paths: { post: s.get("page.post_prefix"), notes: s.get("page.notes_path") },
  };
}
