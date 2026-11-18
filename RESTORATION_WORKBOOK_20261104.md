# 2026-11-04 시스템 원상 복구 작업지시서 (Restoration Runbook)

> **작성 일자**: 2026년 11월 4일 (최종 갱신: 2026년 11월 17일 PR #69 정책 반영)\
> **작성자**: Stevenkyjin / Antigravity AI  
> **문서 버전**: 2.0.1 (나이트봇 기본 OFF 및 검증 범위 구분)\
> **대상 저장소**:
> 1. `Stevenkyjin/aguk1ing` (Vercel Node 24 백엔드 `https://agu.thenoir.dev`)
> 2. `Stevenkyjin/aguk1ing_cloudflare` (Cloudflare Workers 크론 및 투네이션 중계기)

---

> [!IMPORTANT]
> **2026-11-17 정책 갱신 — 소스 기본값과 운영 상태 구분**:
> [PR #69](https://github.com/Stevenkyjin/aguk1ing/pull/69)는 2026-11-17 09:25:36 KST에 병합됐습니다. 나이트봇 채팅 명령어는 `main.ts`와 `excel.ts` 모두 **기본 OFF**이며, 아래 환경변수로만 선택적으로 활성화합니다. 기존의 나이트봇 ON 기록과 무조건 활성화하는 복구 지시는 이 정책으로 대체합니다.
> - **기존 2026-11-14 복구 기록 유지**: 투네이션 실시간 후원 자동 적립, OBS 오버레이 3종, 06:00 KST 스택 리셋 크론, 1분 공지 크론 수신, 도배 3단계 채금, VOD 하이라이트 댓글 & 결산 카드는 ON으로 기록되어 있습니다. 이번 문서 수정에서 해당 기능의 상태를 재검증하거나 변경하지 않았습니다.
> - `!수맘`, `!수맘시청`, `!내시청`, `!내기록` 및 VOD 수맘 댓글은 완전 차단 상태 유지 (🔴 OFF)

---

## 1. 작업 개요 및 원칙

본 문서는 **2026년 11월 4일 전면 셧다운(OFF)**된 모든 시스템 인프라 및 기능들을 차후 정상 가동 상태로 되돌리기 위한 **표준 작업지시서(Runbook)**입니다.

### 🚨 핵심 원칙 (제외 대상 엄수)
* **나이트봇 채팅 명령어**: 기본 OFF 유지. 운영상 활성화가 필요할 때만 아래 환경변수를 `1`로 설정합니다. 일반 복구 과정에서 상수를 `true`로 바꾸지 않습니다.
* **복구 대상**: 텔레그램 원격 명령어, 투네이션 자동 적립 및 리스너, Cloudflare 1분 크론, 24시간 교차 감시망, 06시 스택 자동 초기화 크론, OBS 오버레이, 하이라이트 타임라인 VOD 댓글, 자동 채금.
* **영구 제외 (계속 OFF 유지)**:
  * ❌ **`!수맘`** (오늘의 수맘 TOP 10 채팅량 점유율 랭킹 기능)
  * ❌ **`!수맘시청`** / **`!내시청`** / **`!내기록`** (시청기록 및 체류 시간 집계 기능)
  * ❌ **VOD 댓글 내 수맘 랭킹 표기** 및 **텔레그램 결산 카드 내 수맘 표기**

---

## 2. 복구 대상 및 제외 대상 명세표

| 구분 | 컴포넌트/기능 | 복구 후 상태 | 복구 위치 및 설정값 |
| :--- | :--- | :---: | :--- |
| **나이트봇 채팅** | `!스택`, `!엑셀`, `!출석`, `!참여`, `!정답`, `!호출`, `!신고`, `!요약` | **기본 OFF** | `main.ts`: 환경변수 `NIGHTBOT_CHAT_COMMANDS_ENABLED`<br>`excel.ts`: 환경변수 `EXCEL_CHAT_COMMANDS_ENABLED`<br>각각 미설정 또는 `1` 이외 값이면 OFF, 앞뒤 공백 제거 후 `1`이면 ON. Production 적용값은 미확인 |
| **나이트봇 채팅** | `!수맘`, `!수맘시청`, `!내시청`, `!내기록` | **OFF (제외)** | `main.ts` 내부 차단 로직 유지 (빈 응답 200 무음) |
| **텔레그램 원격** | `/today`, `/stack`, `/excel`, `/stream`, `/quiz`, `/draw`, `/ban`, `/unban`, `/maint`, `/pause` 등 | **ON** | `notify.ts`: `TELEGRAM_COMMANDS_DEFAULT = true` |
| **후원 자동 적립** | 투네이션 실시간 후원 스택/엑셀 자동 적립 | **ON** | `main.ts`: `DONATION_API_ENABLED = true`<br>`donation.ts`: `DONATION_AUTO_ACCUMULATE_ENABLED = true` |
| **중계기 리스너** | `toonation-listener` 웹소켓 수신 | **ON** | `curl -X POST /start` 실행 (`stopped: false`, `connected: true`) |
| **Cloudflare 크론**| `aguking-announce-cron` (1분 주기 공지 발송) | **ON** | `wrangler.jsonc`: `crons: ["* * * * *"]`<br>`src/index.js` 원복 후 `wrangler deploy` |
| **24시간 감시망** | `aguking-health-monitor` (3각 교차 점검) | **ON** | `wrangler.jsonc`: `crons: ["* * * * *"]`<br>`src/index.js` 원복 후 `wrangler deploy` |
| **정기 리셋 크론** | `cron.ts` (매일 06:00 KST 스택 초기화) | **ON** | `cron.ts`: `CRON_RESET_DEFAULT = true` |
| **OBS 오버레이** | `/monitor` 배지, `/goal` 후원바, `/draw` 추첨기 | **ON** | `main.ts`: `MONITOR_OVERLAY_ENABLED = true`, `GOAL_OVERLAY_ENABLED = true`, `DRAW_OVERLAY_ENABLED = true` |
| **채팅 자동 채금** | 도배 방지 3단계 채금 및 3명 이상 신고 누적 채금 | **ON** | `ytchat.ts`: `AUTO_TIMEOUT_DEFAULT = true`, `SPAM_TIMEOUT_DEFAULT = true` |
| **방송 종료 VOD** | 하이라이트 타임라인 댓글 및 텔레그램 결산 리포트 | **ON** | `announce.ts`: `VOD_COMMENTS_ENABLED = true`, `SETTLEMENT_CARD_ENABLED = true` |

---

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

## 3. 1단계: Val Town 메인 저장소 (`Stevenkyjin/aguk1ing`) 복구 절차

작업 디렉터리: `aguk1ing` (로컬 또는 작업 브랜치)

### 3.1 `main.ts` 수정
1. **나이트봇 채팅 명령어 기본 OFF 유지**:
   * `main.ts`의 환경변수 판정(`envVal.trim() === "1"`, 미설정 시 `false`)을 그대로 유지합니다.
   * Vercel의 메인 요청 처리 프로젝트에서 `NIGHTBOT_CHAT_COMMANDS_ENABLED`를 미설정 또는 `0`으로 유지합니다. 선택적으로 활성화할 때만 `1`로 설정하고 대상 환경에 재배포한 뒤 적용값과 응답을 확인합니다.
   * 소스 상수를 `true`로 고정하는 이전 복구 절차는 사용하지 않습니다.
2. **OBS 오버레이 3종 활성화**:
   ```ts
   // 라인 ~1330:
   const MONITOR_OVERLAY_ENABLED = true; // 변경 전: false
   // 라인 ~1365:
   const GOAL_OVERLAY_ENABLED = true;    // 변경 전: false
   // 라인 ~1430:
   const DRAW_OVERLAY_ENABLED = true;    // 변경 전: false
   ```
3. **후원 수신 API 활성화 (라인 ~1670)**:
   ```ts
   // 변경 전: const DONATION_API_ENABLED = false;
   const DONATION_API_ENABLED = true;
   ```
4. **크론 수신 API 활성화 (라인 ~1785)**:
   ```ts
   // 변경 전: const RUN_DUE_ENABLED = false;
   const RUN_DUE_ENABLED = true;
   ```
5. **수맘 랭킹 차단 블록 유지 확인 (라인 ~960)**:
   * 아래 블록은 **수정하지 않고 그대로 유지**하여 `!수맘`과 `!수맘시청`이 계속 200 빈 응답으로 차단되도록 합니다:
   ```ts
   if (
     requestedQuery === "수맘" ||
     requestedQuery === "!수맘" ||
     requestedQuery === "수맘시청" ||
     requestedQuery === "!수맘시청" ||
     requestedQuery === "내시청" ||
     requestedQuery === "!내시청" ||
     requestedQuery === "내기록" ||
     requestedQuery === "!내기록"
   ) {
     return textResponse("");
   }
   ```

### 3.2 `excel.ts` 나이트봇 기본 OFF 유지
* `excel.ts`의 환경변수 판정(`envExcel.trim() === "1"`, 미설정 시 `false`)을 그대로 유지합니다.
* 엑셀 요청을 처리하는 프로젝트에서 `EXCEL_CHAT_COMMANDS_ENABLED`를 미설정 또는 `0`으로 유지합니다. 선택적으로 활성화할 때만 `1`로 설정하고 재배포 후 확인합니다. 메인 플래그와 별개이며, 프로젝트 간 환경변수가 자동 공유된다고 가정하지 않습니다.
* OFF이면 `q`가 있는 비관리자 경로 요청이 해당 분기에 도달했을 때 HTTP 200, 빈 본문을 반환합니다. `/admin` 경로는 이 OFF 조건의 대상이 아니며 기존 인증·권한 검사는 유지됩니다.

### 3.3 `donation.ts` 수정
* **투네이션 후원 자동 적립 활성화 (상단 상수)**:
  ```ts
  // 변경 전: export const DONATION_AUTO_ACCUMULATE_ENABLED = false;
  export const DONATION_AUTO_ACCUMULATE_ENABLED = true;
  ```

### 3.4 `announce.ts` 수정
* **VOD 하이라이트 댓글 및 결산 카드 활성화 (상단 상수)**:
  ```ts
  // 변경 전:
  // export const VOD_COMMENTS_ENABLED = false;
  // export const SETTLEMENT_CARD_ENABLED = false;
  export const VOD_COMMENTS_ENABLED = true;
  export const SETTLEMENT_CARD_ENABLED = true;
  ```

### 3.5 `ytchat.ts` 수정
* **자동 채금/도배 타임아웃 기본값 활성화**:
  ```ts
  // 변경 전:
  // export const AUTO_TIMEOUT_DEFAULT = false;
  // export const SPAM_TIMEOUT_DEFAULT = false;
  export const AUTO_TIMEOUT_DEFAULT = true;
  export const SPAM_TIMEOUT_DEFAULT = true;
  ```

### 3.6 `notify.ts` 수정
* **텔레그램 원격 관리자 명령어 활성화**:
  ```ts
  // 변경 전: export const TELEGRAM_COMMANDS_DEFAULT = false;
  export const TELEGRAM_COMMANDS_DEFAULT = true;
  ```

### 3.7 `cron.ts` 수정
* **스택 06:00 KST 자동 초기화 크론 활성화**:
  ```ts
  // 변경 전: export const CRON_RESET_DEFAULT = false;
  export const CRON_RESET_DEFAULT = true;
  ```

### 3.8 버전 통일, 검증 및 배포
1. 모든 수정 파일의 1행 버전을 일치시킵니다 (예: `// 2026.xx.xx Ver. 2.5.0`).
2. 단위 테스트 및 타입 검사:
   ```bash
   deno check --allow-import main.ts excel.ts cron.ts valtown/*.ts
   deno test --allow-env --allow-import --allow-net --allow-read *_test.ts
   ```
3. Git 커밋 및 PR 생성 후 `main` 머지:
   * `main` 브랜치 머지 시 GitHub Actions `Deploy to Val Town`이 자동으로 Val Town에 배포합니다.

---

## 4. 2단계: Cloudflare Workers 저장소 (`Stevenkyjin/aguk1ing_cloudflare`) 복구 절차

작업 디렉터리: `aguk1ing_cloudflare`

### 4.1 `toonation-listener` 웹소켓 재가동
`POST /start` 엔드포인트를 호출하여 대기 모드를 풀고 투네이션 웹소켓을 다시 엽니다:
```bash
curl.exe -i -s -X POST "https://toonation-listener.qscesz0102.workers.dev/start" \
  -H "x-control-key: shutdown_control_key_20261104"
```
* **정상 응답 확인**: `{"ok":true,"connected":true,"connecting":false,"stopped":false}`

### 4.2 `aguking-announce-cron` (1분 주기 공지 발송기) 복구
1. **`aguking-announce-cron/wrangler.jsonc`**:
   ```json
   "triggers": {
     "crons": ["* * * * *"]
   }
   ```
2. **`aguking-announce-cron/src/index.js` 원복**:
   ```javascript
   const RUN_DUE_PATH = "/admin/announcement-run-due";

   async function callRunDue(env) {
     const base = (env.STACK_URL || "https://aguking-stack.val.run").replace(/\/+$/, "");
     const res = await fetch(base + RUN_DUE_PATH, {
       method: "POST",
       headers: { "x-announcement-key": env.ANNOUNCEMENT_CRON_SECRET || "" },
     });
     const body = await res.text().catch(() => "");
     if (!res.ok) throw new Error(`run-due HTTP ${res.status}: ${body.slice(0, 200)}`);
     return body.slice(0, 200);
   }

   function timingSafeEqual(a, b) {
     const x = new TextEncoder().encode(String(a));
     const y = new TextEncoder().encode(String(b));
     let diff = x.length ^ y.length;
     const n = Math.max(x.length, y.length);
     for (let i = 0; i < n; i++) diff |= (x[i] || 0) ^ (y[i] || 0);
     return diff === 0;
   }

   export default {
     async scheduled(_event, env, _ctx) {
       console.log("run-due ok:", await callRunDue(env));
     },
     async fetch(req, env, _ctx) {
       if (req.method === "GET") {
         return new Response(
           "예약 공지 발송기가 동작 중입니다. 직접 실행하려면 POST 요청에 x-announcement-key 헤더를 붙이세요.",
           { headers: { "content-type": "text/plain; charset=utf-8" } },
         );
       }
       if (req.method !== "POST") {
         return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, POST" } });
       }
       const key = req.headers.get("x-announcement-key") || "";
       const secret = env.ANNOUNCEMENT_CRON_SECRET || "";
       if (!secret || !key || !timingSafeEqual(key, secret)) return new Response("Forbidden", { status: 403 });
       try {
         const result = await callRunDue(env);
         return new Response(`run-due ok: ${result}`, {
           headers: { "content-type": "text/plain; charset=utf-8" },
         });
       } catch (err) {
         return new Response(String(err).slice(0, 300), { status: 502 });
       }
     },
   };
   ```
3. **배포**:
   ```bash
   cd aguking-announce-cron && wrangler deploy
   ```

### 4.3 `aguking-health-monitor` (24시간 삼각 감시 모니터) 복구
1. **`aguking-health-monitor/wrangler.jsonc`**:
   ```json
   "triggers": {
     "crons": ["* * * * *"]
   }
   ```
2. **`aguking-health-monitor/src/index.js` 원복**:
   * 본 저장소 커밋 `3f190ce~1`의 `aguking-health-monitor/src/index.js` 소스(삼각 교차 점검 및 텔레그램 알림 핸들러)로 복원.
3. **배포**:
   ```bash
   cd aguking-health-monitor && wrangler deploy
   ```

---

## 5. 3단계: 전수 검증 절차 (Verification Checklist)

아래는 실행할 검증 절차이며, 이번 문서 수정에서 실행 완료를 의미하지 않습니다. 나이트봇 검증 전 Production 배포 커밋과 두 환경변수의 실제 적용값을 확인합니다. 그 외 항목은 기존 복구 절차를 유지합니다:

| 순번 | 검증 항목 | 명령어 | 기대 응답 |
| :---: | :--- | :--- | :--- |
| **1** | **Val Town 메인 헬스체크** | `curl.exe -s "https://aguking-stack.val.run/health"` | `{"ok":true,"service":"aguking-stack"}` |
| **2** | **투네이션 중계기 상태** | `curl.exe -s "https://toonation-listener.qscesz0102.workers.dev/health"` | `{"ok":true,"connected":true,"stopped":false}` |
| **3** | **공지 크론 워커 상태** | `curl.exe -s "https://aguking-announce-cron.qscesz0102.workers.dev/"` | `"예약 공지 발송기가 동작 중입니다..."` |
| **4** | **나이트봇 기본 OFF 확인** | `curl.exe -sS -o nightbot-body.txt -w "%{http_code} %{size_download}" --get "https://agu.thenoir.dev/" --data-urlencode "ch=아구" --data-urlencode "q=스택"` | OFF 적용 및 정상 처리 시 `200 0` (본문 0바이트). `1` 적용 시 기존 인증·권한 조건에 따른 명령 응답 |
| **5** | **🚨 수맘 랭킹 차단 유지 확인** | `curl.exe -s "https://aguking-stack.val.run/?ch=아구&q=수맘"` | **빈 문자열 (`""`) 무음 반환** |
| **6** | **🚨 수맘시청 차단 유지 확인** | `curl.exe -s "https://aguking-stack.val.run/?ch=아구&q=수맘시청"` | **빈 문자열 (`""`) 무음 반환** |

---

## 6. 비상 셧다운 재적용 (Emergency Shutdown)
만약 복구 후 다시 모든 기능을 전면 정지해야 할 경우:
1. `toonation-listener`: `curl.exe -X POST "https://toonation-listener.qscesz0102.workers.dev/stop" -H "x-control-key: shutdown_control_key_20261104"`
2. 나이트봇만 중지할 때는 두 환경변수의 `1` 설정을 제거하거나 `0`으로 바꾸고 각 대상 프로젝트에 재배포합니다. 소스 기본값만으로 운영 OFF를 단정하지 않습니다.
3. `aguk1ing` (Val Town): `main.ts` / `cron.ts` / `notify.ts`의 플래그를 `false`로 되돌리고 배포.
4. `aguk1ing_cloudflare`: `wrangler.jsonc`의 `crons`를 `[]`로 변경 후 재배포.
