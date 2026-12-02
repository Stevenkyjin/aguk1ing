// 2026.12.03 Ver. 2.4.34
// restore_sqlite_test.ts — SQLite 교체 경계의 입력 검증과 순차 실행 실패 회귀 테스트.
import {
  assertExcelTablesExist,
  normalizeSqliteRow,
  readExcelTablesSnapshot,
  replaceExcelTable,
  type RestoreSqlite,
} from "./restore_sqlite.ts";
import { runRestoreTransaction } from "./restore_transaction.ts";

Deno.test("잘못된 행 길이는 SQLite를 변경하기 전에 거부한다", async () => {
  let calls = 0;
  const sqlite: RestoreSqlite = {
    async execute() {
      calls++;
      return {};
    },
  };
  let caught = "";
  try {
    await replaceExcelTable(sqlite, "excel_items", ["name", "qty"], [["only-one"]]);
  } catch (error) {
    caught = String(error);
  }
  if (!caught.includes("행 길이") || calls !== 0) {
    throw new Error(`잘못된 행이 변경 전에 거부되지 않았습니다: calls=${calls}, error=${caught}`);
  }
});

Deno.test("순차 SQLite 쓰기 중 실패하면 트랜잭션 조정자가 이전 행을 복구한다", async () => {
  const rows: unknown[][] = [["before"]];
  let failNextInsert = true;
  const sqlite: RestoreSqlite = {
    async execute(query) {
      const sql = typeof query === "string" ? query : query.sql;
      const args = typeof query === "string" ? [] : query.args ?? [];
      if (sql.startsWith("DELETE FROM excel_items")) {
        rows.splice(0, rows.length);
      } else if (sql.startsWith("INSERT INTO excel_items")) {
        if (failNextInsert) {
          failNextInsert = false;
          throw new Error("injected SQLite insert failure");
        }
        rows.push(args);
      }
      return {};
    },
  };

  let caught = "";
  try {
    await runRestoreTransaction(
      () => replaceExcelTable(sqlite, "excel_items", ["name"], [["after"]]),
      () => replaceExcelTable(sqlite, "excel_items", ["name"], [["before"]]).then(() => []),
    );
  } catch (error) {
    caught = String(error);
  }

  if (JSON.stringify(rows) !== JSON.stringify([["before"]])) {
    throw new Error(`이전 행이 복구되지 않았습니다: ${JSON.stringify(rows)}`);
  }
  if (!caught.includes("변경 전 상태로 되돌렸습니다") ||
    !caught.includes("injected SQLite insert failure")) {
    throw new Error(`실패 원인이 올바르게 전달되지 않았습니다: ${caught}`);
  }
});

Deno.test("복원에 필요한 표가 없으면 스키마 변경 전에 중단한다", async () => {
  let calls = 0;
  const sqlite: RestoreSqlite = {
    async execute(query) {
      calls++;
      const sql = typeof query === "string" ? query : query.sql;
      if (!sql.includes("sqlite_master")) {
        throw new Error("스키마 확인 이외의 SQL이 실행됐습니다.");
      }
      return { columns: ["name"], rows: [["excel_items"], ["excel_logs"]] };
    },
  };
  let caught = "";
  try {
    await assertExcelTablesExist(
      sqlite,
      ["excel_items", "excel_logs", "excel_emojis", "excel_settings"],
    );
  } catch (error) {
    caught = String(error);
  }
  if (
    !caught.includes("excel_emojis") || !caught.includes("스키마를 자동 생성하지 않고 중단") ||
    calls !== 1
  ) {
    throw new Error(`누락 표를 fail-closed 처리하지 못했습니다: calls=${calls}, error=${caught}`);
  }
});

Deno.test("필요한 표가 모두 존재하면 읽기 전용 사전 검증을 통과한다", async () => {
  let querySeen = "";
  const sqlite: RestoreSqlite = {
    async execute(query) {
      querySeen = typeof query === "string" ? query : query.sql;
      return {
        columns: ["name"],
        rows: [["excel_items"], ["excel_logs"], ["excel_emojis"], ["excel_settings"]],
      };
    },
  };
  await assertExcelTablesExist(
    sqlite,
    ["excel_items", "excel_logs", "excel_emojis", "excel_settings"],
  );
  if (!querySeen.includes("sqlite_master") || querySeen.includes("CREATE TABLE")) {
    throw new Error(`사전 검증이 읽기 전용이 아닙니다: ${querySeen}`);
  }
});

Deno.test("batch가 있으면 write 모드로 한 번에 전달하고 개별 execute로 우회하지 않는다", async () => {
  let executeCalls = 0;
  let batchCalls = 0;
  let mode: string | undefined;
  let statements: { sql: string; args?: unknown[] }[] = [];
  const sqlite: RestoreSqlite = {
    async execute() {
      executeCalls++;
      return {};
    },
    async batch(qs, transactionMode) {
      batchCalls++;
      statements = qs;
      mode = transactionMode;
      return [];
    },
  };

  await replaceExcelTable(sqlite, "excel_items", ["name", "qty"], [["tea", 2], ["rice", 3]]);

  if (batchCalls !== 1 || executeCalls !== 0 || mode !== "write" || statements.length !== 2) {
    throw new Error(
      `batch 경로가 예상과 다릅니다: batch=${batchCalls}, execute=${executeCalls}, mode=${mode}, statements=${statements.length}`,
    );
  }
  if (!statements[0].sql.startsWith("DELETE FROM excel_items") ||
    !statements[1].sql.startsWith("INSERT INTO excel_items")) {
    throw new Error(`batch 문장 순서가 올바르지 않습니다: ${JSON.stringify(statements)}`);
  }
});

Deno.test("batch 실패는 호출자에게 전달하고 개별 execute로 재시도하지 않는다", async () => {
  let executeCalls = 0;
  let batchCalls = 0;
  const sqlite: RestoreSqlite = {
    async execute() {
      executeCalls++;
      return {};
    },
    async batch() {
      batchCalls++;
      throw new Error("injected batch failure");
    },
  };

  let caught = "";
  try {
    await replaceExcelTable(sqlite, "excel_items", ["name"], [["tea"]]);
  } catch (error) {
    caught = String(error);
  }
  if (!caught.includes("injected batch failure") || batchCalls !== 1 || executeCalls !== 0) {
    throw new Error(
      `batch 실패가 안전하게 전파되지 않았습니다: batch=${batchCalls}, execute=${executeCalls}, error=${caught}`,
    );
  }
});

Deno.test("libSQL Row 유사배열 객체(Array.isArray=false)도 plain array 스냅샷으로 정규화한다", async () => {
  const rowLike = { channel: "아구", name: "게스트", after: null };
  Object.defineProperty(rowLike, 0, { value: "아구", enumerable: true });
  Object.defineProperty(rowLike, 1, { value: "게스트", enumerable: true });
  Object.defineProperty(rowLike, 2, { value: null, enumerable: true });
  Object.defineProperty(rowLike, "length", { value: 3, enumerable: false });

  if (Array.isArray(rowLike)) throw new Error("테스트 전제 실패");
  const normalized = normalizeSqliteRow(rowLike, ["channel", "name", "after"]);
  if (JSON.stringify(normalized) !== JSON.stringify(["아구", "게스트", null])) {
    throw new Error(`유사배열 행 정규화 실패: ${JSON.stringify(normalized)}`);
  }

  const sqlite: RestoreSqlite = {
    async execute() {
      return {
        columns: ["channel", "name", "after"],
        rows: [rowLike],
      };
    },
  };
  const snapshot = await readExcelTablesSnapshot(
    sqlite,
    ["excel_logs"],
    (table) => `${table} 오류`,
  );
  if (JSON.stringify(snapshot.excel_logs.rows) !== JSON.stringify([["아구", "게스트", null]])) {
    throw new Error(`스냅샷 행 변환 실패: ${JSON.stringify(snapshot)}`);
  }

  const badRow = { 0: "only-one" };
  Object.defineProperty(badRow, "length", { value: 1, enumerable: false });
  if (normalizeSqliteRow(badRow, ["channel", "name", "after"]) !== null) {
    throw new Error("컬럼 수가 다른 행을 거부하지 않았습니다.");
  }
});
