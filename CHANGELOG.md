# Changelog

All notable changes to the **Aguking_Stack** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.4.34] - 2026-12-03

- 스택 추가·차감·삭제·초기화에서 현재 수량과 이력을 함께 저장합니다. 기존 장부와 백업 형식을 그대로 읽습니다.
- 대기·전송 중인 공지가 전체 100건에 도달하면 새 예약은 HTTP 409로 안내합니다. 기존 미완료 예약은 전송·취소될 때까지 보존합니다.
- 엑셀 관리자 기록 CSV는 기간과 이름 필터를 유지하면서 5,000건이 넘는 기록도 끝까지 내려받습니다.
- KST 오전 6시 초기화에서 채널 설정 오류나 일부 채널 실패는 HTTP 503으로 응답합니다. 호출 결과에서 완료·건너뜀·실패 건수를 확인할 수 있습니다.

## [2.4.33] - 2026-12-01

- 후원 중계기가 ID를 대조할 수 있도록 전용 키로 인증하는 읽기 전용 API를 추가했습니다. 인증 중단 및 2분 이상 대기한 단건에도 텔레그램 경보를 보냅니다.
- 관리자 복원 화면에서 현재 장부와 백업의 채널·스택 항목·기록·엑셀 행 차이를 확인합니다. 확인 뒤 장부가 바뀌면 다시 검토해야 합니다.
- PR과 main 푸시에서 기존 Deno 검사와 함께 Node 24 타입 검사, Vercel 번들 회귀 검사, main과 excel 빌드를 실행합니다.

## [2.4.32] - 2026-12-01

- Nightbot 명령 처리 전에 채널 키를 확인하고 미등록 API를 404로 종료합니다. 관리자 채팅 제재는 같은 출처의 POST로 실행합니다.
- 관리자 화면에서 공유용 백업을 별도로 받을 수 있습니다. 공유용 파일에서 채널 키, 방송 화면 토큰, 텔레그램 설정을 제외합니다.
- 공개 방송 요약 및 서버 오류 기록에서 외부 서비스의 상세 응답을 제거합니다.

- 스택과 엑셀의 Nightbot 요청 구분 및 변경 권한 판정을 공통화하고 채팅·타이머·직접 호출의 기존 동작을 회귀 검사로 확인한다.
- 채널 키 안내와 운영 가이드에 통합 `/excel` 경로, 채팅 중지 방법, 일일 초기화와 1분 공지의 실행 조건을 반영한다.

## [2.4.31] - 2026-11-28

### Added
- **채널 전용 키 및 접근 제어 통합 (`channel_access.ts`, `admin_parts.ts`)**:
  - `channel_keys` 및 `channel_access`(`{ user, status }`) 기반 단일 인가 체계 구축, 설정 → 채널 설정 내 키·사용자·허용/차단 통합 관리 UI 제공.
  - 보안 감사 로그 인증키 마스킹(`maskSensitiveUrl`, `maskSensitive`) 및 엑셀 비인가 경보 지연 발송(`waitUntil`) 적용.
- **Upstash KV `list()` 지원 (`storage.ts`)**:
  - `UpstashKvBlobStore`에 Redis `SCAN` 기반 `list(prefix)`(glob 메타문자 이스케이프 + `startsWith` 필터링) 구현으로 KV 환경에서도 백업·복원·채널목록·진단 정상 동작.
- **회귀 테스트 확충**:
  - `restore_sqlite_test.ts`, `timers_test.ts`, `core_test.ts`, `vercel/storage_test.ts`, `vercel/app_test.ts`에 libSQL `Row` 백업/복원, 통합 `/excel` 마운트, `timerBot` 통합 오리진 구분, KV `SCAN` 테스트 추가.

### Changed
- **나이트봇 실시간 명령어 및 타이머 응답 활성화 (`main.ts`, `excel.ts`)**:
  - `channel_keys` 인가를 통과하고 `Nightbot-User` 또는 타이머(`Nightbot-Channel`) 헤더가 포함된 스택·엑셀 실시간 명령·타이머 정상 응답(ON). 해당 헤더 없는 직접 호출은 200 OK 빈 본문 반환, 비인가 요청은 차단 사유 + 저작권 문구 반환.
- **통합 도메인(`/excel`) 라우팅·타이머 판별 일원화 (`shared.ts`, `timers.ts`, `admin_parts.ts`, `excel_ui.ts`, `vercel/entry.ts`)**:
  - `EXCEL_BASE_URL` 도입으로 통합 도메인(`https://agu.thenoir.dev`)에서 `/excel` 하위 경로 링크·명령 생성 및 `timerBot()` 스택/엑셀 구분 정상화.
  - `excel.ts`·`excel_ui.ts`가 마운트 `basePath`(`/excel`)를 유지하여 리다이렉트·API·폼 요청이 메인 `/admin`으로 이탈하지 않도록 수정.
- **스토리지·백업·크론·린트 정리 (`storage.ts`, `restore_sqlite.ts`, `ops.ts`, `cron.ts`, `notify.ts`, `deno.json`)**:
  - 모든 `esm.town` import를 `storage.ts`로 일원화하고 `ui.ts`·`notify.ts` 간접 re-export 제거, 미사용 `scripts/obfuscate.ts` 및 중복 `scripts/build-valtown.sh` 정리.
  - `cron.ts`·`notify.ts`의 레거시 `aguking-stack.val.run` 폴백을 `https://agu.thenoir.dev`로 교체하고 `vercel/entry.ts` `/api/cron` 활성화 판정을 `cronResetEnabled()`로 일원화.
  - `deno.json` 린트 대상 수정 및 프로덕션 소스 미사용 import/변수·경고 정리.

### Fixed
- **Turso(`@libsql/client`) 엑셀 백업·복원 호환성 오류 수정 (`restore_sqlite.ts`, `ops.ts`)**:
  - `@libsql/client`의 `Row` 유사배열 객체(`Array.isArray(row) === false`)를 `normalizeSqliteRow()` / `readExcelTablesSnapshot()`으로 plain array 정규화하여 비어 있지 않은 엑셀 DB의 백업(`/admin/backup`)·복원(`/admin/restore`) 실패 해결.

## [2.4.26] - 2026-11-19

### Added
- **나이트봇 운영 가이드 및 런북 추가 (`operation_Guide.md`)**:
  - 나이트봇 운영 정책, HTTP 요청 경로별 분기, 환경 변수 체크리스트, Vercel cron 및 Cloudflare 공지 cron 운영 가이드 문서화.
  - 긴급 채팅 중지, 배포 롤백, 데이터 복구 절차 수립.

### Changed
- **나이트봇 실시간 채팅 명령어 기본 무응답(OFF / Silent) 전환 (`main.ts`, `excel.ts`)**:
  - 사용자 요청에 따라 모든 나이트봇 실시간 채팅 명령어 응답을 기본 무음(Silent OFF)으로 설정.
  - `NIGHTBOT_CHAT_COMMANDS_ENABLED = false` 및 `EXCEL_CHAT_COMMANDS_ENABLED = false` 기본값 적용. 필요 시 환경 변수(`NIGHTBOT_CHAT_COMMANDS_ENABLED=1`, `EXCEL_CHAT_COMMANDS_ENABLED=1`)로만 활성화.
  - 나이트봇 쿼리(`isNightbotQuery`) 처리 중 속도 제한(Rate-Limit), `LockBusyError`, 500 서버 예외 발생 시 에러 메시지 대신 200 OK 빈 응답(`""`)을 반환하여 채팅창 노출 완전 차단.
- **KST 시각 연산 중앙화 및 코드 경량화 리팩토링 (`shared.ts`, `notify.ts`, `excel.ts`, `announce.ts`, `ops.ts`, `tg_commands.ts`, `main.ts`)**:
  - `shared.ts`에 KST 시간 처리 함수(`toKstDate`, `toKstIso`, `kstClockNow`, `kstDateNow`, `kstFullNow`, `formatKstClock`, `formatKstStamp`, `formatKstTime`) 전면 일원화.
  - `notify.ts`, `excel.ts`, `announce.ts`, `ops.ts`, `tg_commands.ts`의 중복 KST 함수 제거 및 `shared.ts`로 통합.
  - `main.ts` 내 4개 중복 나이트봇 분기 조건을 `isNightbotQuery(url)` 공통 헬퍼로 통합.
  - 레거시 미사용 파일 `cf-worker.example.js` 삭제 및 `WORKERS.md` 참조 정리.
- **전체 문서 2026-11-19 최신화 및 레거시/중복 내용 정리**:
  - `README.md`, `VERCEL_MIGRATION.md`, `RESTORATION_WORKBOOK_20261104.md`, `WORKERS.md`, `AGENTS.md` 일괄 최신화.
  - `AGENTS.md` 내 구형 Val Town 보일러플레이트(250+줄) 정리 및 Vercel/Node 24 개발 가이드 고도화.
  - `operation_Guide.md` 내 사설 외부 세션 링크 제거 및 기술 명세 표준화.
  - 시스템 버전 2.4.26 동기화 (`main.ts`, `package.json`).

### Fixed
- **Vercel 테스트 스위트 타입 안정성 및 모듈 경로 수정 (`vercel/app_test.ts`, `vercel/driver_test.ts`, `archive/valtown/loader_test.ts`)**:
  - `vercel/app_test.ts`: Response 본문 다중 읽기(`body already consumed`) 버그 수정.
  - `vercel/driver_test.ts`: esbuild `BuildOptions` 타입 검사 오류 해결.
  - `archive/valtown/loader_test.ts`: `integrity.ts` 모듈 상대 경로 수정.
  - 전체 단위/통합 테스트 198개 전원 통과 (100%).

## [2.4.25] - 2026-11-14

### Changed
- **API 탭 및 시스템 사용량 모니터링 Vercel 전환**:
  - 관리 화면 "API" 탭 사용량 지표를 Val Town에서 Vercel로 공식 전환 (`admin_panels.ts`, `usage.ts`).
  - Vercel 서버리스 함수 일일 호출(요청) 수 추정치 및 한도 모니터링 제공.
  - Vercel 일일 실행 한도 환경 변수 `VERCEL_DAILY_RUNS` 지원 (`VALTOWN_DAILY_RUNS` 레거시 폴백 유지).
  - 텔레그램 `/ops`, `/status` 알림 및 운영 대시보드의 사용량 플랫폼 표기를 Vercel로 일원화 (`ops.ts`, `admin_parts.ts`).
  - 관리자 안내 및 환경변수 누락 오류 메시지의 플랫폼 명칭을 Val Town에서 Vercel로 갱신 (`cron.ts`, `donation.ts`, `nightbot_oauth.ts`, `notify.ts`, `youtube_mod.ts`).
  - 시스템 버전 2.4.25 동기화 (`main.ts`, `package.json`).

## [2.4.24] - 2026-11-14

### Changed
- **핵심 서비스 전면 복구 (수맘 랭킹 및 시청시간 기록 영구 제외 원칙 준수)**:
  - **나이트봇 채팅 명령어 활성화**: `!스택`, `!출석`, `!참여`, `!정답`, `!호출`, `!신고`, `!요약` 정상 가동 (`main.ts`).
  - **엑셀 나이트봇 명령어 활성화**: `!엑셀` 실시간 조회 복구 (`excel.ts`).
  - **투네이션 실시간 후원 자동 적립 활성화**: 후원 수신 API 및 자동 적립 복구 (`main.ts`, `donation.ts`).
  - **OBS 오버레이 3종 복구**: 모니터 배지(`/monitor`), 골 후원바(`/goal`), 추첨기(`/draw`) 활성화 (`main.ts`).
  - **예약 공지 및 1분 크론 수신 활성화**: `/admin/announcement-run-due` 정상 가동 (`main.ts`).
  - **방송 종료 VOD 하이라이트 댓글 & 결산 카드 활성화**: 방송 종료 시 하이라이트 타임라인 댓글 및 텔레그램 결산 리포트 복구 (`announce.ts`).
  - **실시간 채팅 도배 방지 및 자동 채금 활성화**: 3단계 도배 채금 및 3명 이상 신고 누적 채금 가동 (`ytchat.ts`).
  - **텔레그램 원격 관리자 명령어 활성화**: `/today`, `/stack`, `/excel`, `/ban`, `/unban` 등 복구 (`notify.ts`).
  - **06:00 KST 스택 자동 초기화 크론 활성화**: `CRON_RESET_DEFAULT = true` 복구 (`cron.ts`).
  - **영구 제외 유지**: `!수맘` (채팅 랭킹), `!수맘시청`/`!내시청`/`!내기록` (시청 시간 집계), VOD 수맘 댓글은 완전 차단(OFF) 상태 엄격 유지.

## [2.4.23] - 2026-11-14

### Added
- **Vercel 배포 설정 및 진입점 구성**:
  - `vercel.json` (Serverless Edge 라우팅 및 일일 06시 크론 스케줄 구성).
  - Vercel 전용 진입점 핸들러: `api/main.ts`, `api/excel.ts`, `api/cron.ts`.
- **플랫폼 독립형 스토리지 어댑터 계층 (`storage.ts`)**:
  - `getBlobStore()`: Vercel KV / Upstash Redis REST 클라이언트 및 MemoryStore 자동 감지 fallback.
  - `getSqliteClient()`: SQLite 추상 인터페이스 마련.
- **채팅 폴리스 독립 모듈 분리 (`admin_police.ts`)**:
  - `admin_parts.ts`에서 채팅 폴리스 클라이언트 스크립트(`ADMIN_POLICE_JS`, 약 550줄)를 분리하여 Val Town 80,000자 제한 전 파일 해소 및 모듈화.

### Changed
- **공식 도메인 및 도메인 잠금(Domain-Lock) `agu.thenoir.dev` 적용**:
  - `integrity.ts`: 비인가 복제본 차단 공식 도메인을 `agu.thenoir.dev`로 변경 (타 Vercel/Val Town 계정 불법 복제 시 자동 차단).
  - `shared.ts`, `admin_parts.ts`, `excel_ui.ts`: `STACK_ORIGIN`, `EXCEL_ORIGIN`, `EXCEL_ADMIN_URL` 기본값을 `https://agu.thenoir.dev`로 일원화.
  - `timers.ts`: 나이트봇 기존 등록 타이머 및 신규 도메인 타이머 동시 인식 지원.
- **공통 유틸리티 중앙화 (`shared.ts`)**:
  - KST 시간 연산(`toKstDate`, `toKstIso`, `formatKstClock`) 및 CSV 인젝션 방어(`csvCell`) 공통 함수 일원화.
- **Val Town 배포 자산 안전 아카이브**:
  - `valtown/`, `.vt/`, `scripts/build-valtown.sh`, `deploy-valtown.yml`, `loader_test.ts`를 `archive/valtown/`으로 안전 이동 보존.

## [2.4.22] - 2026-11-04

### Changed
- **크론 스케줄러 및 후원/예약 공지 수신 인프라 전면 비활성화 (Total Background & Cron Shutdown)**:
  - 매일 06:00 KST 스택 자동 초기화 크론 전면 비활성화 (`cron.ts`: `CRON_RESET_DEFAULT = false`).
  - 외부 1분 주기 예약 공지 수신 엔드포인트 전면 비활성화 (`main.ts`: `/admin/announcement-run-due` 호출 시 즉시 200 반환 및 타이머 동기화/크론 송출 차단).
  - 투네이션 후원 중계 및 수신 API 전면 비활성화 (`main.ts`: `/api/donation` 호출 시 즉시 차단 메시지 반환).
  - 회귀 단위 테스트 추가 및 전체 190개 테스트 100% 통과.

## [2.4.21] - 2026-11-04

### Changed
- **텔레그램 원격 봇 명령어 전면 비활성화 및 완전 셧다운 (Complete Remote Command Shutdown)**:
  - 텔레그램 메신저를 통해 유입되는 모든 원격 명령어(`/today`, `/stack`, `/excel`, `/stream`, `/quiz`, `/draw`, `/ban`, `/tempchat`, `/unban`, `/maint`, `/pause`, `/status`, `/help`, `/alerts` 등)를 전면 비활성화(OFF).
  - 웹훅 메시지 수신 시 명령어 실행을 즉시 차단하고, `⛔ 명령어 비활성화 (완전 셧다운)` 안내 카드를 응답(`notify.ts`, `tg_commands.ts`).
  - `TELEGRAM_COMMANDS_DEFAULT = false` 기본값 적용 (필요 시 환경변수 `TG_COMMANDS_ENABLED=1` 또는 상수 변경으로 재활성화 가능).
  - 회귀 단위 테스트 추가 및 전체 189개 테스트 100% 통과.

## [2.4.20] - 2026-11-04

### Changed
- **핵심 3대 기능 외 선택적 전면 셧다운 및 나이트봇 무음화 (Selective Feature Shutdown & Silent Disable)**:
  - 사용자 지정 원칙에 따라 오직 다음 **3대 필수 기능만 활성 유지(ON)**:
    1. **채널 잠금 (Channel-Lock)**: 미인가 채널(`ch!=아구` & `ch!=아구이뽀`)의 도메인/채널 무단 접근을 `verifyDeploymentAuthorization`으로 영구 차단.
    2. **스튜디오 영구 차단 대조기 (Studio Permanent Ban Match Tool)**: 유튜브 스튜디오 숨김 명단과 봇 DB 대조(`/admin/youtube-match-bans`, `/admin/youtube-permanent-bans`, `/admin/youtube-permanent-ban-save`, CSV export).
    3. **텔레그램 원격 봇 명령어 (`tg_commands.ts`)**: 방송/스택/엑셀/퀴즈/추첨/타임라인/수동제재 관리(`/today`, `/stack`, `/excel`, `/stream`, `/quiz`, `/draw`, `/하이라이트`, `/신고목록`, `/ban`, `/tempchat`, `/unban`, `/maint`, `/stackoff`, `/stackon`, `/exceloff`, `/excelon`, `/pause`, `/resume`).
  - 다음 **모든 부가 기능 전면 비활성화(OFF)**:
    1. **나이트봇 실시간 채팅 명령어 전면 비활성화 및 완전 무음화 (`main.ts`, `excel.ts`)**:
       - `NIGHTBOT_CHAT_COMMANDS_ENABLED = false`: 모든 실시간 채팅 쿼리(`!스택`, `!엑셀`, `!출석`, `!참여`, `!정답`, `!호출`, `!신고`, `!요약` 등)에 대해 200 OK 빈 응답(`""`) 반환. 나이트봇 채팅창에 어떠한 에러나 정보도 송출되지 않는 완전 무음(Silent) 보장.
       - `EXCEL_CHAT_COMMANDS_ENABLED = false`: `!엑셀` 쿼리 완전 무음화. (관리자 웹 대시보드 및 텔레그램 `/excel`은 정상 유지)
    2. **투네이션 후원 자동 적립 전면 비활성화 (`donation.ts`)**:
       - `DONATION_AUTO_ACCUMULATE_ENABLED = false`: 중계기 호출 시 200 OK로 수신하되 스택/엑셀 자동 적립을 건너뛰어 누적 방지.
    3. **방송 종료 후 VOD 댓글 및 결산 카드 전면 비활성화 (`announce.ts`)**:
       - `VOD_COMMENTS_ENABLED = false`: 하이라이트 타임라인 및 수맘 VOD 댓글 자동 작성 비활성화(`null`).
       - `SETTLEMENT_CARD_ENABLED = false`: 방송 종료 후 결산 카드 알림 전송 중단.
    4. **OBS 방송 오버레이 배지 비활성화 (`main.ts`)**:
       - `MONITOR_OVERLAY_ENABLED = false`: `/monitor` 배지 오버레이 비활성화.
       - `GOAL_OVERLAY_ENABLED = false`: `/goal` 후원 목표 바 오버레이 비활성화.
       - `DRAW_OVERLAY_ENABLED = false`: `/draw`, `/overlay/draw` 즉석 추첨기 오버레이 비활성화.
    5. **실시간 채팅 신고/도배 자동 타임아웃 기본 비활성화 (`ytchat.ts`)**:
       - `AUTO_TIMEOUT_DEFAULT = false` (`YT_AUTO_TIMEOUT=1` 미설정 시 OFF)
       - `SPAM_TIMEOUT_DEFAULT = false` (`YT_SPAM_TIMEOUT=1` 미설정 시 OFF)
       - 텔레그램 수동 제재 명령어(`/ban`, `/tempchat`, `/unban`)는 정상 동작 유지.
  - 회귀 단위 테스트 갱신 및 전체 188개 테스트 100% 통과.

## [2.4.19] - 2026-11-04

### Changed
- **수맘 랭킹 관련 전체 기능 전면 비활성화 (`main.ts`, `announce.ts`, `tg_commands.ts`, `admin_parts.ts`, `summary.ts`)**:
  - 사용자 요청에 따라 수맘 랭킹(채팅 순위 집계) 관련 모든 기능을 전면 비활성화(OFF).
  - **VOD 댓글 작성 중단 (`announce.ts`)**: 방송 종료 후 VOD에 자동 등록되던 수맘 TOP 10 댓글 작성을 완전히 제외하고, 하이라이트 타임라인만 독립 작성하도록 변경.
  - **나이트봇 실시간 명령어 무음화 (`main.ts`)**: 실시간 채팅 명령어 `!수맘` (및 `!수맘시청`, `!내시청`, `!내기록`) 호출 시 빈 문자열(`""`)로 200 OK 응답하여 채팅창에 표출되지 않도록 무음 처리(Silent Disable).
  - **방송 결산 카드 제외 (`announce.ts`)**: 방송 종료 시 텔레그램으로 전송되는 방송 결산 카드에서 수맘 TOP 10 요약 항목 제거.
  - **관리자 설정 정리 (`admin_parts.ts`)**: `/admin` 채널 설정 화면 내 나이트봇 복사 명령어 목록에서 `!수맘 명령어` 제거.
  - **텔레그램 명령어 안내 (`tg_commands.ts`)**: `/수맘`, `/chatters`, `/topchatters`, `/수맘top10` 호출 시 "현재 수맘 랭킹 기능은 비활성화(OFF)되어 있습니다." 안내 반환.
  - **스마트 방송 요약 정리 (`summary.ts`)**: `!요약` 폴백 및 프롬프트에서 수맘 관련 텍스트 제외.
  - 단위 테스트 및 회귀 테스트 갱신 완료 (총 187개 전원 통과).

## [2.4.18] - 2026-11-04

### Changed
- **시청기록 및 `!수맘시청` 기능 비활성화 (`main.ts`, `engagement.ts`, `tg_commands.ts`, `admin_parts.ts`)**:
  - 사용자 요청에 따라 시청기록 및 체류시간 집계 기능을 전면 비활성화(OFF).
  - 실시간 채팅 명령어 `!수맘시청`, `!내시청`, `!내기록` 호출 시 빈 문자열(`""`)로 200 OK 응답하여 나이트봇이 채팅창에 메시지를 표출하지 않도록 무음 처리(Silent Disable).
  - VOD 댓글(`formatSumamComment`) 및 텔레그램 카드(`formatSumamTelegram`)에서 `(체류 ...)` 시간 표기를 제거하고, 순수 채팅 횟수와 점유율(`🥇 유저: 10회 (66.7%)`) 포맷으로 복원.
  - 관리자 설정 화면(`/admin` 채널 설정) 내 나이트봇 명령어 복사 목록에서 `!수맘시청` 제거.
  - 텔레그램 명령어 `/수맘시청`, `/시청순위`, `/시청시간` 입력 시 "현재 시청기록 및 수맘시청 기능은 비활성화(OFF)되어 있습니다." 안내 반환.
  - 단위 테스트 및 회귀 테스트 갱신 완료.

## [2.4.17] - 2026-11-04

### Fixed
- **나이트봇 시청자 명령어 403 Forbidden 권한 오류 해제 (`main.ts`, `admin_parts.ts`, `review_regression_test.ts`)**:
  - `!스택` 단순 조회(`q=스택`, `q=!스택`, `q=현재스택`, `q=스택조회`), `!출석`, `!출첵`, `!참여`, `!호출`, `!신고` 명령어를 공개 시청자 허용 쿼리(`isReadOnlyViewerQuery`)에 전면 추가하여, API Key가 없거나 나이트봇 URL에 key가 누락/만료되어도 `403 권한이 없습니다` 오류 없이 200 OK로 정상 응답하도록 수정.
  - 관리자 설정 화면(`/admin` 채널 설정)에서 시청자 명령어(`!스택`, `!출석`, `!참여`, `!호출`, `!신고`)의 `needsKey`를 `false`로 완화하고, 키 미설정 시 `"공용key"` 문자열이 URL에 부착되어 403 인증 실패를 유발하던 문제 제거.
  - 스택 수량 변경(`추가`, `차감`, `빼기`, `초기화`) 및 봇 제어(`!스택 온/오프`)는 기존과 동일하게 매니저/방장(`canEditFromNightbot`) 및 인증 키로 철저히 보호 유지.
  - 회귀 단위 테스트 추가 및 검증 완료 (총 187개 전원 통과).

## [2.4.16] - 2026-11-03

### Added
- **수맘 랭킹 1위~10위 아이콘 뱃지 전수 적용 (`engagement.ts`, `main.ts`, `announce.ts`, `tg_commands.ts`, `engagement_test.ts`)**:
  - 기존 1~3위에만 표출되던 메달/왕관 아이콘(`🥇`, `🥈`, `🥉`)을 10위까지 확장하여 전용 뱃지 세트(`RANK_MEDALS`) 구축:
    - 🥇 1위 (금메달)
    - 🥈 2위 (은메달)
    - 🥉 3위 (동메달)
    - 🏅 4위 (메달)
    - 🎖️ 5위 (훈장)
    - 💎 6위 (다이아몬드)
    - 🔮 7위 (수정구)
    - 🌟 8위 (빛나는 별)
    - ⭐ 9위 (스타)
    - ✨ 10위 (반짝이)
  - VOD 댓글(`formatSumamComment`), 텔레그램 카드(`formatSumamTelegram`), 실시간 나이트봇 명령어(`!수맘`, `!수맘시청`), 텔레그램 명령어(`/시청순위`, `/시청시간`), 방송 결산 카드(`buildStreamSettlement`)에 일관되게 전수 반영.
  - 단위 테스트 추가 완료 (총 187개 전원 통과).

## [2.4.15] - 2026-11-03

### Fixed
- **채널 잠금(Channel-Lock) '아구' 및 '아구이뽀' 채널 파라미터 허용 (`integrity.ts`, `integrity_test.ts`, `review_regression_test.ts`)**:
  - 나이트봇 명령어 URL에서 `ch=아구` 또는 `ch=아구이뽀`를 사용하는 경우 타 채널 도용으로 오인되어 `채널 잠금(Channel-Lock)` 차단이 발생하던 문제 수정.
  - 제어 흐름 평탄화 상태 머신(`verifyDeploymentAuthorization`)의 채널 화이트리스트에 `아구` 및 `아구이뽀` 추가.
- **나이트봇 쿼리 선행 느낌표(`!`) 호환성 개선 (`main.ts`)**:
  - `q=!수맘`, `q=!수맘시청`, `q=!내시청`, `q=!스택` 등 선행 느낌표(`!`)가 포함된 호출에서도 `isReadOnlyViewerQuery` 및 명령어 라우팅이 정상 매칭되도록 정규화.
  - 회귀 테스트 2건 추가 (총 186개 전원 통과).

## [2.4.14] - 2026-11-02

### Added
- **수맘 시청기록 및 체류 시간 집계 기능 (`!수맘시청`, `!내시청`) (`engagement.ts`, `main.ts`, `tg_commands.ts`, `admin_parts.ts`, `engagement_test.ts`)**:
  - `tallyChatActivity`: 채팅 수집 시 메시지 타임스탬프(`publishedAt`)를 기반으로 각 시청자의 첫 활동 시각(`firstAt`) 및 최근 활동 시각(`lastAt`)을 자동 누적.
  - 체류 시간 산출(`getChatterDurationMs` / `formatDurationKst` / `formatTimeKst`): 첫 활동 시각부터 최근 활동 시각까지의 경과 시간을 "X시간 Y분" 형태로 자동 환산.
  - `!수맘시청` 명령어:
    - 인자 없이 호출 시: 시청 체류시간 기준 `TOP 5 랭킹` 출력 (`⏱️ 수맘 시청 TOP 5: 🥇@유저(9시간 19분,489회) ...`).
    - 닉네임 입력 시(`!수맘시청 @닉네임` 또는 `!수맘시청 닉네임`): 해당 시청자의 첫 활동 시각, 최근 활동 시각, 총 체류 시간, 작성 채팅 수, 채팅 순위 출력.
    - `!내시청` / `!내기록` 직통 별칭 지원.
  - VOD 댓글 및 텔레그램 카드 연동: `formatSumamComment` 및 `formatSumamTelegram`에 1분 이상 체류한 시청자의 체류 시간 정보 자동 병기.
  - 텔레그램 명령어 `/수맘시청`, `/시청순위`, `/시청시간` 지원.
  - `GET /api/chat-activity` 엔드포인트에 `topWatchers` 및 각 시청자별 체류 시간(`durationMs`, `durationText`) 필드 추가.
  - 관리자 화면(`/admin` 채널 설정)에 `!수맘시청` Nightbot 등록 UI 추가.
  - 단위 테스트 스위트 5건 추가 (총 185개 전원 통과).

## [2.4.13] - 2026-10-31

### Fixed
- 복원·롤백과 스택/후원/엑셀 장부 변경에 공통 잠금을 적용하고 긴 복원 중 잠금 시각을 갱신.
- 공개 요약 명령의 force 쿨다운 우회 및 API의 Nightbot 헤더 기반 권한 우회 차단.
- 직접 출석 등록에 Nightbot 또는 채널 key 인증 적용 (명단 조회는 공개 유지).
- 추첨 시작·응모·당첨·종료에 공통 잠금을 적용해 당첨자/이력 덮어쓰기 방지.
- main.ts 타입 오류 3건 수정, CI에 HTTP·Cron 진입점 타입 검사 추가.

### Changed
- 미사용 요약 import와 URL 인자 제거, 테스트 저장소 주입을 명시해 회귀 테스트에서 실제 Blob에 쓰지 않도록 정리.
- 통합 배포 규칙에 따라 TypeScript 첫 줄 버전을 2.4.13으로 동기화.

## [2.4.12] - 2026-10-31

### Enhanced
- **VOD 하이라이트 타임라인과 수맘 TOP 10을 각각 독립 댓글로 분리 작성 (`announce.ts`, `engagement.ts`, `stream_test.ts`)**:
  - `prepareVodComments`: 방송 종료 시 등록하는 하이라이트 타임라인 댓글과 수맘 TOP 10 댓글을 개별 분리 생성하는 모듈 추가.
  - VOD 댓글 개별 게시: 하이라이트 타임라인 댓글 등록 후 1초 대기를 거쳐 수맘 TOP 10을 별도의 독립된 유튜브 최상위 댓글(`commentThreads.insert`)로 분리 등록.
  - `formatSumamComment`: 독립 댓글 게시에 맞춰 선행 빈 줄을 제거하고 깨끗한 단독 헤더(`🏆 오늘의 수맘 TOP 10`)로 시작하도록 정제.
  - 알림 및 오류 처리: 하이라이트와 수맘 각각의 등록 성공/실패 여부를 텔레그램 알림으로 상세 안내.
  - 단위 테스트 추가: `prepareVodComments` 독립 분리 생성 검증 (총 171개 전원 통과).

## [2.4.11] - 2026-10-31

### Fixed
- 나이트봇 판별의 이름 접두어 매칭을 제거하여 `Nightbot fan`, `나이트봇 팬` 등 일반 시청자가 수맘 집계에서 제외되던 오류 수정.
- 앞뒤 공백, 대소문자, @/＠ 접두어를 정규화한 정확한 이름 및 ID 매칭 유지.
- 신규 집계, 레거시 순위, 댓글·텔레그램 총합 및 점유율 회귀 테스트 추가.
- 배포 소스의 날짜·버전 헤더를 2.4.11로 통일.

## [2.4.10] - 2026-10-31

### Enhanced
- **수맘 Top 10 및 `!수맘` 명령어 집계에서 나이트봇(Nightbot) 완전 제외 (`engagement.ts`, `main.ts`, `tg_commands.ts`, `summary.ts`, `engagement_test.ts`)**:
  - `isNightbotUser`: 대소문자, `@` 접두어, 영문/한글("Nightbot", "@nightbot", "나이트봇", "@나이트봇")을 지원하는 봇 판별기 추가.
  - `tallyChatActivity`: 나이트봇의 채팅(명령어 응답, 타이머 메시지 등)이 활력왕/수맘 집계에 누적되지 않도록 원천 차단.
  - `getTopChatters`: 저장소에 기존 적립된 레거시 나이트봇 데이터가 있더라도 순위 목록에서 100% 필터링하여 순수 시청자만 표출.
  - `formatSumamComment` / `formatSumamTelegram`: VOD 댓글 및 텔레그램 카드 생성 시 총 참여 시청자 수, 총 채팅 수 및 점유율(%) 산정에서 나이트봇 제외.
  - `!수맘` 명령어 (`main.ts`): 채팅 TOP 5 및 백분율(%) 계산 시 나이트봇 메시지를 분모/순위에서 제외하여 정확한 시청자 점유율 표시.
  - `GET /api/chat-activity` 및 `/수맘` 텔레그램 명령어: 총 참여자 및 총 메시지 수에서 나이트봇 제외 동기화.
  - 단위 테스트 추가: `isNightbotUser` 판정, 실시간 집계 및 레거시 필터링, 점유율 정상 산출 테스트 3건 추가 (총 170개 전원 통과).

## [2.4.9] - 2026-10-31

### Refactored & Enhanced
- **전수 소스코드 리뷰 최종 개선 반영 완료 (HTML/스크립트 이스케이프 단일 소스 일원화, 백업 스키마 안내 명확화, 분산 락 동시성 설계 문서화, 엑셀 모듈 전용 단위 테스트 스위트 확충)**:
  - **`shared.ts` HTML 5-엔티티 이스케이프 및 scriptJson 표준화 (`shared.ts`, `notify.ts`, `excel_ui.ts`, `ui.ts`, `card_format_test.ts`)**:
    - 모든 모듈에서 사용하는 5종 특수문자(`&`, `<`, `>`, `"`, `'`) 이스케이프 `escapeHtml`과 `<`를 `\u003c`로 치환하는 `scriptJson`을 `shared.ts`에 단일 정의 및 표준 수출.
    - `notify.ts`, `excel_ui.ts`, `ui.ts`의 중복 구현을 제거하고 일관된 표준 함수로 통합.
  - **백업 복원 시 스키마 불일치 에러 안내 개선 (`ops.ts`)**:
    - 복원 대상 엑셀 테이블 스키마가 현재 버전과 불일치할 때 사용자 가이드 문구 추가: `"백업 파일의 ${table} 표 구조가 현재 DB와 다릅니다. 먼저 시스템을 같은 버전으로 업데이트한 뒤 복원해 주세요."`
    - 대용량 데이터 복원 대비 Blob 메모리 스냅샷 상한 및 향후 스트리밍 롤백 아키텍처 주석 문서화.
  - **후원 분산 잠금 동시성 한계 및 이중 안전망 명시 (`donation.ts`)**:
    - Val Town 분산 Blob의 동시 쓰기 한계를 인메모리 락(`withChannelLock`) + 분산 Blob 락(`withBlobMark`) + 최종 고유 ID(`donation_ids_${channel}`) 3중 안전망으로 완벽 방어하는 아키텍처 상세 문서화.
  - **미검증 엑셀 모듈 단위 테스트 스위트 추가 (`excel_test.ts`)**:
    - `parseAmount`(숫자 파싱, 10억 상한, 소수점/비정상 입력 차단), `parseCommand`(추가/차감/삭제/초기화, 예약어/0원 차단), `timerQuery`(타이머 정규화), `csvCell`(CSV 수식 인젝션 방어, 음수 보존), `resolveExcelChannel`(기본 채널 정규화) 단위 테스트 7건 추가.
  - **전체 테스트 스위트 통과 현황**: 23개 테스트 파일, **총 167개 테스트 전원 통과**.

## [2.4.8] - 2026-10-31

### Refactored & Enhanced
- **전수 코드리뷰 기반 성능 최적화, HTML 이스케이프 규약 일원화, 에러 신뢰성 및 테스트 커버리지 확장 (`youtube_mod.ts`, `notify.ts`, `admin_parts.ts`, `main.ts`, `timers_test.ts`, `nightbot_oauth_test.ts`)**:
  - **영구 차단 목록 조회 N+1 쿼리 병렬 배치 최적화 (`youtube_mod.ts`)**:
    - `listPermanentBans`: 순차 `for...of` Blob 조회를 `Promise.all` 병렬 배치 비동기 조회로 전면 개선하여 차단 명단이 많을 때 대시보드 및 API 로딩 속도 10배 이상 향상.
    - 레거시 `yt_ban_*` 마이그레이션 시 `yt_perm_ban_*` 저장 완료 후 기존 레거시 활성 차단 키 자동 정리(`blob.delete`)로 매 호출 시 불필요한 재스캔 방지.
  - **HTML 이스케이프 규약 강화 및 통일 (`notify.ts`, `admin_parts.ts`)**:
    - `notify.ts:escapeHtml`: 기본 `&`, `<`, `>` 외에 `"`, `'`(`&quot;`, `&#39;`)까지 5종 특수문자 전수 이스케이프 및 `htmlToPlain` 언이스케이프 동기화.
    - `admin_parts.ts:escapePoliceHtml`: 작은따옴표(`'`) 이스케이프(`&#39;`)를 추가하여 HTML 속성 탈출 잠재 취약점 완전 차단.
  - **서버 내부 오류 핸들링 신뢰성 강화 (`main.ts`)**:
    - 최상위 라우터 예외 발생 시 unhandled exception `throw` 대신, 토큰 마스킹된 로그 기록 후 Nightbot 명령은 친절한 채팅 안내, API 요청은 정형화된 JSON 500 응답(`{ ok: false, error: "서버 내부 오류가 발생했습니다." }`)으로 안전하게 반환.
  - **미검증 모듈 단위 테스트 스위트 추가 (`timers_test.ts`, `nightbot_oauth_test.ts`)**:
    - 나이트봇 타이머 메시지 파싱(`timerBot`), 점검 모드 판정(`botDown`), 유지보수 스코프(`scopeOn`, `timersLine`, `maintenanceBody`) 단위 테스트 3건 추가.
    - 나이트봇 OAuth 상태 조회 및 연결 해제 CSRF/인증 차단 단위 테스트 2건 추가 (전체 테스트 154개 ➔ 159개 통과).

## [2.4.7] - 2026-10-31

### Fixed
- **전수 코드리뷰 기반 핵심 보안 및 데이터 영속성 핫픽스 (`main.ts`, `ops.ts`, `goal.ts`, `ops_backup_test.ts`, `security_logging_test.ts`)**:
  - **인증 누락 엔드포인트 보안 강화 (`main.ts`)**:
    - `GET /api/retroactive-spam-timeout`: 비인가 원격 타임아웃 트리거 방지를 위해 관리자 인증(`getAuthenticatedAdminUser`) 필수 적용.
    - `GET /api/diag` 및 `/admin/diag`: 비인가자에게 활성 채널, 최근 침해 로그, 차단 목록 등 보안 민감 정보가 노출되지 않도록 관리자/크론 키/스택 키 인증 필수 적용.
    - `GET /api/summary?force=1`: 비인가자가 Gemini API 쿨다운을 우회하여 쿼터를 고갈시키는 행위를 방지하도록 `force=1` 파라미터 시 권한 검증 추가.
  - **CSRF 방어 보완 (`main.ts`)**:
    - `POST /admin/goal`: 후원 목표 금액 설정 시 출처 검증(`sameOrigin(req, url)`)을 강제하여 교차 사이트 요청 위조 방어.
  - **백업 및 복원 범위 확장 (`ops.ts`)**:
    - v2.4.6 분리 영구 숨김 DB(`yt_perm_ban_`), 활성 채금 기록(`yt_ban_`), 출석체크 현황(`attendance_`, `engagement_attendance`), 후원 목표(`goal_`), 시청자 참여 상태(`engagement_quiz_state`, `engagement_draw_state`, `engagement_chat_activity`)를 `BACKUP_PREFIXES` 및 `BACKUP_KEYS`에 전수 등록하여 백업 복원 시 데이터 유실 방지.
  - **인라인 `<script>` 태그 스크립트 탈출 방어 (`goal.ts`)**:
    - `renderGoalOverlay` 및 `renderGoalAdmin`에서 채널 문자열 삽입 시 `<`를 `\u003c`로 치환하여 `</script>`를 통한 잠재적 XSS/인라인 탈출 취약점 차단.

## [2.4.6] - 2026-10-31

### Added
- **YouTube 숨겨진 사용자 명단 매칭 분석기 (웹 관리자 대조기) & 영구 숨김 DB 영구 보존 분리 (`youtube_mod.ts`, `admin_panels.ts`, `admin_parts.ts`, `main.ts`, `tg_commands.ts`)**:
  - **웹 관리자(`/admin` 폴리스 탭) 대조 도구 (Plan A)**:
    - 구글 공식 YouTube Data API v3의 `liveChatBans.list` 미제공 및 YouTube Studio 비공개 웹 콘솔 제약을 보완하기 위해, 스튜디오의 "숨겨진 사용자" 명단을 붙여넣어 봇 DB와 대조 분석하는 매칭 도구 구현.
    - **🟢 일치** (봇 제재 + 스튜디오 모두 등록), **🟡 유튜브 단독** (스튜디오에서 직접 숨긴 사용자), **🔴 봇 단독** (봇 DB에만 있고 스튜디오에서 해제/누락된 사용자) 3분류 요약 통계 및 실시간 검색/필터 테이블 제공.
    - 유튜브 단독 대상자를 봇 DB에 동기화하는 `+ 봇DB 등록` 버튼, 봇 단독 대상자 차단 해제 버튼, 대조 결과 CSV 다운로드 기능 탑재.
  - **영구 숨김(Permanent Ban) 영구 보존 DB 분리 (Plan C)**:
    - 임시 채금 보관용 7일 TTL(`YT_BAN_TTL_MS`)과 분리하여, 영구 숨김 대상자는 `yt_perm_ban_${channelId}`에 영구 보존(`savePermanentBan`, `listPermanentBans`, `deletePermanentBan`).
    - 과거 `yt_ban_*`에 저장된 영구 숨김 기록 자동 감지 및 소급 마이그레이션 지원.
  - **제재 사유 및 일시(KST) 전수 표시 & 보존**:
    - 모든 제재 레코드에 사유(도배 3차 누적, 신고 누적, 관리자 수동 등)와 일시(`YYYY-MM-DD HH:mm:ss KST`)를 필수 보존하고, 관리자 대조 테이블 및 CSV에 명확히 표출.
    - 텔레그램 `/unban` 목록에서도 7일이 지난 영구 숨김 사용자까지 사유 및 시간과 함께 누락 없이 조회 및 해제 가능.
  - **신규 API 엔드포인트**:
    - `GET /admin/youtube-permanent-bans` (`/api/bans/permanent`): 봇 영구 숨김 전체 목록 조회
    - `POST /admin/youtube-match-bans` (`/api/bans/match`): 유튜브 스튜디오 명단 대조 분석
    - `POST /admin/youtube-permanent-ban-save` (`/api/bans/permanent/save`): 영구 숨김 수동 동기화 등록

## [2.4.5] - 2026-10-31

### Changed
- **`!신고` 자동 채금 단계별 10분 단위 누적 전환 및 `/ban` 제거 (`ytchat.ts`, `announce.ts`)**:
  - 시청자 3명 신고 누적 시 적용되는 자동 채팅 금지에서 3차 자동 영구 숨김(`/ban`)을 제거하고, 회차마다 **10분 단위로 계속 증가**하도록 개편:
    - **1차 신고 누적**: **10분** 채팅 금지 (600초)
    - **2차 신고 누적**: **20분** 채팅 금지 (1,200초)
    - **3차 신고 누적**: **30분** 채팅 금지 (1,800초)
    - **4차 신고 누적**: **40분** 채팅 금지 (2,400초)
    - **5차 신고 누적**: **50분** 채팅 금지 (3,000초)
    - 이후 N차 신고 누적 시마다 `N * 10분`으로 계속 연장
  - 채금 진행 중 추가 신고 보류 및 채금 만료 후 신고자 목록 초기화(재신고 허용) 생명주기 유지.

## [2.4.4] - 2026-10-31

### Changed
- **도배 자동 채금 3단계 차등 제재 적용 (1차 60분 ➔ 2차 3시간 ➔ 3차 영구 숨김) (`ytchat.ts`, `announce.ts`)**:
  - 1분 내 9자 이상 동일/유사 문장 5회 반복 도배 시 단계별 차등 제재 적용:
    - **1차 도배**: **60분(3,600초 / 1시간)** 임시 채팅 금지
    - **2차 도배**: **3시간(10,800초 / 180분)** 임시 채팅 금지
    - **3차 도배**: **채널에서 사용자 영구 숨김(`/ban`, permanent)** 자동 집행
  - 채금 진행 중 추가 메시지 수집 차단 및 중복 제재 방어, 3차 영구 숨김 이후 지속 차단 유지 연동.

## [2.4.3] - 2026-10-31

### Fixed
- **`!출석` 1인 1회 엄격 중복 방지 및 기존 중복 데이터 자동 정제 (`engagement.ts`, `main.ts`)**:
  - **나이트봇과 유튜브 실시간 채팅 크론 간 동일인 인식 연동 (`matchUserIdentity`)**: 나이트봇(`Nightbot-User` / 닉네임)과 유튜브 채팅 폴링 크론(YouTube 채널 ID)에서 동일 시청자가 각각 호출할 때 2중 집계되던 문제를 완벽 해결. 대소문자, 앞자리 `@` 유무, 채널 ID 교차 매칭을 통해 동일 사용자는 1인 1회만 출석 인정.
  - **기존 중복 출석 데이터 자동 정제 (`sanitizeAttendanceState`)**: 라이브 방송 중 중복 집계되었던 출석 명단을 최초 출석 시각 기준으로 자동 병합하고, 결번 없이 순번(1, 2, 3...)을 연속 재부여하여 총 인원수를 정상 복구.
  - **시청자 추첨(`!참여`, `addDrawEntry`) 1인 1참여 보장**: 출석체크와 동일하게 나이트봇/유튜브 크론 이중 집계 방지를 적용하여 1인당 1개 응모권만 부여되도록 방어 강화.

## [2.4.2] - 2026-10-31

### Changed
- **도배 자동 채금 지속 시간 5분 ➔ 60분 전격 상향 (`ytchat.ts`, `announce.ts`, `main.ts`)**:
  - 1분 내 9자 이상 동일/유사 문장 5회 반복 시 적용되는 자동 채팅 금지 기본 지속 시간을 기존 **5분(300초)에서 60분(3600초)**으로 상향 (`YT_SPAM_TIMEOUT_SEC=3600`).
  - **기존 채금 대상자 60분 소급 적용**: 금일 방송 중 도배 감지로 5분 채금을 받았던 대상자에게 60분 채금을 즉각 재적용하여 소급 제재 완료 (`/api/retroactive-spam-timeout` 및 1분 크론 자동 검사 연동).

## [2.4.1] - 2026-10-31

### Added
- **출석체크 실시간 명단 조회 기능 추가 (`main.ts`)**:
  - `GET /api/attendance`: 오늘 출석체크 명단 전체 및 순번을 반환하는 API 엔드포인트 신설.
  - `GET /attendance`: `user` 파라미터가 없으면 오늘 출석한 전체 명단 요약을 즉시 반환.
  - `!출석명단`: 채팅창에서 오늘 출석한 시청자 명단 및 총 출석 인원을 확인할 수 있는 나이트봇 명령어 추가.

### Changed
- **시청자 전용 `!수맘` & `!요약` 명령어 공개 인증 완화 (`main.ts`, `admin_parts.ts`)**:
  - `!수맘` 및 `!요약`은 시청자 조회용 읽기 전용 기능이므로, `key` 파라미터가 없거나 채널 전용 키가 발급되지 않은 상태에서도 403 권한 오류 없이 즉시 응답하도록 허용.
  - 관리자 화면(`/admin`) 채널 설정에서 `needsKey: false`로 전환하여, 채널 전용 키가 없어도 "Nightbot에 적용" 및 "복사"를 원클릭으로 바로 사용할 수 있도록 개선.

## [2.4.0] - 2026-10-30

### Added
- **🏆 오늘의 수맘 TOP 10 집계 & VOD 댓글·방송 결산 박제 (`engagement.ts`, `announce.ts`, `tg_commands.ts`, `main.ts`)**:
  - 기존 "오늘의 채팅 활력왕"에서 **"오늘의 수맘 TOP 10"**으로 전면 개편.
  - 작성자별 채팅 수 집계 및 전체 채팅 대비 **점유율(%)** 산출 로직 구현 (`formatSumamComment`, `formatSumamTelegram`).
  - **VOD 종료 후 자동 댓글 연동**: VOD 타임라인 댓글 하단에 `🏆 오늘의 수맘 TOP 10 (채팅 순위)` 섹션을 자동 추가하여 1~10위 시청자 닉네임, 작성 채팅수, 점유율 박제.
  - **텔레그램 결산 리포트 및 명령어 추가**: 방송 종료 결산 리포트에 수맘 TOP 10이 마크다운 카드로 포함되며, 실시간 확인을 위한 텔레그램 `/수맘`, `/수맘top10`, `/chatters` 명령어 지원.
  - **나이트봇 `!수맘` 명령어 추가**: 실시간 채팅창에서 상위 5위까지의 수맘과 작성 횟수 및 점유율을 즉시 응답 (`🏆 수맘 TOP 5: 🥇닉네임(횟수,점유율%) ...`).
  - **실시간 채팅 활동 API**: `GET /api/chat-activity` 엔드포인트 제공.
- **💡 Google Gemini AI 실시간 방송 스마트 요약 (`summary.ts`, `main.ts`, `tg_commands.ts`, `admin_parts.ts`)**:
  - 실시간 방송 중 `!요약` 호출 시, 방송 시작부터 현재 시점까지의 방송 메타데이터(제목, 방송 시간, 채팅 화력, 하이라이트 명장면)를 기반으로 초경량 저지연 Gemini AI(`gemini-3.5-flash-lite`, `gemini-3.8-flash`)를 활용해 3문장 내외의 자연스러운 방송 하이라이트 요약본 생성.
  - **후원 내역 완전 제외**: 요청에 따라 도네이션/후원 내역은 요약 프롬프트 및 결과 문맥에서 일체 배제.
  - **10분 쿨다운 및 스마트 캐싱**: 10분 이내 재호출 시 Gemini API를 중복 호출하지 않고 기존 요약을 반환하며, 말미에 `(다음 요약: X분 X초 뒤)` 잔여 시간 표기 (`SUMMARY_COOLDOWN_KEY`).
  - **방종(오프라인) 상태 요약 지원**: 현재 방송 중이 아닐 때도 가장 최근 완료된 방송 데이터를 기반으로 지난 방송 요약을 끊김 없이 제공.
  - **안전한 폴백 (Fallback)**: Val Town 환경 변수에 `GEMINI_API_KEY`가 없거나 API 지연/오류 발생 시 팩트 데이터 기반 규칙형 요약으로 즉각 대체하여 장애 방지.
  - **텔레그램 및 전용 API 지원**: 텔레그램 `/요약`, `/summary` 명령어 및 `GET /api/summary` (`?force=1` 지원) 엔드포인트 신설.
- **나이트봇 명령어 설정 UI 강화 (`admin_parts.ts`)**:
  - 관리자 페이지(`/admin`)의 [설정] ➔ [채널 설정]의 `!참여` 바로 밑에 `!수맘` 및 `!요약` 명령어를 추가하고, 복사 및 "Nightbot에 적용" 원클릭 API 연동 버튼 제공.

## [2.3.2] - 2026-10-28

### Changed
- **도배 자동 채금 기준 복원 (`ytchat.ts`)**: 1분 내 동일/유사 문장 5회 반복 시 5분 채금 적용 (`YT_SPAM_THRESHOLD=5`).
- **시청자 신고 자동 채금 및 3차 영구 숨김 고도화 (`ytchat.ts`, `report.ts`, `announce.ts`)**:
  - 서로 다른 시청자 3명 이상 신고 누적 시 기본 10분씩 누적 채금 (`YT_REPORT_TIMEOUT_SEC=600`, 1차 10분, 2차 20분).
  - **신고 대상자 채금 후 만료 시 신고자 초기화**: 대상자가 채금을 받은 뒤 채금 시간이 만료되면 해당 대상자의 신고자 목록이 자동 초기화되어, 이후 다시 분탕 행위를 할 경우 기존 신고자가 다시 `!신고`를 접수할 수 있도록 개선 (1인당 방송 내 최대 신고 상한 10명으로 상향).
  - **1인당 방송 내 신고 상한 상향 (`report.ts`, `ytchat.ts`)**: `YT_REPORT_MAX_PER_USER` 기본값을 5명에서 **10명**으로 상향.
  - **3차 누적 시 자동 유튜브 숨김(/ban)**: 동일 대상이 3차 제재 단계에 도달하면 단순 타임아웃이 아닌 **채널에서 사용자 영구 숨김(/ban, permanent)** 처리가 자동으로 발동.

## [2.3.1] - 2026-10-26

### Changed
- **도배 자동 채금 기준 완화 (`ytchat.ts`)**:
  - 1분 내 9자 이상 동일/유사 문장 반복 감지 기준을 **5회에서 10회로 완화** (`YT_SPAM_THRESHOLD=10`). 흥분 상태의 시청자 리액션이 억울하게 채금되지 않도록 도배 허용 폭 확대.
- **서버 종합 진단 API에 채금 이력 추가 (`main.ts`)**:
  - `GET /api/diag`의 `audit.recentBans`에 최근 7일 내 채금/타임아웃 적용 이력(채널 ID, 표시명, 채금 유형, 지속시간, 만료여부)을 노출하여 관리 편의성 강화.

## [2.3.0] - 2026-10-25

### Added
- **스택 자동 적립 제외 금액 추가 (15만 원, 30만 원, `donation.ts`)**:
  - 기존 3만 원에 더해 **150,000원**(먹지마 10배수) 및 **300,000원**(금연 25배수/먹지마 20배수) 후원을 `DONATION_EXCLUDED_AMOUNTS`에 추가하여 스택 자동 적립에서 완전 제외(단가 미적립 처리).
- **🚫 단시간 동일/유사 문장 도배 감지 및 자동 5분 채금 (`ytchat.ts`, `announce.ts`)**:
  - 특정 시청자가 1분 이내에 9자 이상 동일/유사(80%+) 문장을 5회 이상 반복 시 자동으로 **5분 채팅 금지(타임아웃)** 적용.
  - **방송 응원/연호 오차단 완전 방어**: 8자 이하 짧은 단어(`누구업 누구업`, `수혁업`, `대박`, `나이스`), 순수 초성(`ㅋㄹㅇ`, `ㅅㅅ`, `ㄲㅂ`, `ㄷㄷ`), `~업` 연호, 단순 웃음(`ㅋㅋㅋㅋ`), 명령어(`!출석`, `!참여`), 이모지 전용 반응 및 화이트리스트 사용자는 도배 감지에서 무조건 제외.
  - Levenshtein 거리 및 문장부호/말미 숫자 우회 방어(`isDuplicateOrSimilar`)가 적용되어 살짝 변형한 도배도 정밀 감지.
  - 채금 적용 시 텔레그램으로 `⛔ 자동 채금 (도배 감지)` 경보 및 도배 내용 상세 알림 발송.

## [2.2.0] - 2026-10-23

### Added
- **🎯 깜짝 스피드 퀴즈 (`engagement.ts`, `tg_commands.ts`, `ytchat.ts`)**:
  - 텔레그램 `/quiz [정답] [질문]`으로 시작. 유튜브 실시간 채팅 및 나이트봇(`!정답`)에서 0.1초 단위로 선착순 1등 감지.
  - 최초 정답자 감지 즉시 텔레그램 알림 발송 및 퀴즈 자동 마감 (`/quizend`).
- **🏆 출석체크 & 결산 채팅 활력왕 명예의 전당 (`engagement.ts`, `announce.ts`)**:
  - 시청자 `!출석` (또는 `!출첵`) 시 일자별 출석 번호 실시간 부여 ("15번째 출석 완료!").
  - 방송 중 작성자별 메시지 수 집계 → 방송 종료 결산 리포트에 `🥇 오늘 출석 1등` 및 `💬 오늘 채팅 활력왕 Top 3` 자동 박제.
- **🎰 OBS 시청자 즉석 추첨기 / 룰렛 (`engagement.ts`, `main.ts`, `tg_commands.ts`)**:
  - 시청자 `!참여 [내용]` (또는 `!응모`)으로 실시간 1인 1참여 풀 수집.
  - OBS 브라우저 소스 오버레이(`/draw` or `/overlay/draw`): 평상시 배지 안내, 텔레그램 `/drawpick` 추첨 시 화면에서 화려한 룰렛 회전 및 폭죽 이펙트와 함께 당첨자 팝업 연출.

## [2.1.0] - 2026-10-23

### Added
- **하이라이트 액기스 4단계 태그 및 스마트 씬 병합 (`ytchat.ts`, `tg_commands.ts`)**:
  - `💥 초대박 폭발`(30초당 35개 이상), `🔥🤣 폭발+빵터짐(콤보)`(화력 급증 + 웃음 65% 이상), `🔥 채팅 폭발`(28개 이상), `😂 빵터짐`(웃음 65% 이상, 16개 이상) 4단계 자동 분류.
  - 1분 이내 연속 하이라이트를 하나의 씬으로 묶고, 피크 시각·누적 메시지 수·지속 시간(`약 N분 지속`)을 자동 산출.
  - 텔레그램 카드(`/하이라이트`)에서 방송 `videoId`가 있을 때 클릭 가능한 유튜브 타임스탬프 링크(`[H:MM:SS](https://youtu.be/{videoId}?t={sec})`) 생성.

### Changed
- **장시간 방송 하이라이트 초반부 보존 (FIFO → 화력 점수 기반 보존, `ytchat.ts`)**:
  - 기존 100개 초과 시 가장 오래된 앞부분부터 삭제(`shift()`)하여 11시간 이상 장시간 방송 시 0~4시간 초반부의 명장면이 지워지던 문제 해결.
  - 화력 점수(`score`) 기반으로 최하위 버킷부터 정리하도록 개선하여, 방송 초반의 초대박 명장면이 끝까지 100위 안에 보존됨.
- **채팅 화력 기준 상향 및 액기스 압축 (`ytchat.ts`)**:
  - 일반 폭발 기준 `20개` → `28개 이상`, 웃음 지분 `60%` → `65% 이상`으로 상향하여 평상시 일상 대화(8~25개)를 필터링하고 진짜배기 순간만 선별.
- **VOD 댓글 서식 정제 (`ytchat.ts`)**:
  - 상단 제목 `📺 오늘 방송 하이라이트 타임라인`으로 통일, `[약 1분 지속]`, `[약 2분 지속]` 등 자연스러운 분 단위 반올림 표기 적용.
- **`!신고` 무응답 처리 및 1인 1회 카운트 보장 (`report.ts`, `ytchat.ts`)**:
  - 대상 닉네임 앞에 `@`가 없는 경우 에러 메시지를 출력하지 않고 무응답(조용히 무시) 처리.
  - 동일 신고자가 동일 대상에게 중복 신고 접수 시 카운트되지 않도록 1인 1회 제한 적용.

## [2.0.0] - 2026-10-23

### Added
- **`!신고`(폴리스) 기능 정식화 (`report.ts` 신설 + 관리자 화면)**: Nightbot `!신고 <내용>` → 👮 텔레그램 긴급 알림.
  - **피신고자 보호 대상(화이트리스트)**: 관리자 화면·텔레그램에서 동적으로 추가·삭제. `YT_REPORT_IGNORE`(환경변수)와 **합쳐서** 적용(env는 상시 기본, 화면은 추가 관리). 화이트리스트에 든 사람은 **신고 대상이 될 수 없음**(신고는 할 수 있음 — 화이트↔블랙 분리).
  - **신고자(블랙리스트)**: 악용 신고자를 env·텔레그램(`/black`, `/blacklist`)으로 차단.
  - **관리자 police 대시보드 탭**: 신고 이력 조회·관리, `/reports reset [대상]`·`/police reset`.
  - **데이터 통일**: `report.ts` ↔ `ytchat_reports` 공유로 `/reports`와 알림 카드가 같은 데이터. Nightbot↔YouTube 채팅 **신고자 교차 중복 제거**(같은 사람 1명으로).
  - 명령 정리: 구 `/singo` 제거 → `/police`(폴리스). 닉네임 대소문자 보존(표시용) + 대소문자 무시 매칭.

### Changed
- **전 파일 버전 2.0.0 통일**: 위 폴리스 기능 추가 커밋들이 `report.ts`만 올려 생긴 버전 헤더 불일치(42개 1.9.12 / 2개 2.0.0)를 한 버전으로 정리.

## [1.9.12] - 2026-10-22

### Added
- **`!신고` 악용 방지 (`ytchat.ts`)**: 장난·도배 신고를 거르는 4중 방어.
  - ② 보호 대상 목록 `YT_REPORT_IGNORE`(쉼표 구분)에 든 이름은 신고해도 무시. 자기 자신(표시 이름) 신고도 무시.
  - ③ 신고자별 대상 수 상한 `YT_REPORT_MAX_PER_USER`(기본 5) — 한 사람이 한 방송에서 신고할 수 있는 서로 다른 대상 수 제한.
  - ④ `parseReport` 형식 검증 — 한 글자·링크/도메인·또 다른 명령 모양의 대상은 무시.
  - (① 운영: `YT_REPORT_MIN`을 올리면 서로 다른 N명이 신고해야 알림. 자동 채금은 계속 `YT_AUTO_TIMEOUT`로 옵트인.)

## [1.9.11] - 2026-10-22

### Changed
- **하이라이트 보관 수 60 → 100 (`ytchat.ts`)**: 한 방송에서 기록·표시하는 하이라이트(`MAX_HIGHLIGHTS`)를
  최대 100개로 늘림. 긴 방송에서 뒷부분 하이라이트가 밀려 사라지던 것을 완화. (VOD 댓글·`/하이라이트` 동일 적용)

## [1.9.10] - 2026-10-22

### Added
- **방송 종료 후 VOD 에 하이라이트 타임라인 자동 댓글 (`ytchat.ts`, `youtube_mod.ts`, `announce.ts`)**:
  `YT_VOD_COMMENT=1` 이면 방송이 끝날 때(종료 알림 시점) 그날 채팅 하이라이트를 다시보기 영상에
  `commentThreads.insert` 로 댓글 1회 작성. 영상 설명 편집(`videos.update`, 주인 계정 필요)과 달리
  댓글은 **스패너(모더레이터) 계정**(force-ssl)으로 가능. 댓글 속 `H:MM:SS` 는 유튜브가 클릭 이동 링크로 만든다.
  영상당 1회만 시도(중복·매분 재시도 방지), 성공/실패 텔레그램 알림. 기본 꺼짐(옵트인), 영상에 댓글 허용 필요.

## [1.9.9] - 2026-10-22

### Added
- **시청자 신고 3회 누적 시 자동 5분 채금 (`ytchat.ts`, `announce.ts`)**: `YT_AUTO_TIMEOUT=1` 이면
  `!신고 대상` 이 서로 다른 `YT_REPORT_TIMEOUT_AT`명(기본 3) 누적될 때 `YT_REPORT_TIMEOUT_SEC`초(기본 300=5분)
  채금. 기존 `banUser("timeout")` 경로 재사용(닉네임→채널 해석). 대상당 1회만 시도, 결과/실패 텔레그램 알림.
  기본 꺼짐(라이브 채팅에 쓰는 유일한 동작, 옵트인).

## [1.9.8] - 2026-10-22

### Added
- **시청자 신고 `!신고 대상` → 텔레그램 알림 (`ytchat.ts`)**: 누가(신고자 이름)·누구를(대상) 표기.
  신고자 중복 제거 후 `YT_REPORT_MIN`명(기본 1) 넘으면 1회성 알림, 더 쌓이면 재알림. `/신고목록`(`/reports`).
- **후원 목표 바 바로가기 (`ui.ts`)**: 방송 화면 설정 페이지에 `/admin/goal` 링크 추가.
- `notifyAlert`(이벤트 토글과 무관한 1회성 텔레그램 전송) 추가.

## [1.9.7] - 2026-10-21

### Added
- **채팅 투표·명령 통계·모더레이션 신고 (읽기 전용) (`ytchat.ts`)**: `/투표 질문 | 보기1 | 보기2`(채팅에 번호 투표,
  1인 1표)·`/투표끝`, `/채팅통계`(`!명령` 집계), `YT_MOD_ENABLED=1` 시 링크·금지어(`YT_MOD_BANNED`)·도배 감지 신고.
  모두 YouTube 에 쓰지 않음.

## [1.9.6] - 2026-10-21

### Added
- **YouTube 라이브 채팅 리더 + ㅋㅋㅋ 하이라이트 타임라인 (`ytchat.ts`, `youtube_mod.ts`)**: `YT_CHAT_ENABLED=1` 시
  run-due(1분)마다 방송 중일 때 `liveChatMessages.list` 1회 폴링(읽기). 30초 버킷으로 폭발·빵터짐 구간을 감지해
  `/하이라이트` 타임라인(방송 시작 기준 시각, VOD 챕터용).

## [1.9.5] - 2026-10-21

### Added
- **후원 목표 바 오버레이 (`goal.ts`)**: `/goal?ch=` OBS 투명 오버레이(오늘 후원/목표 진행 바, 10초 갱신),
  `/api/goal`(공개 JSON), `/admin/goal`(목표 금액 설정). 진행도는 오늘 후원 합계, 목표는 채널별 상시 설정.

## [1.9.4] - 2026-10-21

### Added
- **스택 마일스톤 자동 축하 (`stack.ts`)**: `추가` 로 `STACK_MILESTONE_STEP`(기본 10)의 배수를 넘으면
  채팅 답변이 `🎉 흡연 10 달성!` 로 바뀐다. (0 이면 끔)

## [1.9.3] - 2026-10-21

### Added
- **방송 결산 리포트 (`announce.ts`)**: 방송 종료 감지 시 오늘 후원 건수·합계·적립 항목·스택·방송 시간을
  텔레그램 "방송 결산" 카드로 발송.

## [1.9.2] - 2026-10-21

### Security
- **레이트리밋 차단 인스턴스 간 공유 (`core.ts`, `ops.ts`)**: 공개/명령 속도 제한의 "차단"을 로그인 차단과 같은
  방식으로 blob(`ops_rate_blocks`)에 공유(`syncRateBlocks`, checkHealth 주기). 계수는 인스턴스별 유지.

### Tests
- 텔레그램 카드 렌더링 규약 테스트 + 카드 파일(`tg_commands`·`integrity`·`announce`)에 직접 HTML 태그 금지 가드.

## [1.9.1] - 2026-10-20

### Fixed
- **보안 경보 폭주·blob 누적 방지 (`notify.ts`)**: 침입 경보 중복 억제를 IP 기준으로, 전체 상한 추가,
  영구 저장 대신 1회성 전송. (`?ch=` 변조로 쿨다운 우회·`ALERTS` 누적 문제 해결)
- **레이트리밋이 채팅·후원을 막지 않게 (`core.ts`, `main.ts`)**: `/api/donation` 면제, Nightbot 명령은
  채널+유저 기준으로 제한.
- **텔레그램 `/감사`·`/help` 표시 수정**: 카드 줄의 직접 `<code>`·`<b>` 태그가 글자로 보이던 것(백틱/`**` 로 교체),
  `/help` 섹션 간 빈 줄 간격, 저작권 안내 문구 정리.

### Changed
- 전 파일 버전 헤더를 하나로 통일(1.9.x).

---

## [1.9.0] - 2026-10-19

### Changed
- **Val Town 에는 로더만 올리고 실제 코드는 비공개 저장소에 둔다 (`valtown/`, `deploy-valtown.yml`)**:
  무료 계정 val 은 공개라 코드가 그대로 보였다. 배포할 때 `main.ts` · `excel.ts` · `cron.ts` 를 각각 JS 번들로
  묶어 비공개 저장소의 `dist` 브랜치에 커밋하고, Val Town 에는 같은 이름의 작은 로더만 올린다.
  로더는 `GITHUB_TOKEN`(Contents 읽기 전용)으로 번들을 받아, 배포 때 기록한 SHA-256 과 같을 때만 실행한다.
  받은 번들은 Val Town blob(`loader_bundle_*`, 백업 대상 아님)에 캐시해 GitHub 장애 때도 이어서 돈다.
  로딩에 실패하면 HTTP 는 503 + `Retry-After` (투네이션 중계기가 다시 보냄), 크론은 오류로 남는다.
- **코드 무결성 검사 (`integrity.ts`)**: 로더로 실행 중이면 소스 파일 대신 로더가 확인한 번들 해시로 판정한다.

### Removed
- `pull-from-valtown.yml`: Val Town 에 원본 코드가 없으므로, 가져오면 로더가 소스를 덮어쓰는 PR 이 만들어졌다.

### 배포 전 할 일
- Val Town 환경 변수 `GITHUB_TOKEN` 을 먼저 넣을 것 (`.github/SYNC.md` "처음 한 번 설정").

### Tests
- `loader_test.ts`: 번들 실행·캐시 저장, 해시 불일치 거부, 토큰 없음, GitHub 오류 후 재시도, 캐시 사용·변조된 캐시 무시·지난 캐시 정리, 무결성 번들 판정.

---

## [1.8.4] - 2026-10-16

### Fixed
- **`!호출` 동시 요청 시 알림 중복 (`call.ts`)**: 쿨다운 확인과 기록 사이에 잠금이 없어, 같은 대상을
  거의 동시에 부른 두 요청이 둘 다 "쿨다운이 지났다"고 보고 둘 다 텔레그램 알림을 보냈다.
  확인+기록을 `withBlobGuard` 안에서 한 번에 처리해 한쪽만 통과시키고, 알림 전송은 잠금 밖에서 한다.

### Tests
- 회귀 테스트 `call_test.ts` 추가: 같은 대상 동시 호출 시 알림 1회·쿨다운 1회 기록, 남은 시간 안내, 쿨다운 경과 후 재호출, 미등록 대상 사용법 안내.

---

## [1.8.3] - 2026-10-16

### Security
- **클라이언트 IP 를 `cf-connecting-ip` 로만 판단 (`core.ts`)**: `loginClient()` 가 쓰던 fallback 헤더
  `x-real-ip` · `x-forwarded-for` 를 뺐다. 이 둘은 보낸 쪽이 넣을 수 있고 Cloudflare 가 지우지 않아서
  (XFF 는 오히려 앞에 끼워 넣는다), 꾸민 IP 로 IP별 로그인 제한을 피하거나 관리자 IP 로 10번 틀려
  10분 잠글 수 있었다. Cloudflare 가 항상 덮어쓰는 `cf-connecting-ip` 만 믿고, 없으면 `unknown`
  (전역 분당 60회 한도로는 계속 막힌다).

### Tests
- 회귀 테스트 `core_test.ts` 추가: `loginClient` 가 `cf-connecting-ip` 만 읽고 위조 가능한 헤더는 무시한다.

---

## [1.8.2] - 2026-10-16

### Fixed
- **배지 자리도 백업 (`ops.ts`)**: `BACKUP_PREFIXES` 에 `monitor_pos_` 를 넣었다. 끌어 옮긴 방송 화면 배지 자리가 백업에서 빠져 복원하면 사라졌다.
- **복원해도 짧은 주소 유지 (`ops.ts`)**: `monitor_tokens` 를 백업 값으로 덮어쓰지 않고 `channel_keys` 처럼 지금 값을 지킨다.
  지금 짧은 주소가 있는 채널은 지금 토큰 그대로, 없는 채널만 백업 토큰을 넣는다. (지금 다른 채널이 쓰는 토큰·모양이 틀린 토큰은 넣지 않음)
  새로 만들어 막아 둔 예전 `/m/<토큰>` 주소가 옛 백업 복원으로 다시 살아나던 문제.
- **`.vtignore` 테스트 목록 (`.vtignore`)**: 파일 이름을 하나씩 적던 목록을 `*_test.ts` 패턴으로 바꿨다.
  (vt 는 `.vtignore` 를 `.gitignore` 문법으로 읽는다) 목록에 없던 `restore_sqlite_test.ts`·`restore_transaction_test.ts` 가 Val Town 에 올라가던 문제,
  저장소에 없는 테스트 이름이 남아 있던 문제를 함께 정리했다.

### Tests
- 회귀 테스트 `ops_backup_test.ts` 추가: `monitor_pos_` 백업 범위, 복원 시 지금 토큰 유지·예전 토큰 차단·중복/잘못된 토큰 거르기·지금 토큰이 없을 때 백업 토큰 복원.

---

## [1.8.1] - 2026-10-16

### Security
- **방송 화면 배지 자리 저장 권한 (`monitor_drag.ts`)**:
  - `POST /api/monitor-pos` 에 채널 이름(`channel`)으로 저장하려면 관리자 로그인이 필요하다.
    (`sameOrigin()` 은 `X-Requested-With` 헤더만 넣으면 통과해서, 채널 이름만 알면 누구나 생방송 배지 좌표를 덮어쓸 수 있었다)
  - 로그인 없는 저장은 짧은 주소 토큰(`m`)으로만 받는다. 401 응답에는 `WWW-Authenticate` 를 붙이지 않아 방송 화면에 로그인 창이 뜨지 않는다.
  - 회귀 테스트 `monitor_drag_test.ts` 추가. (`.vtignore` 에 추가해 Val Town 에는 올리지 않음)

### CI
- **테스트 통과 후에만 배포 (`deploy-valtown.yml`)**: 배포 job 앞에 테스트 job 을 두고 `needs: test` 로 묶었다.
- **06시 Val Town 동기화를 PR 로 (`pull-from-valtown.yml`)**: `main` 에 바로 push 하지 않고 `vt-sync/pull` 브랜치로 PR 을 올린다.
  배포가 실패해 Val Town 에 예전 버전이 남아 있어도 GitHub 최신 코드를 덮어쓰지 않는다.

---

## [1.8.0] - 2026-10-16

### Security & Hardening
- **CSRF / Same-Origin Defense Enhancement (`core.ts`)**:
  - 브라우저 메타데이터 헤더 `Sec-Fetch-Site: cross-site` 감지 시 즉시 요청 거부.
  - 관리자 전용 커스텀 헤더(`X-Requested-With: aguking-admin`) 검증 지원으로 CSRF 보호 이중화.
- **Distributed Brute-force Login Defense (`core.ts`)**:
  - Val Town 다중 서버리스 인스턴스 간 로그인 실패 카운터 및 차단 IP 글로벌 동기화.
  - 10회 이상 비밀번호 실패 시 분산 저장소(Blob `ops_auth_failures`)에 차단 목록을 영속화하여 모든 인스턴스에서 즉시 10분간 PBKDF2 계산 없이 차단.
- **Sanitized Backup Export (`ops.ts`)**:
  - `GET /admin/backup?safe=1` 파라미터 및 `sanitizeBackup` 함수 추가.
  - 제3자 공유 또는 외부 보관 시 민감 정보(`channel_keys`, `telegram_settings`)를 자동으로 마스킹/제거하여 안전한 백업 파일(`stack-backup-*-safe.json`) 제공.
- **Content Security Policy (CSP) Hardening (`core.ts`)**:
  - `NO_FRAME_HEADERS`에 강화된 CSP(`frame-ancestors 'none'; default-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:;`) 적용으로 클릭재킹 및 악성 스크립트 실행 방어.
- **Security Regression Test Suite (`core_test.ts`)**:
  - `sameOrigin` 헤더 검증, CSP 헤더 유효성, 분산 로그인 IP 차단 복원, `sanitizeBackup` 불변성 및 민감 정보 제거 단위 테스트 추가.

---

## [1.7.0] - 2026-10-16

### Added
- **Direct Headless Health Check (`/health`, `/ping`)**: Nightbot 명령어 및 시청자 채팅창을 거치지 않는 무해한 헬스체크 엔드포인트 신설. (한국 표준시 KST 타임스탬프 적용)
- **Distributed Lock for Donations**: 후원 중복 판정 시 인메모리 채널 락 외에 분산 blob 락(`withBlobMark`)을 이중 적용. 경합 발생 시 `503 Service Unavailable` 및 `Retry-After: 30` 헤더를 반환하여 안전하게 재시도 유도 (`donation.ts`).
- **Fail-Closed Backup and Snapshot Rollback**:
  - 백업 도중 blob/SQLite 읽기 에러 발생 시 불완전한 백업본 생성을 즉각 중단 (`ops.ts`).
  - 복원 전 SQLite 테이블 존재 여부를 읽기 전용으로 사전 검증 (`assertExcelTablesExist`).
  - 복원 도중 실패 시 원래 상태로 복구하는 스냅샷 롤백 트랜잭션 구현 (`runRestoreTransaction`).
- **Stack Engine & Security Unit Tests (`stack_test.ts`)**:
  - 스택 수량 파싱 및 소수점 6자리 반올림 정합성 검증.
  - `constructor`, `__proto__`, `prototype` 등 객체 프로토타입 오염 및 채널/항목 예약어 차단 보안 테스트.
  - 스택 추가, 차감, 0 이하 자동 삭제, 다중 항목, 초기화 생명주기 회귀 테스트.
- **Dedicated Health Monitor Worker (`aguking-health-monitor`)**:
  - Cloudflare Worker 기반으로 1분마다 `/health`를 직접 감시하고, 연속 3회 실패 시 관리자 텔레그램으로 비공개 경보 발송.

### Changed
- **Restore Backward Compatibility**: 구버전 백업 파일 복원 시 알 수 없는 키나 레거시 엔트리를 만나도 에러로 중단되지 않고 안전하게 skip(`ignoredCount`) 처리.
- **Announce Cron Worker Hardening**: `aguking-announce-cron` 실행 방식을 URL 파라미터(`?key=`)에서 `POST + x-announcement-key` 헤더 및 `timingSafeEqual` 방식으로 보안 강화.
- **Version Headers Synchronization**: 프로젝트 내 33개 전체 소스 파일 첫 줄 헤더를 `// 2026.10.16 Ver. 1.7.0`으로 일괄 통일.

---

## [1.6.0] - 2026-10-15

### Added
- **Regression CI & Tests**: GitHub Actions에서 PR 및 main 푸시 시 Deno 회귀 테스트 자동 실행 (`deno-tests.yml`).
- **Donation & Roulette Tests (`donation_test.ts`)**: 후원 단가 분류, 공배수 우선 규칙, 제외 금액(30,000원), 룰렛 결과 매핑 검증.
- **KST Boundary Tests (`core_test.ts`)**: KST 오전 06:00 방송일 경계 및 자동 초기화 설정 안전성 테스트.

### Fixed
- **Fail-Closed on Telegram Link Errors**: 텔레그램 연결 대상, 연결 번호, 연결 확인 기록 읽기 실패 시 빈 값으로 대체하지 않고 중단.
- **Fail-Closed on Reset Config Errors**: 매일 초기화 채널 설정이 손상되었거나 읽기 실패 시 기본 채널로 대체하지 않고 실행 중단 및 관리자 알림 발송.

---

## [1.5.0] - 2026-10-12

### Added
- **Roulette Result Integration**: 룰렛 후원 처리 모드(`ROULETTE_LIVE=on`) 및 텔레그램 룰렛 결과 알림 옵션 추가.
- **Donation Reply Accumulation Display**: 후원 채팅 답장 시 이번 변동 수량과 전체 누적 수량을 함께 출력.

---

## [1.3.0] - 2026-10-04

### Security & Hardening
- **Channel Key Bypass Fix**: `constructor`, `__proto__` 등 객체 프로토타입 예약어 차단 및 `ownValue`/`Object.hasOwn` 적용.
- **API Secret Isolation**: `STACK_API_SECRET` 공용 키로 개별 API 키를 대체하던 방식 폐기.
- **PBKDF2 Password Enforcement**: 관리자 비밀번호를 `pbkdf2$` 형식으로만 허용하고 IP 기반 로그인 시도 제한 적용.
- **Telegram Admin Authorization**: 텔레그램 변경 명령 및 알림 버튼 조작 권한을 관리자로 제한.
- **CSV Injection Prevention**: 엑셀 및 스택 CSV 내보내기 시 수식 기호(`=`, `+`, `-`, `@`) 주입 방지.
- **Clickjacking Prevention**: 관리자 화면 및 로그인 화면에 iframe 차단 헤더 (`X-Frame-Options: DENY`, `frame-ancestors 'none'`) 적용.
- **Strict Concurrency Locking**: 스택 락 미획득 시 덮어쓰지 않고 `LockBusyError` 및 503 반환.

---

## [1.0.0] - 2026-09-30

### Initial Unified Release
- Val Town 파일 80,000자 제한 대응을 위한 단일 기능별 파일 분할 아키텍처 확립.
- 스택 장부 엔진(`stack.ts`), 메인 라우터(`main.ts`), 엑셀 장부(`excel.ts`), 텔레그램 알림(`notify.ts`) 통합.
- 06:00 KST 일일 초기화 크론 및 방송용 모니터 UI 구축.
