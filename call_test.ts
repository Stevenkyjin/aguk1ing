// 2026.11.11 Ver. 2.4.23
// call_test.ts — "!호출" 동시 요청 시 알림이 한 번만 가는지 회귀 테스트.
import { handleCall } from "./call.ts";
import type { BlobStore } from "./core.ts";

const CHANNEL = "aguking";
const TARGET = "진"; // CALL_TARGETS 에 등록된 이름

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

// 알림을 실제로 보내는 요청은 🚨 로 시작하는 답을 돌려준다.
const sent = (replies: string[]) => replies.filter((r) => r.startsWith("🚨")).length;

Deno.test("동시에 같은 대상을 불러도 알림은 한 번만 (1.8.4)", async () => {
  const blob = memoryBlob();
  const replies = await Promise.all(
    Array.from({ length: 5 }, () => handleCall(blob, CHANNEL, "시청자", TARGET)),
  );
  if (sent(replies) !== 1) {
    throw new Error(`알림을 보낸 요청이 ${sent(replies)}개입니다. (1개여야 함): ${JSON.stringify(replies)}`);
  }
  // 쿨다운은 정확히 한 번 기록되어야 한다.
  const rec = blob.data[`call_cooldown_${CHANNEL}_${TARGET}`] as { at?: string } | undefined;
  if (!rec?.at) throw new Error("쿨다운 기록이 없습니다.");
});

Deno.test("두 요청이 겹쳐도 한쪽만 통과하고 다른 쪽은 남은 시간 안내", async () => {
  const blob = memoryBlob();
  const [a, b] = await Promise.all([
    handleCall(blob, CHANNEL, "시청자A", TARGET),
    handleCall(blob, CHANNEL, "시청자B", TARGET),
  ]);
  const replies = [a, b];
  if (sent(replies) !== 1) {
    throw new Error(`알림을 보낸 요청이 ${sent(replies)}개입니다: ${JSON.stringify(replies)}`);
  }
  // 통과하지 못한 쪽은 남은 시간 안내(🙅) 이거나 빈 문자열.
  const other = replies.find((r) => !r.startsWith("🚨"));
  if (other === undefined || (other !== "" && !other.startsWith("🙅"))) {
    throw new Error(`통과하지 못한 답이 예상과 다릅니다: ${JSON.stringify(other)}`);
  }
});

Deno.test("쿨다운이 지나면 다시 호출할 수 있다", async () => {
  const past = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10분 전
  const blob = memoryBlob({ [`call_cooldown_${CHANNEL}_${TARGET}`]: { at: past } });
  const reply = await handleCall(blob, CHANNEL, "시청자", TARGET);
  if (!reply.startsWith("🚨")) throw new Error(`쿨다운이 지났는데 호출되지 않았습니다: ${JSON.stringify(reply)}`);
});

Deno.test("등록되지 않은 대상은 사용법을 안내하고 호출하지 않는다", async () => {
  const blob = memoryBlob();
  const reply = await handleCall(blob, CHANNEL, "시청자", "없는사람");
  if (!reply.startsWith("사용법")) throw new Error(`사용법 안내가 아닙니다: ${JSON.stringify(reply)}`);
  if (blob.data[`call_cooldown_${CHANNEL}_없는사람`]) throw new Error("등록 안 된 대상에 쿨다운이 기록되었습니다.");
});

