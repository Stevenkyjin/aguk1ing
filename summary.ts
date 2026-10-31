// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// summary.ts — 실시간 방송 요약 (!요약 명령) — Gemini AI Flash 모델 기반.
//
// 1분 크론에서 수집 중인 하이라이트(채팅 폭발·빵터짐 구간), 스택 현황,
// 채팅 활력왕(수맘) 순위를 Gemini API에 전달하여 2~3줄의 자연스러운 한국어 요약문을 생성한다.
//
// 안전장치:
//   - 쿨다운 10분: 마지막 요약 생성 후 10분 이내 재호출 시 캐시된 이전 결과를 즉시 반환
//   - 200자 이내 유튜브 채팅 표시 제한 고려
//   - Gemini API 키(GEMINI_API_KEY)가 없으면 팩트 기반 간단 요약으로 폴백

import { type BlobStore, getJSONOr } from "./core.ts";
import {
  getTopChatters,
  isNightbotUser,
  readChatActivityState,
} from "./engagement.ts";
import {
  clockFromMs,
  type Highlight,
  highlightTag,
  readChatState,
} from "./ytchat.ts";
import { formatStackForChat, readStack } from "./stack.ts";
import { PRIMARY_CHANNEL } from "./shared.ts";

export const SUMMARY_COOLDOWN_KEY = "summary_cooldown";
const COOLDOWN_MS = 10 * 60 * 1000; // 10분

type SummaryCooldownState = {
  lastAt?: number;
  cachedText?: string;
  videoId?: string;
};

// Gemini API 키 읽기
function geminiApiKey(): string {
  return (typeof Deno !== "undefined" ? Deno.env.get("GEMINI_API_KEY") : "")
    ?.trim() ?? "";
}

// 방송 경과 시간 포맷
function elapsedText(startedAt: string, now: number): string {
  const ms = now - Date.parse(startedAt);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (h > 0) return `${h}시간 ${m}분`;
  return `${m}분`;
}

export let lastGeminiError = "";

// Gemini Flash 호출 (간결한 요약 생성)
async function callGemini(prompt: string): Promise<string> {
  const key = geminiApiKey();
  if (!key) throw new Error("GEMINI_API_KEY 없음");

  const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
  let lastErr: Error | null = null;

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 200,
              topP: 0.9,
            },
          }),
          signal: AbortSignal.timeout(7_000),
        },
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`${model} ${res.status}: ${errText.slice(0, 200)}`);
      }
      const data = await res.json() as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      if (text.trim()) {
        lastGeminiError = "";
        return text.trim();
      }
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr ?? new Error("Gemini 호출 실패");
}

// 팩트 기반 간단 요약 (Gemini API 키가 없을 때 폴백)
function buildFactSummary(
  elapsedLabel: string,
  highlights: Highlight[],
  topChatters: { author: string; count: number }[],
  stackText: string,
): string {
  const parts: string[] = [];
  parts.push(`📺 ${elapsedLabel}`);

  if (highlights.length) {
    const latest = [...highlights].sort((a, b) => b.atMs - a.atMs)[0];
    const { tag } = highlightTag(latest);
    parts.push(`최근 ${tag} 구간: ${clockFromMs(latest.atMs)}`);
  }

  if (topChatters.length) {
    parts.push(`수맘 1위: ${topChatters[0].author}(${topChatters[0].count}회)`);
  }

  if (stackText) {
    parts.push(stackText);
  }

  return parts.join(" · ");
}

// 메인 함수: !요약 명령 처리
export async function generateStreamSummary(
  blob: BlobStore,
  force = false,
): Promise<string> {
  const now = Date.now();

  // 1. 쿨다운 확인 — 10분 이내면 캐시 반환 (force=1 제외)
  const cooldown = await getJSONOr<SummaryCooldownState>(
    blob,
    SUMMARY_COOLDOWN_KEY,
    {},
  );
  if (
    !force && cooldown.lastAt && now - cooldown.lastAt < COOLDOWN_MS &&
    cooldown.cachedText
  ) {
    const remainSec = Math.ceil((COOLDOWN_MS - (now - cooldown.lastAt)) / 1000);
    const min = Math.floor(remainSec / 60);
    const sec = remainSec % 60;
    return `${cooldown.cachedText} (다음 요약: ${min}분 ${sec}초 뒤)`;
  }

  // 2. 데이터 수집
  const [chatState, chatAct, stack, streamState] = await Promise.all([
    readChatState(blob),
    readChatActivityState(blob).catch(() => ({ authors: {} })),
    readStack(blob, PRIMARY_CHANNEL),
    getJSONOr<
      | { live?: boolean; startedAt?: string; endedAt?: string; title?: string }
      | null
    >(
      blob,
      "stream_reminder_state",
      null,
    ),
  ]);

  const highlights = chatState.highlights ?? [];
  const startedAt = chatState.startedAt || streamState?.startedAt;
  const topChatters = getTopChatters(chatAct, 5);
  const validAuthors = Object.entries(chatAct.authors)
    .filter(([id, a]) => !isNightbotUser(a.author, id))
    .map(([_, a]) => a);
  const totalMessages = validAuthors.reduce((s, a) => s + a.count, 0);

  // 방송 시작 시각이 없으면 요약 불가
  if (!startedAt) {
    return "📺 아직 방송 데이터가 수집되지 않았어요. 조금 뒤 다시 시도해 주세요.";
  }

  const isLive = streamState?.live !== false;
  const endMs = (!isLive && streamState?.endedAt)
    ? Date.parse(streamState.endedAt)
    : now;
  const elapsed = elapsedText(startedAt, endMs);
  const elapsedLabel = isLive
    ? `현재 ${elapsed}째 방송 중`
    : `지난 방송 (총 ${elapsed} 진행, 방종)`;
  const stackText = formatStackForChat(stack);

  // 3. Gemini API 호출 시도
  const apiKey = geminiApiKey();
  let summary: string;

  if (apiKey) {
    try {
      // 하이라이트 요약 (최근 10개)
      const recentHighlights = [...highlights]
        .sort((a, b) => b.atMs - a.atMs)
        .slice(0, 10)
        .sort((a, b) => a.atMs - b.atMs);
      const highlightLines = recentHighlights.map((h) => {
        const { tag } = highlightTag(h);
        return `${clockFromMs(h.atMs)} ${tag} (채팅 ${h.msgs}개${
          h.laughPct ? `, ㅋ비율 ${h.laughPct}%` : ""
        })`;
      });

      // 수맘 TOP 5
      const chatterLines = topChatters.map(
        (c, i) => `${i + 1}위 ${c.author}: ${c.count}회`,
      );

      const prompt = isLive
        ? [
          "당신은 유튜브 라이브 방송의 실시간 요약 봇입니다.",
          "아래 데이터를 바탕으로 '현재 방송 상황'을 한국어 2~3문장(최대 180자)으로 자연스럽게 요약해주세요.",
          "늦게 들어온 시청자가 '지금 무슨 상황인지' 바로 알 수 있게 써주세요.",
          "이모지를 적절히 1~2개만 사용하고, 시간은 '몇시간 몇분째'로 표현해주세요.",
          "",
          `[방송 정보]`,
          streamState?.title ? `- 방송 제목: ${streamState.title}` : "",
          `- 방송 경과: ${elapsed}`,
          `- 총 채팅: ${totalMessages}개 (참여자 ${
            Object.keys(chatAct.authors).length
          }명)`,
          "",
          highlightLines.length
            ? `[채팅 폭발 구간]\n${highlightLines.join("\n")}`
            : "[채팅 폭발 구간] 아직 없음",
          "",
          chatterLines.length
            ? `[채팅 순위]\n${chatterLines.join("\n")}`
            : "[채팅 순위] 데이터 없음",
          "",
          `[현재 스택] ${stackText}`,
          "",
          "위 데이터만 참고하여 요약하세요. 없는 내용을 지어내지 마세요.",
          "반드시 180자 이내로 작성하세요.",
        ].filter(Boolean).join("\n")
        : [
          "당신은 유튜브 라이브 방송의 요약 봇입니다.",
          "현재 방송은 종료(방종)된 상태입니다.",
          "아래 지난 방송 데이터를 바탕으로 '오늘 방송이 어떤 흐름이었는지' 한국어 2~3문장(최대 180자)으로 자연스럽게 결산 요약해주세요.",
          "이모지를 적절히 1~2개만 사용하세요.",
          "",
          `[방송 정보]`,
          streamState?.title ? `- 방송 제목: ${streamState.title}` : "",
          `- 방송 시간: 총 ${elapsed} 진행`,
          `- 총 채팅: ${totalMessages}개 (참여자 ${
            Object.keys(chatAct.authors).length
          }명)`,
          "",
          highlightLines.length
            ? `[주요 명장면 구간]\n${highlightLines.join("\n")}`
            : "[주요 명장면 구간] 없음",
          "",
          chatterLines.length
            ? `[채팅 순위]\n${chatterLines.join("\n")}`
            : "[채팅 순위] 데이터 없음",
          "",
          `[최종 스택] ${stackText}`,
          "",
          "위 데이터만 참고하여 요약하세요. 없는 내용을 지어내지 마세요.",
          "반드시 180자 이내로 작성하세요.",
        ].filter(Boolean).join("\n");

      const raw = await callGemini(prompt);
      // 180자 제한 (유튜브 채팅 표시 최적화)
      summary = raw.length > 180 ? raw.slice(0, 177) + "..." : raw;
    } catch (err) {
      lastGeminiError = String(err);
      console.error("Gemini 요약 생성 실패, 팩트 폴백:", String(err));
      summary = buildFactSummary(
        elapsedLabel,
        highlights,
        topChatters,
        stackText,
      );
    }
  } else {
    summary = buildFactSummary(
      elapsedLabel,
      highlights,
      topChatters,
      stackText,
    );
  }

  // 4. 쿨다운 저장
  await blob.setJSON(
    SUMMARY_COOLDOWN_KEY,
    {
      lastAt: now,
      cachedText: summary,
      videoId: chatState.videoId,
    } satisfies SummaryCooldownState,
  );

  return `💡 ${summary}`;
}
