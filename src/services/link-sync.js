// NekoLog / services / link-sync.js
// Qexo 友链 → NekoLog 的同步与运行时取数。
// 两种用法：
//   1) 一次性导入落库（后台「友链 → 从 Qexo 导入」）：planImport + applyImport，按 URL 去重、可预览差异；
//   2) 运行时接入（友链页直接读 Qexo）：resolveLinks 按 page.links_source 决定 local / qexo / merge。
// 手动维护的本地记录优先级始终高于同步数据，站长改过的字段不会被同步覆盖。

import { iso, uid } from "../core/util.js";
import { saveLink } from "../core/models.js";
import { domainKey, hostOf } from "./qexo.js";

void uid;

/** 用于去重的 URL 归一：忽略协议差异、末尾斜杠与大小写主机名 */
export function urlKey(url) {
  let u = String(url || "").trim().toLowerCase();
  if (!u) return "";
  u = u.replace(/^https?:\/\//, "").replace(/^www\./, "");
  u = u.replace(/\/+$/, "");
  return u;
}

/**
 * 计算导入计划（不落库），供后台先预览再执行
 * @param {import('../core/models.js').Store} store
 * @param {Array} friends mapQexoFriend 结果
 * @param {{mode?:'create'|'merge', group?:string, includeHidden?:boolean, sort?:boolean}} opt
 */
export async function planImport(store, friends, opt = {}) {
  const mode = opt.mode === "merge" ? "merge" : "create";
  const group = String(opt.group || "友情链接").trim() || "友情链接";
  const existing = await store.links.find({}, { limit: 2000 });
  const byKey = new Map();
  for (const row of existing) {
    const k = urlKey(row.url);
    if (k && !byKey.has(k)) byKey.set(k, row);
    const ext = urlKey(row.external_id || "");
    if (ext && !byKey.has(ext)) byKey.set(ext, row);
  }

  const plan = [];
  const seen = new Set();
  for (const f of friends) {
    if (!f.url || !f.name) {
      plan.push({ action: "skip", reason: "缺少名称或地址", incoming: f });
      continue;
    }
    if (!f.visible && !opt.includeHidden) {
      plan.push({ action: "skip", reason: "源站标记为隐藏", incoming: f });
      continue;
    }
    const k = urlKey(f.url);
    if (seen.has(k)) {
      plan.push({ action: "skip", reason: "本次数据内重复", incoming: f });
      continue;
    }
    seen.add(k);
    const row = byKey.get(k) || (f.key ? byKey.get(urlKey(f.key)) : null);
    if (!row) {
      plan.push({
        action: "create",
        reason: mode === "merge" ? "源站新增" : "本地不存在",
        incoming: f,
        next: toRow(f, { group, existing: null, sort: opt.sort, index: plan.filter((p) => p.action === "create").length }),
      });
      continue;
    }
    const changed = differ(row, f, group);
    if (!changed.length) {
      plan.push({ action: "unchanged", reason: "字段一致", existing: row, incoming: f });
      continue;
    }
    if (mode === "create") {
      plan.push({ action: "skip", reason: "已存在（新建模式不覆盖）", existing: row, incoming: f, changed });
      continue;
    }
    plan.push({
      action: "update",
      reason: changed.join("、"),
      existing: row,
      incoming: f,
      changed,
      next: toRow(f, { group, existing: row, sort: opt.sort }),
    });
  }

  return {
    mode,
    group,
    plan,
    stats: countBy(plan),
  };
}

function countBy(plan) {
  const out = { create: 0, update: 0, skip: 0, unchanged: 0 };
  for (const p of plan) out[p.action] = (out[p.action] || 0) + 1;
  return out;
}

function differ(row, f, group) {
  const c = [];
  if (String(row.name || "") !== f.name) c.push("名称");
  if (urlKey(row.avatar || "") !== urlKey(f.avatar || "")) c.push("头像");
  if (String(row.description || "") !== String(f.description || "")) c.push("简介");
  if (String(row.group_name || group) !== group) c.push("分组");
  if (row.status !== (f.visible ? "active" : "hidden")) c.push("状态");
  if (String(row.external_id || "") !== String(f.key || "")) c.push("源站ID");
  return c;
}

function toRow(f, { group, existing = null, sort = false, index = 0 }) {
  const base = existing || {};
  return {
    name: f.name.slice(0, 60),
    url: f.url,
    avatar: f.avatar,
    description: (f.description || base.description || "").slice(0, 200),
    group_name: base.group_name || group,
    color: base.color || "",
    status: f.visible ? "active" : "hidden",
    sort: sort ? Number(base.sort ?? 1000 + index) : Number(base.sort ?? 0),
    external_id: f.key || base.external_id || "",
    created_at: base.created_at || f.createdAt || iso(new Date()),
  };
}

/** 执行导入计划 */
export async function applyImport(store, result) {
  const log = [];
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  for (const item of result.plan) {
    try {
      if (item.action === "create" && item.next) {
        await saveLink(store, null, { ...item.next, clicks: 0 });
        created++;
        log.push(`✓ 新增 ${item.next.name}`);
      } else if (item.action === "update" && item.next) {
        await saveLink(store, item.existing.id, item.next);
        updated++;
        log.push(`↻ 更新 ${item.next.name}（${item.reason}）`);
      } else {
        skipped++;
      }
    } catch (err) {
      skipped++;
      failed++;
      log.push(`✕ ${item.incoming?.name || item.next?.name || "?"}：${String(err.message || err).slice(0, 90)}`);
    }
  }
  return { created, updated, skipped, failed, log, stats: result.stats };
}

/**
 * 运行时决议友链数据
 * @param {{store:object, qexo:import('./qexo.js').Qexo, settings:object}} deps
 * @returns {Promise<{items:Array, groups:Array, source:string, degraded:boolean, note:string}>}
 */
export async function resolveLinks({ store, qexo, settings }) {
  const source = String(settings.get("page.links_source") || "local");
  const group = String(settings.get("qexo.group_name") || "友情链接").trim() || "友情链接";
  const showHidden = false;

  const local = await store.links.find({ status: showHidden ? undefined : "active" }, { sort: "sort", dir: "asc", limit: 500 });
  const localItems = local.map((r) => ({ ...r, source: "local" }));

  const useQexo = source === "qexo" || source === "merge";
  let remote = [];
  let degraded = false;
  let note = "";

  if (useQexo) {
    if (!qexo?.configured) {
      degraded = true;
      note = "已在设置里选择 Qexo 数据源，但未填写端点，已回退本地数据";
    } else {
      const r = await qexo.listFriends({ includeHidden: source === "merge" && Boolean(qexo.token)  });
      if (!r.ok && !r.friends.length) {
        degraded = true;
        note = `Qexo 拉取失败（${r.error || "未知错误"}），已回退本地数据`;
      } else if (!r.ok) {
        degraded = true;
        note = `Qexo 响应异常（${r.error}），使用已拉到的部分数据`;
      }
      remote = r.friends.filter((f) => f.url && f.name);
    }
  }

  let items;
  if (source === "qexo" && !degraded && remote.length) {
    items = remote.map((f, i) => shape(f, "qexo", i, group));
  } else if (source === "merge" && remote.length) {
    const localKeys = new Map(localItems.map((l) => [urlKey(l.url), l]));
    const used = new Set();
    items = remote.map((f, i) => {
      const k = urlKey(f.url);
      const own = localKeys.get(k);
      if (own) {
        used.add(k);
        // 本地记录优先：站长改过的名称/简介/分组/颜色/排序生效，其余用源站
        return {
          ...shape(f, "both", i, group),
          name: own.name || f.name,
          description: own.description || f.description,
          avatar: own.avatar || f.avatar,
          group_name: own.group_name || group,
          color: own.color || "",
          sort: Number(own.sort) || 0,
          url: own.url || f.url,
        };
      }
      return shape(f, "qexo", i, group);
    });
    const extra = localItems.filter((l) => !used.has(urlKey(l.url)) && !remote.some((f) => urlKey(f.url) === urlKey(l.url)));
    items = sortItems([...items, ...extra.map((l, i) => shape(l, "local", i, l.group_name || group))]);
  } else {
    // local，或 Qexo 不可用时的降级
    items = localItems.map((l, i) => shape(l, "local", i, l.group_name || group));
  }

  items.sort((a, b) => (a.sort - b.sort) || String(a.name).localeCompare(String(b.name), "zh") || domainKey(a.url).localeCompare(domainKey(b.url)));

  const groups = [];
  const byGroup = new Map();
  for (const it of items) {
    const g = it.group_name || group;
    if (!byGroup.has(g)) {
      byGroup.set(g, []);
      groups.push(g);
    }
    byGroup.get(g).push(it);
  }

  return {
    items,
    groups: groups.map((name) => ({ name, links: byGroup.get(name) })),
    source,
    usedSource: degraded ? "local(降级)" : items.length && items.some((i) => i.origin === "qexo") ? source : "local",
    degraded,
    note,
    count: items.length,
    remoteCount: remote.length,
  };
}

function shape(f, origin, i, group) {
  return {
    id: f.id || `qexo-${f.time || i}`,
    name: f.name || hostOf(f.url),
    url: f.url,
    avatar: f.avatar || "",
    description: f.description || "",
    group_name: f.group_name || group,
    color: f.color || "",
    sort: Number(f.sort) || 0,
    status: f.visible === false ? "hidden" : "active",
    clicks: Number(f.clicks) || 0,
    origin,
  };
}

function sortItems(list) {
  return [...list].sort((a, b) => (a.sort - b.sort) || String(a.name).localeCompare(String(b.name), "zh"));
}
