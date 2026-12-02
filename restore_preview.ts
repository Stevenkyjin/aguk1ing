// 2026.12.03 Ver. 2.4.34
import { EXCEL_TABLES } from "./shared.ts";
import type { ExcelTableSnapshot } from "./restore_sqlite.ts";

type Counts = { added: number; changed: number; removed: number };
type Kind = keyof Counts;
type Snapshot = Record<string, ExcelTableSnapshot>;
type Plan = {
  blobSnapshot: Map<string, unknown>;
  writes: Map<string, unknown>;
  removals: string[];
  currentExcel: Snapshot;
  excel: Snapshot;
  keptCurrent: number;
  ignored: number;
};

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v) ?? "null";
}
function counts(): Counts { return { added: 0, changed: 0, removed: 0 }; }
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function rowIndex(table: string, snapshot: ExcelTableSnapshot) {
  const { columns } = snapshot;
  const keys = table === "excel_logs" ? ["id"] : table === "excel_settings" ? ["channel"] : ["channel", "name"];
  const indices = keys.map(key => columns.indexOf(key));
  if (indices.includes(-1)) throw new Error(`${table} 표의 기본 키를 확인할 수 없습니다.`);
  const rows = new Map<string, unknown[]>();
  for (const row of snapshot.rows) {
    const key = stable(indices.map(i => row[i]));
    if (rows.has(key) || indices.some(i => row[i] == null)) throw new Error(`${table} 표에 중복되거나 빈 기본 키가 있습니다.`);
    rows.set(key, row);
  }
  return rows;
}
const channelPrefixes = ["stack_", "history_", "donation_ids_", "donation_choice_", "monitor_look_", "monitor_pos_", "feature_", "attendance_", "goal_"];
const compareKeys = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export async function describeRestore(plan: Plan) {
  const totals = counts();
  const groups = new Map<string, { source: string; channel: string; counts: Counts }>();
  const details: { source: string; channel: string; label: string; kind: Kind }[] = [];
  let total = 0;
  const add = (source: string, channel: string, label: string, kind: Kind) => {
    totals[kind]++;
    total++;
    const key = stable([source, channel]);
    const group = groups.get(key) ?? { source, channel, counts: counts() };
    group.counts[kind]++;
    groups.set(key, group);
    if (details.length < 100) details.push({ source, channel, label: label.slice(0, 160), kind });
  };
  const diff = (before: unknown, after: unknown): Kind | undefined => {
    if (stable(before) === stable(after)) return;
    return before == null ? "added" : after == null ? "removed" : "changed";
  };
  const removed = new Set(plan.removals);
  const revisionParts: unknown[] = [];
  for (const key of [...plan.blobSnapshot.keys()].sort()) {
    const before = plan.blobSnapshot.get(key);
    const after = removed.has(key) ? null : plan.writes.has(key) ? plan.writes.get(key) : before;
    revisionParts.push([key, before ?? null, after ?? null]);
    const kind = diff(before, after);
    if (!kind) continue;
    const prefix = channelPrefixes.find(p => key.startsWith(p));
    const channel = prefix ? key.slice(prefix.length) : "공통";
    const source = prefix ? prefix.slice(0, -1) : key;
    // 스택 항목과 채널별 접근 설정은 이름만 표시한다. 토큰과 설정값은 응답에 넣지 않는다.
    if ((prefix === "stack_" || key === "monitor_tokens" || key === "channel_keys") &&
      (record(before) || before == null) && (record(after) || after == null)) {
      const a = record(before) ? before : {}, b = record(after) ? after : {};
      const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      if (!fields.length) add(source, channel, "저장값", kind);
      for (const field of fields) {
        const change = diff(Object.hasOwn(a, field) ? a[field] : null, Object.hasOwn(b, field) ? b[field] : null);
        if (change) add(source, prefix ? channel : field, prefix ? field : "채널 설정", change);
      }
    } else if (prefix === "history_" && (before == null || Array.isArray(before)) && (after == null || Array.isArray(after))) {
      const history = (value: unknown[]) => {
        const rows = new Map<string, unknown>();
        const occurrences = new Map<string, number>();
        for (const entry of value) {
          const time = record(entry) && typeof entry.time === "string" ? entry.time : "";
          const occurrence = occurrences.get(time) ?? 0;
          occurrences.set(time, occurrence + 1);
          rows.set(stable([time, occurrence]), entry);
        }
        return rows;
      };
      const a = history(before ?? []), b = history(after ?? []);
      const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
      let found = false;
      for (const id of keys) {
        const change = diff(a.get(id), b.get(id));
        if (change) { add(source, channel, String(JSON.parse(id)[0] || "시각 미기록"), change); found = true; }
      }
      if (!found) add(source, channel, "기록 목록", kind);
    } else add(source, channel, "저장값", kind);
  }
  for (const table of EXCEL_TABLES) {
    const before = rowIndex(table, plan.currentExcel[table]);
    const after = rowIndex(table, plan.excel[table]);
    const columns = plan.excel[table].columns;
    revisionParts.push([table, columns]);
    for (const id of [...new Set([...before.keys(), ...after.keys()])].sort(compareKeys)) {
      const a = before.get(id), b = after.get(id);
      revisionParts.push([id, a ?? null, b ?? null]);
      const kind = diff(a, b);
      if (!kind) continue;
      const row = (b ?? a)!;
      const ch = columns.indexOf("channel");
      const channel = a && b && a[ch] !== b[ch] ? `${a[ch]} → ${b[ch]}` : String(row[ch] ?? "공통");
      const label = table === "excel_logs" ? "#" + row[columns.indexOf("id")] : String(row[columns.indexOf("name")] ?? "설정");
      add(table, channel, label, kind);
    }
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stable(revisionParts)));
  const revision = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  return { revision, totals, groups: [...groups.values()], details, total, keptCurrent: plan.keptCurrent, ignored: plan.ignored };
}
