// NekoLog / cloud-functions / [[default]].js
// EdgeOne Makers 的云函数入口：捕获所有未命中静态资源的路径，交给同一个应用实例。
// 静态资源（/_nk/*、favicon 等）由平台优先返回，不进函数，所以前后端一次上线、互不抢占。
// 文档：https://pages.edgeone.ai/zh/document/node-functions

import { onRequest } from "../src/entries/makers.js";

export default onRequest;
export { onRequest };
