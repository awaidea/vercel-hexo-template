// NekoLog / Vercel 入口（Node 22 运行时）
// 平台只需把请求交给统一的 handler；实例内的连接池与表结构在多次调用间复用。
import handler from "../src/entries/vercel.js";

export default handler;
