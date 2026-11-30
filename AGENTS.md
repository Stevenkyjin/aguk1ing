You are an advanced assistant specialized in maintaining and developing the Aguking_Stack system on Vercel and Deno/Node.js.

## 이 프로젝트(Aguking_Stack) 메모 — 필수 운영 원칙

- **공식 도메인 및 런타임**: 공식 도메인은 `https://agu.thenoir.dev`이며 Vercel Serverless Node 24에서 동작한다. Deno v2.x는 개발 및 회귀 검사에 사용한다.
- **3대 진입점**: `main.ts`(HTTP/Admin/Stack/Nightbot), `excel.ts`(HTTP/Excel), `cron.ts`(Vercel Cron). React·Tailwind 등 무거운 외부 프레임워크는 사용하지 않으며 서버 렌더 HTML + 순수 JavaScript로 경량화하여 동작한다.
- **스토리지 계층**: Blob 및 SQLite 접근은 `storage.ts`의 `getBlobStore()`·`getSqliteClient()`로 일원화한다. `getBlobStore()`는 KV 설정이 있으면 `UpstashKvBlobStore`(Redis `SCAN` 기반 `list()` 포함)를 선택하며, 미설정 시 Vercel 빌드에서 `vercel/storage.ts`·`vercel/sqlite.ts`의 Turso 어댑터로 치환된다. `vercel/entry.ts`는 단일 `main` 배포에서 `/excel` 경로를 `basePath: "/excel"`로 마운트한다.
- **수맘 랭킹 및 시청기록 집계 영구 제외 (OFF)**: `!수맘`, `!수맘시청`, `!내시청`, `!내기록` 및 VOD 수맘 댓글은 영구 비활성화 상태를 엄격히 유지한다. 사용자 명시적 지침에 따라 관련 코드(~400줄)는 데드 코드로 남아있더라도 절대 임의 삭제하지 않는다.
- **나이트봇 실시간 채팅 명령어 ON**: 유효한 채널 키와 Nightbot-User 헤더가 있는 스택·엑셀 실시간 명령은 기존 사용자 등급별 권한으로 처리한다. 정상 키의 스택·엑셀 타이머는 점검 중이 아니면 해당 채널의 조회 결과를 반환한다. 채널 키가 유효하지 않은 나이트봇 요청(타이머 포함)은 차단 사유와 `COPYRIGHT_NOTICE`를 200 OK 본문으로 반환한다.
- **버전 동기화 규약**: 모든 파일의 첫 줄 헤더(`// 날짜 Ver. x.y.z`) 및 `package.json`, `main.ts`의 버전은 단일 버전으로 동기화한다.
- **모듈 의존성 격리**: `core.ts`는 `shared.ts`와 `storage.ts`(저장소 어댑터, `shared.ts`만 참조) 외의 다른 서버 파일을 import하지 않는다 (순환 참조 방지). 공통 상수, 검증 함수, KST 시간 함수는 반드시 `shared.ts`에 둔다.
- **KST 시각 연산 표준화**: 한국 표준시(KST) 연산은 반드시 `shared.ts`의 공통 함수(`toKstDate`, `toKstIso`, `kstClockNow`, `kstDateNow`, `kstFullNow`, `formatKstClock`, `formatKstStamp`, `formatKstTime`)를 사용한다. 로컬 시간 오프셋을 개별 파일에서 재구현하지 않는다.
- **동시성 잠금 (Locking)**: 스택 및 장부 변경 코드는 반드시 `withStackGuard()`(또는 `withChannelLock`) 안에서 실행하며, 잠금 획득 실패 시 `LockBusyError`를 발생시켜 정형화된 안내/응답을 반환한다.
- **이용 키 인가 기준**: 메인·엑셀·타이머는 해당 채널의 `channel_keys` 전용 키 하나로 인가한다. 누락·미등록·다른 채널 키·`channel_access`에서 차단한 채널은 비인가다. 기존 키 값은 유지하며 별도 사용자 키·공용 환경 변수로 대체하지 않는다. 설정 → 채널 설정의 채널 키 관리 한 곳에서 선택 채널의 키 생성·복사·재발급·사용자 이름·사용 허용·차단을 관리한다. 과거 `access_users`는 인가에 사용하지 않는다.
- **보안 및 침해 방어**:
  - 사용자 파라미터(채널/항목/게스트)는 `Object.create(null)` 또는 `ownValue()` / `Object.hasOwn()`을 통해 프로토타입 오염을 방지한다.
  - 로그, 텔레그램 알림, 에러 출력 시 토큰 및 시크릿은 반드시 `maskSensitive()`로 마스킹한다.
  - 메인의 배포 도메인은 `verifyDeploymentAuthorization`, 스택·엑셀 공개 명령의 채널 키는 `authorizeChannelAccess`로 확인한다. 거부 시 감사 로그를 기록하고, 나이트봇 요청에는 HTTP 200으로 차단 사유와 저작권 안내를 반환한다. 메인의 일반 경로에서 배포 인가가 실패하면 HTTP 403을 반환한다.
- **필수 검증**: 코드 수정 후 `deno test -A`, `npm run check:vercel`, `npm run test:vercel`을 실행하고 메인·엑셀 빌드와 실제 실행 경로를 확인한다. 테스트 수를 고정하지 않으며, 실행하지 못한 검사는 원인과 함께 보고한다.
