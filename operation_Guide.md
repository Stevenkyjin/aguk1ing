# aguk1ing 나이트봇 운영 가이드

운영자는 나이트봇 채팅 명령어를 기본 OFF로 유지하고, 필요한 기능만 환경변수로 활성화합니다. 이 가이드는 설정, HTTP와 cron 구성, 테스트 판독, 배포 후 점검, 장애 복구에 사용합니다.

문서 점검일은 2026년 11월 19일 KST입니다. 소스 정책의 기준 커밋은 `d4c14c94bbf4366033238dcf0d495acd72de2228`입니다. **Production의 실제 ON 또는 OFF 상태는 적용 환경변수와 배포 커밋, 등록 URL의 응답을 함께 확인한 뒤 판정합니다.** 아래 소스와 CI 결과는 정책 패치 및 기존 가이드의 확인 기록이며, 현재 배포 상태를 뜻하지 않습니다.

# 운영 정책과 확인 상태

| 항목 | 근거와 확인 범위 | 현재 운영 판단 |
| --- | --- | --- |
| PR #69와 기본 OFF | 정책 패치에 2026년 11월 17일 09시 25분 36초 KST 병합 및 두 플래그의 기본 OFF가 명시됨 | 소스 정책 확인. Production 적용은 미확인 |
| 병합 후 Deno tests | 정책 패치에 실행 43987524507의 test 작업과 타입 검사 및 회귀 테스트 success가 명시됨 | 해당 커밋의 CI 기록이며 배포 성공 증거는 아님 |
| Preview 기능 점검 | 2026년 11월 11일 대화에서 사용자가 로그인 후 금액 추가, 새로고침 유지, 되돌리기의 정상 작동을 확인 | 당시 Preview의 사용자 확인. 현재 Production 결과로 확대하지 않음 |
| Preview 재배포와 DB | 같은 대화의 당시 답변에 두 프로젝트 재배포, Stack 상태와 Excel 조회 및 DB 접근 정상, 오류 로그 없음으로 기록 | 과거 점검 기록. 현재 배포와 DB 상태는 미확인 |
| Production 환경변수 삭제 | 같은 대화에서 Production 전용 ADMIN_ACCOUNTS와 STACK_URL 삭제를 사용자가 완료했다고 응답. Preview는 유지 | 과거 삭제 이력 확인. 현재 설정과 복구 필요 여부는 재점검 |
| YouTube와 Nightbot 재연결 | 당시 백업에 OAuth 토큰이 없어 재연결이 후속 작업으로 남음 | 현재 연결과 토큰 유효성 미확인 |
| Production 배포와 cron | 현재 배포 SHA, 두 플래그 적용값, 도메인 연결, 등록 URL 응답 및 예약 실행 증빙 없음 | 운영 확인 대기 |
| 문서 PR #70 | 기존 가이드에 2026년 11월 18일 open 및 미병합으로 기록 | 현재 병합 상태 미확인 |

[PR #69](https://github.com/Stevenkyjin/aguk1ing/pull/69) · [병합 후 테스트](https://github.com/Stevenkyjin/aguk1ing/actions/runs/43987524507) · [문서 PR #70](https://github.com/Stevenkyjin/aguk1ing/pull/70)

투네이션, OBS, 06시 초기화, 1분 공지, 채금, VOD 하이라이트와 결산 카드의 ON 표시는 2026년 11월 14일의 기존 복구 기록입니다. 이 기록만으로 현재 정상 가동을 확정하지 않습니다. 채팅 플래그 변경으로 다른 기능을 일괄 변경하지 않습니다.

`!수맘`, `!수맘시청`, `!내시청`, `!내기록` 및 VOD 수맘 댓글의 제외 정책은 유지합니다. 채팅 플래그를 1로 설정해도 제외 기능의 복구 절차로 사용하지 않습니다. [정책 패치](https://chatgpt.com/library?file_id=libfile_99bd1645c9448191b7d24a6e6afd8ada&account_id=38b5c222-3f12-400b-a201-fcd7e4c01cfd)

## 기존 가이드 대비 보완 사항

| 점검 영역 | 기존 가이드 내용 | 이번 보완과 남은 확인 |
| --- | --- | --- |
| HTTP와 채팅 정책 | main 및 excel의 역할, 라우팅, 기본 OFF와 무음 범위 포함 | 유지. 실제 등록 URL과 처리 프로젝트를 연결하는 점검표 추가 |
| 환경변수 | 두 플래그와 프로젝트별 확인 절차 포함 | Preview와 Production의 구분, 과거 삭제 완료 이력, 필요한 기능별 변수 확인표 보완 |
| 배포 후 검증 | Ready, 조회, 인증, 로그, 예약 작업 체크리스트 포함 | 사용자 확인과 당시 답변의 점검 기록 구분. 현재 운영 완료 판정 기준 추가 |
| cron | 일일 초기화와 Cloudflare 공지를 구분 | 실행 주체와 대상, 예정 시각과 실제 결과를 함께 남기도록 보완 |
| 오류 복구 | 채팅 중지, 배포 복구, 데이터 복원 절차 포함 | 되돌리기와 이력 삭제의 차이, 코드와 설정 및 데이터의 복구 범위 명확화 |
| 근거의 시점 | 일부 확인 상태가 현재형으로 표현됨 | PR 상태와 Preview 결과를 과거 기록으로 한정. 미검증 운영 항목은 미완료 유지 |

# 파일 역할과 HTTP 구성

| 파일 | 역할 | 운영 시 확인할 점 |
| --- | --- | --- |
| main.ts | 메인 HTTP 요청, 관리자 화면, 스택 API, Nightbot 명령어, 후원 및 외부 연동 경로 처리 | NIGHTBOT_CHAT_COMMANDS_ENABLED, 인증과 채널 잠금, 저장소 연결 |
| excel.ts | 게스트 후원 장부, 합계와 변동 이력, 관리자 기능, 엑셀 채팅 요청 처리 | EXCEL_CHAT_COMMANDS_ENABLED, 장부 DB, API 키와 관리자 인증 |
| cron.ts | 매일 06시 KST의 스택 자동 초기화 실행 | 대상 채널, STACK_URL, STACK_API_SECRET, 실행 시간과 재시도 로그 |
| vercel/entry.ts | Vercel 요청을 메인, 엑셀, cron으로 분기 | APP_ENTRY와 경로별 인증 |
| scripts/build-vercel.mjs | APP_ENTRY에 맞는 Node 24 번들 및 Vercel 출력 생성 | main 또는 excel만 허용, 기본 main |

HTTP 역할과 빌드 분기는 위 기준 커밋에 대한 기존 가이드의 소스 확인 기록입니다. 실제 운영 프로젝트의 `APP_ENTRY`, 배포 SHA, Nightbot 등록 URL을 대조해야 현재 라우팅을 확정할 수 있습니다.

[main.ts](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/main.ts) · [excel.ts](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/excel.ts) · [cron.ts](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/cron.ts) · [Vercel 진입점](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/vercel/entry.ts) · [빌드 설정](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/scripts/build-vercel.mjs)

## 요청 경로

| 요청 | main 빌드의 처리 | 주의점 |
| --- | --- | --- |
| GET /?ch=채널&q=스택 | 메인 Nightbot 핸들러 | 배포 인증과 채널 잠금 등 선행 검사 후 OFF 분기 |
| /excel/?ch=채널&q= | /excel 접두사를 제거하고 excel.ts로 전달 | q가 빈 값이어도 q 파라미터가 존재하므로 채팅 OFF 조건 대상 |
| /admin | 메인 관리자 화면 | 채팅 OFF와 별도로 인증 유지 |
| /excel/admin | 엑셀 관리자 화면 | 관리자 경로는 엑셀 채팅 OFF 조건에서 제외, 기존 인증 유지 |
| /health 또는 /ping | 메인 상태 확인 JSON | 저장소 전체의 정상 동작 증명으로 단독 사용하지 않음 |
| GET /api/cron | main 빌드에서만 일일 cron 실행 | CRON_SECRET 및 CRON_RESET_ENABLED 조건 필요 |

`APP_ENTRY=excel`인 별도 빌드에서는 루트 경로를 `excel.ts`가 처리하고 `/api/cron`은 404입니다. 통합 main 빌드의 `/excel/` 경로와 별도 Excel 프로젝트 주소 중 **실제 Nightbot 등록 주소가 어느 쪽인지** 확인합니다. 같은 main 프로젝트에서 두 경로를 제공하면 두 채팅 플래그도 그 프로젝트에 설정해야 합니다.

## 환경과 연결 주소

`STACK_URL`은 실제 메인 서버, `EXCEL_URL`은 실제 엑셀 서비스 오리진에 맞춥니다. 저장소의 기존 운영 문서는 `https://agu.thenoir.dev`를 공식 주소로 기록하지만, 현재 도메인과 배포 연결은 운영 점검에서 확인합니다. 과거 `*.val.run` 주소나 `git-migrate` Preview 주소를 그대로 복사하지 않습니다.

2026년 11월 11일 Vercel Setup Status 대화와 기존 가이드에는 두 프로젝트 Preview에 같은 이름의 환경변수 35개와 같은 Turso DB 연결이 기록돼 있습니다. 이는 당시 구성 기록이며 프로젝트 간 자동 동기화나 현재 비밀값 일치를 뜻하지 않습니다. 같은 대화에서 사용자는 Production 전용 `ADMIN_ACCOUNTS`와 `STACK_URL` 삭제를 완료했다고 답했습니다. 현재 Preview 설정을 삭제하거나 Production을 일괄 복사하지 말고, 운영할 프로젝트와 기능에 필요한 항목을 확인합니다.

Vercel의 Deno 어댑터는 `Deno.env.get`을 `process.env`로 연결합니다. 따라서 두 채팅 플래그는 Vercel 환경변수로 제어합니다. Turso 연결에는 `TURSO_DATABASE_URL`과 `TURSO_AUTH_TOKEN`이 필요합니다. 관리자 계정, API 비밀키, KV, OAuth, 텔레그램 설정은 사용하는 기능별로 점검합니다. 비밀값은 이 Page나 점검 기록에 복사하지 않습니다.

[환경변수 어댑터](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/vercel/deno.ts) · [DB 연결](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/vercel/database.ts) · [기존 이전 문서](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/VERCEL_MIGRATION.md)

## 프로젝트별 환경변수 점검표

아래는 필요한 설정을 확인하는 표이며, 현재 적용 완료 목록이 아닙니다. 비밀값 대신 설정 유무와 대상 환경만 기록합니다.

| 구분 | 확인 항목 | 적용 대상과 판정 |
| --- | --- | --- |
| 빌드와 요청 분기 | APP_ENTRY, 배포 SHA, 실제 서비스 URL | main 통합 경로인지 별도 excel 프로젝트인지 확인 |
| 채팅 | NIGHTBOT_CHAT_COMMANDS_ENABLED, EXCEL_CHAT_COMMANDS_ENABLED | 실제 요청 처리 프로젝트에서 각각 확인. 기본 OFF, 선택한 기능만 1 |
| 관리자와 주소 | ADMIN_ACCOUNTS, STACK_URL, EXCEL_URL | 해당 기능에 필요한 대상 환경 설정 확인. Production의 과거 삭제 이력과 대조 |
| DB | TURSO_DATABASE_URL, TURSO_AUTH_TOKEN | 프로젝트별 연결 대상 확인. 같은 변수명만으로 같은 DB나 같은 값으로 판단하지 않음 |
| 일일 초기화 | CRON_SECRET, CRON_RESET_ENABLED, STACK_URL, STACK_API_SECRET | main의 예약 실행 인증 및 실제 스택 호출 대상과 일치 여부 확인 |
| 공지 | ANNOUNCEMENT_CRON_SECRET, Worker의 대상 주소와 일정 | Vercel 일일 초기화와 별도 관리 |
| 기타 연동 | 사용하는 KV, OAuth, 텔레그램 및 API 인증 설정 | 해당 기능의 기존 인증 요구사항과 대조하고 실제 조회로 확인 |

- [ ] 프로젝트별 Production과 Preview를 따로 기록하고, Preview 브랜치별 설정도 확인합니다.

- [ ] 실제 Nightbot 등록 URL별로 처리 프로젝트, APP_ENTRY, 환경, SHA, 필요한 플래그를 연결해 기록합니다.

- [ ] 환경변수 변경 후 대상 환경에 재배포하고 실제 도메인의 배포를 확인합니다.

- [ ] 과거 35개라는 개수만으로 설정 완료를 판정하지 않고 필요한 변수명과 적용 범위를 대조합니다.

# 채팅 명령어 설정

| 환경변수 | 제어 대상 | OFF 설정 | ON 설정 |
| --- | --- | --- | --- |
| NIGHTBOT_CHAT_COMMANDS_ENABLED | main.ts의 채팅 명령어 | 미설정 또는 0 | 1 |
| EXCEL_CHAT_COMMANDS_ENABLED | excel.ts의 비관리자 q 요청 | 미설정 또는 0 | 1 |

두 변수는 독립적입니다. 앞뒤 공백을 제거한 값이 정확히 `1`일 때만 ON입니다. `true`, `false`, `0`, 빈 값은 모두 OFF입니다. 소스 상수를 `true`로 고정하는 과거 복구 지시는 사용하지 않습니다.

## 변경 체크리스트

- [ ] 원하는 상태를 기록합니다. 기본은 두 기능 OFF이며, 활성화가 필요한 대상만 정합니다.

- [ ] 요청을 처리하는 Vercel 프로젝트와 Production 또는 Preview 환경을 확인합니다.

- [ ] 변경 전 두 플래그 값과 현재 배포 SHA를 기록합니다.

- [ ] Settings의 Environment Variables에서 대상 변수만 1 또는 0으로 설정합니다.

- [ ] 별도 Stack과 Excel 프로젝트를 쓰면 각각 확인합니다. Preview의 브랜치별 설정도 확인합니다.

- [ ] 대상 환경에 새로 배포하고 Ready 상태와 배포 SHA를 확인합니다.

- [ ] 조회 요청으로 상태와 본문 크기를 확인한 뒤 실제 Nightbot에서 읽기 명령을 한 번 점검합니다.

- [ ] ON 점검 시 기존 인증과 권한 조건을 확인합니다. Excel 외부 명령에는 유효한 API 키 등이 필요하며, 플래그만으로 권한이 생기지 않습니다.

- [ ] 영구 제외 명령이 계속 차단되는지 확인합니다.

Nightbot OAuth 재연결은 채팅 ON 설정과 별개입니다. 필요한 경우 관리자 봇 화면에서 다시 연결하고, 실제 운영 오리진의 `/oauth/callback/nightbot`, YouTube용 `/youtube/callback`과 공급자 등록 URI가 일치하는지 확인합니다. 이전 Preview 점검 이후 재연결이 완료됐는지는 별도로 확인합니다.

## 무음 응답의 정확한 범위

기본 OFF에서 main의 채팅 핸들러는 명령 실행 전에 HTTP 200과 빈 본문을 반환합니다. Excel은 `q`가 있는 비관리자 경로 요청이 OFF 분기에 도달했을 때 HTTP 200과 빈 본문을 반환합니다. Excel의 관리자 경로와 기존 인증은 유지됩니다.

main에서 `isNightbotQuery(url)`로 판정한 요청의 속도 제한, `LockBusyError`, 최상위 예외는 플래그 ON 여부와 별개로 200과 빈 본문으로 처리합니다. 이 판정은 ch 파라미터가 있고 admin 및 api 경로가 아닌 요청을 기준으로 합니다. 로그와 관리자 알림까지 꺼지는 것은 아닙니다.

**모든 오류가 무음인 것은 아닙니다.** main의 배포 인증 및 채널 잠금 실패는 OFF 분기보다 앞에 있으며 차단 문구가 나올 수 있습니다. Excel은 채널 검증, 저장소 잠금과 DB 준비 등의 선행 처리에서 실패할 수 있고, 외부 장부 잠금 충돌은 503을 반환합니다. 활성화 후 개별 명령이 처리하는 오류도 별도입니다. Nightbot 타이머 자체의 가동, 공지 전송, OAuth, 후원, OBS, 관리자 기능 및 cron 전체의 OFF를 의미하지 않습니다.

# 일일 초기화와 공지 cron

## 06시 스택 초기화

저장소 `vercel.json`의 일정은 `0 21 * * *`이며 UTC 21시는 다음 날 KST 06시입니다. 경로는 `/api/cron`입니다.

Vercel 진입점은 다음 순서로 검사합니다.

1. main 빌드인지 확인합니다. Excel 빌드는 404입니다.

2. GET 요청인지 확인합니다. 다른 메서드는 405입니다.

3. `CRON_SECRET`이 설정돼 있고 `Authorization: Bearer <CRON_SECRET>`와 일치하는지 확인합니다. 실패 시 401입니다.

4. `CRON_RESET_ENABLED`가 공백 제거 후 `1`인지 확인합니다. 아니면 `ok: true, skipped: true, reason: disabled`로 종료합니다.

5. `cron.ts`가 KST 06시 시간대인지 다시 검사하고 자동 초기화 대상 채널을 읽습니다.

6. `STACK_URL/api/stack`에 `x-stack-key: <STACK_API_SECRET>`와 `action: 초기화`, `trigger: daily-reset`을 담은 POST를 보냅니다.

`cron.ts` 자체의 기본값은 ON이지만 **Vercel HTTP 경로는 CRON_RESET_ENABLED=1이 필수**입니다. `STACK_URL` 미설정 시 cron 소스는 과거 Val Town 주소로 대체하므로 Vercel 운영에서는 실제 메인 주소를 명시해야 합니다. [일정](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/vercel.json) · [인증과 분기](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/vercel/entry.ts) · [초기화 로직](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/cron.ts)

## cron 운영 체크리스트

- [ ] main 프로젝트에서 /api/cron 일정이 실제 등록되어 있는지 확인합니다.

- [ ] CRON_SECRET과 CRON_RESET_ENABLED=1 적용을 확인합니다.

- [ ] STACK_URL과 STACK_API_SECRET이 호출 대상과 일치하는지 확인합니다.

- [ ] 관리자 설정의 매일 06시 자동 초기화 대상 채널을 확인합니다.

- [ ] 과거 Val Town 스케줄과 새 Vercel 스케줄이 중복 운영되는지 확인합니다.

- [ ] KST 06시 이후 실행 로그와 대상 채널의 자동초기화 이력을 함께 확인합니다.

- [ ] 실패한 채널의 알림과 재시도 결과를 확인합니다.

네트워크 및 5xx는 최대 3회 시도하며 요청 제한시간은 15초, 시도 사이 대기는 5초입니다. 4xx는 바로 종료합니다. 대상 채널 설정을 읽지 못하면 기본 채널로 대체하지 않고 중단합니다. 소스 주석은 최근 1시간 안의 일일 초기화 중복을 건너뛰는 보호를 설명합니다.

HTTP `ok: true`만으로 초기화 성공을 판정하지 않습니다. OFF나 시간대 불일치로 실제 작업이 생략되거나 내부에서 실패를 기록하고 반환할 수 있으므로 채널별 로그와 이력을 확인합니다. 운영 중 수동 호출은 실제 초기화를 일으킬 수 있어 조회 점검 용도로 사용하지 않습니다.

## 별도 공지와 엑셀 초기화

1분 예약 공지는 기존 구성에서 Cloudflare Workers가 메인의 `/admin/announcement-run-due`를 호출하는 별도 흐름입니다. `ANNOUNCEMENT_CRON_SECRET`, 호출 대상 주소, Worker 일정 및 호출 로그를 확인합니다. 이 일정은 Vercel의 06시 일일 초기화와 구분합니다. 현재 외부 Worker의 실제 배포와 가동 상태는 추가 확인 대상입니다.

Excel의 현재 표 자동 비우기는 별도 로직입니다. 소스 설명상 채널 설정에 따라 06시 이후 첫 요청에서 처리하며 이력과 되돌리기를 유지합니다. 스택의 /api/cron 성공만으로 Excel 초기화까지 성공했다고 판정하지 않습니다.

## 예약 작업 실행 증빙

| 작업 | 구성 기준 또는 과거 기록 | 완료 판단에 필요한 실제 결과 |
| --- | --- | --- |
| 스택 일일 초기화 | main의 GET /api/cron, UTC 21시 및 KST 다음 날 06시 | 배포와 일정 등록, 인증, 대상 채널, 실제 시작 시각, 생략 사유 또는 채널별 초기화 이력 |
| 1분 공지 | Cloudflare Worker에서 메인의 /admin/announcement-run-due 호출 | Worker 배포와 일정, 대상 주소, 인증, 호출 로그 및 공지 처리 결과 |
| Excel 현재 표 자동 비우기 | 채널 설정에 따라 06시 이후 첫 요청에서 처리하는 기존 소스 설명 | 해당 채널 설정, 실제 첫 요청 시각, 표와 이력의 기대 결과 |

- [ ] Vercel과 과거 Val Town 및 Cloudflare에서 같은 작업을 중복 실행하는지 확인합니다. 역할이 다른 공지 작업을 일일 초기화 중복으로 오인하지 않습니다.

- [ ] 예정 시각과 실제 실행 시각을 KST로 기록하고 대상 채널의 결과를 대조합니다.

- [ ] disabled, 시간대 불일치, 인증 실패, 내부 호출 실패를 성공과 구분합니다.

- [ ] 다음 예약 실행을 아직 보지 못했다면 해당 작업은 확인 대기로 남깁니다. 실운영 초기화 호출을 조회 테스트로 실행하지 않습니다.

# GitHub Actions 테스트 확인

1. [Actions](https://github.com/Stevenkyjin/aguk1ing/actions)에서 **Deno tests**를 엽니다.

2. 점검 대상 배포 SHA와 실행의 head SHA가 일치하는지 확인합니다. PR 실행과 main 병합 후 push 실행을 구분합니다.

3. test 작업이 success인지, 아래 두 단계가 모두 success인지 확인합니다.

4. 실패하면 첫 실패 단계의 로그와 파일 및 행 번호를 기록합니다. 수정 후 새 SHA에서 다시 확인합니다.

현재 워크플로는 pull_request 및 main push에서 Deno v2.x로 다음 명령을 실행합니다.

```sh
deno check --allow-import main.ts excel.ts cron.ts
deno test --allow-env --allow-import --allow-net --allow-read *_test.ts
```

[워크플로 원문](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/.github/workflows/deno-tests.yml)

PR #69 병합 후 [실행 43987524507](https://github.com/Stevenkyjin/aguk1ing/actions/runs/43987524507)은 push 이벤트, head SHA `d4c14c94bbf4366033238dcf0d495acd72de2228`, conclusion success입니다. test 작업과 **HTTP·Cron 진입점 타입 검사**, **회귀 테스트 실행** 단계도 success입니다.

Vercel 어댑터 또는 빌드를 변경할 때는 저장소가 제공하는 다음 검증도 별도로 수행합니다.

```sh
npm ci
npm run check:vercel
npm run test:vercel
npm run build
```

APP_ENTRY에 따른 main 및 excel 빌드를 각각 확인합니다. 현재 Deno tests 워크플로에는 위 npm 검증이 포함되어 있지 않으므로 Deno 녹색 표시만으로 Vercel 검증을 대신하지 않습니다. CI 성공은 Production 배포 완료나 실제 OAuth, 저장소, 채팅 정상 작동의 증명이 아닙니다. [검증 명령](https://github.com/Stevenkyjin/aguk1ing/blob/d4c14c94bbf4366033238dcf0d495acd72de2228/package.json)

# 배포 후 점검

## 배포 전 준비

- [ ] 운영 담당자와 장애 시 연락 경로를 정합니다.

- [ ] 대상 프로젝트, 환경, 채널과 도메인을 기록합니다.

- [ ] 변경 전 배포 SHA, 두 채팅 플래그와 cron 상태를 기록합니다.

- [ ] 저장소 백업 또는 복구 지점의 시각과 복원 방법을 확인합니다.

- [ ] 대상 SHA의 CI가 통과했는지 확인합니다.

- [ ] Preview가 운영 DB를 공유하는지 확인하고, 변경 명령 검증은 격리된 데이터에서 진행합니다.

## 배포 직후 확인

- [ ] Vercel Ready와 실제 서비스 도메인의 배포 SHA가 일치합니다.

- [ ] 관리자 인증, Stack 조회, Excel 장부 조회와 DB 접근이 정상입니다.

- [ ] /health 응답과 런타임 오류 로그를 함께 확인했습니다.

- [ ] 실제 Nightbot 등록 URL에 조회 요청을 보내 HTTP 상태와 본문 크기를 기록했습니다.

- [ ] 기본 OFF 정상 경로의 기대값 200 및 0바이트를 확인했습니다.

- [ ] ON을 선택한 기능은 유효한 인증으로 읽기 명령 응답을 확인했습니다.

- [ ] Nightbot 채팅에서 오류 문구가 새로 노출되지 않는지 확인했습니다.

- [ ] 수맘 관련 제외 명령의 차단을 확인했습니다.

- [ ] 필요한 OAuth 연결과 실제 운영 콜백 주소를 확인했습니다.

- [ ] 다음 06시 실행 이후 cron 로그와 자동초기화 이력을 확인했습니다.

- [ ] 공지, 후원, OBS 등 사용 중인 다른 연동에 회귀 문제가 없는지 확인했습니다.

## 운영 완료 판정

소스 정책 확인, CI 성공, Vercel Ready, 당시 Preview 정상 작동은 서로 다른 확인 항목입니다. 실제 운영 완료는 해당 Production 배포의 SHA와 도메인, 필요한 설정, 인증과 조회, 의도한 채팅 응답, 사용하는 연동 및 예약 작업의 결과가 모두 확인된 범위에서만 표시합니다. 사용하지 않는 기능은 사유와 함께 해당 없음으로 기록합니다. 아직 실행 시각이 오지 않은 cron이나 재연결 전 OAuth는 확인 대기입니다.

현재 이 점검에서 Production 배포·HTTP 실응답·환경변수·예약 실행을 직접 검증하지 않았으므로 기존 운영 체크박스는 완료로 바꾸지 않습니다.

## 조회 응답 측정 예시

아래는 Windows PowerShell 예시입니다. 주소는 Vercel 설정과 Nightbot에 실제 등록된 주소로 바꾸고, 허용된 채널을 사용합니다. Excel이 별도 프로젝트라면 `$excelEndpoint`를 그 프로젝트의 실제 루트 주소로 변경합니다. 본문 파일은 현재 폴더에 저장됩니다.

```powershell
$stackOrigin = "https://agu.thenoir.dev"
$excelEndpoint = "https://agu.thenoir.dev/excel/"

curl.exe -sS --max-time 20 "$stackOrigin/health"

curl.exe -sS --max-time 20 -o nightbot-stack-body.txt -w "%{http_code} %{size_download}" --get "$stackOrigin/" --data-urlencode "ch=아구" --data-urlencode "q=스택"

curl.exe -sS --max-time 20 -o nightbot-excel-body.txt -w "%{http_code} %{size_download}" --get "$excelEndpoint" --data-urlencode "ch=아구" --data-urlencode "q="
```

OFF 분기까지 정상 도달하면 각 조회의 기대 출력은 `200 0`입니다. `200 2`와 본문 `""`는 0바이트가 아닙니다. 리디렉션이나 로그인 HTML, 차단 문구가 나오면 올바른 서비스 경로에 도달했는지부터 확인합니다.

빈 응답은 OFF, 속도 제한, 잠금 충돌, 예외 또는 원래 무음인 명령에서도 나올 수 있습니다. **빈 본문만으로 OFF를 확정하지 말고 환경변수, 배포 SHA, 요청 시각의 로그를 대조합니다.** 속도 제한과 예외 유발 시험은 격리된 환경에서 수행합니다.

# 문제 해결과 복구

## 공통 진단 순서

1. 발생 시각을 KST로 기록하고 프로젝트, 환경, 채널, 배포 SHA와 증상을 모읍니다.

2. 실제 요청 URL에서 도메인과 경로, ch 및 q 존재 여부를 확인합니다. 비밀키가 포함된 URL은 가립니다.

3. HTTP 상태, 본문 크기와 로그를 같은 시각으로 맞춰 확인합니다.

4. 최근 변경한 플래그, 배포, 인증 또는 저장소 중 원인을 좁힙니다.

5. 영향이 있는 기능부터 복구하고 같은 조회 점검을 다시 수행합니다.

| 증상 | 우선 확인 | 조치와 완료 기준 |
| --- | --- | --- |
| ON으로 설정했는데 빈 응답 | 값이 true인지, 실제 배포에 1이 적용됐는지, 프로젝트와 환경이 맞는지 | 정확히 1로 설정 후 재배포. 속도 제한과 예외 로그도 확인하고 유효한 읽기 명령 응답 확인 |
| OFF인데 문구가 나옴 | 과거 배포나 다른 호스트, 배포 인증 및 채널 잠금 실패, Excel 선행 오류 | 대상 도메인과 SHA 및 로그 확인. 정상 경로에서 200과 0바이트 재확인 |
| /api/cron 401 | CRON_SECRET 존재와 Bearer 인증 일치 | 실행 주체의 인증 설정 수정. 비밀값은 로그에 남기지 않음 |
| /api/cron 404 또는 405 | APP_ENTRY=excel인지, 메서드가 GET인지 | main 프로젝트의 GET 경로와 스케줄로 수정 |
| cron disabled 또는 초기화 이력 없음 | Vercel의 CRON_RESET_ENABLED=1, KST 06시, 대상 채널, STACK_URL | 설정과 실행 로그 확인. 실제 대상 이력이 남을 때 완료 |
| cron 내부 호출 4xx | STACK_API_SECRET, 호출 주소와 권한 | 인증 또는 주소 수정 후 허용된 시간과 절차로 재실행. 무작정 반복하지 않음 |
| Excel 401 또는 403 | 외부 q 요청의 API 키, 관리자 로그인, 같은 출처 POST | 기존 인증 조건을 충족. 플래그 변경으로 인증 우회하지 않음 |
| Excel 503과 retry 안내 | 장부 복원 또는 변경 잠금 | Retry-After와 작업 상태 확인 후 재시도. 장기 지속하면 실행 로그와 저장소 상태 조사 |
| DB 또는 KV 오류, 5xx | Turso 및 KV 연결, 대상 환경 변수, 접근 권한 | 연결 복구 후 관리자 조회 및 장부 값 확인. 헬스체크만으로 완료 처리하지 않음 |
| OAuth 재연결 실패 | 실제 오리진의 콜백 URI, 계정, 토큰 유효성 | 공급자 등록 URI와 관리자 연결 상태를 맞추고 기능별 점검 |
| Actions 실패 | 첫 실패 단계와 대상 SHA | 원인 수정 후 해당 검사 재실행. 검증된 배포를 유지 |

## 채팅 기능만 긴급 중지

1. 채팅을 처리하는 프로젝트에서 `NIGHTBOT_CHAT_COMMANDS_ENABLED`와 `EXCEL_CHAT_COMMANDS_ENABLED`를 0으로 바꾸거나 제거합니다.

2. 각각의 대상 환경에 재배포하고 실제 도메인이 새 배포를 가리키는지 확인합니다.

3. 정상 조회 경로에서 200과 0바이트를 확인합니다.

4. 오류가 OFF 분기보다 앞에서 발생하거나 즉시 채팅 노출을 멈춰야 하면 Nightbot의 해당 명령 또는 타이머를 일시 중지하고 원인을 해결합니다.

5. 관리자, 후원, OBS, cron의 상태는 별도 점검합니다. 채팅 중지를 전체 시스템 중지로 간주하지 않습니다.

## 잘못된 배포 되돌리기

1. 변경 직전 정상 동작이 확인된 배포와 그 환경변수 기록을 선택합니다.

2. Vercel에서 해당 배포를 복구하거나 검증된 SHA로 새 배포합니다. 선택한 배포의 설정과 현재 프로젝트 설정을 대조하고, 복구 후 실제 적용된 두 플래그와 인증·주소·cron 설정을 재확인합니다. 코드 복구만으로 환경변수까지 원하는 값으로 복원됐다고 간주하지 않습니다.

3. 복구 대상 코드가 PR #69 이전이면 기본 ON 동작으로 돌아갈 수 있으므로 채팅 정책을 별도로 확인합니다.

4. 두 플래그와 cron 상태, 도메인 연결을 다시 점검하고 배포 후 체크리스트를 수행합니다.

5. 코드 되돌리기가 DB 변경까지 되돌리지는 않습니다. 데이터 오류는 장부 이력과 백업을 대조해 별도로 처리합니다.

## 초기화 오류와 데이터 복구

자동초기화가 잘못 실행됐으면 우선 해당 초기화의 시각, 채널과 이후 변경 이력을 확인합니다. 추가 초기화가 발생하지 않도록 관련 스케줄과 채널 설정을 점검하고, 필요한 범위만 중지합니다. Vercel 일일 초기화 중지는 `CRON_RESET_ENABLED=0` 및 재배포로 제어하며, 별도의 이전 스케줄도 확인합니다.

Excel 관리자 이력의 되돌리기는 선택한 변경의 효과를 되돌리는 기능이며, 기록 삭제와 동일하게 취급하지 않습니다. 이후 삭제와 초기화가 있으면 현재 표에 적용되는 효과가 달라집니다. 적용 전 대상 이력과 이후 변경을 확인하고, 적용 후 현재 합계와 기간 합계, 이력 보존을 대조합니다. 스택이나 저장소 전체 복원은 검증된 백업과 기존 관리자 복원 절차를 사용합니다. 운영 DB에 임의로 직접 삭제나 초기화 명령을 실행하지 않습니다.

복구 완료 조건은 의도한 채팅 ON 또는 OFF 상태, 장부와 스택 값, 인증, 오류 로그, 다음 예약 작업 결과가 모두 확인된 상태입니다. 복구한 SHA와 설정, 데이터 복원 범위, 남은 문제를 기록합니다.

# 운영 확인 대기와 기록 양식

아래 항목은 운영 담당자가 실제 설정과 응답으로 완료해야 합니다.

- [ ] Production 두 플래그의 적용값과 실제 배포 SHA

- [ ] Stack과 Excel이 통합 배포인지 별도 프로젝트인지 및 실제 Nightbot URL

- [ ] Production ADMIN_ACCOUNTS와 STACK_URL 등 필수 설정

- [ ] 현재 OAuth 연결 및 토큰 상태

- [ ] Vercel cron의 실제 등록과 CRON_SECRET 인증

- [ ] 이전 스케줄 중복 여부 및 Cloudflare 1분 공지 가동

- [ ] 기본 OFF 응답, 선택한 ON 기능, 영구 제외 명령의 실서비스 결과

- [ ] 백업 복구 지점과 관리자 복원 절차의 유효성

| 기록 항목 | 기입 내용 |
| --- | --- |
| 점검 시각과 담당자 | KST 시각, 담당자 |
| 프로젝트와 환경 | 실제 프로젝트명, Production 또는 Preview |
| 배포 | 배포 URL, SHA, CI 실행 링크 |
| 플래그 | main 값, excel 값, cron 값 또는 미설정 |
| 요청 결과 | 비밀값을 가린 URL, 상태, 본문 바이트, 기대값 일치 여부 |
| 연동 및 예약 작업 | DB 조회, OAuth, cron 및 공지 결과 |
| 복구 | 이전 배포, 변경 내용, 데이터 복원 범위, 재점검 결과 |
| 미완료 | 남은 항목, 담당자, 다음 확인 시점 |

# 근거 자료

- [Library 정책 패치](https://chatgpt.com/library?file_id=libfile_99bd1645c9448191b7d24a6e6afd8ada&account_id=38b5c222-3f12-400b-a201-fcd7e4c01cfd) — nightbot-docs-policy-20261117.patch. 기본 OFF와 무음 범위, Production 확인 대기 정책.

- [나이트봇 문서 패치 작성](https://chatgpt.com/c/6afbe458-a660-83ec-b83d-8c4eaee5fa11) — 소스 및 CI 확인 범위, 두 문서 수정과 PR #70 생성 기록.

- [Vercel Setup Status](https://chatgpt.com/c/6af3b27f-99b8-83ec-97b1-4efdc66fb147) — 당시 Preview 재배포, 환경변수 등록과 DB 접근 점검, OAuth 재연결 후속 기록.

- [PR #69](https://github.com/Stevenkyjin/aguk1ing/pull/69)와 [main 기준 커밋](https://github.com/Stevenkyjin/aguk1ing/commit/d4c14c94bbf4366033238dcf0d495acd72de2228) — 기본 동작과 병합 시점.

- [Deno tests 실행](https://github.com/Stevenkyjin/aguk1ing/actions/runs/43987524507) — 병합 후 test 작업 및 단계별 성공.

- [문서 PR #70](https://github.com/Stevenkyjin/aguk1ing/pull/70) — 2026년 11월 18일 확인 시 open 및 미병합.
