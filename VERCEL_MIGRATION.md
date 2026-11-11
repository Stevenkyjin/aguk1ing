# Vercel 이전 — 2.4.23

현재 단계는 코드 준비 및 로컬 검증이다. Val Town 서비스, 외부 Workers,
프로덕션 URL과 데이터에는 변경을 가하지 않는다.

## 구성

- 같은 저장소로 Vercel 프로젝트를 2개 만든다: `aguking-stack`, `aguking-excel`.
- Root Directory는 저장소 루트, Framework는 Other, Node.js는 24.x.
- Install Command: `npm ci`, Build Command: `npm run build`.
- 메인 프로젝트에는 `APP_ENTRY=main`, 엑셀에는 `APP_ENTRY=excel`을 지정한다.
  이 변수는 빌드 때 적용되므로 변경 후 재배포해야 한다.
- `.vercel/output` Build Output API를 사용하며 소스 파일은 공개 정적 파일로 배포하지 않는다.
- 두 프로젝트는 같은 Turso **libSQL** 데이터베이스를 사용한다. SQLite 장부와
  JSON 설정을 한 DB에서 관리한다. JSON 테이블은 `app_json_store`이다.
- Val Town의 Blob/SQLite import와 Deno 환경 접근은 Vercel 빌드에서만 어댑터로
  교체한다. 기존 Val Town 빌드 경로와 기능 OFF 설정은 유지한다.
- 신규 DB에서 시작하며 기존 Val Town 데이터는 복사하지 않는다.

## 배포 전 설정

1. `thenoir-dev` 팀의 Vercel 연결 권한을 승인한다. CLI의 PC 로그인과 별도이다.
2. Turso 연동을 Vercel Marketplace에서 연결하고 **libSQL 호환** DB를 생성한다.
   기존 SQL과의 호환을 위해 Turso의 새 엔진 DB와 구분한다.
   비용이 발생하는 플랜은 선택 전에 확인한다.
3. 프로젝트 두 개에 DB 연결을 공유한다. Preview와 Production은 서로 다른 DB를
   사용한다. 프로젝트 사이에서는 같은 환경에 같은 DB를 지정한다.
4. 환경변수 파일은 Vercel 대시보드에서 직접 입력/가져오기 한다. 채팅, GitHub,
   PR, Actions 로그에 비밀 값을 넣지 않는다.
5. 두 프로젝트에 `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_ACCOUNTS`,
   `STACK_URL`, `EXCEL_URL`을 설정한다. URL은 각각의 앱 origin으로 설정한다.
6. `ADMIN_ACCOUNTS`는 기존 `pbkdf2$...` 형식을 그대로 옮긴다. 평문 비밀번호는
   앱에서 허용하지 않는다. 필요한 다른 키는 기존 비공개 환경변수 백업에서 가져온다.
7. `TG_COMMANDS_ENABLED`는 기존 백업의 값을 유지한다. `CRON_RESET_ENABLED`도
   실제 기존 값을 확인한다. 예시 파일의 `0`은 안전한 기본값이며 기존 값을 대신하지 않는다.
8. Vercel Hobby는 비상업적 개인 사용 조건이 있다. 실제 운영 용도를 확인한 뒤
   적절한 플랜을 선택한다. 이 변경은 플랜 구매나 과금을 수행하지 않는다.

Turso 연결은 처음 요청할 때 생성된다. DB 연결 실패는 빈 데이터로 대체하지 않는다.
엑셀 테이블은 기존 코드의 스키마 초기화로 생성한다. 메인과 엑셀 모두 같은 DB에
접속하므로 타이머, 백업, 복원이 같은 장부를 보게 된다.

## 검증

```powershell
npm ci
npm run check:vercel
npm run test:vercel
$env:APP_ENTRY = "main"
npm run build
$env:APP_ENTRY = "excel"
npm run build
```

테스트는 실제 메인/엑셀 번들과 로컬 libSQL 메모리 DB를 사용한다. 로그인·CSRF,
관리 화면의 상호 링크, 스키마 생성, 장부 추가·되돌리기, OFF 플래그 유지,
JSON 저장소, SQL 트랜잭션 롤백과 Node HTTP 변환을 검증한다.
이는 원격 DB 연결이나 Vercel 실배포 검증을 대신하지 않는다.

원래 Deno 회귀 테스트는 `.github/workflows/deno-tests.yml`, Vercel 테스트는
`.github/workflows/vercel-tests.yml`에서 수행한다. 어느 하나라도 실패하면 원인을
확인하기 전에는 운영 전환하지 않는다.

## 크론과 기능 상태

- Nightbot 명령, 후원 적립, 공지 run-due, OBS 오버레이의 기존 OFF 설정은 유지한다.
- `CRON_RESET_ENABLED`가 없거나 `0`이면 일일 초기화는 OFF이다.
- 이 이전에는 자동 실행 스케줄을 등록하지 않는다. 현재 OFF인 작업을 예약해
  불필요한 실행이 생기거나 기능이 켜지는 것을 피한다.
- 추후 켤 때 메인 프로젝트만 `CRON_RESET_ENABLED=1`과 임의의 긴 `CRON_SECRET`을
  설정하고 `/api/cron`에 `0 21 * * *` 스케줄을 등록한다.
- Vercel Cron Jobs는 GET 요청과 `Authorization: Bearer <CRON_SECRET>`을 보낸다.
  이 엔드포인트는 인증 실패 시 401, 엑셀 프로젝트에서는 404를 반환한다.
- Hobby 일일 Cron Jobs는 06:00~06:59 KST 사이에 실행될 수 있다. 정확한 06:00가
  필요하면 기존 외부 스케줄러 또는 더 정밀한 스케줄 제품/플랜을 선택한다.
- 1분 Cloudflare 크론은 별도 구성이다. 현재 수신 처리 자체가 OFF이므로
  이번 이전에서 자동 활성화하지 않는다.

## 실제 전환 순서

1. 새 DB에 연결한 Preview에서 두 관리자 화면을 열어 로그인과 장부 저장을 확인한다.
2. 메인 ↔ 엑셀 링크, 읽기/수정/되돌리기, 인증 없는 접근 차단을 확인한다.
3. 필요한 Nightbot/YouTube OAuth 제공자 설정에서 새 Redirect URI를 등록하고
   새 앱에서 다시 연결한다. OAuth 토큰은 기존 Blob에 있어 .env 백업에 없다.
4. Telegram webhook, Cloudflare Workers의 `STACK_URL`/`STACK_API_URL`/
   `HEALTH_CHECK_URL`, Nightbot 명령 URL, OBS 주소 중 실제 사용하는 항목만 전환한다.
5. Production 두 프로젝트에 별도 운영 DB를 연결하고 동일한 확인을 수행한다.
6. 전환 직전 수정 잠시 중지 → 새 주소 확인 → 호출 주소 전환 → 기존 크론/중계 중지
   순서로 진행한다. 같은 이벤트가 두 앱에서 동시에 처리되지 않게 한다.
7. 전환이 검증될 때까지 Val Town을 삭제하지 않는다. 실패하면 호출 주소를 원복한다.

기존 GitHub Actions `Deploy to Val Town`은 유지돼 있으므로 main 병합 시 기존 서비스에도
버전 헤더와 URL 환경변수 지원 변경이 배포될 수 있다. 이 PR은 별도 브랜치에서 검토한다.
완전 전환 후 Val Town 배포 워크플로와 해당 전용 자격증명을 제거한다.

## 남는 제약

- 기존 Blob 기반 잠금은 원자적 CAS 잠금이 아니다. SQL 저장소 어댑터로 바꿔도
  그 분산 잠금 알고리즘 자체는 그대로다. 고동시성 후원 기능을 다시 켜기 전
  원자적 잠금/트랜잭션 경계를 추가 검증해야 한다.
- 기존 사용량 표시는 Val Town 실행 한도를 기준으로 한 추정치이다. Vercel 사용량과
  요금 판단은 Vercel 대시보드에서 확인한다.
- 현재 동작을 유지하기 위해 기존 무결성·채널·인증 검사를 제거하지 않는다.
  Node HTTP 어댑터는 위조 가능한 `cf-connecting-ip`를 제거하고 Vercel의 클라이언트
  IP 헤더를 변환한다. 요청 URL은 해당 프로젝트의 설정된 origin을 사용한다.

## 공식 문서

- https://vercel.com/docs/build-output-api/primitives
- https://vercel.com/docs/headers/request-headers
- https://vercel.com/docs/cron-jobs/usage-and-pricing
- https://vercel.com/docs/plans/hobby
- https://docs.turso.tech/integrations/vercel
- https://docs.turso.tech/sdk/ts/reference
