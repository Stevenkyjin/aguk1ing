// 2026.11.02 Ver. 2.4.14
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// tg_commands.ts — 텔레그램 봇 명령 (알림을 받는 대화에서만. 판별·답장은 notify.ts, 여기는 내용만 만든다)
//   보기   : /today 오늘 요약 · /stack [채널] · /excel [채널] · /stream
//   후원   : /pending  처리 기다리는 후원(선택 대기 · 멈춘/실패한 후원)을 버튼과 함께 다시 보낸다 (소리 없이)
//   점검   : /maint 상태 · /stackoff /stackon [채널] · /exceloff /excelon [채널] · /pause /resume (모든 기능 점검)
//            관리 화면 스위치·채팅 !스택 온/오프와 같은 설정을 바꾼다. (bot_control.ts changeMaintenance)
//            "모든 채널 점검"은 관리 화면에서만. 텔레그램으로 바꾼 것은 그 자리 답장이 알림을 대신한다.
//   채팅   : /say 문구 → Nightbot 공지 (관리 화면 "공지 보내기"와 같음, 전송 로그에 "텔레그램 이름")
//   유튜브 : /ban 닉네임(숨김) · /tempchat 닉네임 [초](채팅 시간제한) · /tempchat 영구 닉네임
//            /unban 이름 | UC... | banId (해제) · /unban 만 쓰면 봇에 저장된 채금 목록 (youtube_mod.ts)
//   /help · /status · /alerts 는 notify.ts 가 직접 처리한다.
// 채널을 안 붙이면 기본 채널(PRIMARY_CHANNEL). 엑셀은 메인 val 에서 필요할 때만 불러온다. (ops.ts 백업과 같은 방식)
//
// 1.3.1: /ban 이 채금 기록에 표시 이름도 남긴다 (전에는 채널ID로 불러서 이름이 비어 /unban 이름 으로 못 찾았다).
//   /unban 을 대상 없이 쓰면 저장된 채금 목록을 보여 주고, 해제 답장에 "이미 풀렸어요" 같은 안내를 붙인다.
import {
  type BlobStore,
  getMaintenanceState,
  getValidatedChannel,
  isExcelOff,
  listBlobKeys,
  type MaintenanceScope,
} from "./core.ts";
import { label, PRIMARY_CHANNEL } from "./shared.ts";
import { formatStackForChat, readStack, roundAmount } from "./stack.ts";
import {
  listHeldDonations,
  listPendingDonations,
  readDonationToday,
} from "./donation.ts";
import {
  processStreamReminders,
  sendChatAnnouncement,
  streamStatus,
} from "./announce.ts";
import { changeMaintenance, SCOPE_NAMES, timersLine } from "./bot_control.ts";
import {
  banUser,
  hideUser,
  listPermanentBans,
  listSavedBans,
  parseTimeoutArgs,
  unbanUser,
} from "./youtube_mod.ts";
import {
  checkAndClaimQuiz,
  formatDurationKst,
  formatMention,
  formatSumamTelegram,
  formatTimeKst,
  getTopChatters,
  getTopWatchers,
  isNightbotUser,
  pickDrawWinner,
  readAttendanceState,
  readChatActivityState,
  readDrawState,
  readQuizState,
  recordAttendance,
  resetDraw,
  startDraw,
  startQuiz,
  stopQuiz,
} from "./engagement.ts";
import { generateStreamSummary } from "./summary.ts";
import {
  actorFact,
  channelTag,
  choiceKeyboard,
  heldKeyboard,
  notifyTelegram,
  readSecurityAuditLogs,
  reportProblem,
  reportResolved,
  type TgCommandHook,
  type TgReply,
  won,
} from "./notify.ts";
import { COPYRIGHT_OWNER } from "./integrity.ts";
import { checkDailyMorningBriefing, runFullDiagnostics } from "./ops.ts";
import {
  clearReports,
  formatCmdStats,
  formatHighlightTimeline,
  formatReportList,
  formatVoteResult,
  parseVoteSpec,
  readChatState,
  readCmdStats,
  readReports,
  readVote,
  VOTE_KEY,
} from "./ytchat.ts";
import { isCallEnabled, setCallEnabled } from "./call.ts";
import {
  blockReporter,
  getBlockedReporters,
  getProtectedTargets,
  isReportEnabled,
  protectTarget,
  setReportEnabled,
  unblockReporter,
  unprotectTarget,
} from "./report.ts";

const PENDING_KEY_RE = /^donation_pending_(.+)_[0-9a-f]{32}$/;
const PENDING_RESEND_MAX = 10;
const BAN_LIST_MAX = 15;

function pickChannel(args: string): string | null {
  return getValidatedChannel(args.trim() || PRIMARY_CHANNEL);
}

function badChannel(args: string): TgReply {
  return {
    level: "warning",
    title: "채널 이름이 올바르지 않아요",
    body: { lines: [args] },
  };
}

// 오늘(06시 기준) 날짜 "09.30"
function dayLabel(day: string): string {
  return `${day.slice(5, 7)}.${day.slice(8, 10)}`;
}

// 한국 시간 "10.11 21:30"
function kstLabel(ms: number): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Seoul",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return `${p.month}.${p.day} ${p.hour}:${p.minute}`;
}

async function excelText(
  channel: string,
  which: "list" | "today",
): Promise<string> {
  const { excelChatText } = await import("./excel.ts");
  return await excelChatText(channel, which);
}

export function telegramCommands(blob: BlobStore, url: URL): TgCommandHook {
  return async (name, args, who) => {
    switch (name) {
      case "stack": {
        const ch = pickChannel(args);
        if (!ch) return badChannel(args);
        const [stack, st] = await Promise.all([
          readStack(blob, ch),
          getMaintenanceState(blob),
        ]);
        const down = st.full || st.all || st.channels.includes(ch);
        return {
          title: "현재 스택",
          suffix: channelTag(ch),
          body: {
            lines: [
              formatStackForChat(stack),
              down
                ? "🚧 스택봇 점검모드 ON (채팅 !스택 은 점검 안내만 답해요)"
                : "",
            ],
          },
        };
      }
      case "excel": {
        const ch = pickChannel(args);
        if (!ch) return badChannel(args);
        const [text, st] = await Promise.all([
          excelText(ch, "list"),
          getMaintenanceState(blob),
        ]);
        return {
          title: "엑셀",
          suffix: channelTag(ch),
          body: {
            lines: [text, isExcelOff(st, ch) ? "🚧 엑셀봇 점검모드 ON" : ""],
          },
        };
      }
      case "stream":
      case "live": {
        const checkRequested = args[0] === "check" || args[0] === "확인" ||
          args[0] === "새로고침";
        if (checkRequested) {
          await processStreamReminders(blob, url, true);
        }
        const s = await streamStatus(blob);
        return {
          level: "live",
          title: checkRequested ? `${s.title} (즉시 갱신)` : s.title,
          suffix: s.suffix,
          body: { lines: s.lines },
        };
      }
      case "today":
        return await todayReply(blob, args);
      case "pending":
        return await resendPending(blob);
      case "maint":
        return await maintReply(blob, args);
      case "sever_maintance":
      case "diag":
      case "check":
        return await runFullDiagnostics(blob);
      case "security":
      case "audit": {
        const logs = await readSecurityAuditLogs(blob);
        if (!logs.length) {
          return {
            level: "resolved",
            title: "최근 보안 차단 기록이 없어요",
            body: {
              lines: [
                "모든 보안 방어선(채널 락, 도메인 락, 시크릿 가드)이 안전하게 가동 중입니다.",
              ],
              hint:
                "비인가 채널 접근, 무단 복제 실행, 비밀키 불일치 시 자동으로 실시간 기록됩니다.",
            },
          };
        }
        const recent = logs.slice(0, 6);
        return {
          level: "warning",
          title: "최근 보안 차단 기록",
          suffix: `총 ${logs.length}건 (최근 ${recent.length}건)`,
          body: {
            lines: [
              ...recent.map((r) =>
                `• **${r.kstTime}**\n  └ IP: \`${r.ip}\`\n  └ 경로: \`[${r.method}] ${
                  r.path.replace(/`/g, "'")
                }\`\n  └ 사유: ${r.reason}`
              ),
              logs.length > recent.length
                ? `…외 ${logs.length - recent.length}건 기록 보관 중`
                : "",
              "자세한 전체 내역은 관리 화면 또는 /diag 에서 확인 가능합니다.",
            ].filter(Boolean),
          },
        };
      }
      case "highlights":
      case "timeline": {
        const st = await readChatState(blob);
        const lines = formatHighlightTimeline(st.highlights ?? [], st.videoId);
        return {
          level: "log",
          title: "채팅 하이라이트 타임라인",
          suffix: st.highlights?.length
            ? `${st.highlights.length}구간`
            : undefined,
          body: {
            lines: [
              ...lines,
              "",
              "시각을 누르면 VOD 다시보기 해당 장면으로 이동합니다.",
            ],
          },
        };
      }
      case "vote": {
        const spec = parseVoteSpec(args || "");
        if (spec) {
          await blob.setJSON(VOTE_KEY, {
            active: true,
            question: spec.question,
            options: spec.options,
            voters: {},
            startedAt: new Date().toISOString(),
          });
          return {
            level: "log",
            title: "채팅 투표 시작",
            body: {
              lines: [
                `**${spec.question}**`,
                ...spec.options.map((o, i) => `${i + 1}. ${o}`),
                "",
                "시청자는 채팅에 번호(또는 보기 글자)를 치면 집계돼요. `/투표끝` 으로 마감합니다.",
                "(채팅 읽기 YT_CHAT_ENABLED 가 켜져 있어야 집계됩니다)",
              ],
            },
          };
        }
        // 인자가 없으면 현재 상태/결과
        const vote = await readVote(blob);
        if (!vote) {
          return {
            level: "log",
            title: "채팅 투표",
            body: {
              lines: [
                "진행 중인 투표가 없어요.",
                "시작: `/투표 질문 | 보기1 | 보기2` (보기 2~6개)",
              ],
            },
          };
        }
        return {
          level: "log",
          title: vote.active ? "투표 진행 중" : "지난 투표 결과",
          body: { lines: formatVoteResult(vote) },
        };
      }
      case "voteend": {
        const vote = await readVote(blob);
        if (!vote) {
          return {
            level: "log",
            title: "채팅 투표",
            body: { lines: ["진행 중인 투표가 없어요."] },
          };
        }
        vote.active = false;
        await blob.setJSON(VOTE_KEY, vote);
        return {
          level: "log",
          title: "투표 결과",
          body: { lines: formatVoteResult(vote) },
        };
      }
      case "votecancel": {
        await blob.delete(VOTE_KEY);
        return {
          level: "log",
          title: "채팅 투표",
          body: { lines: ["투표를 취소했어요."] },
        };
      }
      case "quiz": {
        const parts = args.trim().split(/\s+/).filter(Boolean);
        if (parts.length > 0) {
          const ans = parts[0];
          const q = parts.slice(1).join(" ");
          const st = await startQuiz(blob, ans, q || undefined);
          return {
            level: "action",
            title: "🎯 스피드 퀴즈 시작",
            body: {
              facts: [actorFact("telegram", who)],
              lines: [
                st.question
                  ? `질문: **${st.question}**`
                  : "질문: 방송 진행 중!",
                `정답: \`${st.displayAnswer}\``,
                "",
                "채팅창에서 가장 먼저 정답을 맞힌 시청자가 나오면 봇이 자동으로 알리고 마감합니다.",
                "수동 마감: `/quizend`",
              ],
            },
          };
        }
        const st = await readQuizState(blob);
        if (!st) {
          return {
            level: "log",
            title: "스피드 퀴즈",
            body: {
              lines: [
                "진행 중인 퀴즈가 없어요.",
                "시작: `/quiz [정답] [질문(선택)]` (예: `/quiz 우럭 방금 잡은 물고기는?`)",
              ],
            },
          };
        }
        if (st.active) {
          return {
            level: "action",
            title: "🎯 스피드 퀴즈 진행 중",
            body: {
              lines: [
                st.question
                  ? `질문: **${st.question}**`
                  : "질문: 방송 진행 중!",
                `정답: \`${st.displayAnswer}\``,
                `시작 시각: ${st.startedAt.slice(11, 19)}`,
                "",
                "마감: `/quizend`",
              ],
            },
          };
        }
        return {
          level: "resolved",
          title: "🎯 최근 퀴즈 결과",
          body: {
            lines: [
              `정답: \`${st.displayAnswer}\``,
              st.winner
                ? `우승자: **${
                  formatMention(st.winner.author)
                }** (${st.winner.elapsedSec}초 만에 정답!)`
                : "우승자 없이 마감됨",
            ],
          },
        };
      }
      case "quizend": {
        const st = await stopQuiz(blob);
        return {
          level: "log",
          title: "스피드 퀴즈 마감",
          body: {
            lines: st?.winner
              ? [
                `정답: \`${st.displayAnswer}\``,
                `우승자: **${
                  formatMention(st.winner.author)
                }** (${st.winner.elapsedSec}초 컷!)`,
              ]
              : ["퀴즈를 마감했어요."],
          },
        };
      }
      case "attendance": {
        const st = await readAttendanceState(blob);
        const top10 = Object.values(st.entries)
          .sort((a, b) => a.seq - b.seq)
          .slice(0, 10);
        return {
          level: "log",
          title: `출석체크 현황 (${st.dayKey})`,
          suffix: `${st.total}명 출석`,
          body: {
            lines: [
              `오늘 총 **${st.total}명**의 시청자가 출석했어요.`,
              ...(top10.length ? ["", "🏆 **얼리버드 출석 명예의 전당**"] : []),
              ...top10.map((e) =>
                `${e.seq}등. ${formatMention(e.author)} (${e.at.slice(11, 19)})`
              ),
              st.total > top10.length
                ? `…외 ${st.total - top10.length}명 출석 완료`
                : "",
              "",
              "시청자는 채팅에 `!출석` 을 치면 자동으로 출석 번호가 부여됩니다.",
            ].filter(Boolean),
          },
        };
      }
      case "draw": {
        const title = args.trim();
        if (title) {
          const st = await startDraw(blob, title);
          return {
            level: "action",
            title: "🎰 시청자 즉석 추첨 시작",
            body: {
              facts: [actorFact("telegram", who)],
              lines: [
                `주제: **${st.title}**`,
                "",
                "시청자는 채팅창에 `!참여 [내용]` 을 입력하면 실시간으로 응모됩니다.",
                "OBS 화면(`/overlay/draw`)에 추첨 배지가 실시간으로 표시됩니다.",
                "추첨 실행: `/drawpick` · 초기화: `/drawreset`",
              ],
            },
          };
        }
        const st = await readDrawState(blob);
        const count = Object.keys(st.entries).length;
        return {
          level: "log",
          title: st.active ? "🎰 추첨 진행 중" : "🎰 시청자 추첨 현황",
          suffix: `${count}명 응모`,
          body: {
            lines: [
              st.title ? `주제: **${st.title}**` : "주제: 시청자 즉석 추첨",
              `현재 응모자: **${count}명**`,
              st.winner
                ? `최근 당첨자: **${formatMention(st.winner.entry.author)}** (${
                  st.winner.entry.text || "내용 없음"
                })`
                : "",
              "",
              "새 추첨 시작: `/draw [주제]`",
              "당첨자 추첨: `/drawpick` (OBS 룰렛 연동)",
              "추첨 초기화: `/drawreset`",
            ].filter(Boolean),
          },
        };
      }
      case "drawlist": {
        const st = await readDrawState(blob);
        const list = Object.values(st.entries);
        return {
          level: "log",
          title: "🎰 추첨 참여자 목록",
          suffix: `${list.length}명`,
          body: {
            lines: [
              `총 **${list.length}명** 참여 중`,
              ...list.slice(0, 15).map((e, i) =>
                `${i + 1}. ${formatMention(e.author)}${
                  e.text ? ` - "${e.text}"` : ""
                }`
              ),
              list.length > 15 ? `…외 ${list.length - 15}명` : "",
            ].filter(Boolean),
          },
        };
      }
      case "drawpick": {
        const res = await pickDrawWinner(blob);
        if (!res.winner) {
          return {
            level: "warning",
            title: "추첨 실패",
            body: {
              lines: [
                "응모한 시청자가 없어요. `!참여 [내용]` 으로 먼저 응모를 받아주세요.",
              ],
            },
          };
        }
        return {
          level: "resolved",
          title: "🎉 당첨자 발표!",
          suffix: `총 ${res.total}명 중 당첨`,
          body: {
            facts: [actorFact("telegram", who)],
            lines: [
              `👑 당첨자: **${formatMention(res.winner.entry.author)}**`,
              res.winner.entry.text
                ? `💬 내용: "${res.winner.entry.text}"`
                : "",
              "",
              "OBS 방송 화면(`/overlay/draw`)에서 축하 룰렛 및 폭죽 애니메이션이 10초간 재생됩니다!",
            ].filter(Boolean),
          },
        };
      }
      case "drawreset": {
        await resetDraw(blob);
        return {
          level: "resolved",
          title: "🎰 추첨 초기화 완료",
          body: { lines: ["추첨 참여자 목록을 깨끗이 비웠어요."] },
        };
      }
      case "chatstats": {
        const stats = await readCmdStats(blob);
        return {
          level: "log",
          title: "채팅 명령 통계",
          body: { lines: formatCmdStats(stats) },
        };
      }
      case "chatters":
      case "topchatters":
      case "채팅활력왕":
      case "활력왕":
      case "수맘":
      case "수맘top10": {
        const chatAct = await readChatActivityState(blob).catch(() => ({
          authors: {},
        }));
        const validAuthors = Object.entries(chatAct.authors)
          .filter(([id, a]) => !isNightbotUser(a.author, id))
          .map(([_, a]) => a);
        const totalCount = validAuthors.reduce((sum, a) => sum + a.count, 0);
        return {
          level: "log",
          title: "🏆 오늘의 수맘 TOP 10",
          suffix: validAuthors.length
            ? `총 ${validAuthors.length}명 (${totalCount}채팅)`
            : "집계 없음",
          body: {
            lines: formatSumamTelegram(chatAct, 10),
          },
        };
      }
      case "수맘시청":
      case "시청순위":
      case "시청시간": {
        const chatAct = await readChatActivityState(blob).catch(() => ({
          authors: {},
        }));
        const top = getTopWatchers(chatAct, 10);
        const medals = ["🥇", "🥈", "🥉"];
        const lines = top.map((w, i) => {
          const medal = medals[i] ?? `${i + 1}위.`;
          const dur = formatDurationKst(w.durationMs);
          const first = formatTimeKst(w.firstAt);
          const last = formatTimeKst(w.lastAt);
          return `${medal} ${formatMention(w.author)}: **${dur} 체류** (${w.count}회, ${first}~${last})`;
        });
        return {
          level: "log",
          title: "⏱️ 오늘의 수맘 시청시간 TOP 10",
          suffix: top.length ? `상위 ${top.length}명` : "집계 없음",
          body: {
            lines: lines.length ? lines : ["집계된 시청 기록이 없습니다."],
          },
        };
      }
      case "summary":
      case "요약": {
        const text = await generateStreamSummary(blob);
        return {
          level: "log",
          title: "💡 방송 요약 브리핑",
          suffix: "",
          body: {
            lines: [text],
          },
        };
      }
      case "reports": {
        const parts = args.trim().split(/\s+/).filter(Boolean);
        const sub = (parts[0] || "").toLowerCase();
        if (
          sub === "reset" || sub === "clear" || sub === "초기화" ||
          sub === "리셋"
        ) {
          const specificTarget = parts.slice(1).join(" ").trim();
          const res = await clearReports(blob, specificTarget || undefined);
          return {
            level: "resolved",
            title: res.cleared === "target"
              ? `🗑️ 신고 기록 삭제: ${res.target}`
              : "🗑️ 신고 기록 전체 초기화",
            body: {
              facts: [actorFact("telegram", who)],
              lines: [
                res.cleared === "target"
                  ? `**${res.target}** 대상의 신고 기록이 초기화되었습니다.`
                  : "이번 방송의 모든 시청자 신고 기록이 초기화되었습니다.",
                `• 남은 신고 대상: ${res.remainingCount}건`,
              ],
              hint: "신고 접수 목록은 /reports",
            },
          };
        }
        const rs = await readReports(blob);
        return {
          level: "log",
          title: "시청자 신고 접수",
          body: { lines: formatReportList(rs) },
        };
      }
      case "reportreset":
      case "reportsreset": {
        const specificTarget = args.trim();
        const res = await clearReports(blob, specificTarget || undefined);
        return {
          level: "resolved",
          title: res.cleared === "target"
            ? `🗑️ 신고 기록 삭제: ${res.target}`
            : "🗑️ 신고 기록 전체 초기화",
          body: {
            facts: [actorFact("telegram", who)],
            lines: [
              res.cleared === "target"
                ? `**${res.target}** 대상의 신고 기록이 초기화되었습니다.`
                : "이번 방송의 모든 시청자 신고 기록이 초기화되었습니다.",
              `• 남은 신고 대상: ${res.remainingCount}건`,
            ],
            hint: "신고 접수 목록은 /reports",
          },
        };
      }
      case "briefing":
      case "morning":
        return await checkDailyMorningBriefing(blob, true);
      case "call":
      case "callon":
      case "calloff":
        return await featureToggleReply(
          blob,
          "call",
          name === "call"
            ? args
            : (name === "callon" ? "on " + args : "off " + args),
          who,
        );
      case "police":
      case "policeon":
      case "policeoff":
        return await featureToggleReply(
          blob,
          "report",
          name === "police"
            ? args
            : (name === "policeon" ? "on " + args : "off " + args),
          who,
        );
      case "black":
      case "unblack":
      case "blacklist":
        return await featureToggleReply(
          blob,
          "report",
          name === "blacklist" ? "blacklist" : `${name} ${args}`,
          who,
        );
      case "protect":
      case "unprotect":
      case "whitelist":
      case "white":
      case "unwhite":
        return await featureToggleReply(
          blob,
          "report",
          (name === "whitelist" || (name === "white" && !args.trim()))
            ? "whitelist"
            : `${name} ${args}`,
          who,
        );
      case "report": {
        const lowerArgs = args.trim().toLowerCase();
        if (
          lowerArgs.startsWith("on") || lowerArgs.startsWith("off") ||
          lowerArgs.startsWith("온") || lowerArgs.startsWith("오프") ||
          lowerArgs.startsWith("status") || lowerArgs.startsWith("상태")
        ) {
          return await featureToggleReply(blob, "report", args, who);
        }
        return await checkDailyMorningBriefing(blob, true);
      }
      case "tamper_test":
      case "test_tamper": {
        const ALERT_KEY = "code_tamper_detected";
        // 1. 긴급 변조 경보 전송 (모의 테스트)
        await reportProblem(
          blob,
          ALERT_KEY,
          "🚨 비인가 코드 변조(Tampering) 감지 [테스트]",
          {
            facts: [
              `저작권자: ${COPYRIGHT_OWNER}`,
              "변조 항목: 1건 (시뮬레이션)",
            ],
            lines: [
              "⚠️ 승인되지 않은 소스코드 변경 또는 저작권 표시 훼손이 감지되었습니다.",
              "• **core.ts (저작권 헤더 위변조 모의 테스트)**",
            ],
            hint:
              "본 알림은 Stevenkyjin 무결성 감시 엔진의 정상 동작 확인용 테스트입니다. 잠시 후 자동으로 복구 알림이 전송됩니다.",
          },
          { level: "critical" },
        );

        // 2. 4초 후 자동 복구 알림 전송 (Resolved)
        setTimeout(async () => {
          await reportResolved(blob, ALERT_KEY).catch(() => {});
        }, 4000);

        return {
          level: "log",
          title: "변조 감지 경보 테스트 발송 완료",
          body: {
            facts: [actorFact("telegram", who)],
            lines: [
              "🚨 방금 비인가 코드 변조 긴급 알림(사이렌)을 대화방으로 발송했습니다.",
              "✅ 약 4초 후 [복구 완료] 알림이 연달아 도착합니다.",
            ],
          },
        };
      }
      case "stackoff":
      case "stackon":
      case "exceloff":
      case "excelon":
      case "pause":
      case "resume":
        return await toggleReply(blob, url, name, args, who);
      case "say": {
        if (!args) {
          return {
            title: "공지 보내기",
            body: {
              lines: [
                "/say 뒤에 보낼 문구를 적어 주세요. 예) /say 오늘 방송은 10시에 시작해요",
              ],
            },
          };
        }
        const r = await sendChatAnnouncement(
          blob,
          url,
          PRIMARY_CHANNEL,
          args,
          actorFact("telegram", who),
        );
        return r.ok
          ? {
            level: "log",
            title: "채팅에 공지 보냄",
            body: { facts: [actorFact("telegram", who)], lines: [r.text] },
          }
          : {
            level: "warning",
            title: "공지를 보내지 못했어요",
            body: { quote: r.error },
          };
      }
      case "ban": {
        const target = args.trim();
        if (!target) {
          return {
            title: "차단 사용법",
            body: {
              lines: [
                "/ban 뒤에 닉네임(@핸들)을 적어 주세요. 예) /ban 홍길동 · /ban @AA",
              ],
            },
          };
        }
        try {
          // 숨김 = 밴. 메시지 삭제(숨김) 먼저, 그 다음 영구 차단. 닉네임을 못 찾으면 여기서 끝나서 밴은 안 나간다.
          const h = await hideUser(blob, url, target);
          const name = `${h.displayName || target} (${h.channelId})`;
          try {
            // 채널ID로 부르되, 나중에 /unban 이름 으로 찾을 수 있게 표시 이름도 기록에 남긴다
            await banUser(
              blob,
              url,
              h.channelId,
              "permanent",
              0,
              `by telegram ${who}`,
              h.displayName || target,
            );
            return {
              level: "log",
              title: "YouTube 차단됨",
              body: {
                facts: [actorFact("telegram", who)],
                lines: [
                  name,
                  "영구 차단" +
                  (h.deleted ? ` + 메시지 ${h.deleted}개 숨김` : ""),
                ],
              },
            };
          } catch (banErr) {
            return {
              level: "warning",
              title: "차단은 못했어요",
              body: {
                lines: [
                  name + (h.deleted ? ` · 메시지 ${h.deleted}개는 숨김됨` : ""),
                ],
                quote: banErr instanceof Error
                  ? banErr.message
                  : String(banErr),
              },
            };
          }
        } catch (err) {
          return {
            level: "warning",
            title: "차단하지 못했어요",
            body: { quote: err instanceof Error ? err.message : String(err) },
          };
        }
      }
      case "tempchat": {
        const parsed = parseTimeoutArgs(args);
        if ("error" in parsed) {
          return { title: "채금 사용법", body: { lines: [parsed.error] } };
        }
        try {
          const b = await banUser(
            blob,
            url,
            parsed.target,
            parsed.kind,
            parsed.seconds,
            `by telegram ${who}`,
          );
          return {
            level: "log",
            title: parsed.kind === "permanent"
              ? "YouTube 영구 채금됨"
              : "YouTube 채금됨",
            body: {
              facts: [actorFact("telegram", who)],
              lines: [
                `${b.displayName || parsed.target} (${b.channelId})`,
                parsed.kind === "permanent" ? "영구" : `${parsed.seconds}초`,
              ],
            },
          };
        } catch (err) {
          return {
            level: "warning",
            title: "채금하지 못했어요",
            body: { quote: err instanceof Error ? err.message : String(err) },
          };
        }
      }
      case "unban": {
        const target = args.trim();
        if (!target) return await banListReply(blob);
        try {
          const r = await unbanUser(blob, url, target);
          return {
            level: "log",
            title: r.note
              ? "YouTube 채금 해제 (이미 풀림)"
              : "YouTube 채금 해제됨",
            body: {
              facts: [actorFact("telegram", who)],
              lines: [target, r.note || ""],
            },
          };
        } catch (err) {
          return {
            level: "warning",
            title: "해제하지 못했어요",
            body: { quote: err instanceof Error ? err.message : String(err) },
          };
        }
      }
    }
    return null;
  };
}

// /unban (대상 없이) — 봇에 저장된 채금 및 영구 숨김 목록. 이름이 비어 있으면 채널ID로 해제하면 된다.
async function banListReply(blob: BlobStore): Promise<TgReply> {
  const [savedBans, permBans] = await Promise.all([
    listSavedBans(blob).then((list) => list.filter((b) => !b.expired)).catch(
      () => [],
    ),
    listPermanentBans(blob).catch(() => []),
  ]);

  const map = new Map<
    string,
    {
      displayName: string;
      channelId: string;
      kind: string;
      seconds: number;
      at: number;
      reason?: string;
    }
  >();
  for (const p of permBans) {
    map.set(p.channelId, {
      displayName: p.displayName,
      channelId: p.channelId,
      kind: "permanent",
      seconds: 0,
      at: p.timestamp,
      reason: p.reason,
    });
  }
  for (const b of savedBans) {
    map.set(b.channelId, b);
  }

  const allBans = Array.from(map.values()).sort((a, b) => b.at - a.at);
  const usage = "해제: /unban 이름 · /unban UC... (이름이 없으면 채널ID로)";
  if (!allBans.length) {
    return {
      title: "저장된 채금 기록이 없어요",
      body: {
        lines: [usage],
        hint:
          "봇 밖에서 걸었거나 스튜디오에서 직접 설정한 채금은 YouTube 스튜디오 → 설정 → 커뮤니티 → 숨겨진 사용자에서 해제해 주세요.",
      },
    };
  }
  const shown = allBans.slice(0, BAN_LIST_MAX);
  return {
    title: "저장된 채금 및 영구 숨김 목록",
    suffix: `${allBans.length}건 (영구 ${permBans.length}건)`,
    body: {
      lines: [
        ...shown.map((b) => {
          const kindStr = b.kind === "permanent"
            ? "영구 숨김"
            : `${Math.round(b.seconds / 60)}분`;
          const reasonStr = b.reason ? ` · ${b.reason}` : "";
          return `• ${
            b.displayName || "(이름 없음)"
          } (${b.channelId}) · ${kindStr} · ${kstLabel(b.at)}${reasonStr}`;
        }),
        allBans.length > shown.length
          ? `…외 ${allBans.length - shown.length}건`
          : "",
        usage,
      ],
    },
  };
}

// /today [채널] — 후원 · 적립 · 지금 스택 · 엑셀 오늘 · 방송 · 점검
async function todayReply(blob: BlobStore, args: string): Promise<TgReply> {
  const ch = pickChannel(args);
  if (!ch) return badChannel(args);
  const [t, stack, excel, stream, st] = await Promise.all([
    readDonationToday(blob, ch),
    readStack(blob, ch),
    excelText(ch, "today").catch((err) =>
      `엑셀을 읽지 못했어요: ${
        err instanceof Error ? err.message : String(err)
      }`
    ),
    streamStatus(blob),
    getMaintenanceState(blob),
  ]);
  const items = Object.entries(t.items).filter(([, n]) => n);
  const down = [
    st.full ? "모든 기능 점검" : st.all ? "모든 채널 점검" : "",
    !st.full && !st.all && st.channels.includes(ch) ? "스택봇 점검" : "",
    !st.full && st.excel.includes(ch) ? "엑셀봇 점검" : "",
  ].filter(Boolean);
  return {
    title: "오늘 요약",
    suffix: [dayLabel(t.day) + " 06시부터", channelTag(ch)].filter(Boolean)
      .join(" · "),
    body: {
      lines: [
        `💸 후원 ${t.count}건 · ${won(t.won)}` +
        (t.count
          ? ` (바로 적립 ${t.matched} · 선택 대기 ${t.pending} · 단가 아님 ${t.ignored})`
          : ""),
        items.length
          ? `➕ 적립: ${
            items.map(([item, n]) => `${label(item)} +${roundAmount(n)}`).join(
              " · ",
            )
          }`
          : "➕ 후원으로 적립한 것 없음",
        `📦 ${formatStackForChat(stack).replace(/^📢\s*/, "")}`,
        `📊 엑셀 ${excel.replace(/^📅\s*/, "")}`,
        `🎥 ${stream.title}${stream.suffix ? ` · ${stream.suffix}` : ""}${
          !stream.live && stream.lines[0] ? ` · ${stream.lines[0]}` : ""
        }`,
        down.length ? `🚧 ${down.join(" · ")} ON` : "",
      ],
    },
  };
}

// /pending — 처리 기다리는 후원을 버튼과 함께 다시 보낸다. (버튼은 처음 알림과 같이 쓴다: 하나를 누르면 모두 정리)
async function resendPending(blob: BlobStore): Promise<TgReply> {
  const channels = new Set<string>();
  for (const { key } of await listBlobKeys(blob, "donation_choice_")) {
    channels.add(key.slice("donation_choice_".length));
  }
  for (const { key } of await listBlobKeys(blob, "donation_pending_")) {
    const m = key.match(PENDING_KEY_RE);
    if (m) channels.add(m[1]);
  }
  let sent = 0, choices = 0, held = 0;
  for (const channel of channels) {
    for (const p of await listPendingDonations(blob, channel)) {
      choices++;
      if (sent >= PENDING_RESEND_MAX) continue;
      await notifyTelegram(
        blob,
        `선택 대기 · ${won(p.amount)}`,
        {
          facts: [p.donor ? `${p.donor}님` : "", channelTag(channel)],
          lines: [
            p.options.map((o) => `${o.label} ${o.count}`).join("  또는  "),
          ],
          hint: p.active
            ? "후원자가 채팅으로 고를 수 있는 10분 안이에요. 여기서 골라도 돼요."
            : "아래에서 골라 주세요.",
        },
        choiceKeyboard(channel, p.id, p.options),
        { silent: true },
      );
      sent++;
    }
    for (const h of await listHeldDonations(blob, channel)) {
      held++;
      if (sent >= PENDING_RESEND_MAX) continue;
      await notifyTelegram(
        blob,
        `${h.stuck ? "처리가 멈춘 후원" : "후원 적립 실패"} · ${won(h.amount)}`,
        {
          facts: [h.donor ? `${h.donor}님` : "", channelTag(channel)],
          lines: [
            h.changesText ? `반영됨: ${h.changesText}` : "반영된 것 없음",
          ],
          quote: h.stuck ? "" : h.error,
          hint: h.credit
            ? "[적립]은 남은 몫만 더해요."
            : "기록 탭에서 확인해 빠진 만큼 더한 뒤 확인 완료를 눌러 주세요.",
        },
        heldKeyboard(channel, h.id, !!h.credit),
        { level: "warning", silent: true },
      );
      sent++;
    }
  }
  if (!choices && !held) {
    return { level: "resolved", title: "처리할 후원이 없어요" };
  }
  const more = choices + held - sent;
  return {
    title: "처리 기다리는 후원",
    suffix: `선택 대기 ${choices}건 · 멈춘/실패 ${held}건`,
    body: {
      lines: [
        `위에 ${sent}건을 버튼과 함께 다시 보냈어요.`,
        more > 0
          ? `나머지 ${more}건은 관리 화면 스택 탭 "선택 대기 후원"에서 처리해 주세요.`
          : "",
      ],
    },
  };
}

// /maint [채널] — 점검 상태와 바꾸는 명령
async function maintReply(blob: BlobStore, args: string): Promise<TgReply> {
  const ch = pickChannel(args);
  if (!ch) return badChannel(args);
  const st = await getMaintenanceState(blob);
  const onOff = (on: boolean) => (on ? "ON" : "OFF");
  const stackOn = st.channels.includes(ch);
  const excelOn = st.excel.includes(ch);
  const others = (list: string[]) => list.filter((c) => c !== ch);
  return {
    title: "점검 상태",
    suffix: channelTag(ch),
    body: {
      lines: [
        `모든 기능 점검: ${onOff(st.full)} → ${
          st.full ? "끄기 /resume" : "켜기 /pause"
        }`,
        `모든 채널 점검: ${onOff(st.all)}${
          st.all ? " (관리 화면에서 끌 수 있어요)" : ""
        }`,
        `스택봇 점검모드: ${onOff(stackOn)} → ${
          stackOn ? "끄기 /stackon" : "켜기 /stackoff"
        }`,
        `엑셀봇 점검모드: ${onOff(excelOn)} → ${
          excelOn ? "끄기 /excelon" : "켜기 /exceloff"
        }`,
        others(st.channels).length
          ? `스택봇 점검 중인 다른 채널: ${others(st.channels).join(", ")}`
          : "",
        others(st.excel).length
          ? `엑셀봇 점검 중인 다른 채널: ${others(st.excel).join(", ")}`
          : "",
        "후원 적립은 점검 중에도 계속돼요.",
      ],
    },
  };
}

// /stackoff · /stackon · /exceloff · /excelon [채널] · /pause · /resume
async function toggleReply(
  blob: BlobStore,
  url: URL,
  name: string,
  args: string,
  who: string,
): Promise<TgReply> {
  const scope: MaintenanceScope = name.startsWith("stack")
    ? "channel"
    : name.startsWith("excel")
    ? "excel"
    : "full";
  const on = name.endsWith("off") || name === "pause"; // 점검모드 ON = 봇 멈춤
  const ch = scope === "full" ? null : pickChannel(args);
  if (scope !== "full" && !ch) return badChannel(args);
  const st = await getMaintenanceState(blob);
  const title = scope === "full"
    ? `${SCOPE_NAMES.full} ${on ? "ON" : "OFF"}`
    : `${SCOPE_NAMES[scope]} 점검모드 ${on ? "ON" : "OFF"}`;

  // 위에서 막고 있으면 채널 스위치를 꺼도 봇이 움직이지 않는다.
  if (!on && scope !== "full" && (st.full || (scope === "channel" && st.all))) {
    return {
      level: "warning",
      title: `${st.full ? "모든 기능" : "모든 채널"} 점검이 ON이에요`,
      body: {
        lines: [
          st.full
            ? "먼저 /resume 로 모든 기능 점검을 꺼 주세요."
            : "모든 채널 점검은 관리 화면에서 꺼 주세요.",
        ],
      },
    };
  }
  const now = scope === "full"
    ? st.full
    : (scope === "excel" ? st.excel : st.channels).includes(ch!);
  if (now === on) {
    return { title: `이미 ${title}`, suffix: ch ? channelTag(ch) : "" };
  }
  const r = await changeMaintenance(
    blob,
    url,
    scope,
    on,
    ch,
    actorFact("telegram", who),
    8000,
    false,
  );
  const desc = scope === "full"
    ? (on
      ? "스택·엑셀 명령과 타이머, 후원 채팅 답장, 예약 공지, 리방 안내를 멈췄어요. 후원 적립은 계속돼요."
      : "모든 기능이 다시 움직여요. (따로 끈 채널·봇은 그대로예요)")
    : scope === "excel"
    ? (on
      ? "!엑셀 은 점검 안내만 답하고, 엑셀 타이머는 꺼져요."
      : "!엑셀 이 다시 답해요.")
    : (on
      ? "!스택 은 점검 안내만 답하고, 후원 채팅 답장과 스택 타이머가 멈춰요."
      : "!스택 과 후원 채팅 답장이 다시 나가요.");
  return {
    level: "log",
    title,
    body: {
      facts: [actorFact("telegram", who), ch ? `채널 ${ch}` : "전체 채널"],
      lines: [desc, timersLine(r.timers, r.timerError)],
    },
  };
}

async function featureToggleReply(
  blob: BlobStore,
  feature: "call" | "report",
  args: string,
  who: string,
): Promise<TgReply> {
  const parts = args.trim().split(/\s+/).filter(Boolean);
  const first = (parts[0] || "").toLowerCase();
  const isCall = feature === "call";
  const featureLabel = isCall ? "!호출" : "!신고";

  // !신고 전용: 악성 신고자 블랙리스트 및 목록 관리
  if (!isCall) {
    if (first === "black" || first === "block" || first === "차단") {
      const targetUser = parts.slice(1).join(" ").trim();
      const ch = PRIMARY_CHANNEL;
      if (!targetUser) {
        return {
          title: "신고 블랙리스트 사용법",
          body: {
            facts: [actorFact("telegram", who)],
            lines: [
              "블랙리스트에 등록할 신고자의 닉네임을 입력해주세요.",
              "• 사용법: `/police black [닉네임]` (또는 `/black [닉네임]`)",
              "예시: `/police black 수베so`",
            ],
            hint: "해제는 /police unblack [닉네임] 또는 /unblack [닉네임]",
          },
        };
      }
      const { list } = await blockReporter(blob, ch, targetUser);
      return {
        level: "warning",
        title: "🚫 신고 블랙리스트 등록 완료",
        suffix: channelTag(ch),
        body: {
          facts: [actorFact("telegram", who)],
          lines: [
            `• 대상 유저: **${targetUser}**`,
            `해당 사용자의 !신고 명령어는 더 이상 접수되지 않으며 알림도 발송되지 않습니다.`,
            `• 현재 블랙리스트 총원: ${list.length}명`,
          ],
          hint: `해제하려면 /police unblack ${targetUser}`,
        },
      };
    }

    if (first === "unblack" || first === "unblock" || first === "해제") {
      const targetUser = parts.slice(1).join(" ").trim();
      const ch = PRIMARY_CHANNEL;
      if (!targetUser) {
        return {
          title: "신고 블랙리스트 해제 사용법",
          body: {
            facts: [actorFact("telegram", who)],
            lines: [
              "블랙리스트에서 해제할 신고자의 닉네임을 입력해주세요.",
              "• 사용법: `/police unblack [닉네임]` (또는 `/unblack [닉네임]`)",
            ],
            hint: "목록은 /police blacklist 또는 /blacklist",
          },
        };
      }
      const { removed, list } = await unblockReporter(blob, ch, targetUser);
      return {
        level: "resolved",
        title: removed
          ? "✅ 신고 블랙리스트 해제 완료"
          : "ℹ️ 블랙리스트에 없는 사용자",
        suffix: channelTag(ch),
        body: {
          facts: [actorFact("telegram", who)],
          lines: [
            `• 대상 유저: **${targetUser}**`,
            removed
              ? `해당 사용자의 !신고 기능 제한이 해제되었습니다.`
              : `해당 사용자는 블랙리스트에 등록되어 있지 않습니다.`,
            `• 현재 블랙리스트 총원: ${list.length}명`,
          ],
          hint: "목록을 보려면 /police blacklist",
        },
      };
    }

    if (
      first === "blacklist" || first === "blocklist" || first === "차단목록" ||
      first === "list" || first === "목록"
    ) {
      const ch = PRIMARY_CHANNEL;
      const list = await getBlockedReporters(blob, ch);
      return {
        title: "🚫 신고 블랙리스트 목록",
        suffix: channelTag(ch),
        body: {
          facts: [actorFact("telegram", who), `총 ${list.length}명`],
          lines: list.length > 0
            ? list.map((u, i) => `${i + 1}. **${u}**`)
            : ["현재 등록된 블랙리스트가 없습니다."],
          hint: "추가: /police black [닉네임] | 해제: /police unblack [닉네임]",
        },
      };
    }

    if (first === "protect" || first === "white" || first === "보호") {
      const targetUser = parts.slice(1).join(" ").trim();
      const ch = PRIMARY_CHANNEL;
      if (!targetUser) {
        return {
          title: "피신고자 보호 대상 사용법",
          body: {
            facts: [actorFact("telegram", who)],
            lines: [
              "보호 대상(신고 불가)으로 등록할 닉네임을 입력해주세요.",
              "• 사용법: `/protect [닉네임]` (또는 `/police protect [닉네임]`)",
              "예시: `/protect 홍길동`",
            ],
            hint: "해제는 /unprotect [닉네임] 또는 /police unprotect [닉네임]",
          },
        };
      }
      const { list } = await protectTarget(blob, ch, targetUser);
      return {
        level: "resolved",
        title: "🛡️ 피신고자 보호 대상(화이트리스트) 등록 완료",
        suffix: channelTag(ch),
        body: {
          facts: [actorFact("telegram", who)],
          lines: [
            `• 대상 유저: **${targetUser}**`,
            `시청자가 해당 사용자를 !신고해도 접수되지 않으며 알림도 발송되지 않습니다.`,
            `• 현재 보호 대상 총원: ${list.length}명`,
          ],
          hint: `해제하려면 /unprotect ${targetUser}`,
        },
      };
    }

    if (first === "unprotect" || first === "unwhite" || first === "보호해제") {
      const targetUser = parts.slice(1).join(" ").trim();
      const ch = PRIMARY_CHANNEL;
      if (!targetUser) {
        return {
          title: "피신고자 보호 해제 사용법",
          body: {
            facts: [actorFact("telegram", who)],
            lines: [
              "보호 대상에서 해제할 닉네임을 입력해주세요.",
              "• 사용법: `/unprotect [닉네임]` (또는 `/police unprotect [닉네임]`)",
            ],
            hint: "목록은 /whitelist 또는 /police whitelist",
          },
        };
      }
      const { removed, list } = await unprotectTarget(blob, ch, targetUser);
      return {
        level: "resolved",
        title: removed
          ? "✅ 피신고자 보호 대상 해제 완료"
          : "ℹ️ 보호 목록에 없는 사용자",
        suffix: channelTag(ch),
        body: {
          facts: [actorFact("telegram", who)],
          lines: [
            `• 대상 유저: **${targetUser}**`,
            removed
              ? `해당 사용자의 보호 설정이 해제되어 일반 신고 접수가 가능해집니다.`
              : `해당 사용자는 보호 대상에 등록되어 있지 않습니다.`,
            `• 현재 보호 대상 총원: ${list.length}명`,
          ],
          hint: "목록을 보려면 /whitelist",
        },
      };
    }

    if (
      first === "whitelist" ||
      first === "protects" ||
      first === "화이트리스트" ||
      first === "보호목록"
    ) {
      const ch = PRIMARY_CHANNEL;
      const list = await getProtectedTargets(blob, ch);
      return {
        title: "🛡️ 피신고자 보호 대상(화이트리스트) 목록",
        suffix: channelTag(ch),
        body: {
          facts: [actorFact("telegram", who), `총 ${list.length}명`],
          lines: list.length > 0
            ? list.map((u, i) => `${i + 1}. **${u}**`)
            : ["현재 등록된 보호 대상이 없습니다."],
          hint: "추가: /protect [닉네임] | 해제: /unprotect [닉네임]",
        },
      };
    }

    if (
      first === "reset" || first === "clear" || first === "초기화" ||
      first === "리셋"
    ) {
      const specificTarget = parts.slice(1).join(" ").trim();
      const ch = PRIMARY_CHANNEL;
      const res = await clearReports(blob, specificTarget || undefined);
      return {
        level: "resolved",
        title: res.cleared === "target"
          ? `🗑️ 신고 기록 삭제: ${res.target}`
          : "🗑️ 신고 기록 전체 초기화",
        suffix: channelTag(ch),
        body: {
          facts: [actorFact("telegram", who)],
          lines: [
            res.cleared === "target"
              ? `**${res.target}** 대상의 신고 기록이 초기화되었습니다.`
              : "이번 방송의 모든 시청자 신고 기록이 초기화되었습니다.",
            `• 남은 신고 대상: ${res.remainingCount}건`,
          ],
          hint: "신고 접수 목록은 /reports",
        },
      };
    }
  }

  let action: "on" | "off" | "status" = "status";
  let chArg = "";

  if (first === "on" || first === "온" || first === "켜기" || first === "1") {
    action = "on";
    chArg = parts.slice(1).join(" ");
  } else if (
    first === "off" || first === "오프" || first === "끄기" || first === "0"
  ) {
    action = "off";
    chArg = parts.slice(1).join(" ");
  } else {
    // 인자가 없거나 채널명만 있는 경우 -> 상태 조회
    chArg = parts.join(" ");
  }

  const ch = pickChannel(chArg) || PRIMARY_CHANNEL;

  if (action === "status") {
    const enabled = isCall
      ? await isCallEnabled(blob, ch)
      : await isReportEnabled(blob, ch);
    const blockedList = !isCall ? await getBlockedReporters(blob, ch) : [];
    const blockedSummary = blockedList.length > 0
      ? `• 🚫 블랙리스트 (${blockedList.length}명): ${
        blockedList.slice(0, 5).join(", ")
      }${blockedList.length > 5 ? ` 외 ${blockedList.length - 5}명` : ""}`
      : (isCall ? null : "• 🚫 블랙리스트: 없음");

    return {
      title: `${featureLabel} 기능 상태`,
      suffix: channelTag(ch),
      body: {
        facts: [actorFact("telegram", who)],
        lines: [
          `• 상태: ${enabled ? "🟢 켜짐 (ON)" : "🔴 꺼짐 (OFF)"}`,
          enabled
            ? `방송 채팅창에서 ${featureLabel} 명령어가 정상 동작 중입니다.`
            : `방송 채팅창에서 ${featureLabel} 명령어가 비활성화(OFF)되어 있습니다.`,
          ...(blockedSummary ? [blockedSummary] : []),
        ],
        hint: isCall
          ? `상태를 변경하려면 /call on 또는 /call off`
          : `상태 변경: /police on|off, 신고 차단: /black [닉네임], 대상 보호: /protect [닉네임], 기록 초기화: /police reset`,
      },
    };
  }

  const turnOn = action === "on";
  if (isCall) {
    await setCallEnabled(blob, ch, turnOn);
  } else {
    await setReportEnabled(blob, ch, turnOn);
  }

  return {
    level: turnOn ? "resolved" : "warning",
    title: `${featureLabel} 기능 ${turnOn ? "켜짐 (ON)" : "꺼짐 (OFF)"}`,
    suffix: channelTag(ch),
    body: {
      facts: [actorFact("telegram", who)],
      lines: [
        turnOn
          ? `✅ 방송 채팅창의 ${featureLabel} 명령어가 활성화되었습니다.`
          : `⛔ 방송 채팅창의 ${featureLabel} 명령어가 비활성화되었습니다. (시청자 입력 시 안내 메시지 출력)`,
      ],
      hint: `다시 변경하려면 /${isCall ? "call" : "police"} ${
        turnOn ? "off" : "on"
      }`,
    },
  };
}
