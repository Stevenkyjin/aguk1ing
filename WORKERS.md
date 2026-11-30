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
- 받는 쪽 계약 (`donation.ts` `handleDonationApi`):
  - `POST /api/donation`, JSON `{ channel, amount, uid 또는 id, name, message }`
  - 인증: 헤더 `x-donation-key` 또는 `x-stack-key` (또는 `?key=`). `DONATION_API_SECRET` 만 (1.3.0 부터 `STACK_API_SECRET` 대체 없음)
  - 1.3.0: 서버에 `DONATION_API_SECRET` 이 없으면 **503** 을 돌려준다. 403 이면 중계기가 dead 목록으로 보내지만,
    503 이면 30초마다 다시 보내므로 키를 넣는 동안의 후원이 사라지지 않는다. 스택 잠금이 겹쳐 적립하지 못했을 때도 503.
  - `amount`는 정수(원), `uid`/`id`는 후원 고유 ID (중복 적립 방지의 기준)
- 실배포 번들에서 확인한 실제 전송 (2026-09-29, `toonation-listener-PROD-BACKUP-2026-09-29.bundle.js`):
  - 본문 `{ channel: env.CHANNEL, amount, id, name, message }`. 고유 ID를 **`uid`가 아니라 `id`**로 보낸다.
    값은 투네이션 원본 WebSocket 메시지 전체의 SHA-256 앞 32자.
  - 헤더 `x-stack-key: env.STACK_API_SECRET`, 주소 `env.STACK_API_URL` (`https://agu.thenoir.dev/api/donation`), 타임아웃 10초.
    4xx(408·429 제외)는 재시도하지 않고 dead 목록으로, 그 밖의 실패는 30초마다 재시도.
  - 응답이 10초를 넘기면(채팅 응답이 Nightbot 전송 제한에 걸려 5초 기다리는 경우 등) 재전송한다.
    같은 `id`면 서버가 중복으로 거른다.
- 대시보드 (`GET /`, 확인됨): 관리 키(브라우저에만 저장) · 연결 유지 ·
  전송 대기 · 마지막 전송 · 최근 후원 20건 · 전송되지 않은 후원 목록
- 멈추면: 후원이 스택에 적립되지 않는다. Vercel 상태 점검은 "마지막 후원 수신"으로
  보여주지만(`ops.ts` recordDonation), 중계기 자체의 상태는 이 대시보드에서만 보인다.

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
