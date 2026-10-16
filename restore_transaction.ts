// 2026.10.16 Ver. 1.8.0
// restore_transaction.ts — 복원 작업의 실패·롤백 경로를 작은 함수로 분리한다.

export async function runRestoreTransaction<T>(
  apply: () => Promise<T>,
  rollback: () => Promise<string[]>,
): Promise<T> {
  try {
    return await apply();
  } catch (restoreError) {
    let rollbackErrors: string[];
    try {
      rollbackErrors = await rollback();
    } catch (rollbackError) {
      rollbackErrors = [String(rollbackError)];
    }
    if (rollbackErrors.length) {
      throw new Error(
        `복원 중 오류가 났고 자동 되돌리기도 일부 실패했습니다. 즉시 상태를 확인해 주세요. 원인: ${String(restoreError)}`,
      );
    }
    throw new Error(
      `복원 중 오류가 나 변경 전 상태로 되돌렸습니다: ${String(restoreError)}`,
    );
  }
}
