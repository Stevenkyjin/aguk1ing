// 2026.11.11 Ver. 2.4.23
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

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

