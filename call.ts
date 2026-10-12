// 2026.10.12 Ver. 1.5.0
// call.ts — 채팅 "!호출 <이름>" → 텔레그램 알림으로 사람 부르기.
// main.ts handleNightbotRequest 가 부른다. 부른 사람은 Nightbot-User 헤더의 이름.
// 같은 대상은 CALL_COOLDOWN_MS 동안 한 번만 알린다. (도배 방지)
// call_cooldown_* 키는 임시값이라 백업하지 않는다. (ops.ts 백업은 등록한 키만 담으므로 따로 할 일 없음)
import { toNfc } from "./shared.ts";
import { type BlobStore, getJSONOr } from "./core.ts";
import { channelTag, notifyTelegram } from "./notify.ts";

// 부를 수 있는 이름 → 텔레그램에서 태그할 아이디.
// 알림 받는 곳이 그룹이면 "@아이디" 를 넣는다. (그 사람에게 따로 알림이 간다)
// 본인과의 1:1 대화로 받으면 비워 둔다.
const CALL_TARGETS: Record<string, string> = {
  "진": "",
};
const CALL_COOLDOWN_MS = 10 * 60 * 1000; // 같은 대상 10분에 한 번

export async function handleCall(
  blob: BlobStore,
  channel: string,
  caller: string,
  rawTarget: unknown,
): Promise<string> {
  const target = toNfc(String(rawTarget ?? "")).replace(/^@+/, "").trim();
  const names = Object.keys(CALL_TARGETS);
  if (!Object.hasOwn(CALL_TARGETS, target)) {
    return `사용법 : !호출 [${names.join(" / ")}]`;
  }

  const key = `call_cooldown_${channel}_${target}`;
  const last = await getJSONOr<{ at?: string } | null>(blob, key, null);
  const since = Date.now() - Date.parse(String(last?.at ?? ""));
  if (since < CALL_COOLDOWN_MS) {
    const left = Math.ceil((CALL_COOLDOWN_MS - since) / 60000);
    return `🙅 호출은 10분에 한 번! ${left}분 남았어요.`;
  }
  await blob.setJSON(key, {
    at: new Date().toISOString(),
    by: String(caller || "").slice(0, 50),
  });

  const mention = CALL_TARGETS[target];
  await notifyTelegram(blob, `호출 · ${target}`, {
    facts: [caller ? `${caller}님` : "", channelTag(channel)],
    lines: [
      mention
        ? `${mention} 시청자가 찾고 있어요 👀`
        : "시청자가 찾고 있어요 👀",
    ],
    hint: "유튜브 채팅 !호출",
  }).catch(() => {});

  return `🚨 ${target}님 긴급 호출!`;
}