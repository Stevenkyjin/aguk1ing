// 2026.11.11 Ver. 2.4.23
// goal_test.ts — 후원 목표 바(goal.ts) 단위 테스트.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { goalSnapshot, readGoalTarget, sanitizeTarget, writeGoalTarget } from "./goal.ts";
import { broadcastDay } from "./core.ts";
import type { BlobStore } from "./core.ts";

function memBlob(): BlobStore {
  const m = new Map<string, unknown>();
  return {
    async getJSON(k: string) {
      return m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : undefined;
    },
    async setJSON(k: string, v: unknown) {
      m.set(k, JSON.parse(JSON.stringify(v)));
    },
    async delete(k: string) {
      m.delete(k);
    },
  };
}

Deno.test("sanitizeTarget: 0 이상 정수만, 상한 10억, 그 외는 0(목표 없음)", () => {
  assertEquals(sanitizeTarget(100000), 100000);
  assertEquals(sanitizeTarget("50000"), 50000);
  assertEquals(sanitizeTarget(1234.9), 1234); // 내림
  assertEquals(sanitizeTarget(-5), 0);
  assertEquals(sanitizeTarget(0), 0);
  assertEquals(sanitizeTarget("abc"), 0);
  assertEquals(sanitizeTarget(9_999_999_999), 1_000_000_000); // 상한
});

Deno.test("writeGoalTarget / readGoalTarget: 목표 금액 저장·조회", async () => {
  const blob = memBlob();
  const ch = "테스트채널";
  assertEquals(await readGoalTarget(blob, ch), 0); // 처음엔 목표 없음
  await writeGoalTarget(blob, ch, 100000);
  assertEquals(await readGoalTarget(blob, ch), 100000);
  await writeGoalTarget(blob, ch, 0); // 0 = 끔
  assertEquals(await readGoalTarget(blob, ch), 0);
});

Deno.test("goalSnapshot: 오늘 모금액 / 목표 / 퍼센트를 모은다", async () => {
  const blob = memBlob();
  const ch = "테스트채널";
  const day = broadcastDay();
  await writeGoalTarget(blob, ch, 100000);
  await blob.setJSON(`donation_today_${ch}`, {
    day,
    count: 3,
    won: 52000,
    matched: 3,
    pending: 0,
    ignored: 0,
    items: {},
  });
  const snap = await goalSnapshot(blob, ch);
  assertEquals(snap.target, 100000);
  assertEquals(snap.current, 52000);
  assertEquals(snap.percent, 52);
});

Deno.test("goalSnapshot: 목표가 없으면 percent 0, 모금액 초과해도 percent 는 100 으로 자른다", async () => {
  const blob = memBlob();
  const ch = "테스트채널";
  const noGoal = await goalSnapshot(blob, ch);
  assertEquals(noGoal.target, 0);
  assertEquals(noGoal.percent, 0);

  await writeGoalTarget(blob, ch, 10000);
  await blob.setJSON(`donation_today_${ch}`, {
    day: broadcastDay(),
    count: 1,
    won: 25000,
    matched: 1,
    pending: 0,
    ignored: 0,
    items: {},
  });
  const over = await goalSnapshot(blob, ch);
  assertEquals(over.current, 25000);
  assertEquals(over.percent, 100); // 250% 여도 표시용은 100
});

