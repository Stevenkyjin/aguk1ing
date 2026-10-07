# 외부 Workers (Cloudflare, 레포 밖에 있음)

Val Town 코드와 함께 도는 Cloudflare Workers 3개. 코드는 Cloudflare 대시보드에만 있고
레포에는 없다. 장애 대응·인수인계용으로 동작 계약만 정리한다.
(예제 코드: `cf-worker.example.js` — announce-cron 기준)

## 1. aguking-announce-cron (1분 크론, 핵심)

- 주소: https://aguking-announce-cron.qscesz0102.workers.dev/
- 역할: 1분마다 `POST https://aguking-stack.val.run/admin/announcement-run-due`
  (헤더 `x-announcement-key: <ANNOUNCEMENT_CRON_SECRET>`)
- 받는 쪽이 한 번에 처리한다: 예약 공지 발송 + 엑셀 자동 타이머 + 상태 점검
  (`main.ts` → `handleAnnouncementRunDue`, `syncExcelTimer`, `checkHealth`)
- 확인된 동작 (외부에서 호출해 검증):
  - `GET /` → 상태 문구 ("예약 공지 발송기가 동작 중입니다…")
  - `GET /?key=<키>` → 키가 맞으면 run-due 1회 실행, 틀리면 403 (지금 배포된 코드)
  - 1.3.0 예제(`cf-worker.example.js`)로 바꾸면: 직접 실행은 `POST /` + 헤더 `x-announcement-key` 로만,
    `GET /?key=` 는 실행하지 않는다. (주소에 실린 키가 기록·로그에 남고, 링크만 눌러도 실행되던 문제) 키 비교는 같은 시간 비교.
- 멈추면: 예약 공지·엑셀 자동 타이머가 안 돌고, 상태 점검이 "Cloudflare 크론이 멈췄어요"로 알린다.
  (5분 이상 수신 없으면 문제. `ops.ts` runDue)
- 키 불일치 시: Val Town이 403을 돌려준다. 양쪽 `ANNOUNCEMENT_CRON_SECRET`이 같은지 확인할 것.

## 2. toonation-listener (후원 중계, 핵심)

- 주소: https://toonation-listener.qscesz0102.workers.dev/
- 역할: 투네이션 후원 웹훅 → Val Town `POST /api/donation` 으로 중계.
  Val Town이 꺼져 있거나 실패해도 후원 내역이 사라지지 않도록 큐·재전송을 맡는다.
- 받는 쪽 계약 (`donation.ts` `handleDonationApi`):
  - `POST /api/donation`, JSON `{ channel, amount, uid 또는 id, name, message }`
  - 인증: 헤더 `x-donation-key` 또는 `x-stack-key` (또는 `?key=`). `DONATION_API_SECRET` 만 (1.3.0 부터 `STACK_API_SECRET` 대체 없음)
  - 1.3.0: Val Town 에 `DONATION_API_SECRET` 이 없으면 **503** 을 돌려준다. 403 이면 중계기가 dead 목록으로 보내지만,
    503 이면 30초마다 다시 보내므로 키를 넣는 동안의 후원이 사라지지 않는다. 스택 잠금이 겹쳐 적립하지 못했을 때도 503.
  - `amount`는 정수(원), `uid`/`id`는 후원 고유 ID (중복 적립 방지의 기준)
- 실배포 번들에서 확인한 실제 전송 (2026-09-29, `toonation-listener-PROD-BACKUP-2026-09-29.bundle.js`):
  - 본문 `{ channel: env.CHANNEL, amount, id, name, message }`. 고유 ID를 **`uid`가 아니라 `id`**로 보낸다.
    값은 투네이션 원본 WebSocket 메시지 전체의 SHA-256 앞 32자.
    → 예전 Val Town은 `uid`만 읽어서 UID 중복 방지가 꺼져 있었다. 0.2.5부터 `id`도 받는다.
  - 헤더 `x-stack-key: env.STACK_API_SECRET`, 주소 `env.STACK_API_URL`, 타임아웃 10초.
    4xx(408·429 제외)는 재시도하지 않고 dead 목록으로, 그 밖의 실패는 30초마다 재시도.
  - 응답이 10초를 넘기면(채팅 응답이 Nightbot 전송 제한에 걸려 5초 기다리는 경우 등) 재전송한다.
    같은 `id`면 Val Town이 중복으로 거른다.
- 대시보드 (`GET /`, 확인됨): 관리 키(브라우저에만 저장) · 연결 유지 ·
  전송 대기 · 마지막 전송 · 최근 후원 20건 · 전송되지 않은 후원 목록
- 멈추면: 후원이 스택에 적립되지 않는다. Val Town 상태 점검은 "마지막 후원 수신"으로
  보여주지만(`ops.ts` recordDonation), 중계기 자체의 상태는 이 대시보드에서만 보인다.
- 미확인: 투네이션 원본 payload의 필드 의미 전체 (번들은 `content.name ?? content.account`,
  `content.amount`, `content.message`를 읽는다).
- 레포의 `toonation-listener/src/index.js` 스텁은 지웠다. Builds가 돌아도 진입 파일이 없어
  배포가 실패하므로 실배포가 스텁으로 덮이지 않는다. (배포는 번들로 수동만)

## 3. aguking-notice (크론, 구 올인원 — 정리 대상)

- 주소: https://aguking-notice.qscesz0102.workers.dev/
- 확인된 동작: `GET /` → "aguking cron worker is running" (수동 실행 없음).
  1분 크론마다 두 가지를 한다 (사용자 제공 코드 기준):
  1. `POST /admin/announcement-run-due` (헤더 `x-announcement-key`)
     ← **aguking-announce-cron(§1)과 완전 중복**
  2. KST 06:00 정각이면 `POST /api/stack { channel: 기본 채널 고정, action: "초기화", trigger: "daily-reset" }`
     (헤더 `x-stack-key`) ← **Val Town cron.ts와 중복**
- 중복되어도 이중 실행은 안 된다 (서버 쪽 방어):
  - 예약 공지는 `withBlobLease`로 한 번에 하나만 돈다 (`announce.ts`). 겹친 쪽은 `skipped: true`
  - 06시 초기화는 History 기준 1시간 dedupe (`main.ts` DAILY_RESET_DEDUPE_MS)
- 그래도 남는 피해:
  - `countWorker()`가 호출마다 쌓여서 **Cloudflare 사용량 추정치가 약 2배로 뻥튀기**된다
    (`main.ts`, API 토큰 없을 때). 한도 경고가 실제보다 일찍 울릴 수 있음
  - 엑셀 자동 타이머·상태 점검이 분당 2회씩 돈다 (락으로 직렬화되지만 낭비)
  - 초기화 대상이 기본 채널로 하드코딩이라, 설정에서 추가한 자동 초기화 채널은
    이 워커가 커버하지 않는다 (Val Town cron.ts는 전체 채널 순회)
- 권장: 분리 구조(announce-cron + Val Town cron.ts)가 최신이므로
  **aguking-notice의 Triggers를 끄거나 삭제**한다. (배포 12일 전 — 분리 전 구형)

## 4. aguking-youtube-check (크론, 사용 안 함 — 정리 대상)

- 주소: https://aguking-youtube-check.qscesz0102.workers.dev/
- 확인된 동작: `GET /` → "This worker only responds to scheduled cron triggers."
  (수동 실행 인터페이스 없음)
- 시간 기준 운영(매일 06시 초기화)으로 바뀌면서 Val Town 쪽 YouTube 연동은 폐기됐다.
  `/youtube-check`·`/youtube-webhook*`은 410 Gone으로 응답한다 (`main.ts`).
  방송 시간 알림(리방)은 run-due 안의 YouTube API 직접 조회로 대체됐다 (`announce.ts`).
- 아직 크론이 돌고 있다면 Val Town 로그에 410만 쌓인다. Triggers를 끄거나
  워커를 삭제하는 쪽으로 정리할 것. (삭제 전 대시보드의 마지막 실행 시각 확인)
