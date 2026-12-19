// NekoLog / tests / run.js
// 测试入口：node tests/run.js [--filter=子串] [--only=file]
// 退出码：0 全通过，1 有失败。输出包含每条用例耗时与失败堆栈摘要。

import { registry, setCurrentFile } from "./harness.js";

await import("./01-core.test.js");
await import("./02-services.test.js");
await import("./03-http.test.js");
await import("./04-deploy.test.js");
await import("./05-qexo.test.js");
await import("./06-serverless.test.js");

const arg = Object.fromEntries(process.argv.slice(2).map((a) => [a.replace(/^--/, "").split("=")[0], a.split("=")[1] === false ? true : a.split("=")[1]]));
const cases = registry.filter((t) => !t.skip && (!arg.filter || t.name.includes(arg.filter)) && (!arg.only || t.file === arg.only));
const useOnly = cases.some((t) => t.only);
const run = useOnly ? cases.filter((t) => t.only) : cases;

let pass = 0;
const failures = [];
const byFile = new Map();
const t0 = Date.now();

for (const c of run) {
  const start = Date.now();
  try {
    await c.fn();
    pass++;
    byFile.set(c.file, (byFile.get(c.file) || 0) + 1);
    if (arg.verbose) console.log(`  ✓ ${c.name} (${Date.now() - start}ms)`);
  } catch (err) {
    failures.push({ name: c.name, err });
    console.log(`  ✗ ${c.name}`);
    console.log(`      ${String(err.stack || err.message || err).split("\n").slice(0, 4).join("\n      ")}`);
  }
}

console.log("");
console.log("分组结果：");
for (const f of [...new Set(run.map((x) => x.file))]) {
  const total = run.filter((x) => x.file === f).length;
  const bad = failures.filter((x) => x.name.startsWith(f + " ::")).length;
  console.log(`  ${bad ? "✗" : "✓"} ${f.padEnd(22)} ${total - bad}/${total}`);
}
console.log("");
console.log(`合计 ${pass}/${run.length} 通过，${failures.length} 失败，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (failures.length) {
  console.log("\n失败清单：");
  failures.forEach((f, i) => console.log(`${i + 1}. ${f.name}\n   ${String(f.err.message).split("\n")[0]}`));
}
// 显式退出：即便有用例遗留连接/句柄，也不让 CI 挂住
process.exit(failures.length ? 1 : 0);
