// 2026.11.11 Ver. 2.4.23
// restore_transaction_test.ts — 백업 복원 적용 실패 및 롤백 실패 주입 테스트.
import { runRestoreTransaction } from "./restore_transaction.ts";

Deno.test("복원 적용 중 실패하면 스냅샷 롤백을 실행하고 원래 오류를 알린다", async () => {
  const state = { blob: "before", sqlite: "before" };
  let rollbackCalls = 0;
  let caught = "";
  try {
    await runRestoreTransaction(async () => {
      state.blob = "partial";
      state.sqlite = "partial";
      throw new Error("injected apply failure");
    }, async () => {
      rollbackCalls++;
      state.blob = "before";
      state.sqlite = "before";
      return [];
    });
  } catch (error) {
    caught = String(error);
  }
  if (rollbackCalls !== 1) throw new Error(`롤백 횟수 오류: ${rollbackCalls}`);
  if (state.blob !== "before" || state.sqlite !== "before") {
    throw new Error(`상태가 복구되지 않았습니다: ${JSON.stringify(state)}`);
  }
  if (!caught.includes("변경 전 상태로 되돌렸습니다") || !caught.includes("injected apply failure")) {
    throw new Error(`원인 오류가 보존되지 않았습니다: ${caught}`);
  }
});

Deno.test("롤백 일부가 실패하면 복원 완료처럼 보이지 않고 경고한다", async () => {
  let caught = "";
  try {
    await runRestoreTransaction(async () => {
      throw new Error("injected apply failure");
    }, async () => ["sqlite:excel_items: injected rollback failure"]);
  } catch (error) {
    caught = String(error);
  }
  if (!caught.includes("자동 되돌리기도 일부 실패")) {
    throw new Error(`롤백 실패 경고가 없습니다: ${caught}`);
  }
  if (!caught.includes("injected apply failure")) {
    throw new Error(`복원 원인이 누락됐습니다: ${caught}`);
  }
});

Deno.test("복원 성공 시 롤백을 실행하지 않는다", async () => {
  let rollbackCalls = 0;
  const result = await runRestoreTransaction(async () => 42, async () => {
    rollbackCalls++;
    return [];
  });
  if (result !== 42 || rollbackCalls !== 0) {
    throw new Error(`성공 경로 오류: result=${result}, rollbackCalls=${rollbackCalls}`);
  }
});

Deno.test("롤백 함수 자체가 예외를 던져도 복원 실패를 명확히 알린다", async () => {
  let caught = "";
  try {
    await runRestoreTransaction(async () => {
      throw new Error("injected apply failure");
    }, async () => {
      throw new Error("injected rollback crash");
    });
  } catch (error) {
    caught = String(error);
  }
  if (!caught.includes("자동 되돌리기도 일부 실패")) {
    throw new Error(`롤백 예외가 안전 경고로 변환되지 않았습니다: ${caught}`);
  }
  if (!caught.includes("injected apply failure")) {
    throw new Error(`최초 복원 오류가 보존되지 않았습니다: ${caught}`);
  }
});

