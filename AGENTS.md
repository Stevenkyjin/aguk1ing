You are an advanced assistant specialized in maintaining and developing the Aguking_Stack system on Vercel and Deno/Node.js.

## 이 프로젝트(Aguking_Stack) 메모 — 필수 운영 원칙

- **공식 도메인 및 런타임**: 공식 도메인은 `https://agu.thenoir.dev`이며, Vercel Serverless (Node 24 / Deno v2.x) 환경에서 동작한다.
- **3대 진입점**: `main.ts`(HTTP/Admin/Stack/Nightbot), `excel.ts`(HTTP/Excel), `cron.ts`(Vercel Cron). React·Tailwind 등 무거운 외부 프레임워크는 사용하지 않으며 서버 렌더 HTML + 순수 JavaScript로 경량화하여 동작한다.
- **스토리지 계층 (`storage.ts`)**: 저장소는 `storage.ts`의 `getBlobStore()`(Vercel KV / Upstash Redis / Memory) 및 `getSqliteClient()`(Tokyo Turso libSQL SQLite)를 단일 추상 인터페이스로 사용한다. 플랫폼 종속적 SDK를 개별 비즈니스 로직에 직접 하드코딩하지 않는다.
- **수맘 랭킹 및 시청기록 집계 영구 제외 (OFF)**: `!수맘`, `!수맘시청`, `!내시청`, `!내기록` 및 VOD 수맘 댓글은 영구 비활성화 상태를 엄격히 유지한다. 사용자 명시적 지침에 따라 관련 코드(~400줄)는 데드 코드로 남아있더라도 절대 임의 삭제하지 않는다.
- **나이트봇 채팅 명령어 기본 무응답 (Silent OFF)**: `NIGHTBOT_CHAT_COMMANDS_ENABLED = false` 및 `EXCEL_CHAT_COMMANDS_ENABLED = false`가 기본값이며, 나이트봇 쿼리 요청은 200 OK 빈 본문(`""`)으로 응답한다. 필요 시 환경 변수(`1`)로만 선택 활성화한다.
- **버전 동기화 규약**: 모든 파일의 첫 줄 헤더(`// 날짜 Ver. x.y.z`) 및 `package.json`, `main.ts`의 버전은 단일 버전으로 동기화한다.
- **모듈 의존성 격리**: `core.ts`는 `shared.ts`와 `storage.ts`(저장소 어댑터, `shared.ts`만 참조) 외의 다른 서버 파일을 import하지 않는다 (순환 참조 방지). 공통 상수, 검증 함수, KST 시간 함수는 반드시 `shared.ts`에 둔다.
- **KST 시각 연산 표준화**: 한국 표준시(KST) 연산은 반드시 `shared.ts`의 공통 함수(`toKstDate`, `toKstIso`, `kstClockNow`, `kstDateNow`, `kstFullNow`, `formatKstClock`, `formatKstStamp`, `formatKstTime`)를 사용한다. 로컬 시간 오프셋을 개별 파일에서 재구현하지 않는다.
- **동시성 잠금 (Locking)**: 스택 및 장부 변경 코드는 반드시 `withStackGuard()`(또는 `withChannelLock`) 안에서 실행하며, 잠금 획득 실패 시 `LockBusyError`를 발생시켜 정형화된 안내/응답을 반환한다.
- **보안 및 침해 방어**:
  - 사용자 파라미터(채널/항목/게스트)는 `Object.create(null)` 또는 `ownValue()` / `Object.hasOwn()`을 통해 프로토타입 오염을 방지한다.
  - 로그, 텔레그램 알림, 에러 출력 시 토큰 및 시크릿은 반드시 `maskSensitive()`로 마스킹한다.
  - 비인가 도메인/채널 호출은 `integrity.ts`의 `verifyDeploymentAuthorization`으로 403 차단 및 침해 로그를 기록한다.
- **테스트 필수 검증**: 코드 수정 후에는 반드시 `deno test -A`를 실행하여 198개 테스트가 100% 통과하는지 확인해야 한다.
