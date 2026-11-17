# Vercel 마이그레이션 및 운영 가이드 (v2.4.25)

본 문서는 Val Town에서 **Vercel (`https://agu.thenoir.dev`)**로의 이전 진행 상황, 설정 방법, 그리고 현재 단계의 점검 체크리스트를 정리한 기술 명세입니다.

---

## 📌 마이그레이션 진행 단계: [v2.4.25 복구 기록 / 2026-11-17 나이트봇 기본 OFF 정책 반영]

| 단계 | 항목 | 상태 | 설명 |
| :--- | :--- | :---: | :--- |
| **1단계** | **코드 준비 & 경량화** | **✅ 완료** | Val Town 파일 크기 제한 해소(`admin_police.ts` 분리), KST/csvCell 중앙화 |
| **2단계** | **Vercel 구성 & 스토리지 계층** | **✅ 완료** | `scripts/build-vercel.mjs`, Node 24 런타임, Tokyo Turso libSQL + Upstash KV 구축 |
| **3단계** | **도메인 Anycast & 도메인 락** | **✅ 완료** | 공식 도메인 `agu.thenoir.dev` Anycast DNS 연동, `integrity.ts` 도메인 락 갱신 |
| **4단계** | **외부 트래픽 전환 (Cutover)** | **✅ 완료** | `agu.thenoir.dev` 실운영 트래픽 수신, 텔레그램 Secret Token 웹훅 연동 완료 |
| **5단계** | **코어 서비스 복구 기록 (v2.4.24) 및 나이트봇 정책 갱신** | **기존 복구 기록 / 나이트봇 기본 OFF** | 투네이션/OBS/크론/채금의 기존 복구 기록 유지. 나이트봇 채팅 명령어는 PR #69 이후 기본 OFF, 두 환경변수로 선택적 활성화. 수맘 랭킹 및 체류시간 집계 제외 유지. Production 적용값은 미확인 |
| **6단계** | **API 사용량 Vercel 전환 (v2.4.25)** | **✅ 완료** | 관리자 화면 API 탭 및 텔레그램 한도 집계를 Vercel 서버리스 호출량으로 일원화 |
| **7단계** | **스패너(모더레이터) 인증** | **🔄 대기/진행** | 관리 화면 봇 탭에서 스패너(모더레이터) 계정 1회 로그인 |

---

> **검증 범위**: 나이트봇 정책을 2026-11-17 기준으로 갱신했습니다. 나머지 단계의 상태는 기존 기록을 유지하며 이번 수정에서 운영 상태를 재검증하지 않았습니다.

## 🔑 4단계: 스패너(모더레이터) 및 Nightbot 인증 상세 절차

현재 시스템의 실시간 채팅 제재(타임아웃/숨김), 공지 전송, VOD 댓글 작성을 위해서는 **스패너 계정의 Google OAuth 토큰**이 필요합니다.

### 1. Google Cloud Console (YouTube 스패너 OAuth) 설정
1. [Google Cloud Console](https://console.cloud.google.com/) 접속
2. 프로젝트의 **API 및 서비스 > 사용자 인증 정보** 이동
3. 사용하는 OAuth 2.0 클라이언트 ID 선택
4. **승인된 리디렉션 URI (Authorized Redirect URIs)**에 다음 주소 추가:
   - `https://agu.thenoir.dev/youtube/callback`
   - (로컬 테스트용: `http://localhost:8000/youtube/callback`)
5. 저장 후, 관리자 웹 대시보드(`https://agu.thenoir.dev/admin`) 접속
6. **봇(Nightbot/YouTube)** 탭에서 **스패너(모더레이터) 전용 유튜브 계정**으로 1회 로그인하여 인증 완료

> [!IMPORTANT]
> - 스패너 인증은 반드시 **방송 채널 소유자 계정이 아닌, 모더레이터 권한을 부여받은 별도 계정**으로 연결해야 합니다 (`youtube_mod.ts` 권장 사항).
> - Google OAuth 동의 화면이 "테스트" 상태인 경우 7일마다 토큰이 만료되므로 "프로덕션"으로 게시해야 합니다.

### 2. Nightbot 개발자 포털 설정
1. [Nightbot Developer Portal](https://nightbot.tv/account/applications) 접속
2. 등록된 애플리케이션의 **Redirect URI**에 다음 주소 추가:
   - `https://agu.thenoir.dev/oauth/callback/nightbot`
3. 관리자 대시보드에서 Nightbot 재연결 수행

> Nightbot OAuth 연결 완료는 채팅 명령어 활성화를 의미하지 않습니다. PR #69 이후 채팅 명령어는 기본 OFF이며 아래 두 환경변수로 별도 제어합니다.

---

## ⚙️ Vercel 환경 변수 (Environment Variables)

Vercel 대시보드 (`Settings > Environment Variables`)에 등록할 필수 목록:

| 변수명 | 권장 값 / 형식 | 설명 |
| :--- | :--- | :--- |
| `PRIMARY_CHANNEL` | `암본이수혁aguking` | 기본 대상 방송 채널 |
| `STACK_URL` | `https://agu.thenoir.dev` | 메인 스택 서버 오리진 |
| `EXCEL_URL` | `https://agu.thenoir.dev` | 게스트 엑셀 서버 오리진 |
| `ADMIN_ACCOUNTS` | `admin:pbkdf2$...` | 관리자 로그인 해시 계정 |
| `STACK_API_SECRET` | *(비공개 키)* | 내부 서버 간 통신 및 초기화 시크릿 |
| `DONATION_API_SECRET` | *(비공개 키)* | 투네이션 웹훅 인증 키 |
| `ANNOUNCEMENT_CRON_SECRET` | *(비공개 키)* | 1분 크론 전용 인증 키 |
| `KV_REST_API_URL` | `https://...upstash.io` | Vercel KV 또는 Upstash Redis REST URL |
| `KV_REST_API_TOKEN` | *(비공개 토큰)* | Vercel KV 또는 Upstash Redis REST Token |
| `YOUTUBE_CLIENT_ID` | *(GCP 클라이언트 ID)* | 유튜브 OAuth 클라이언트 ID |
| `YOUTUBE_CLIENT_SECRET` | *(GCP 클라이언트 시크릿)* | 유튜브 OAuth 클라이언트 시크릿 |
| `TELEGRAM_BOT_TOKEN` | *(텔레그램 봇 토큰)* | 관리자 텔레그램 알림 봇 |
| `TELEGRAM_CHAT_ID` | *(텔레그램 방 ID)* | 관리자 알림 수신 대화방 |

### 나이트봇 환경변수와 무음 처리 범위 (PR #69)

| 환경변수 | 소스 위치 | 기본 동작 | 선택적 활성화 |
| :--- | :--- | :--- | :--- |
| `NIGHTBOT_CHAT_COMMANDS_ENABLED` | `main.ts`의 `handleNightbotRequest` | 미설정 또는 `1` 이외 값이면 OFF | 앞뒤 공백 제거 후 `1`일 때만 ON |
| `EXCEL_CHAT_COMMANDS_ENABLED` | `excel.ts`의 `handleExcelRequest` | 미설정 또는 `1` 이외 값이면 OFF | 앞뒤 공백 제거 후 `1`일 때만 ON |

- `true`는 활성화 값이 아닙니다. 기본 OFF를 명시하려면 `0`을 사용하거나 변수를 제거합니다. 변경 후 대상 프로젝트·환경에 재배포하고 실제 적용 여부를 확인합니다.
- 기본 OFF에서 메인 나이트봇 핸들러는 명령 실행 전에 HTTP 200과 빈 본문을 반환합니다. 엑셀은 `q`가 있는 비관리자 경로가 OFF 분기에 도달하면 같은 방식으로 응답합니다.
- `main.ts`에서 `isNightbotQuery(url)`로 판정한 요청의 속도 제한, `LockBusyError`, 최상위 예외는 HTTP 200과 빈 본문으로 처리하여 해당 오류 안내를 채팅 응답에 노출하지 않습니다. 이 처리는 활성화 플래그와 별개이며 서버 로그·관리자 알림을 끈다는 뜻은 아닙니다.
- 이 범위를 모든 오류 경로의 무음 보장으로 확대하지 않습니다. 엑셀의 채널 검증·DB 준비 등 OFF 분기 이전 오류와, 선택적 활성화 후 개별 명령 내부에서 처리하는 오류는 별도 확인 대상입니다.
- 이 플래그는 채팅 명령어용입니다. Nightbot OAuth, 공지 전송, 타이머, 관리자 기능, 후원·OBS·크론·채금의 상태까지 OFF라고 해석하지 않습니다. 수맘 관련 영구 제외 정책도 유지합니다.

### 검증 근거와 운영 확인 대기

- **확인 완료(소스/CI)**: 기준 커밋 [`d4c14c94bbf4366033238dcf0d495acd72de2228`](https://github.com/Stevenkyjin/aguk1ing/commit/d4c14c94bbf4366033238dcf0d495acd72de2228), [PR #69](https://github.com/Stevenkyjin/aguk1ing/pull/69)의 기본 OFF 및 위 무음 처리. 병합 후 [GitHub Actions 실행](https://github.com/Stevenkyjin/aguk1ing/actions/runs/43987524507)의 `test` 작업과 타입 검사·회귀 테스트 단계는 success입니다. CI 성공은 Production 배포·환경변수·실제 채팅 동작을 증명하지 않습니다.
- **미확인(운영)**: Production의 두 플래그 적용값, 실제 배포 커밋, Nightbot 등록 URL과 실제 응답. 현재 서비스가 ON/OFF라고 확정하지 않습니다.
- **후속 확인 절차**: 두 요청 처리 프로젝트 각각의 Production 적용값과 배포 커밋을 확인하고, 실제 등록된 스택·엑셀 URL에 조회 요청을 보내 HTTP 상태와 본문 바이트 수를 기록합니다. 기본 OFF 정상 경로는 `200` 및 `0바이트`가 기대값입니다. 빈 본문만으로 OFF가 증명되지는 않으므로 환경변수·배포 정보와 함께 판단합니다. 속도 제한·잠금·예외 검증은 격리된 테스트 환경에서 수행하고 결과를 기록합니다.

---

## 🧪 로컬 검증 및 테스트

```bash
# 전체 회귀 단위 테스트 (183개 전수 통과 확인)
deno test --allow-env --allow-import --allow-net --allow-read *_test.ts

# Vercel 진입점 및 코어 타입 검사
deno check --allow-import main.ts excel.ts cron.ts api/*.ts
```
