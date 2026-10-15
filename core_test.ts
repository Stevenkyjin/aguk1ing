// 2026.10.15 Ver. 1.6.0
// core_test.ts — KST 방송일 경계 및 자동 초기화 설정 안전성 회귀 테스트.
import {
  broadcastDay,
  lastResetBoundary,
  readAutoResetChannels,
} from "./core.ts";
import { PRIMARY_CHANNEL } from "./shared.ts";

Deno.test("자동 초기화 설정이 없을 때만 기본 채널을 사용한다", async () => {
  const channels = await readAutoResetChannels({
    getJSON: async () => undefined,
  });
  if (channels.length !== 1 || channels[0] !== PRIMARY_CHANNEL) {
    throw new Error(`예상하지 못한 기본 채널: ${JSON.stringify(channels)}`);
  }
});

Deno.test("자동 초기화 설정 저장소 오류는 호출자에게 전파한다", async () => {
  const expected = new Error("simulated blob read failure");
  let caught: unknown;
  try {
    await readAutoResetChannels({
      getJSON: async () => {
        throw expected;
      },
    });
  } catch (err) {
    caught = err;
  }
  if (caught !== expected) {
    throw new Error("저장소 읽기 오류가 숨겨졌거나 다른 오류로 바뀌었습니다.");
  }
});

Deno.test("잘못된 자동 초기화 설정은 기본 채널로 대체하지 않는다", async () => {
  let rejected = false;
  try {
    await readAutoResetChannels({
      getJSON: async () => ({ channel: "unexpected" }),
    });
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("잘못된 설정을 거부하지 않았습니다.");
});

Deno.test("방송일 경계는 매일 06:00 KST다", () => {
  const before = Date.parse("2026-10-14T20:59:59.000Z");
  const boundary = Date.parse("2026-10-14T21:00:00.000Z");
  if (lastResetBoundary(before) !== Date.parse("2026-10-13T21:00:00.000Z")) {
    throw new Error("06:00 KST 직전 경계가 잘못되었습니다.");
  }
  if (lastResetBoundary(boundary) !== boundary) {
    throw new Error("06:00 KST 정각 경계가 잘못되었습니다.");
  }
  if (broadcastDay(before) !== "2026-10-14") {
    throw new Error("06:00 KST 직전 방송일이 잘못되었습니다.");
  }
  if (broadcastDay(boundary) !== "2026-10-15") {
    throw new Error("06:00 KST 정각 방송일이 잘못되었습니다.");
  }
});
