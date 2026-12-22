// NekoLog / ui / emotion.js
// 服务端与客户端共用同一个 Emotion 缓存配置（key 必须一致），否则 hydration
// 会重新注入一份样式，出现类名不匹配与重复 <style>。
import createCache from "@emotion/cache";

export const EMOTION_KEY = "nk-css";

export function createEmotionCache() {
  return createCache({ key: EMOTION_KEY, prepend: true });
}
