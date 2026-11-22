// 2026.11.21 Ver. 2.4.31
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// notify.ts — 텔레그램 알림 · 알림 버튼 · /status.
//
//   알림 모양 (Ver. 0.4.0)
//     모든 알림을 한 가지 틀(renderCard)로 만든다. HTML 로 보내고, 글자는 여기서 비밀값을 가린 뒤 이스케이프한다.
//       🔴 <b>제목 · 금액</b>        상태 점 하나 + 굵은 제목
//       후원자 · 채널               사실 한 줄 (기본 채널이면 채널은 생략)
//       ┃ 오류 원문                 인용 블록
//                                  (빈 줄)
//       할 일 한 줄                  `명령어` 는 눌러서 복사되는 <code> 로
//     점: 🔴 바로 확인 · 🟠 주의 · 🔵 선택 필요 · 🟢 해결 · ⚪ 안내
//     보낸 시각은 텔레그램이 메시지 옆에 보여 주므로 본문에 넣지 않는다. (버튼 결과 줄에만 시각을 붙인다)
//     HTML 을 텔레그램이 못 읽으면(400) 태그를 뺀 글자로 한 번 더 보낸다.
//
//   상태형 오류 (reportProblem / reportResolved / clearProblem)
//     같은 문제는 한 번만 보내고, 계속되면 첫 알림에 "답장"으로 다시 알린다. (한 문제 = 한 스레드)
//     다시 알리는 간격: 20분 → 40분 → 80분 → 160분 → 이후 3시간마다. { remind: false } 면 다시 알리지 않는다.
//     고쳐지면 첫 알림에 답장으로 "해결됨"을 소리 없이 보내고, 그 문제 알림들의 버튼을 모두 지운다.
//     clearProblem 은 알리지 않고 정리만 한다. (한도 70% → 90% 처럼 더 큰 문제로 바뀔 때)
//     06시 초기화 알림은 다음 날 06시 자동 초기화가 성공해야 해결로 바뀐다. (직접 초기화는 해결로 치지 않음)
//     알림 보내는 동안에는 잠금을 잡지 않는다. (잠금은 5초가 지나면 풀린 것으로 보므로, 느린 전송이 중복 알림을 만들었다)
//   한 번짜리 오류 (sendAlert)   : 후원 적립 실패처럼 건마다 확인이 필요한 것
//   선택 알림 (notifyTelegram)  : 선택이 필요한 후원. { thread: true } 면 같은 후원의 첫 알림에 답장으로 보낸다
//   바깥 처리 (resolveNotice)   : 후원자가 채팅으로 고르거나 관리 화면에서 처리하면, 버튼을 지우고 답장으로 알린다
//   알려 주는 알림 (notifyEvent, Ver. 0.5.0) : 문제가 아니라 "무슨 일이 있었는지"를 알린다. 버튼 없음.
//     종류마다 관리 화면 설정 탭에서 켜고 끈다. (telegram_events, 없으면 모두 켬)
//       🟣 stream : 방송 시작 · 방송 N시간(리방 안내) · 방송 종료(방송 시간)      announce.ts
//       🟤 admin  : 관리 변경 — 점검 모드, 채널 key, 06시 초기화 설정, 기록 지우기, 백업 복원,
//                   Nightbot 연결·명령어·타이머, 엑셀 초기화·되돌리기·이름 변경         main.ts · ops.ts · timers.ts · nightbot_oauth.ts · excel.ts
//     누가 했는지(관리자 이름 · 채팅 닉네임)를 함께 적는다. 스택 항목 추가·차감 같은 일상 수정은 알리지 않는다.
//     알림 종류 설정을 바꾸면 끈 것도 포함해서 늘 한 번 알린다. (누가 몰래 끄지 못하게)
//
//   알림 버튼
//     메시지 아래에 버튼을 달고, 누르면 텔레그램이 POST /telegram/webhook 으로 알려 준다.
//       선택이 필요한 후원     : [🚭 금연 +5] [🚫 먹지마 +4] / [보류] [적립 안 함]
//       적립 실패한 후원       : [확인 완료] [적립] [보류]  적립 = 남은 몫만 더하고 확인 완료 (남은 몫을 확실히 알 때만)
//       오류 없이 멈춘 후원    : [확인 완료] [보류]  (어디까지 반영됐는지 몰라서 적립 버튼 없음)
//       상태형 오류            : [재알림 끄기]  해결될 때까지 다시 알리지 않는다. 해결 알림은 온다. (remind:false 면 [확인])
//       그 밖의 한 번짜리 오류  : [확인] [보류]
//     보류는 아무것도 바꾸지 않고 메시지에 "⏸ 보류"를 적은 뒤, 나중에 누를 버튼만 남긴다.
//     누른 결과는 메시지 끝에 "✓ 확인 완료 · 이름 · 21:05" 처럼 붙는다. 원래 글의 굵은 글씨·인용은 그대로 둔다.
//     같은 일을 가리키는 알림(재알림·10분 뒤 재알림)은 버튼 번호를 같이 쓰고, 하나를 누르면 나머지 버튼도 지운다.
//     후원 버튼의 실제 처리는 ops.ts resolveTelegramButton (관리 화면 "선택 대기 후원"과 같은 함수).
//     웹훅은 버튼 달린 알림을 처음 보낼 때(또는 관리 화면 "테스트") 자동으로 등록한다. 따로 넣을 환경 변수 없음.
//       주소: STACK_URL (없으면 https://aguking-stack.val.run) + /telegram/webhook
//       비밀값: 봇 토큰에서 만든다(sha256). 토큰을 바꾸면 비밀값도 바뀌고 다음 알림 때 다시 등록한다.
//     웹훅을 켜면 텔레그램 getUpdates 를 쓸 수 없어서, 연결 번호는 웹훅이 받아 둔다. (telegram_link_hit)
//     버튼 데이터는 64바이트까지라, 버튼이 할 일은 telegram_actions 에 짧은 번호로 적어 둔다. (8일 보관)
//     이 봇 토큰을 다른 프로그램에서 getUpdates·웹훅으로 쓰고 있다면 그쪽은 멈춘다. (알림 전용 봇으로 쓸 것)
//
//   /status (Ver. 0.4.0)
//     알림을 받는 대화에서 /status (또는 "상태")를 보내면 크론·06시 초기화·선택 대기·한도·진행 중인 문제를 답한다.
//     다른 대화에서 보낸 것은 답하지 않는다. 명령어 메뉴는 웹훅을 등록할 때 함께 등록한다.
//
//   명령어 (2026.09.30) — 알림을 받는 대화에서만. 보낸 글에 답장으로 답한다.
//     1.3.0: 바꾸는 명령(/stackoff · /say · /ban …)과 알림 버튼은 "관리자"만 쓸 수 있다. (canChange)
//       TELEGRAM_ADMIN_IDS 가 있으면 그 사람들만. 없으면 개인 대화는 그 사람, 그룹은 그룹 관리자(getChatMember)만.
//       (1.2.3 까지는 그룹이면 멤버 누구나 YouTube 영구 차단·채팅 공지까지 할 수 있었다)
//     /help · /status · /alerts(/alert_stream_on 등) 는 여기(notify.ts)서, 나머지는 hooks.command(tg_commands.ts)가 처리한다.
//     보기 명령은 한글 한 단어("오늘"·"스택"·"엑셀"·"방송"·"대기"·"점검"·"알림"·"상태")로도 된다.
//     바꾸는 명령(/stackoff · /say …)은 / 로만 받는다. (그룹 대화 중 우연히 같은 말을 해도 실행되지 않게)
//     명령어 메뉴가 바뀌면 다음 명령 때 자동으로 다시 등록한다.
//
// 환경 변수 (Val Town → Environment variables)
//   TELEGRAM_BOT_TOKEN  필수. 텔레그램 @BotFather 에서 /newbot 으로 받은 토큰
//   TELEGRAM_CHAT_ID    선택. 없으면 관리 화면 "연결 확인"으로 찾아 저장한 값을 쓴다
//   TELEGRAM_ADMIN_IDS  선택. 쉼표로 나눈 텔레그램 사용자 번호. 있으면 이 사람들만 바꾸는 명령·알림 버튼을 쓴다 (1.3.0)
//
//   GET  /admin/telegram                       → 연결 상태 (버튼 웹훅 상태 포함)
//   POST /admin/telegram { action: "detect" }  → 연결 번호(8자리)를 보여 주고, 그 번호를 보낸 대화를 찾아 확인을 받는다
//   POST /admin/telegram { action: "detect", confirm: 대화 번호 } → 관리 화면에서 확인한 그 대화를 받는 사람으로 저장
//   POST /admin/telegram { action: "test" }    → 웹훅을 다시 등록하고, 버튼 달린 테스트 메시지
//   POST /admin/telegram { action: "clear" }   → 저장한 받는 사람 지우기 (지우기 전에 그 대화에 알림)
//   POST /admin/telegram { action: "events", events: { stream, admin } } → 알려 주는 알림 종류 켜기/끄기
//   연결 확인으로 받는 곳이 다른 대화로 바뀌면 원래 대화에 "알림 받는 곳이 바뀜"을 보낸다.
//   POST /telegram/webhook                     → 텔레그램이 부른다 (버튼 · 연결 번호 · /status). 비밀값 헤더 확인
//
// 알림은 절대로 원래 작업을 막지 않는다. 보내지 못해도 조용히 넘어가고 로그만 남긴다.
// 버튼을 준비하지 못하면(웹훅 등록 실패 등) 버튼 없이 보낸다.
// 토큰이 없으면 저장소도 읽지 않고 바로 끝난다.
import {
  escapeHtml,
  kstClockNow,
  kstDateNow,
  kstFullNow,
  label,
  PRIMARY_CHANNEL,
  toKstIso,
} from "./shared.ts";
export { escapeHtml, kstClockNow, kstDateNow, kstFullNow };
import {
  type BlobStore,
  forbiddenResponse,
  getAuthenticatedAdminUser,
  jsonResponse,
  randomIndex,
  readJsonBody,
  sameOrigin,
  sha256Hex,
  timingSafeEqualText,
  unauthorizedResponse,
  withBlobGuard,
  loginClient,
  maskSensitive,
  maskSensitiveUrl,
  isSensitiveUrlParameter,
} from "./core.ts";

const TELEGRAM_API = "https://api.telegram.org";
const SETTINGS_KEY = "telegram_settings"; // { chatId, name, type? }
const ALERTS_KEY = "telegram_alerts"; // { [key]: Alert }
const ALERTS_GUARD_KEY = "telegram_alerts_guard";
// 연결 번호 { code, at }. 백업하지 않는다. (10분짜리 임시값)
// 1.3.0: 6자리 → 8자리, 메시지 "전체"가 번호일 때만 인정한다. (예전에는 숫자를 길게 이어 붙인 메시지 하나로
// 수천 개 번호를 한 번에 맞혀 볼 수 있었다)
const LINK_CODE_KEY = "telegram_link_code";
const LINK_CODE_TTL_MS = 10 * 60_000;
const LINK_CODE_DIGITS = 8;
// 웹훅이 받아 둔 연결 번호 { code, chatId, name, type, conflict? }. 백업하지 않는다.
// 먼저 보낸 대화만 남긴다. 다른 대화가 같은 번호를 또 보내면 conflict 로 표시하고 그 번호는 쓰지 않는다.
const LINK_HIT_KEY = "telegram_link_hit";
// 안 고쳐진 문제를 다시 알리는 간격: 20분에서 시작해 두 배씩, 최대 3시간
const REMIND_MS = 20 * 60_000;
const REMIND_MAX_MS = 3 * 3_600_000;

// 버튼 → 할 일 { 번호: 할 일 }. 백업하지 않는다.
const ACTIONS_KEY = "telegram_actions";
const ACTIONS_GUARD_KEY = "telegram_actions_guard";
const ACTIONS_KEEP_MS = 8 * 86_400_000; // 선택 대기 후원(7일)보다 조금 길게
const ACTIONS_MAX = 300;
const ACTION_MSGS_MAX = 10; // 한 할 일에 달린 메시지 번호 (첫 알림 + 최근 것)
// 웹훅 등록 상태 { origin, fp, at }. 백업하지 않는다.
const WEBHOOK_KEY = "telegram_webhook";
export const TELEGRAM_WEBHOOK_PATH = "/telegram/webhook";
const WEBHOOK_REFRESH_MS = 12 * 3_600_000; // 누가 지웠을 때를 대비해 12시간마다 다시 등록
// 텔레그램 입력창 "/" 메뉴. 바뀌면 다음 명령 때 다시 등록한다. (ensureWebhook 의 fp 에 들어간다)
const BOT_COMMANDS = [
  { command: "today", description: "오늘 요약 (후원·스택·엑셀·방송)" },
  { command: "stack", description: "현재 스택" },
  { command: "excel", description: "엑셀 현재 표와 합계" },
  { command: "stream", description: "방송 상태 (/stream check: 즉시 새로고침)" },
  { command: "pending", description: "처리 기다리는 후원 다시 보기" },
  { command: "maint", description: "점검 상태와 켜고 끄기" },
  { command: "say", description: "채팅에 공지 보내기 (/say 문구)" },
  { command: "ban", description: "YouTube 숨김 (/ban 닉네임)" },
  { command: "tempchat", description: "YouTube 채팅 시간제한 (/tempchat 닉네임 [초])" },
  { command: "unban", description: "YouTube 채금 해제 (/unban UC...)" },
  { command: "security", description: "최근 보안 차단 기록 (/security, /audit)" },
  { command: "highlights", description: "채팅 하이라이트 타임라인 (/하이라이트)" },
  { command: "vote", description: "채팅 투표 시작/결과 (/투표, /투표끝)" },
  { command: "chatstats", description: "채팅 명령 통계 (/채팅통계)" },
  { command: "reports", description: "시청자 신고 접수 목록 (/reports, 초기화: /reports reset)" },
  { command: "alerts", description: "알림 종류 켜고 끄기" },
  { command: "status", description: "지금 상태 (크론·한도·문제)" },
  { command: "sever_maintance", description: "서버 종합 점검 테스트 (/diag, /check)" },
  { command: "call", description: "!호출 기능 켜기/끄기 (/call on|off)" },
  { command: "police", description: "!신고 기능 켜기/끄기 (/police on|off)" },
  { command: "blacklist", description: "신고 블랙리스트 조회 (/blacklist, /police blacklist)" },
  { command: "briefing", description: "오전 9시 정기 안심 브리핑 (/briefing)" },
  { command: "quiz", description: "스피드 퀴즈 시작/상태 (/quiz [정답] [질문], /quizend)" },
  { command: "attendance", description: "오늘 출석체크 현황 (/출석)" },
  { command: "draw", description: "시청자 즉석 추첨 (/draw [주제], /drawpick, /drawreset)" },
  { command: "help", description: "명령어 목록" },
];
// 한글 한 단어로도 보기 명령을 쓸 수 있다. (메시지 전체가 이 단어일 때만. 바꾸는 명령은 / 로만)
const KO_COMMANDS: Record<string, string> = {
  상태: "status",
  도움말: "help",
  명령어: "help",
  오늘: "today",
  스택: "stack",
  엑셀: "excel",
  방송: "stream",
  라이브: "stream",
  대기: "pending",
  점검: "maint",
  호출: "call",
  폴리스: "police",
  신고: "police",
  블랙: "blacklist",
  블랙리스트: "blacklist",
  알림: "alerts",
  진단: "diag",
  체크: "check",
  보안: "security",
  감사: "security",
  하이라이트: "highlights",
  타임라인: "highlights",
  투표: "vote",
  투표끝: "voteend",
  투표결과: "voteend",
  투표취소: "votecancel",
  채팅통계: "chatstats",
  신고목록: "reports",
  신고초기화: "reportreset",
  신고리셋: "reportreset",
  브리핑: "briefing",
  모닝: "briefing",
  리포트: "briefing",
  퀴즈: "quiz",
  퀴즈끝: "quizend",
  출석: "attendance",
  출석체크: "attendance",
  출첵: "attendance",
  추첨: "draw",
  추첨하기: "drawpick",
  추첨뽑기: "drawpick",
  추첨목록: "drawlist",
  추첨초기화: "drawreset",
  추첨리셋: "drawreset",
};

// ── 알림 모양 ─────────────────────────────────────────────────

export type TgLevel = "critical" | "warning" | "action" | "resolved" | "info" | "live" | "log";
const DOT: Record<TgLevel, string> = {
  critical: "🔴",
  warning: "🟠",
  action: "🔵",
  resolved: "🟢",
  info: "⚪",
  live: "🟣", // 방송 시작·종료 (알려 주는 알림)
  log: "🟤", // 관리 변경 (알려 주는 알림)
};

const LEVEL_BADGE: Record<TgLevel, string> = {
  critical: "긴급",
  warning: "주의",
  action: "선택 필요",
  resolved: "정상 복구",
  info: "",
  live: "LIVE",
  log: "관리 변경",
};

// 클라이언트 실제 접속 IP 추출 (Cloudflare > Real-IP > Forwarded-For > LoginClient)
export function extractClientIp(req: Request): string {
  const cf = (req.headers.get("cf-connecting-ip") || "").trim();
  if (cf) return cf.slice(0, 64);
  const xreal = (req.headers.get("x-real-ip") || "").trim();
  if (xreal) return xreal.slice(0, 64);
  const xff = (req.headers.get("x-forwarded-for") || "").trim();
  if (xff) {
    const first = xff.split(",")[0].trim().slice(0, 64);
    if (first) return first;
  }
  return loginClient(req);
}

// 알림 본문. 호출하는 쪽은 그냥 글자를 넘기면 된다. (비밀값 가리기·이스케이프는 여기서)
//   facts : 한 줄에 " │ " 로 이어 붙인다. 빈 값은 빠진다. (후원자 · 채널 같은 것)
//   lines : 한 줄씩. `명령어` 는 <code>, **강조** 는 <b> 가 된다.
//   quote : 오류 원문 → 인용 블록
//   hint  : 할 일 한 줄. 빈 줄 뒤에 붙는다.
export type TgBody = { facts?: unknown[]; lines?: unknown[]; quote?: unknown; hint?: unknown };
export type TgDetail = string | TgBody;

// 오류 글에 섞여 들어올 수 있는 비밀값(주소의 key=·token=, 텔레그램 봇 토큰, Bearer 토큰)을 가린다.
export const scrub = maskSensitive;

// 비밀값을 가리고, 오류 글 앞의 "Error: " 같은 개발용 머리말을 뺀다.
function clean(value: unknown): string {
  if (value === null || value === undefined || value === false) return "";
  return scrub(String(value)).replace(/(^|\n)(?:[A-Za-z]*Error): /g, "$1").trim();
}

// 글자 수로 자른다. (이모지가 반으로 잘리지 않게 코드 포인트 단위)
function cut(text: string, max: number): string {
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : text;
}

function formatSpans(html: string): string {
  return html
    .replace(/`([^`\n]{1,100})`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]{1,100})\*\*/g, "<b>$1</b>");
}

function htmlToPlain(html: string): string {
  return html.replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

// 기본 채널은 알림에 이름을 적지 않는다. (채널이 하나뿐이면 매번 같은 글자라서)
export function channelTag(channel: unknown): string {
  const ch = String(channel ?? "");
  return ch && ch !== PRIMARY_CHANNEL ? ch : "";
}

export function won(amount: unknown): string {
  const n = Number(amount);
  return Number.isFinite(n) ? `${n.toLocaleString("ko-KR")}원` : "";
}

export function renderCard(
  level: TgLevel,
  title: string,
  detail?: TgDetail,
  opts: { suffix?: string; hint?: boolean; badge?: boolean } = {},
): string {
  const b: TgBody = !detail ? {} : typeof detail === "string" ? { lines: [detail] } : detail;
  const cleanTitle = cut(clean(title), 120);
  const badgeText = opts.badge !== false && LEVEL_BADGE[level] && !cleanTitle.startsWith("[")
    ? `[${LEVEL_BADGE[level]}] `
    : "";
  const suffixText = clean(opts.suffix) ? ` · ${escapeHtml(cut(clean(opts.suffix), 160))}` : "";
  const out = [
    `${DOT[level]} <b>${badgeText}${escapeHtml(cleanTitle)}</b>${suffixText}`,
  ];
  const facts = (b.facts ?? []).map(clean).filter(Boolean);
  if (facts.length) out.push(escapeHtml(cut(facts.join(" │ "), 300)));
  for (const line of (b.lines ?? []).slice(0, 50)) {
    const t = clean(line);
    if (t) out.push(formatSpans(escapeHtml(cut(t, 450))));
  }
  const quote = clean(b.quote);
  if (quote) out.push(`<blockquote>${escapeHtml(cut(quote, 700))}</blockquote>`);
  const hint = opts.hint === false ? "" : clean(b.hint);
  if (hint) {
    const hintText = formatSpans(escapeHtml(cut(hint, 350)));
    const prefix = /^(👉|💡|ℹ️|⚠️|•|⚖️)/.test(hint) ? "" : "👉 <b>조치 안내:</b> ";
    out.push("", `${prefix}${hintText}`);
  }
  return out.join("\n");
}

// ── 저장 모양 ─────────────────────────────────────────────────

// acked: 버튼을 누른 사람. 있으면 해결될 때까지 다시 알리지 않는다.
// count: 보낸 횟수 (재알림 간격 계산). msgId: 첫 알림 (재알림·해결 알림이 이 메시지에 답장한다)
// once : 다시 알리지 않는 문제 (버튼이 "확인")
type Alert = {
  title: string;
  since: string;
  sentAt: string;
  acked?: string;
  count?: number;
  msgId?: number;
  level?: TgLevel;
  once?: boolean;
};
type Settings = { chatId: string; name?: string; type?: string };

// ── 버튼 ──
// verb 는 callback_data 에 들어가는 짧은 영문 (i0·i1 = 항목 번호, hold, skip, ok, ack)
export type TgButton = { text: string; verb: string };
export type TgChoiceOption = { item: string; text: string };
export type TgAction =
  | { kind: "choice"; channel: string; id: string; opts: TgChoiceOption[] } // 선택 대기 후원
  | { kind: "held"; channel: string; id: string; credit?: boolean } // 멈춘·실패한 후원 (pending 키 끝의 해시). credit: [적립] 버튼
  | { kind: "alert"; key: string } // 상태형 오류
  | { kind: "note" } // 확인만 (스택은 안 바꿈)
  | { kind: "ping" }; // 관리 화면 테스트
// dedupe: 같은 일을 가리키는 알림끼리 버튼 번호를 같이 쓴다. (재알림, 10분 뒤 재알림)
export type TgKeyboard = { action: TgAction; rows: TgButton[][]; dedupe?: string };
// 버튼을 누른 결과. toast 는 텔레그램 위쪽에 잠깐 뜨는 글, line 은 메시지 끝에 붙는 한 줄.
// keep 이 있으면 그 버튼만 남기고(보류), 없으면 버튼을 지운다.
export type TgOutcome = { toast: string; line?: string; keep?: TgButton[][] };
export type TgResolver = (action: TgAction, verb: string, who: string) => Promise<TgOutcome | null>;
// /status 에 넣을 줄 (ops.ts 가 채운다)
export type TgStatusHook = () => Promise<TgBody>;
// 텔레그램 명령 (tg_commands.ts 가 채운다). 모르는 명령이면 null.
export type TgReply = { level?: TgLevel; title: string; suffix?: string; body?: TgBody };
export type TgCommandHook = (name: string, args: string, who: string) => Promise<TgReply | null>;
export type TgHooks = { resolve: TgResolver; status?: TgStatusHook; command?: TgCommandHook };
// chat · msgs: 이 할 일의 버튼이 달린 메시지들 (처리되면 한꺼번에 버튼을 지운다)
type StoredAction = TgAction & { at: string; dedupe?: string; chat?: string; msgs?: number[] };

const HOLD: TgButton = { text: "보류", verb: "hold" };

// 바깥에서 처리된 후원을 가리키는 이름. (선택 대기 후원 · 멈춘 후원)
export type TgNoticeRef = { kind: "choice" | "held"; channel: string; id: string };
const noticeKey = (r: TgNoticeRef) => `${r.kind}:${r.channel}:${r.id}`;

// 선택이 필요한 후원. options 는 후보 항목 (금액 ÷ 단가 = count)
export function choiceKeyboard(
  channel: string,
  id: string,
  options: { item: string; count: number }[],
): TgKeyboard {
  const opts = options.map((o) => ({ item: o.item, text: `${label(o.item)} +${o.count}` }));
  return {
    action: { kind: "choice", channel, id, opts },
    rows: choiceRows(opts, true),
    dedupe: noticeKey({ kind: "choice", channel, id }),
  };
}

export function choiceRows(opts: TgChoiceOption[], withHold: boolean): TgButton[][] {
  const items = opts.map((o, i) => ({ text: o.text, verb: `i${i}` }));
  return [
    ...(items.length <= 2 ? [items] : items.map((b) => [b])),
    [...(withHold ? [HOLD] : []), { text: "적립 안 함", verb: "skip" }],
  ];
}

// 멈춘·실패한 후원. id 는 donation_pending_<채널>_<id> 의 id
// credit: 남은 몫을 확실히 알 때만 [적립] 버튼을 단다.
export function heldKeyboard(channel: string, id: string, credit = false): TgKeyboard {
  return {
    action: { kind: "held", channel, id, ...(credit ? { credit: true } : {}) },
    rows: heldRows(true, credit),
    dedupe: noticeKey({ kind: "held", channel, id }),
  };
}

export function heldRows(withHold: boolean, credit = false): TgButton[][] {
  return [[
    { text: "확인 완료", verb: "ok" },
    ...(credit ? [{ text: "적립", verb: "credit" }] : []),
    ...(withHold ? [HOLD] : []),
  ]];
}

function noteRows(withHold: boolean): TgButton[][] {
  return [[{ text: "확인", verb: "ok" }, ...(withHold ? [HOLD] : [])]];
}

function alertKeyboard(key: string, once: boolean): TgKeyboard {
  return {
    action: { kind: "alert", key },
    rows: [[{ text: once ? "확인" : "재알림 끄기", verb: "ack" }]],
    dedupe: `alert:${key}`,
  };
}

const botToken = () => (Deno.env.get("TELEGRAM_BOT_TOKEN") || "").trim();
export const telegramReady = () => !!botToken();

// 한국 시각 "MM.DD HH:MM" (그 메시지를 보낸 날과 같은 날이면 "HH:MM")
function kstText(ms: number): string {
  return toKstIso(ms);
}
function stampTime(sentSec?: number): string {
  const now = kstText(Date.now());
  const time = now.slice(11, 16);
  const sameDay = !!sentSec && kstText(sentSec * 1000).slice(0, 10) === now.slice(0, 10);
  return sameDay ? time : `${now.slice(5, 7)}.${now.slice(8, 10)} ${time}`;
}

export function durationText(sinceIso: string): string {
  return spanText(Date.now() - Date.parse(sinceIso));
}

// 걸린 시간 → "4시간 12분" (1분 미만은 1분)
export function spanText(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (!Number.isFinite(min)) return "잠깐";
  if (min < 60) return `${min}분`;
  if (min < 1440) return min % 60 ? `${Math.floor(min / 60)}시간 ${min % 60}분` : `${min / 60}시간`;
  const h = Math.floor(min / 60);
  return h % 24 ? `${Math.floor(h / 24)}일 ${h % 24}시간` : `${h / 24}일`;
}

function remindGap(count = 1): number {
  return Math.min(REMIND_MAX_MS, REMIND_MS * 2 ** Math.max(0, count - 1));
}

// 텔레그램 API 호출. 실패 메시지에 주소(= 토큰)가 섞이지 않도록 오류를 다시 만든다.
// 텔레그램이 "너무 많이 보냈다"(429)고 하면 알려준 시간만큼(최대 10초) 기다렸다 한 번 더 보낸다.
// (한 대화에는 1초에 1개 정도가 권장이라, 알림 여러 개가 한꺼번에 날 때를 위해)
async function telegram(method: string, body: Record<string, unknown>, retried = false): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${TELEGRAM_API}/bot${botToken()}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new Error("텔레그램에 연결하지 못했습니다.");
  }
  const data = await res.json().catch(() => null) as
    | { ok?: boolean; description?: string; result?: unknown; parameters?: { retry_after?: number } }
    | null;
  if (res.status === 429 && !retried) {
    const wait = Math.min(10, Math.max(1, Number(data?.parameters?.retry_after) || 1));
    await new Promise((r) => setTimeout(r, wait * 1000));
    return telegram(method, body, true);
  }
  if (!res.ok || !data?.ok) {
    if (res.status === 401 || res.status === 404) {
      throw new Error("텔레그램 봇 토큰이 올바르지 않습니다. TELEGRAM_BOT_TOKEN 을 확인해주세요.");
    }
    throw new Error(`텔레그램 오류: ${data?.description || `HTTP ${res.status}`}`);
  }
  return data.result;
}

async function readSettings(blob: BlobStore): Promise<Settings | null> {
  const raw = await blob.getJSON(SETTINGS_KEY) as Settings | null;
  return raw && raw.chatId ? raw : null;
}

async function chatId(blob: BlobStore): Promise<string> {
  const env = (Deno.env.get("TELEGRAM_CHAT_ID") || "").trim();
  return env || (await readSettings(blob))?.chatId || "";
}

const NO_PREVIEW = { link_preview_options: { is_disabled: true } };

// HTML 로 보낸다. 텔레그램이 HTML 을 못 읽으면 태그를 뺀 글자로 한 번 더.
async function sendHtml(body: Record<string, unknown>, html: string): Promise<{ message_id?: number } | null> {
  try {
    return await telegram("sendMessage", { ...NO_PREVIEW, ...body, text: html, parse_mode: "HTML" }) as
      | { message_id?: number }
      | null;
  } catch (err) {
    if (!(err instanceof Error && /parse entities|end tag/i.test(err.message))) throw err;
    console.error("텔레그램 HTML 해석 실패, 글자로 다시 보냅니다:", err.message);
    return await telegram("sendMessage", { ...NO_PREVIEW, ...body, text: htmlToPlain(html) }) as
      | { message_id?: number }
      | null;
  }
}

type SendOpts = { replyTo?: number; silent?: boolean; thread?: boolean };
type Sent = { chat: string; messageId: number };

// 보내기. 준비가 안 됐거나 실패하면 null (던지지 않는다)
// keyboard 를 주면 버튼을 단다. 버튼을 준비하지 못하면 버튼 없이 보낸다.
// thread: 같은 일(dedupe)의 첫 알림이 있으면 거기에 답장으로 보낸다.
async function deliver(
  blob: BlobStore,
  html: string,
  keyboard?: TgKeyboard,
  opts: SendOpts = {},
): Promise<Sent | null> {
  if (!telegramReady()) return null;
  try {
    const chat = await chatId(blob);
    if (!chat) return null;
    const buttons = keyboard ? await prepareButtons(blob, keyboard, chat) : null;
    const replyTo = opts.replyTo || (opts.thread ? buttons?.first : undefined);
    const result = await sendHtml({
      chat_id: chat,
      ...(opts.silent ? { disable_notification: true } : {}),
      ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
      ...(buttons ? { reply_markup: buttons.markup } : {}),
    }, html);
    const messageId = Number(result?.message_id) || 0;
    if (buttons && messageId) {
      await rememberMessage(blob, buttons.token, chat, messageId).catch((err) =>
        console.error("텔레그램 메시지 번호 저장 실패:", String(err))
      );
    }
    return { chat, messageId };
  } catch (err) {
    console.error("텔레그램 전송 실패:", err instanceof Error ? err.message : String(err));
    return null;
  }
}

// ── 버튼 준비: 할 일 저장 + 웹훅 등록 ─────────────────────────────

function markup(token: string, rows: TgButton[][]) {
  return {
    inline_keyboard: rows.filter((r) => r.length).map((row) =>
      row.map((b) => ({ text: b.text, callback_data: `${token}:${b.verb}` }))
    ),
  };
}

// 눌러도 아무 일도 안 일어나는 버튼은 달지 않는다. (웹훅을 못 켜면 null)
async function prepareButtons(blob: BlobStore, keyboard: TgKeyboard, chat: string) {
  try {
    if (!(await ensureWebhook(blob))) return null;
    const saved = await saveAction(blob, keyboard.action, keyboard.dedupe);
    return {
      token: saved.token,
      markup: markup(saved.token, keyboard.rows),
      first: saved.chat === chat ? saved.msgs?.[0] : undefined,
    };
  } catch (err) {
    console.error("텔레그램 버튼 준비 실패:", err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function readActions(blob: BlobStore): Promise<Record<string, StoredAction>> {
  const raw = await blob.getJSON(ACTIONS_KEY).catch(() => null);
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, StoredAction>
    : {};
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 할 일을 저장하고 번호(16자)를 돌려준다. dedupe 가 같은 할 일이 있으면 그 번호를 다시 쓴다.
// (재알림이 번호를 계속 늘리지 않게, 그리고 같은 일의 알림들을 한꺼번에 정리할 수 있게)
async function saveAction(
  blob: BlobStore,
  action: TgAction,
  dedupe?: string,
): Promise<{ token: string; chat?: string; msgs?: number[] }> {
  return await withBlobGuard(blob, ACTIONS_GUARD_KEY, async () => {
    const now = Date.now();
    const all = await readActions(blob);
    for (const [t, a] of Object.entries(all)) {
      if (!(now - Date.parse(String(a?.at)) < ACTIONS_KEEP_MS)) delete all[t];
    }
    const token = (dedupe && Object.keys(all).find((t) => all[t].dedupe === dedupe)) || newToken();
    const prev = all[token];
    all[token] = {
      ...action,
      at: new Date(now).toISOString(),
      ...(dedupe ? { dedupe } : {}),
      ...(prev?.chat ? { chat: prev.chat } : {}),
      ...(prev?.msgs?.length ? { msgs: prev.msgs } : {}),
    };
    const tokens = Object.keys(all);
    if (tokens.length > ACTIONS_MAX) {
      tokens.sort((a, b) => Date.parse(all[a].at) - Date.parse(all[b].at))
        .slice(0, tokens.length - ACTIONS_MAX)
        .forEach((t) => delete all[t]);
    }
    await blob.setJSON(ACTIONS_KEY, all);
    return { token, chat: prev?.chat, msgs: prev?.msgs };
  });
}

// 버튼이 달린 메시지 번호를 할 일에 적어 둔다. 첫 알림은 늘 남긴다. (답장 스레드의 시작)
async function rememberMessage(blob: BlobStore, token: string, chat: string, id: number): Promise<void> {
  await withBlobGuard(blob, ACTIONS_GUARD_KEY, async () => {
    const all = await readActions(blob);
    const a = all[token];
    if (!a) return; // 그 사이 처리됨
    const msgs = a.chat === chat ? (a.msgs ?? []) : [];
    if (msgs.includes(id)) return;
    a.chat = chat;
    a.msgs = msgs.length >= ACTION_MSGS_MAX
      ? [msgs[0], ...msgs.slice(-(ACTION_MSGS_MAX - 2)), id]
      : [...msgs, id];
    await blob.setJSON(ACTIONS_KEY, all);
  });
}

// 할 일을 지우고, 지운 것을 돌려준다. (번호 또는 dedupe 로 찾는다)
async function takeAction(
  blob: BlobStore,
  find: { token?: string; dedupe?: string },
): Promise<StoredAction | null> {
  return await withBlobGuard(blob, ACTIONS_GUARD_KEY, async () => {
    const all = await readActions(blob);
    const token = find.token ??
      Object.keys(all).find((t) => !!find.dedupe && all[t].dedupe === find.dedupe);
    const a = token ? all[token] : undefined;
    if (!token || !a) return null;
    delete all[token];
    await blob.setJSON(ACTIONS_KEY, all);
    return a;
  });
}

// 그 할 일의 버튼이 달린 메시지들에서 버튼을 지운다. (except: 방금 누른 메시지는 따로 고친다)
async function stripButtons(a: Pick<StoredAction, "chat" | "msgs">, except?: number): Promise<void> {
  if (!a.chat) return;
  for (const id of a.msgs ?? []) {
    if (id === except) continue;
    await telegram("editMessageReplyMarkup", {
      chat_id: a.chat,
      message_id: id,
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {}); // 이미 지워졌거나 오래된 메시지
  }
}

// 바깥에서 처리된 일(dedupe)을 닫는다: 버튼을 지우고, note 가 있으면 첫 알림에 답장으로(소리 없이) 붙인다.
// 텔레그램으로 알린 적이 없는 일이면 아무것도 보내지 않는다.
async function closeAction(blob: BlobStore, dedupe: string, noteHtml?: string): Promise<void> {
  const a = await takeAction(blob, { dedupe });
  if (!a) return;
  await stripButtons(a);
  const first = a.msgs?.[0];
  if (!noteHtml || !first || !a.chat) return;
  await sendHtml({
    chat_id: a.chat,
    disable_notification: true,
    reply_parameters: { message_id: first, allow_sending_without_reply: true },
  }, noteHtml);
}

// 웹훅 비밀값. 봇 토큰에서 만들어서 따로 저장하거나 설정할 필요가 없다. (영문·숫자 64자)
export async function telegramWebhookSecret(): Promise<string> {
  return await sha256Hex(`aguking-telegram-webhook:${botToken()}`);
}

function defaultOrigin(): string {
  return ((Deno.env.get("STACK_URL") || "").trim() || "https://aguking-stack.val.run")
    .replace(/\/+$/, "");
}

type WebhookState = { origin: string; fp: string; at: string };

// 텔레그램에 웹훅 주소를 등록한다. 이미 같은 주소·같은 토큰으로 12시간 안에 등록했으면 건너뛴다.
// origin 을 주면 그 주소로 (관리 화면 테스트), 아니면 전에 등록한 주소 → STACK_URL → 기본 주소.
// 등록할 때 /status 명령어 메뉴도 함께 등록한다.
// 실패해도 던지지 않는다. 버튼을 달아도 되는지(true) 돌려준다.
export async function ensureWebhook(
  blob: BlobStore,
  origin?: string,
  force = false,
): Promise<boolean> {
  if (!telegramReady()) return false;
  const secret = await telegramWebhookSecret();
  // 토큰이 바뀌었는지, 명령어 메뉴가 바뀌었는지 알아보는 용도
  const fp = (await sha256Hex(secret + JSON.stringify(BOT_COMMANDS))).slice(0, 16);
  const saved = await blob.getJSON(WEBHOOK_KEY).catch(() => null) as WebhookState | null;
  const base = (origin || saved?.origin || defaultOrigin()).replace(/\/+$/, "");
  const same = !!saved && saved.origin === base && saved.fp === fp;
  if (!force && same && Date.now() - Date.parse(saved!.at) < WEBHOOK_REFRESH_MS) return true;
  try {
    await telegram("setWebhook", {
      url: base + TELEGRAM_WEBHOOK_PATH,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
    });
    await blob.setJSON(WEBHOOK_KEY, { origin: base, fp, at: new Date().toISOString() });
    await telegram("setMyCommands", { commands: BOT_COMMANDS }).catch(() => {});
    return true;
  } catch (err) {
    console.error("텔레그램 웹훅 등록 실패:", err instanceof Error ? err.message : String(err));
    return same; // 다시 등록만 실패한 것이면 예전 등록이 살아 있을 가능성이 높다
  }
}

async function webhookStatus(): Promise<{ on: boolean; error?: string }> {
  try {
    const info = await telegram("getWebhookInfo", {}) as {
      url?: string;
      last_error_date?: number;
      last_error_message?: string;
    } | null;
    const on = String(info?.url ?? "").endsWith(TELEGRAM_WEBHOOK_PATH);
    const recent = Number(info?.last_error_date) > Date.now() / 1000 - 86_400;
    return {
      on,
      ...(on && recent && info?.last_error_message
        ? { error: scrub(String(info.last_error_message)).slice(0, 200) }
        : {}),
    };
  } catch (err) {
    return { on: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function readAlerts(blob: BlobStore): Promise<Record<string, Alert>> {
  const raw = await blob.getJSON(ALERTS_KEY).catch(() => null);
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, Alert> : {};
}

async function safely(task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch (err) {
    console.error("텔레그램 알림 처리 오류:", err instanceof Error ? err.message : String(err));
  }
}

// ── 상태형 오류 ───────────────────────────────────────────────

export type ProblemOpts = {
  level?: "critical" | "warning"; // 기본 critical
  remind?: boolean; // false 면 다시 알리지 않는다 (기본 true)
};

// 문제가 생겼다. 이미 알린 문제면 재알림 간격이 지났을 때만 첫 알림에 답장으로 보낸다.
// 잠금은 "보낼 차례인지 정하고 표시하는 동안"만 잡는다. 보내는 동안은 잡지 않는다.
export function reportProblem(
  blob: BlobStore,
  key: string,
  title: string,
  detail: TgDetail = "",
  opts: ProblemOpts = {},
): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  return safely(async () => {
    const level: TgLevel = opts.level ?? "critical";
    const once = opts.remind === false;
    const due = (a?: Alert) =>
      !a || (!a.acked && !once && Date.now() - Date.parse(a.sentAt) >= remindGap(a.count));
    if (!due((await readAlerts(blob))[key])) return;

    const plan = await withBlobGuard(blob, ALERTS_GUARD_KEY, async () => {
      const alerts = await readAlerts(blob);
      const prev = alerts[key];
      if (!due(prev)) return null;
      const now = new Date().toISOString();
      const next: Alert = {
        title,
        since: prev?.since ?? now,
        sentAt: now,
        count: (prev?.count ?? 0) + 1,
        level,
        ...(prev?.msgId ? { msgId: prev.msgId } : {}),
        ...(once ? { once: true } : {}),
      };
      alerts[key] = next;
      await blob.setJSON(ALERTS_KEY, alerts);
      return { prev, next };
    });
    if (!plan) return;
    const { prev, next } = plan;

    // 재알림은 짧게: 제목 옆에 경과 시간, 할 일 줄은 뺀다. (첫 알림에 이미 있음)
    const timeFact = `🕒 ${kstDateNow()}`;
    const rawFacts = ((typeof detail === "object" && detail !== null && detail.facts) || []) as unknown[];
    const rawLines = ((typeof detail === "object" && detail !== null && detail.lines) || (typeof detail === "string" ? [detail] : [])) as unknown[];
    const html = prev
      ? renderCard(level, title, {
          ...(typeof detail === "object" && detail !== null ? detail : {}),
          facts: [timeFact, `지속 ${durationText(prev.since)}째`, ...rawFacts],
          lines: rawLines,
        }, { suffix: `${durationText(prev.since)} 경과`, hint: false })
      : renderCard(level, title, {
          ...(typeof detail === "object" && detail !== null ? detail : {}),
          facts: [timeFact, ...rawFacts],
          lines: rawLines,
        });
    const sent = await deliver(blob, html, alertKeyboard(key, once), { replyTo: prev?.msgId });
    if (sent && (prev?.msgId || !sent.messageId)) return; // 더 적을 것 없음

    await withBlobGuard(blob, ALERTS_GUARD_KEY, async () => {
      const alerts = await readAlerts(blob);
      const cur = alerts[key];
      if (!cur || cur.sentAt !== next.sentAt) return; // 그 사이 해결됐거나 다시 보냄
      if (sent) cur.msgId = sent.messageId;
      else if (prev) alerts[key] = prev; // 못 보냈으면 되돌려서 다음에 다시 보낸다
      else delete alerts[key];
      await blob.setJSON(ALERTS_KEY, alerts);
    });
  });
}

async function takeAlert(blob: BlobStore, key: string): Promise<Alert | null> {
  if (!(await readAlerts(blob))[key]) return null;
  return await withBlobGuard(blob, ALERTS_GUARD_KEY, async () => {
    const alerts = await readAlerts(blob);
    const cur = alerts[key];
    if (!cur) return null;
    delete alerts[key];
    await blob.setJSON(ALERTS_KEY, alerts);
    return cur;
  });
}

// 문제가 고쳐졌다. 알렸던 문제일 때만, 첫 알림에 답장으로 "해결됨"을 소리 없이 보낸다.
export function reportResolved(blob: BlobStore, key: string): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  return safely(async () => {
    const cur = await takeAlert(blob, key);
    if (!cur) return;
    await takeAction(blob, { dedupe: `alert:${key}` }).then((a) => a && stripButtons(a));
    await deliver(
      blob,
      renderCard("resolved", cur.title, {
        facts: [`🕒 ${kstDateNow()} 복구 완료`, `소요 시간: ${durationText(cur.since)}`],
        lines: ["장애 상황이 해결되어 모든 관련 세션 및 상태가 정상화되었습니다."],
      }),
      undefined,
      { replyTo: cur.msgId, silent: true },
    );
  });
}

// 알리지 않고 정리만 한다. (더 큰 문제로 바뀌어 새 알림이 대신할 때)
export function clearProblem(blob: BlobStore, key: string): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  return safely(async () => {
    if (!(await takeAlert(blob, key))) return;
    await takeAction(blob, { dedupe: `alert:${key}` }).then((a) => a && stripButtons(a));
  });
}

// 정기 브리핑 및 리포트 카드 전송 (버튼 없음)
export function sendReport(
  blob: BlobStore,
  level: TgLevel,
  title: string,
  detail: TgDetail = "",
  opts: { suffix?: string } = {},
): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  return safely(() => deliver(blob, renderCard(level, title, detail, { suffix: opts.suffix })));
}

// ── 한 번짜리 알림 ─────────────────────────────────────────────

// 건마다 확인이 필요한 오류 (후원 적립 실패 등). 묶지 않고 매번 보낸다.
// 버튼을 따로 주지 않으면 [확인] [보류] 를 단다.
export function sendAlert(
  blob: BlobStore,
  title: string,
  detail: TgDetail = "",
  keyboard?: TgKeyboard,
  opts: { level?: TgLevel } = {},
): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  const d: TgBody = !detail ? {} : typeof detail === "string" ? { lines: [detail] } : detail;
  const timeFact = `🕒 ${kstDateNow()}`;
  const bodyWithTime: TgBody = {
    ...d,
    facts: [timeFact, ...(d.facts ?? [])],
  };
  return safely(() =>
    deliver(
      blob,
      renderCard(opts.level ?? "critical", title, bodyWithTime),
      keyboard ?? { action: { kind: "note" }, rows: noteRows(true) },
    )
  );
}

// 선택이 필요한 후원. keyboard 를 주면 버튼을 단다.
//   silent: 소리 없이 (후원자가 채팅으로 고를 시간이 남았을 때)
//   thread: 같은 후원의 첫 알림에 답장으로
export function notifyTelegram(
  blob: BlobStore,
  title: string,
  detail: TgDetail = "",
  keyboard?: TgKeyboard,
  opts: { level?: TgLevel; silent?: boolean; thread?: boolean } = {},
): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  const d: TgBody = !detail ? {} : typeof detail === "string" ? { lines: [detail] } : detail;
  const timeFact = `🕒 ${kstDateNow()}`;
  const bodyWithTime: TgBody = {
    ...d,
    facts: [timeFact, ...(d.facts ?? [])],
  };
  return safely(() =>
    deliver(blob, renderCard(opts.level ?? "action", title, bodyWithTime), keyboard, {
      silent: opts.silent,
      thread: opts.thread,
    })
  );
}

// 텔레그램 밖(채팅 선택·관리 화면)에서 처리된 후원: 그 알림들의 버튼을 지우고, 첫 알림에 답장으로 한 줄 남긴다.
export function resolveNotice(
  blob: BlobStore,
  ref: TgNoticeRef,
  title: string,
  facts: unknown[] = [],
): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  const suffix = facts.map(clean).filter(Boolean).join(" │ ");
  return safely(() => closeAction(blob, noticeKey(ref), renderCard("resolved", `${title} 처리 완료`, undefined, { suffix })));
}

// ── 알려 주는 알림 (Ver. 0.5.0) ───────────────────────────────

const EVENTS_KEY = "telegram_events"; // { stream, admin } — 없거나 true 면 켬
export type TgEvent = "stream" | "admin";
export type TgEvents = Record<TgEvent, boolean>;
export const TG_EVENTS: TgEvent[] = ["stream", "admin"];
const EVENT_NAMES: Record<TgEvent, string> = {
  stream: "방송 시작·종료",
  admin: "관리 변경",
};

export async function readTelegramEvents(blob: BlobStore): Promise<TgEvents> {
  const raw = await blob.getJSON(EVENTS_KEY).catch(() => null) as Partial<TgEvents> | null;
  return Object.fromEntries(TG_EVENTS.map((k) => [k, raw?.[k] !== false])) as TgEvents;
}

// 무슨 일이 있었는지 알린다. 꺼 둔 종류면 보내지 않는다. 버튼은 달지 않는다.
//   silent: 소리 없이 (기본은 소리 있음)
//   suffix: 제목 옆에 붙는 한 토막 ("21:05", "!스택")
export function notifyEvent(
  blob: BlobStore,
  kind: TgEvent,
  title: string,
  detail: TgDetail = "",
  opts: { suffix?: string; silent?: boolean } = {},
): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  return safely(async () => {
    if (!(await readTelegramEvents(blob))[kind]) return;
    const level: TgLevel = kind === "stream" ? "live" : "log";
    const d: TgBody = !detail ? {} : typeof detail === "string" ? { lines: [detail] } : detail;
    const timeFact = `🕒 ${kstDateNow()}`;
    const bodyWithTime: TgBody = {
      ...d,
      facts: [timeFact, ...(d.facts ?? [])],
    };
    await deliver(blob, renderCard(level, title, bodyWithTime, { suffix: opts.suffix }), undefined, {
      silent: opts.silent ?? false,
    });
  });
}

// 이벤트 구독 토글과 상관없이 보내는 1회성 알림. (시청자 신고 등 바로 알려야 하는 것)
// reportProblem 과 달리 상태를 저장하지 않아, 서로 다른 알림이 쌓이지 않고 매번 전달된다.
export function notifyAlert(
  blob: BlobStore,
  level: TgLevel,
  title: string,
  detail: TgDetail = "",
  opts: { suffix?: string } = {},
): Promise<void> {
  if (!telegramReady()) return Promise.resolve();
  return safely(async () => {
    const d: TgBody = !detail ? {} : typeof detail === "string" ? { lines: [detail] } : detail;
    const bodyWithTime: TgBody = { ...d, facts: [`🕒 ${kstDateNow()}`, ...(d.facts ?? [])] };
    await deliver(blob, renderCard(level, title, bodyWithTime, { suffix: opts.suffix }), undefined, {});
  });
}

// 누가 했는지 한 토막: 관리자 · 채팅 닉네임 · API key
export function actorFact(source: "admin" | "chat" | "api" | "telegram", name?: string | null): string {
  const who = clean(name);
  if (source === "admin") return who ? `관리자 ${who}` : "관리자";
  if (source === "chat") return who ? `채팅 ${who}` : "채팅";
  if (source === "telegram") return who ? `텔레그램 ${who}` : "텔레그램";
  return "API key";
}

// 채팅 답장처럼 늦으면 안 되는 곳에서 쓴다: 알림을 최대 ms 만 기다린다.
// (다 못 보낸 알림은 뒤에서 계속 간다. 요청이 끝나면서 끊기면 빠질 수 있다)
export async function briefly(task: Promise<void>, ms = 1500): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([task, new Promise<void>((r) => (timer = setTimeout(r, ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

// ── 관리 화면 ─────────────────────────────────────────────────

async function telegramStatus(blob: BlobStore) {
  const env = (Deno.env.get("TELEGRAM_CHAT_ID") || "").trim();
  const saved = await readSettings(blob);
  const alerts = await readAlerts(blob);
  const filteredAlerts = Object.entries(alerts)
    .filter(([k]) => !k.startsWith("sec_intrusion_"))
    .map(([, a]) => a);
  return {
    tokenSet: telegramReady(),
    chatSet: !!(env || saved),
    chatFromEnv: !!env,
    name: env ? "" : saved?.name || "",
    active: filteredAlerts.map((a) => ({
      title: a.title,
      since: a.since,
      ...(a.acked ? { acked: true } : {}),
    })),
    // 알림 버튼(웹훅) 상태
    buttons: telegramReady() ? await webhookStatus() : { on: false },
    // 알려 주는 알림 종류별 켜짐/꺼짐
    events: await readTelegramEvents(blob),
  };
}

// 받는 사람 연결. 봇에게 "아무 메시지"나 보낸 사람을 고르면, 봇 이름을 아는 누구든
// 먼저 메시지를 보내 알림(후원자·금액·오류 내용)을 가로챌 수 있었다.
// 그래서 관리 화면이 보여 준 번호(1.3.0: 8자리, 메시지 전체)를 보낸 대화만, 관리 화면에서 확인한 뒤 받는 사람으로 저장한다.
type LinkCode = { code: string; at: number };

async function readLinkCode(blob: BlobStore): Promise<LinkCode | null> {
  const raw = await blob.getJSON(LINK_CODE_KEY) as LinkCode | null;
  if (!raw || typeof raw.code !== "string" || !Number.isFinite(raw.at)) return null;
  return Date.now() - raw.at < LINK_CODE_TTL_MS ? raw : null;
}

type TgChat = {
  id: number;
  type?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
  title?: string;
};

function chatSettings(chat: TgChat): Settings {
  const name = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(" ") ||
    chat.username || "";
  return { chatId: String(chat.id), name, ...(chat.type ? { type: chat.type } : {}) };
}

// 메시지 전체가 연결 번호(8자리)인지. 띄어쓰기·하이픈은 무시한다. 아니면 null.
function linkDigits(text: string): string | null {
  const d = String(text ?? "").replace(/[\s-]/g, "");
  return d.length === LINK_CODE_DIGITS && /^\d+$/.test(d) ? d : null;
}

// 번호를 보낸 대화를 찾는다. 없으면 null, 두 대화 이상이 보냈으면 "conflict".
// 웹훅이 켜져 있으면 웹훅이 받아 둔 것(LINK_HIT_KEY)을 보고, 아니면 getUpdates 로 찾는다.
// 메시지 전체가 번호와 같을 때만 인정한다. (1.3.0)
async function findChatWithCode(blob: BlobStore, code: string): Promise<Settings | "conflict" | null> {
  const hit = await blob.getJSON(LINK_HIT_KEY) as
    | (Settings & { code?: string; conflict?: boolean })
    | null;
  if (hit?.code === code && hit.chatId) {
    return hit.conflict ? "conflict" : { chatId: hit.chatId, name: hit.name || "", ...(hit.type ? { type: hit.type } : {}) };
  }
  let updates: { message?: { text?: string; chat?: TgChat } }[];
  try {
    updates = await telegram("getUpdates", { limit: 100, timeout: 0 }) as typeof updates;
  } catch (err) {
    // 웹훅이 켜져 있으면 getUpdates 는 쓸 수 없다(409). 번호는 웹훅이 받는다.
    if (err instanceof Error && /webhook/i.test(err.message)) return null;
    throw err;
  }
  const chats = new Map<string, TgChat>();
  for (const u of updates || []) {
    const m = u.message;
    const d = m?.chat ? linkDigits(String(m.text ?? "")) : null;
    if (d && timingSafeEqualText(d, code)) chats.set(String(m!.chat!.id), m!.chat!);
  }
  if (chats.size > 1) return "conflict";
  const chat = [...chats.values()][0];
  return chat ? chatSettings(chat) : null;
}

export async function handleTelegram(req: Request, url: URL, blob: BlobStore): Promise<Response> {
  const admin = await getAuthenticatedAdminUser(req);
  if (!admin) return unauthorizedResponse();
  if (req.method === "GET") {
    return jsonResponse({ ok: true, status: await telegramStatus(blob) });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, { Allow: "GET, POST" });
  }
  if (!sameOrigin(req, url)) return forbiddenResponse();
  const body = await readJsonBody(req);
  const action = String(body?.action ?? "");
  try {
    // 알려 주는 알림 종류 켜기/끄기 { action: "events", events: { stream, admin } }
    // 토큰이 없어도 저장은 된다. 바뀐 것이 있으면 (끈 것도 포함해) 텔레그램에 한 번 알린다.
    if (action === "events") {
      const want = body?.events as Partial<Record<TgEvent, unknown>> | undefined;
      const before = await readTelegramEvents(blob);
      const next = { ...before };
      for (const k of TG_EVENTS) if (typeof want?.[k] === "boolean") next[k] = want[k] as boolean;
      const changed = TG_EVENTS.filter((k) => next[k] !== before[k]);
      if (changed.length) {
        await blob.setJSON(EVENTS_KEY, next);
        await safely(() =>
          deliver(blob, renderCard("log", "알림 종류 변경", {
            facts: [actorFact("admin", admin)],
            lines: changed.map((k) => `${EVENT_NAMES[k]} ${next[k] ? "켬" : "끔"}`),
          }), undefined, { silent: true })
        );
      }
      return jsonResponse({ ok: true, status: await telegramStatus(blob) });
    }
    if (!telegramReady()) {
      throw new Error("Vercel 환경 변수에 TELEGRAM_BOT_TOKEN 을 먼저 넣어주세요.");
    }
    if (action === "detect") {
      const current = await readLinkCode(blob);
      const found = current ? await findChatWithCode(blob, current.code) : null;
      if (found === "conflict") {
        // 두 대화 이상이 같은 번호를 보냈다. 누가 가로채려 했을 수 있으니 이 번호는 버린다.
        await blob.delete(LINK_CODE_KEY).catch(() => {});
        await blob.delete(LINK_HIT_KEY).catch(() => {});
        return jsonResponse({
          ok: false,
          error: "두 곳 이상에서 같은 연결 번호를 보냈어요. 안전을 위해 이 번호는 버렸어요. \"연결 확인\"을 다시 눌러 새 번호로 해 주세요.",
        });
      }
      if (!found) {
        // 아직 번호가 없거나(만료 포함) 번호를 받은 대화가 없으면 번호를 보여 준다.
        const link = current ?? {
          code: String(10 ** (LINK_CODE_DIGITS - 1) + randomIndex(9 * 10 ** (LINK_CODE_DIGITS - 1))),
          at: Date.now(),
        };
        if (!current) await blob.setJSON(LINK_CODE_KEY, link);
        return jsonResponse({
          ok: false,
          code: link.code,
          error: `텔레그램에서 봇에게 ${link.code} 만 보낸 뒤 "연결 확인"을 다시 눌러 주세요. (10분 안에)`,
        });
      }
      // 찾은 대화를 관리 화면에서 확인받은 뒤에 저장한다. (1.3.0)
      // 확인 요청에 실린 대화 번호가 지금 찾은 대화와 같을 때만 저장한다.
      if (String(body?.confirm ?? "") !== found.chatId) {
        return jsonResponse({
          ok: true,
          needConfirm: { chatId: found.chatId, name: found.name || "", type: found.type || "" },
          status: await telegramStatus(blob),
        });
      }
      // 받는 곳이 다른 대화로 바뀌면 원래 대화에 알린다. (누가 알림을 가로채면 알 수 있게)
      const prev = await readSettings(blob);
      if (prev && prev.chatId !== found.chatId) {
        await sendHtml(
          { chat_id: prev.chatId },
          renderCard("warning", "알림 받는 곳이 바뀜", {
            facts: [actorFact("admin", admin)],
            lines: [`이제부터 ${found.name || "다른 대화"}(으)로 알림이 가요.`],
            hint: "모르는 변경이면 관리 화면 설정 탭에서 다시 연결하고 관리자 비밀번호를 바꿔 주세요.",
          }),
        ).catch(() => {});
      }
      await blob.setJSON(SETTINGS_KEY, found);
      await blob.delete(LINK_CODE_KEY).catch(() => {});
      await blob.delete(LINK_HIT_KEY).catch(() => {});
    } else if (action === "clear") {
      // 연결을 끊기 전에 지금 받는 곳에 알린다.
      await safely(() =>
        deliver(blob, renderCard("warning", "텔레그램 알림 연결 해제", { facts: [actorFact("admin", admin)] }))
      );
      await blob.delete(SETTINGS_KEY);
      return jsonResponse({ ok: true, status: await telegramStatus(blob) });
    } else if (action !== "test") {
      return jsonResponse({ ok: false, error: "알 수 없는 요청입니다." }, 400);
    }
    const chat = await chatId(blob);
    if (!chat) throw new Error("받는 사람이 없어요. 먼저 \"연결 확인\"을 눌러 주세요.");
    // 지금 관리 화면 주소로 웹훅을 다시 등록하고, 눌러 볼 수 있는 버튼을 단다.
    const buttonsOn = await ensureWebhook(blob, url.origin, true);
    const token = buttonsOn ? (await saveAction(blob, { kind: "ping" })).token : "";
    // 오류를 관리 화면에 그대로 보여 주려고 deliver 대신 sendHtml (던진다)
    await sendHtml(
      {
        chat_id: chat,
        ...(token ? { reply_markup: markup(token, [[{ text: "버튼 테스트", verb: "ok" }]]) } : {}),
      },
      renderCard("info", "텔레그램 알림 연결됨", {
        lines: [
          "오류와 선택이 필요한 후원을 이곳으로 알려 드려요.",
          "알림 아래 버튼으로 바로 처리하고, /help 로 쓸 수 있는 명령(/today /stack /pending /stackoff /say …)을 볼 수 있어요.",
          "🟣 방송 시작·종료와 🟤 관리 변경도 알려 드려요. (설정 탭에서 끌 수 있어요)",
        ],
        hint: token ? "" : "알림 버튼을 켜지 못했어요. 관리 화면 설정 탭의 텔레그램 상태를 확인해 주세요.",
      }),
    );
    return jsonResponse({ ok: true, status: await telegramStatus(blob) });
  } catch (err) {
    // 502 로 보내면 val.run 앞단이 오류 페이지로 바꿔 버려서 200 + ok:false 로 돌려준다.
    return jsonResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}

// ── 웹훅: 버튼 누름 · 연결 번호 · /status ─────────────────────────
// 텔레그램은 200 이 아니면 같은 업데이트를 계속 다시 보내므로, 처리 중 오류가 나도 200 으로 답한다.
// (비밀값이 틀린 요청만 403)

type TgUser = { id: number; first_name?: string; last_name?: string; username?: string };
type TgEntity = { type: string; offset: number; length: number } & Record<string, unknown>;
type TgMessage = {
  message_id: number;
  date?: number;
  text?: string;
  entities?: TgEntity[];
  chat?: TgChat;
  from?: TgUser;
};
type TgCallback = { id: string; data?: string; from?: TgUser; message?: TgMessage };

export async function handleTelegramWebhook(
  req: Request,
  blob: BlobStore,
  hooks: TgHooks | TgResolver,
): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method Not Allowed" }, 405, { Allow: "POST" });
  }
  const given = req.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!telegramReady() || !given || !timingSafeEqualText(given, await telegramWebhookSecret())) {
    return forbiddenResponse();
  }
  const h: TgHooks = typeof hooks === "function" ? { resolve: hooks } : hooks;
  const update = await readJsonBody(req);
  try {
    if (update?.callback_query) {
      await onButton(blob, update.callback_query as TgCallback, h.resolve);
    } else if (update?.message) {
      await onMessage(blob, update.message as TgMessage, h);
    }
  } catch (err) {
    console.error("텔레그램 웹훅 처리 오류:", err instanceof Error ? err.message : String(err));
  }
  return jsonResponse({ ok: true });
}

// ── [기능 OFF] 텔레그램 원격 봇 명령어 전면 비활성화 및 완전 셧다운 (2.4.21) ──
// 2.4.24 시스템 복구: 텔레그램 원격 관리자 명령어 활성화 (기본값 true)
export const TELEGRAM_COMMANDS_DEFAULT = true;

export function telegramCommandsEnabled(): boolean {
  const env = typeof Deno !== "undefined" ? Deno.env.get("TG_COMMANDS_ENABLED") : undefined;
  if (env !== undefined) return env.trim() === "1";
  return TELEGRAM_COMMANDS_DEFAULT;
}

// 봇에게 온 글.
//   /status · "상태"            → 알림을 받는 대화에서 온 것만 답한다
//   관리 화면이 보여 준 연결 번호 → 받아 둔다
//   그 밖의 글은 무시
async function onMessage(blob: BlobStore, msg: TgMessage, hooks: TgHooks): Promise<void> {
  const text = String(msg.text ?? "").trim();
  if (!msg.chat) return;
  const cmd = parseCommand(text);
  if (cmd) {
    if (String(msg.chat.id) !== (await chatId(blob))) return; // 알림을 받는 대화에서만

    // ── [기능 OFF] 텔레그램 원격 봇 명령어 전면 비활성화 (2.4.21) ──
    if (!telegramCommandsEnabled()) {
      await sendHtml(
        { chat_id: msg.chat.id, reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } },
        renderCard("warning", "⛔ 명령어 비활성화 (완전 셧다운)", {
          lines: [
            "현재 봇의 모든 텔레그램 원격 명령어가 전면 비활성화(OFF)되었습니다.",
            "관리 화면 웹 대시보드(/admin)에서만 설정 및 조작이 가능합니다.",
          ],
        }),
      ).catch(() => {});
      return;
    }

    if (cmd.name === "status") {
      await replyStatus(blob, msg.chat.id, hooks.status);
      return;
    }
    // 바꾸는 명령은 관리자만 (1.3.0)
    if (!VIEW_COMMANDS.has(cmd.name) && !(await canChange(msg.chat, msg.from))) {
      await sendHtml(
        { chat_id: msg.chat.id, reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } },
        renderCard("warning", "쓸 수 없는 명령이에요", { lines: [NOT_ALLOWED] }),
      ).catch(() => {});
      return;
    }
    await ensureWebhook(blob).catch(() => false); // 명령어 메뉴가 바뀌었으면 다시 등록
    await runCommand(blob, msg, cmd, hooks);
    return;
  }
  // 연결 번호: 메시지 전체가 8자리 번호일 때만. 먼저 보낸 대화만 남긴다. (1.3.0)
  const digits = linkDigits(text);
  if (!digits) return;
  const link = await readLinkCode(blob);
  if (!link || !timingSafeEqualText(digits, link.code)) return;
  const mine = chatSettings(msg.chat);
  const prev = await blob.getJSON(LINK_HIT_KEY) as
    | (Settings & { code?: string; conflict?: boolean })
    | null;
  if (prev?.code === link.code && prev.chatId && prev.chatId !== mine.chatId) {
    // 다른 대화가 이미 이 번호를 보냈다. 둘 중 누가 진짜인지 모르므로 이 번호는 쓰지 않게 표시한다.
    await blob.setJSON(LINK_HIT_KEY, { ...prev, conflict: true });
    return;
  }
  if (!prev || prev.code !== link.code) {
    await blob.setJSON(LINK_HIT_KEY, { code: link.code, ...mine });
  }
  await sendHtml(
    { chat_id: msg.chat.id },
    renderCard("info", "번호 확인", { lines: ['관리 화면에서 "연결 확인"을 한 번 더 눌러 확인해 주세요.'] }),
  ).catch(() => {});
}

// ── 바꾸는 명령·버튼을 쓸 수 있는 사람 (1.3.0) ─────────────────
// 보기 명령은 알림을 받는 대화의 누구나. 그 밖의 명령과 알림 버튼은 canChange 를 통과해야 한다.
//   1) TELEGRAM_ADMIN_IDS 가 있으면 그 번호의 사람만
//   2) 없으면 개인 대화는 그 사람(대화 상대가 곧 연결한 사람)
//   3) 그룹은 그룹 관리자(creator · administrator)만. 텔레그램 getChatMember 로 확인하고 5분 기억한다
const VIEW_COMMANDS = new Set([
  "help", "start", "status", "today", "stack", "excel", "stream", "live", "maint", "alerts", "pending",
  "sever_maintance", "diag", "check", "briefing", "morning", "report", "tamper_test", "test_tamper",
]);
const MEMBER_CACHE_MS = 5 * 60_000;
const memberCache = new Map<string, { admin: boolean; at: number }>();

function adminIds(): string[] {
  return (Deno.env.get("TELEGRAM_ADMIN_IDS") || "").split(/[\s,;]+/).map((v) => v.trim()).filter(Boolean);
}

async function canChange(chat: TgChat, from?: TgUser): Promise<boolean> {
  if (!from || !Number.isFinite(Number(from.id))) return false;
  const ids = adminIds();
  if (ids.length) return ids.includes(String(from.id));
  if (chat.type === "private" || (!chat.type && String(chat.id) === String(from.id))) return true;
  const key = `${chat.id}:${from.id}`;
  const cached = memberCache.get(key);
  if (cached && Date.now() - cached.at < MEMBER_CACHE_MS) return cached.admin;
  let admin = false;
  try {
    const m = await telegram("getChatMember", { chat_id: chat.id, user_id: from.id }) as { status?: string } | null;
    admin = m?.status === "creator" || m?.status === "administrator";
  } catch {
    admin = false; // 확인하지 못하면 막는다
  }
  if (memberCache.size > 200) memberCache.clear();
  memberCache.set(key, { admin, at: Date.now() });
  return admin;
}

const NOT_ALLOWED = "관리자만 쓸 수 있어요. (그룹이면 그룹 관리자, 또는 TELEGRAM_ADMIN_IDS 에 넣은 사람)";

function parseCommand(text: string): { name: string; args: string } | null {
  const m = text.match(/^\/([a-z_]{1,32})(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (m) return { name: m[1].toLowerCase(), args: (m[2] ?? "").trim() };
  const ko = KO_COMMANDS[text];
  return ko ? { name: ko, args: "" } : null;
}

// 명령 실행 → 보낸 글에 답장으로 답한다.
async function runCommand(
  blob: BlobStore,
  msg: TgMessage,
  cmd: { name: string; args: string },
  hooks: TgHooks,
): Promise<void> {
  const who = userName(msg.from);
  let reply: TgReply | null;
  try {
    reply = cmd.name === "help" || cmd.name === "start"
      ? helpReply()
      : cmd.name === "alerts" || cmd.name.startsWith("alert_")
      ? await alertsCommand(blob, cmd.name, who)
      : hooks.command
      ? await hooks.command(cmd.name, cmd.args, who)
      : null;
    if (!reply) reply = { level: "info", title: "모르는 명령이에요", body: { lines: ["/help 로 쓸 수 있는 명령을 볼 수 있어요."] } };
  } catch (err) {
    reply = {
      level: "warning",
      title: "처리하지 못했어요",
      body: { quote: err instanceof Error ? err.message : String(err) },
    };
  }
  await sendHtml(
    { chat_id: msg.chat!.id, reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } },
    renderCard(reply.level ?? "info", reply.title, reply.body, { suffix: reply.suffix }),
  ).catch((err) => console.error("텔레그램 명령 답장 실패:", String(err)));
}

function helpReply(): TgReply {
  return {
    title: "명령어 안내 가이드",
    body: {
      lines: [
        // 섹션 사이 간격은 폭 0 공백(​) 한 줄. 빈 문자열("")은 renderCard 가 걸러낸다.
        "📊 **현황 조회**",
        "• `/today` : 오늘 후원·스택·엑셀·방송 전체 요약",
        "• `/stack` : 현재 채널 스택 현황",
        "• `/excel` : 엑셀 시트 합계 및 현황",
        "• `/stream` : 라이브 방송 시간 및 리방 안내 상태",
        "• `/status` : 시스템 실시간 상태 요약",
        "• `/diag` : 서버 6대 핵심 기능 정밀 진단 (`/check`, `/sever_maintance`)",
        "• `/security` : 최근 보안 차단 및 침입 기록 조회 (`/audit`)",
        "• `/highlights` : 채팅 폭발·빵터짐 구간 타임라인 (`/하이라이트`)",
        "• `/vote` : 채팅 투표 `/투표 질문 | 보기1 | 보기2` · `/투표끝` · `/채팅통계`",
        "• `/reports` : 시청자 신고 접수 목록 조회 (/reports reset 또는 /신고초기화 로 초기화)",
        "• `/reports reset [대상]` : 특정 대상 신고 기록만 삭제 (/police reset 호환)",
        "​",
        "🎁 **후원 관리**",
        "• `/pending` : 처리 대기 중인 후원을 버튼과 함께 다시 호출",
        "​",
        "⚙️ **운영 및 점검**",
        "• `/maint` : 현재 점검 모드 확인",
        "• `/call [on|off]` : !호출 기능 활성화 / 비활성화",
        "• `/police [on|off]` : !신고 기능 활성화 / 비활성화",
        "• `/black [유저]` : 악성 신고자 블랙리스트 등록 (/unblack 으로 해제)",
        "• `/blacklist` : 신고 차단 블랙리스트 목록 조회",
        "• `/stackoff` / `/stackon` : 스택 기능 일시정지 / 재개",
        "• `/exceloff` / `/excelon` : 엑셀 기능 일시정지 / 재개",
        "• `/pause` / `/resume` : 전체 기능 일시정지 / 재개",
        "• `/tamper_test` : 코드 무결성 변조 감지 및 복구 알림 테스트",
        "​",
        "💬 **채팅 및 YouTube 관리**",
        "• `/say [문구]` : Nightbot 통해 방송 채팅에 공지 송출",
        "• `/ban [닉네임]` : YouTube 채널 사용자 영구 숨김",
        "• `/tempchat [닉네임] [초]` : YouTube 사용자 채팅 임시 제한",
        "• `/unban [채널ID]` : YouTube 사용자 차단 해제",
        "​",
        "🔔 **알림 설정**",
        "• `/alerts` : 방송 시작/종료 및 관리 변경 알림 켜기/끄기",
        "💡 `/stack`, `/excel`, `/stackoff` 등 뒤에 채널명을 붙이면 해당 채널 대상으로 동작합니다.",
        "💡 한글 단독 입력으로도 즉시 실행됩니다: `오늘` · `스택` · `엑셀` · `방송` · `대기` · `점검` · `상태` · `진단` · `체크`",
        "​",
        "⚖️ **저작권 안내**",
        "• Copyright (c) 2026 Stevenkyjin. All rights reserved.",
        "• 본 시스템 및 소스코드는 Stevenkyjin의 독점 자산으로 무단 복제·수정·배포가 엄격히 금지됩니다.",
        "• [PROPRIETARY & CONFIDENTIAL]",
      ],
    },
  };
}

// /alerts · /alert_stream_on · /alert_stream_off · /alert_admin_on · /alert_admin_off
async function alertsCommand(blob: BlobStore, name: string, who: string): Promise<TgReply | null> {
  const m = name.match(/^alert_(stream|admin)_(on|off)$/);
  if (name !== "alerts" && !m) return null;
  let ev = await readTelegramEvents(blob);
  let title = "알림 종류";
  if (m) {
    const kind = m[1] as TgEvent;
    const on = m[2] === "on";
    if (ev[kind] !== on) {
      ev = { ...ev, [kind]: on };
      await blob.setJSON(EVENTS_KEY, ev);
    }
    title = `${EVENT_NAMES[kind]} 알림 ${on ? "켬" : "끔"}`;
  }
  return {
    level: m ? "log" : "info",
    title,
    body: {
      facts: m ? [actorFact("telegram", who)] : [],
      lines: TG_EVENTS.map((k) =>
        `${k === "stream" ? "🟣" : "🟤"} ${EVENT_NAMES[k]}: ${ev[k] ? "켬" : "끔"} → ${ev[k] ? "끄기" : "켜기"} /alert_${k}_${ev[k] ? "off" : "on"}`
      ),
    },
  };
}

async function replyStatus(blob: BlobStore, chat: number, status?: TgStatusHook): Promise<void> {
  let body: TgBody = {};
  try {
    if (status) body = await status();
  } catch (err) {
    console.error("텔레그램 상태 만들기 실패:", String(err));
    body = { lines: ["상태 일부를 불러오지 못했어요."] };
  }
  await clearLegacySecurityAlerts(blob).catch(() => {});
  const alertsObj = await readAlerts(blob);
  const alerts = Object.entries(alertsObj)
    .filter(([k]) => !k.startsWith("sec_intrusion_"))
    .map(([, a]) => a);
  const problems = alerts.length
    ? alerts.map((a) =>
      `• ${DOT[a.level ?? "critical"]} **${a.title}** (${durationText(a.since)}째 지속${a.acked ? " · 확인함" : ""})`
    )
    : ["• 🟢 진행 중인 시스템 장애 없음"];
  await sendHtml(
    { chat_id: chat },
    renderCard("info", "시스템 현재 상태 요약", {
      ...body,
      facts: [`🕒 ${kstClockNow()} 기준`, "정상 가동 중"],
      lines: [...(body.lines ?? []), "", "📋 **장애 모니터링 현황:**", ...problems],
      hint: "/diag 또는 /check 명령어로 실시간 정밀 점검을 실행할 수 있습니다.",
    }),
  );
}

function userName(u?: TgUser): string {
  return String(u?.first_name || u?.username || "").slice(0, 30);
}

async function onButton(blob: BlobStore, cq: TgCallback, resolver: TgResolver): Promise<void> {
  const answer = (text: string, alert = false) =>
    telegram("answerCallbackQuery", {
      callback_query_id: cq.id,
      text: text.slice(0, 190),
      show_alert: alert,
    }).catch((err) => console.error("텔레그램 버튼 응답 실패:", String(err)));

  // 알림을 받는 대화에서 누른 버튼만 처리한다.
  const msg = cq.message;
  if (!msg?.chat || String(msg.chat.id) !== (await chatId(blob))) {
    await answer("이 대화에서는 처리할 수 없어요.", true);
    return;
  }
  // 버튼은 관리자만 (1.3.0. 예전에는 그룹 멤버 누구나 후원 적립 버튼을 누를 수 있었다)
  if (!(await canChange(msg.chat, cq.from))) {
    await answer(NOT_ALLOWED, true);
    return;
  }

  const m = String(cq.data ?? "").match(/^([0-9a-f]{16}):([a-z0-9]{1,8})$/);
  const token = m?.[1] ?? "";
  const verb = m?.[2] ?? "";
  const action = token ? (await readActions(blob))[token] : undefined;
  if (!action) {
    await answer("이미 처리된 알림이에요.", true);
    await telegram("editMessageReplyMarkup", {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {}); // 버튼만 지운다
    return;
  }

  const who = userName(cq.from);
  let out: TgOutcome | null;
  try {
    const builtin = await builtinButton(blob, action, verb, who);
    out = builtin !== undefined ? builtin : await resolver(action, verb, who);
  } catch (err) {
    await answer(`처리하지 못했어요: ${err instanceof Error ? err.message : String(err)}`, true);
    return;
  }
  if (!out) {
    await answer("알 수 없는 버튼이에요.", true);
    return;
  }

  const keep = out.keep?.length ? out.keep : null;
  const done = keep ? null : await takeAction(blob, { token }).catch(() => null);
  await answer(out.toast);
  // 메시지 끝에 결과를 한 줄 붙이고, 남길 버튼만 남긴다. 원래 글의 굵은 글씨·인용(entities)은 그대로 둔다.
  const base = String(msg.text ?? "").slice(0, 3800);
  const stamp = `${out.line ?? out.toast}${who ? ` · ${who}` : ""} · ${stampTime(msg.date)}`;
  await telegram("editMessageText", {
    chat_id: msg.chat.id,
    message_id: msg.message_id,
    text: `${base}\n\n${stamp}`,
    entities: (msg.entities ?? []).filter((e) => e.offset + e.length <= base.length),
    ...NO_PREVIEW,
    ...(keep ? { reply_markup: markup(token, keep) } : {}),
  }).catch((err) => console.error("텔레그램 메시지 수정 실패:", String(err)));
  // 같은 일을 가리키는 다른 알림(재알림 등)의 버튼도 지운다.
  if (done) await stripButtons(done, msg.message_id);
}

// notify.ts 가 직접 처리하는 버튼. 후원 버튼(choice·held)은 undefined → resolver(ops.ts) 가 처리.
async function builtinButton(
  blob: BlobStore,
  action: TgAction,
  verb: string,
  who: string,
): Promise<TgOutcome | null | undefined> {
  if (action.kind === "ping") {
    return { toast: "버튼이 잘 작동해요.", line: "✓ 버튼 정상" };
  }
  if (action.kind === "note") {
    if (verb === "hold") return { toast: "보류했어요.", line: "⏸ 보류", keep: noteRows(false) };
    return verb === "ok" ? { toast: "확인했어요.", line: "✓ 확인" } : null;
  }
  if (action.kind === "alert") {
    if (verb !== "ack") return null;
    return await withBlobGuard(blob, ALERTS_GUARD_KEY, async () => {
      const alerts = await readAlerts(blob);
      const cur = alerts[action.key];
      if (!cur) return { toast: "이미 해결된 문제예요.", line: "✓ 이미 해결됨" };
      cur.acked = who || "확인";
      await blob.setJSON(ALERTS_KEY, alerts);
      return cur.once
        ? { toast: "확인했어요. 해결되면 알려 드릴게요.", line: "✓ 확인" }
        : { toast: "재알림을 껐어요. 해결되면 알려 드릴게요.", line: "🔕 재알림 끔" };
    });
  }
  return undefined;
}

const securityAlertCache = new Map<string, number>(); // IP → 마지막 경보 시각(ms)
// 전체 경보 폭주 방지 (여러 IP 분산 공격이 관리자 텔레그램을 도배하지 못하게)
let secAlertWindowStart = 0;
let secAlertBurst = 0;
let secAlertLastAt = 0;
const SEC_PER_IP_MS = 300_000; // 같은 IP 는 5분에 한 번만
const SEC_WINDOW_MS = 300_000; // 전체 상한 집계 창(5분)
const SEC_MAX_PER_WINDOW = 6; // 5분 내 최대 6건
const SEC_MIN_GAP_MS = 15_000; // 연속 경보 최소 간격 15초

export const SECURITY_AUDIT_LOG_KEY = "security_audit_logs";
const SECURITY_AUDIT_LOG_MAX = 100;

export interface SecurityAuditRecord {
  id: string;
  timestamp: string;      // ISO 8601 UTC
  kstTime: string;        // "2026-10-20 21:10:29 KST"
  ip: string;             // Client IP
  method: string;         // GET, POST 등
  path: string;           // pathname + search; authentication values are redacted
  host: string;           // Hostname
  reason: string;         // 차단 사유
  userAgent?: string;     // User Agent
  channel?: string;       // 요청된 채널
}

/**
 * 저장소에 누적된 보안 차단 감사 로그 목록을 최신순으로 반환합니다.
 */
function sanitizeSecurityAuditRecord(record: SecurityAuditRecord, extraSecrets: string[] = []): SecurityAuditRecord {
  const secrets = [...extraSecrets];
  try {
    const url = new URL(record.path, "https://audit.invalid");
    for (const [name, value] of url.searchParams) {
      if (isSensitiveUrlParameter(name) && value) secrets.push(value);
    }
  } catch { /* maskSensitiveUrl fails closed for invalid paths. */ }
  const cleanField = (value: unknown) => maskSensitive(typeof value === "string" ? value : "", secrets);
  // Whitelist fields: old or malformed records must not return arbitrary extras.
  return {
    id: cleanField(record.id), timestamp: cleanField(record.timestamp),
    kstTime: cleanField(record.kstTime), ip: cleanField(record.ip),
    method: cleanField(record.method), path: cleanField(maskSensitiveUrl(record.path)),
    host: cleanField(record.host), reason: cleanField(record.reason),
    userAgent: cleanField(record.userAgent).slice(0, 150) || undefined,
    channel: cleanField(record.channel) || undefined,
  };
}

export async function readSecurityAuditLogs(blob: BlobStore): Promise<SecurityAuditRecord[]> {
  const list = await blob.getJSON(SECURITY_AUDIT_LOG_KEY).catch(() => null);
  return Array.isArray(list) ? list
    .filter((r): r is SecurityAuditRecord => !!r && typeof r === "object" && typeof r.id === "string")
    .slice(0, SECURITY_AUDIT_LOG_MAX).map((r) => sanitizeSecurityAuditRecord(r)) : [];
}

/**
 * 비인가 도메인, 위조된 키, 타 채널 무단 접근, 무차별 대입 공격 등 차단 발생 시
 * 발생 시각(KST), 요청 경로, 접속자 IP를 영구 감사 로그에 저장하고
 * 관리자 텔레그램으로 실시간 상세 경보를 전송합니다 (5분 쿨다운 중복 방지).
 */
export async function recordSecurityIncident(
  blob: BlobStore,
  url: URL,
  req: Request,
  reason: string,
  options: { deferAlert?: (task: Promise<void>) => void } = {},
): Promise<SecurityAuditRecord> {
  const ip = extractClientIp(req);
  const now = Date.now();
  const kstTime = kstFullNow(now);
  const isoTime = new Date(now).toISOString();
  const method = req.method;
  const path = url.pathname + (url.search || "");
  const host = url.hostname;
  const ch = url.searchParams.get("ch") || "";
  const ua = req.headers.get("user-agent") || "";

  const id = `${now}_${Math.random().toString(36).slice(2, 8)}`;
  const record = sanitizeSecurityAuditRecord({
    id,
    timestamp: isoTime,
    kstTime,
    ip,
    method,
    path,
    host,
    reason,
    userAgent: ua || undefined,
    channel: ch || undefined,
  }, ["x-nightbot-key", "x-excel-key", "x-stack-key", "x-announcement-key"]
    .map((name) => req.headers.get(name) || ""));

  // 1. 영구 Blob 저장소에 감사 기록 누적 (최신순 최대 100건 보관)
  try {
    const existing = await readSecurityAuditLogs(blob);
    const updated = [record, ...existing.filter((r) => r && typeof r.id === "string")].slice(0, SECURITY_AUDIT_LOG_MAX);
    await blob.setJSON(SECURITY_AUDIT_LOG_KEY, updated);
  } catch (err) {
    // Storage errors can echo serialized request data; never print their payload.
    console.error("보안 감사 로그 저장 오류");
  }

  // Persist before returning; slow Telegram delivery need not hold the HTTP response.
  const alertTask = sendSecurityAuditAlert(blob, record, ip, now).catch(() => {
    console.error("보안 경보 전송 오류");
  });
  if (options.deferAlert) options.deferAlert(alertTask);
  else await alertTask;
  return record;
}

async function sendSecurityAuditAlert(
  blob: BlobStore,
  record: SecurityAuditRecord,
  ip: string,
  now: number,
): Promise<void> {

  // 2. 실시간 텔레그램 관리자 보안 경보 발송
  //    - 중복 억제 키는 IP 만 쓴다. (경로/채널을 넣으면 ?ch= 를 바꿔 쿨다운을 우회할 수 있다)
  //    - 여러 IP 분산 공격에도 도배되지 않게 전체 상한(창당 건수·최소 간격)을 둔다.
  //    - 영구 저장(reportProblem)이 아니라 1회성 전송(deliver)으로 보낸다. (고유키 누적으로 ALERTS blob 이 커지지 않게)
  //    상세 내역은 위 감사 로그(최대 100건)에 남으므로 경보는 가볍게 보낸다.
  if (telegramReady()) {
    const lastForIp = securityAlertCache.get(ip) || 0;
    if (now - secAlertWindowStart > SEC_WINDOW_MS) {
      secAlertWindowStart = now;
      secAlertBurst = 0;
    }
    const allow = now - lastForIp >= SEC_PER_IP_MS &&
      secAlertBurst < SEC_MAX_PER_WINDOW &&
      now - secAlertLastAt >= SEC_MIN_GAP_MS;
    if (allow) {
      securityAlertCache.set(ip, now);
      if (securityAlertCache.size > 1000) securityAlertCache.clear();
      secAlertBurst++;
      secAlertLastAt = now;

      const html = renderCard("warning", "🚨 [보안 위협 감지] 비인가 접근 차단", {
        facts: [`🕒 ${record.kstTime}`, `📡 ${record.ip}`, `[${record.method}] ${record.path}`],
        lines: [
          "⚠️ **비인가 접근 또는 위협이 실시간 차단되었습니다.**",
          `• 발생 시각: <code>${record.kstTime}</code>`,
          `• 접속 경로: <code>[${record.method}] ${record.path}</code>`,
          `• 클라이언트 IP: <code>${record.ip}</code>`,
          `• 차단 사유: <b>${record.reason}</b>`,
          record.userAgent ? `• 브라우저/UA: <code>${record.userAgent.slice(0, 80)}</code>` : "",
          "• 저작권자: Stevenkyjin (All rights reserved)",
        ].filter(Boolean),
        hint: "시스템 보안 규칙(Security Guard)에 의해 즉각 차단되었으며 시스템은 안전합니다.",
      });
      await deliver(blob, html).catch(() => {});
    }
  }

}

/**
 * 과거 등록된 일회성 비인가 차단 경보(sec_intrusion_*)를 telegram_alerts 에서 정리합니다.
 * (보안 차단은 성공적 방어 이벤트이며, 시스템 지속 장애가 아니므로 장애 모니터링 목록에서 분리)
 */
export async function clearLegacySecurityAlerts(blob: BlobStore): Promise<number> {
  const alerts = await readAlerts(blob);
  let removed = 0;
  for (const k of Object.keys(alerts)) {
    if (k.startsWith("sec_intrusion_")) {
      delete alerts[k];
      removed++;
    }
  }
  if (removed > 0) {
    await blob.setJSON(ALERTS_KEY, alerts);
  }
  return removed;
}

export const reportSecurityIncident = recordSecurityIncident;
