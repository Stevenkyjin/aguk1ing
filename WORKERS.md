# 외부 Workers (Cloudflare)

Vercel 백엔드(`https://agu.thenoir.dev`)와 함께 도는 Cloudflare Workers. 장애 대응·인수인계용으로 동작 계약만 정리한다.
이 문서가 다루는 워커는 다음 3개다. 실제 가동 여부는 각 워커의 배포와 실행 기록에서 확인한다.

1. **aguking-announce-cron** — 1분 크론 (핵심)
2. **toonation-listener** — 후원 중계 (핵심)
3. **aguking-health-monitor** — 외부 교차 감시 (안전망)

- `aguking-announce-cron` 코드는 GitHub 저장소 **`Stevenkyjin/aguk1ing_cloudflare`** 에 연결돼 있다.
  (독립 레포지토리 `aguking-announce-cron/` 에서 관리 및 배포)
- 정리된 워커: **`aguking-notice`**(구 올인원, announce-cron 과 중복)와 **`aguking-youtube-check`**(시간 기준 운영으로 전환 후 폐기)는
  삭제되어 더 이상 없다. (대시보드에서 사라짐 확인 — 2026-10)

## 1. aguking-announce-cron (1분 크론, 핵심)

- 주소: https://aguking-announce-cron.qscesz0102.workers.dev/
- 역할: 1분마다 `POST https://agu.thenoir.dev/admin/announcement-run-due`
  (헤더 `x-announcement-key: <ANNOUNCEMENT_CRON_SECRET>`)
- 받는 쪽이 한 번에 처리한다: 예약 공지 발송 + 방송 시간 알림(리방)·방송 시작/종료·결산 + 엑셀 자동 타이머 + 상태 점검
  (`main.ts` → `handleAnnouncementRunDue`, `announce.ts`, `syncExcelTimer`, `checkHealth`)
- 라이브 채팅 수집(`YT_CHAT_ENABLED=1`)을 켜면 같은 run-due 안에서 라이브 채팅도 처리한다 — 채팅 폴링(하이라이트 액기스 선별 및 화력 점수 기반 보존, 투표, 명령통계, 시청자 신고 무응답/중복 방지, 스피드 퀴즈 감지, 출석/추첨 수집, 단시간 동일/유사 문장 도배 자동 3단계 채금),
  `YT_MOD_ENABLED` 위반 신고, `YT_AUTO_TIMEOUT` 자동 채금, `YT_VOD_COMMENT` 방송 종료 후 VOD 하이라이트 댓글(수맘 제외).
  모두 실패해도 run-due 본 작업(공지·타이머)은 계속된다. 유튜브 호출은 모더레이터 OAuth 토큰을 쓴다. (`ytchat.ts` · `youtube_mod.ts`)
- `GET /`은 상태 문구를 반환한다. `?key=`가 붙은 GET 요청도 상태 조회다.
- 수동으로 공지를 실행하려면 `POST /`에 `x-announcement-key` 헤더가 필요하다. 키가 일치하지 않으면 403, GET·POST 외의 메서드는 405다. [공지 Worker 소스](https://github.com/Stevenkyjin/aguk1ing_cloudflare/blob/main/aguking-announce-cron/src/index.js)
- 멈추면: 예약 공지·엑셀 자동 타이머가 안 돌고, 상태 점검이 "Cloudflare 크론이 멈췄어요"로 알린다.
  (5분 이상 수신 없으면 문제. `ops.ts` runDue)
- 키 불일치 시: Vercel 서버가 403을 돌려준다. 양쪽 `ANNOUNCEMENT_CRON_SECRET`이 같은지 확인할 것.

## 2. toonation-listener (후원 중계, 핵심)

- 주소: https://toonation-listener.qscesz0102.workers.dev/
- 역할: 투네이션 후원 웹훅 → Vercel `POST https://agu.thenoir.dev/api/donation` 으로 중계.
  Vercel 서버가 잠시 점검 중이거나 실패해도 후원 내역이 사라지지 않도록 큐·재전송을 맡는다.
- 후원을 받으려면 Cloudflare Worker의 `ALERTBOX_URL` Secret에 해당 방송 계정의 투네이션 알림창 주소가 등록되어 있어야 합니다. 수신 연결 상태는 `/health`의 `connected`에서 확인합니다.
- Worker는 전용 Secret `DONATION_API_SECRET`을 `x-donation-key` 헤더로 보냅니다. Vercel의 같은 이름 변수와 값이 일치해야 합니다. 수동 관리용 `CONTROL_SECRET`은 별도로 운영자가 지정합니다.
- `POST /api/donation/receipts`는 한 번에 원래 ID 50개까지 조회합니다. 반환 순서는 요청과 같으며, 원래 웹소켓 메시지의 SHA-256 앞 32자가 ID입니다. 기존 후원 ID 목록이나 완료 표식이 있으면 처리 완료, 처리 중 표식이 있으면 보류입니다. 장부 조회에 실패하면 적립 요청을 멈추고 큐를 보존합니다.
- 자동 재전송은 장부에서 미처리로 확인된 7일 이내 대기 건과 과거 401·403 거절 건을 대상으로 합니다. 최초 시각과 본문, 원래 ID를 사용합니다. 이미 처리된 건은 큐에서 정리하고, 오래됐거나 상태가 불확실한 건은 검토 목록에 남깁니다. 정책 적용 전 중계기에서 이미 삭제한 기록은 보관 중인 목록으로 확인할 수 없습니다.
- 정상 실행 중인 Durable Object의 기본 알람은 30초입니다. 수동 정지 상태에서는 자동 재전송을 중단합니다. 후원 API가 401·403을 반환하거나 키가 없으면 대기를 보존합니다. `GET /health`에서 `pending`, `dead`, `oldestPendingAt`, `deliveryAuthBlocked`, `reconciliation` 집계를 확인합니다. 상태 조회는 적립을 실행하지 않습니다.
- 텔레그램 상태 점검은 인증 중단, 대기 3건 이상 또는 한 건이라도 2분 이상 대기하면 경보를 등록합니다. 인증이 회복되고 대기가 0건이면 복구를 알립니다. 검토할 건은 관리자 대시보드에서 원래 장부와 대조합니다.

## 3. aguking-health-monitor (1분 크론, 외부 교차 감시 — 안전망)

- 주소: https://aguking-health-monitor.qscesz0102.workers.dev/
- 역할: Vercel 밖에서 1분마다 세 곳을 핑해 장애를 외부에서 감지한다. (Vercel 자체가 죽어도 알림이 온다)
  1. 메인 앱 `GET /health` (`HEALTH_CHECK_URL`, 기본 https://agu.thenoir.dev/health) — JSON 응답
  2. 투네이션 중계기 `GET /health` (`TOONATION_HEALTH_URL`) — `connected === true` 인지 검증 (웹소켓 끊김 감지)
  3. announce-cron `GET /` (`CRON_HEALTH_URL`)
- 판정: 각 대상 5초 타임아웃. **3회 연속 실패** 시 텔레그램 🔴 경보(대상별 30분 쿨다운),
  실패 상태에서 복구되면 🟢 정상화 알림. (`MAX_CONSECUTIVE_FAILS=3`, `ALERT_COOLDOWN_MS=30분`)
- `GET /` → 세 서비스 점검 결과 JSON (모두 정상 200, 하나라도 실패 503). 수동 점검용.
- 환경 변수: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (없으면 경보만 안 가고 점검은 돈다).
  선택: `HEALTH_CHECK_URL`·`TOONATION_HEALTH_URL`·`CRON_HEALTH_URL` 로 대상 주소 덮어쓰기,
  서비스 바인딩 `TOONATION_LISTENER`·`ANNOUNCE_CRON` (있으면 바인딩으로, 없으면 공개 fetch 로 호출).
- Vercel 안의 `ops.ts checkHealth` 와 역할이 다르다: 이쪽은 **Vercel 밖에서** 보는 교차 감시라
  Vercel 전체가 멈춰도 알림이 온다. (ops.ts 는 Vercel 안에서 도는 자가 점검)
- 멈춰도 봇 기능 자체에는 영향 없다. 외부 감시만 쉰다.
