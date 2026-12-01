// 2026.12.01 Ver. 2.4.33
// ops_backup_test.ts — 백업 범위(배지 자리)와 복원 시 방송 화면 짧은 주소 유지 회귀 테스트.
import { isBackupKey, previewRestore, restoreBackup, restoreKeepCurrent } from "./ops.ts";
import type { BlobStore } from "./core.ts";

const OLD = "OldToken23";
const NEW = "NewToken45";
const OTHER = "OtherTok67";

function memoryBlob(init: Record<string, unknown> = {}): BlobStore & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = { ...init };
  return {
    data,
    getJSON: async (key: string) => data[key],
    setJSON: async (key: string, value: unknown) => {
      data[key] = value;
    },
    delete: async (key: string) => {
      delete data[key];
    },
  } as unknown as BlobStore & { data: Record<string, unknown> };
}

function assertEq(actual: unknown, expected: unknown, msg: string) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}: ${a} !== ${e}`);
}

Deno.test("백업: 방송 화면 배지 자리(monitor_pos_)가 백업 범위에 들어간다", () => {
  if (!isBackupKey("monitor_pos_aguking")) throw new Error("monitor_pos_ 키가 백업에서 빠졌습니다.");
  if (!isBackupKey("monitor_look_aguking")) throw new Error("monitor_look_ 키가 백업에서 빠졌습니다.");
  if (!isBackupKey("yt_perm_ban_UC1234567890123456789012")) throw new Error("yt_perm_ban_ 키가 백업에서 빠졌습니다.");
  if (!isBackupKey("yt_ban_video1_UC1234567890123456789012")) throw new Error("yt_ban_ 키가 백업에서 빠졌습니다.");
  if (!isBackupKey("attendance_aguking")) throw new Error("attendance_ 키가 백업에서 빠졌습니다.");
  if (!isBackupKey("goal_aguking")) throw new Error("goal_ 키가 백업에서 빠졌습니다.");
  if (!isBackupKey("engagement_attendance")) throw new Error("engagement_attendance 키가 백업에서 빠졌습니다.");
  if (isBackupKey("lock_stack_aguking")) throw new Error("잠금 키가 백업에 들어갔습니다.");
});

Deno.test("복원: 지금 짧은 주소가 있는 채널은 옛 토큰으로 되살리지 않는다", async () => {
  const blob = memoryBlob({ monitor_tokens: { aguking: NEW } });
  const r = await restoreKeepCurrent(blob, "monitor_tokens", { aguking: OLD, other: OTHER });
  const saved = blob.data["monitor_tokens"] as Record<string, string>;
  assertEq(saved["aguking"], NEW, "지금 토큰이 바뀌었습니다");
  if (Object.values(saved).includes(OLD)) throw new Error("막아 둔 예전 토큰이 되살아났습니다.");
  assertEq(saved["other"], OTHER, "지금 토큰이 없는 채널은 백업 토큰을 넣어야 합니다");
  assertEq(r, { written: true, kept: 1 }, "결과");
});

Deno.test("복원: 다른 채널이 지금 쓰는 토큰·잘못된 토큰은 넣지 않는다", async () => {
  const blob = memoryBlob({ monitor_tokens: { aguking: NEW } });
  await restoreKeepCurrent(blob, "monitor_tokens", { other: NEW, bad: "short" });
  const saved = blob.data["monitor_tokens"] as Record<string, string>;
  assertEq(Object.keys(saved), ["aguking"], "키 목록");
});

Deno.test("복원: 지금 토큰이 없으면 백업 토큰을 그대로 넣는다", async () => {
  const blob = memoryBlob();
  const r = await restoreKeepCurrent(blob, "monitor_tokens", { aguking: OLD });
  assertEq({ ...(blob.data["monitor_tokens"] as Record<string, string>) }, { aguking: OLD }, "복원값");
  assertEq(r, { written: true, kept: 0 }, "결과");
});

Deno.test("복원 미리보기는 쓰지 않으며 보호값, 채널과 행 단위 차이, 오래된 미리보기를 구분한다", async () => {
  const blob = memoryBlob({ stack_demo: { A: 2 }, history_demo: [{time:"yesterday",action:"추가"}],
    monitor_tokens: {demo:NEW}, telegram_settings:{chatId:"999111222"} });
  blob.list = async (prefix = "") => Object.keys(blob.data).filter(k => k.startsWith(prefix)).map(key => ({key}));
  const tables = {
    excel_items: { columns:["channel","name","qty"], rows:[["demo","A",2]] },
    excel_logs: { columns:["id","channel","memo"], rows:[[4,"demo","비공개 원문"]] },
    excel_settings: { columns:["channel","auto_reset"], rows:[] },
    excel_emojis: { columns:["channel","name","emoji"], rows:[] }
  };
  let writes = 0;
  const sqlite = {
    execute: async (q: string | {sql:string}) => {
      if (typeof q !== "string") return {columns:["name"], rows:Object.keys(tables).map(n => [n])};
      const table = q.split(" ").pop() as keyof typeof tables;
      if (!tables[table]) throw new Error("unexpected write");
      return tables[table];
    },
    batch: async () => { writes++; }
  };
  const backup = {type:"aguking-stack-backup", version:1, blob:{stack_demo:{A:3,B:1}, monitor_tokens:{demo:OLD}},
    excel:{ ...tables, excel_logs:{...tables.excel_logs,rows:[]},
      excel_items:{...tables.excel_items,rows:[["demo","A",5],["other","B",2]]} } };
  const before = JSON.stringify(blob.data);
  const view = await previewRestore(blob, backup, sqlite);
  assertEq(writes,0,"SQL 쓰기"); assertEq(JSON.stringify(blob.data),before,"저장소 쓰기");
  assertEq(view.totals,{added:2,changed:2,removed:2},"실제 변경");
  assertEq(view.keptCurrent,1,"보호값 유지");
  for (const value of [OLD, NEW, "비공개 원문", "999111222"]) {
    if (JSON.stringify(view).includes(value)) throw new Error("보호값 미리보기 노출");
  }
  assertEq(view.revision,(await previewRestore(blob,backup,sqlite)).revision,"재조회");
  blob.data.stack_demo={A:9};
  let stale=false;
  try { await restoreBackup(blob,backup,sqlite,view.revision); }
  catch (err) { stale = String(err).includes("미리보기 이후"); }
  assertEq(stale,true,"오래된 확인"); assertEq(writes,0,"충돌 시 SQL 쓰기");
  assertEq(blob.data.stack_demo,{A:9},"충돌 시 저장값");
  const latest = await previewRestore(blob,backup,sqlite);
  await restoreBackup(blob,backup,sqlite,latest.revision);
  assertEq(writes,4,"표 적용"); assertEq(blob.data.stack_demo,{A:3,B:1},"검토 후 적용");
});
