# 2026-11-04 시스템 원상 복구 작업지시서 (Restoration Runbook)

**보관 기록 · v2.4.26 당시 절차**

아래의 채팅 플래그, Val Town 주소, 배포 절차와 가동 상태는 당시 기록입니다. 현재 채널 키·타이머·점검 방법은 [나이트봇 운영 가이드](./operation_Guide.md), 배포 방식과 OAuth는 [Vercel 운영 문서](./VERCEL_MIGRATION.md)를 따릅니다.

> **작성 일자**: 2026년 11월 4일 (최종 갱신: 2026년 11월 19일 v2.4.26 반영)  
> **작성자**: Stevenkyjin / Antigravity AI  
> **문서 버전**: 2.1.0 (Vercel 배포 및 나이트봇 무음 기본값 정책 반영)  
> **대상 저장소**:
> 1. `Stevenkyjin/aguk1ing` (Vercel Node 24 백엔드 `https://agu.thenoir.dev`)
> 2. `Stevenkyjin/aguk1ing_cloudflare` (Cloudflare Workers 크론 및 투네이션 중계기)

---

> [!IMPORTANT]
> **2026-11-19 운영 및 복구 현황 (v2.4.26)**:
> - **영구 제외 기능**: 수맘 랭킹 및 체류 시간 집계(`!수맘`, `!수맘시청`, `!내시청`, `!내기록`, VOD 수맘 댓글)는 **영구 제외(OFF)**를 엄격히 유지합니다.
> - **나이트봇 채팅 명령어**: 실시간 채팅 노출 방지를 위해 **기본 무음(Silent OFF / 200 OK 빈 본문)**으로 동작합니다. 필요 시 환경 변수(`NIGHTBOT_CHAT_COMMANDS_ENABLED=1`, `EXCEL_CHAT_COMMANDS_ENABLED=1`)로만 활성화합니다.
> - **핵심 백엔드 서비스**: 투네이션 실시간 후원 자동 적립, OBS 오버레이 3종, 06:00 KST 스택 리셋 크론, 1분 공지 크론 수신, 도배 3단계 채금, VOD 하이라이트 댓글 & 결산 카드는 **전면 가동(ON)** 상태입니다.

---

## 1. 작업 개요 및 원칙

본 문서는 **2026년 11월 4일 전면 셧다운(OFF)**된 시스템 인프라 및 기능들을 정상 가동 상태로 되돌리기 위한 **표준 작업지시서(Runbook)**입니다.

### 🚨 핵심 원칙 (제외 대상 엄수)
* **복구 대상**: 투네이션 자동 적립 및 리스너, Cloudflare 1분 크론, 24시간 교차 감시망, 06시 스택 자동 초기화 크론, OBS 오버레이, 하이라이트 타임라인 VOD 댓글, 자동 채금, 텔레그램 관리자 명령어, 나이트봇 실시간 명령어(옵트인).
* **영구 제외 (계속 OFF 유지)**:
  * ❌ **`!수맘`** (오늘의 수맘 TOP 10 채팅량 점유율 랭킹 기능)
  * ❌ **`!수맘시청`** / **`!내시청`** / **`!내기록`** (시청기록 및 체류 시간 집계 기능)
  * ❌ **VOD 댓글 내 수맘 랭킹 표기** 및 **텔레그램 결산 카드 내 수맘 표기**

---

## 2. 복구 대상 및 제외 대상 명세표

| 구분 | 컴포넌트/기능 | 복구 후 상태 | 복구 위치 및 설정값 |
| :--- | :--- | :---: | :--- |
| **나이트봇 채팅** | `!스택`, `!엑셀`, `!출석`, `!참여`, `!정답`, `!호출`, `!신고`, `!요약` | **기본 무음 (OFF)** | 환경변수 `NIGHTBOT_CHAT_COMMANDS_ENABLED=1`<br>`EXCEL_CHAT_COMMANDS_ENABLED=1` 설정 시 활성화 |
| **나이트봇 채팅** | `!수맘`, `!수맘시청`, `!내시청`, `!내기록` | **OFF (영구 제외)** | `main.ts` 내부 차단 로직 유지 (빈 응답 200 무음) |
| **텔레그램 원격** | `/today`, `/stack`, `/excel`, `/stream`, `/quiz`, `/draw`, `/ban`, `/unban`, `/maint`, `/pause` 등 | **ON** | `notify.ts`: `TELEGRAM_COMMANDS_DEFAULT = true` |
| **후원 자동 적립** | 투네이션 실시간 후원 스택/엑셀 자동 적립 | **ON** | `main.ts`: `DONATION_API_ENABLED = true`<br>`donation.ts`: `DONATION_AUTO_ACCUMULATE_ENABLED = true` |
| **중계기 리스너** | `toonation-listener` 웹소켓 수신 | **ON** | `curl -X POST /start` 실행 (`stopped: false`, `connected: true`) |
| **Cloudflare 크론**| `aguking-announce-cron` (1분 주기 공지 발송) | **ON** | `wrangler.jsonc`: `crons: ["* * * * *"]`<br>`src/index.js` 원복 후 `wrangler deploy` |
| **24시간 감시망** | `aguking-health-monitor` (3각 교차 점검) | **ON** | `wrangler.jsonc`: `crons: ["* * * * *"]`<br>`src/index.js` 원복 후 `wrangler deploy` |
| **정기 리셋 크론** | `cron.ts` (매일 06:00 KST 스택 초기화) | **ON** | `cron.ts`: `CRON_RESET_DEFAULT = true` (Vercel `CRON_RESET_ENABLED=1`) |
| **OBS 오버레이** | `/monitor` 배지, `/goal` 후원바, `/draw` 추첨기 | **ON** | `main.ts`: `MONITOR_OVERLAY_ENABLED = true`, `GOAL_OVERLAY_ENABLED = true`, `DRAW_OVERLAY_ENABLED = true` |
| **채팅 자동 채금** | 도배 방지 3단계 채금 및 3명 이상 신고 누적 채금 | **ON** | `ytchat.ts`: `AUTO_TIMEOUT_DEFAULT = true`, `SPAM_TIMEOUT_DEFAULT = true` |
| **방송 종료 VOD** | 하이라이트 타임라인 댓글 및 텔레그램 결산 리포트 | **ON** | `announce.ts`: `VOD_COMMENTS_ENABLED = true`, `SETTLEMENT_CARD_ENABLED = true` |

---

## 3. 1단계: 메인 저장소 (`Stevenkyjin/aguk1ing`) 복구 절차

작업 디렉터리: `aguk1ing` (Vercel 배포 연동)

### 3.1 `main.ts` 수정 및 환경변수
1. **나이트봇 채팅 명령어 활성화**:
   - v2.4.26부터는 소스코드를 직접 수정하지 않고 환경 변수로 제어합니다:
   ```env
   NIGHTBOT_CHAT_COMMANDS_ENABLED=1
   ```
   - 기본값(`0` 또는 미설정) 시 나이트봇 쿼리는 200 OK 빈 응답(`""`)으로 무음 대기합니다.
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

### 3.2 `excel.ts` 수정 및 환경변수
* **나이트봇 실시간 `!엑셀` 명령어 활성화**:
  - v2.4.26부터는 환경 변수로 제어합니다:
  ```env
  EXCEL_CHAT_COMMANDS_ENABLED=1
  ```
  - 기본값(`0` 또는 미설정) 시 엑셀 쿼리는 200 OK 빈 응답(`""`)으로 무음 대기합니다. 관리자 웹 화면(`/excel/admin`) 및 텔레그램 `/excel`은 상시 정상 가동됩니다.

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
1. 모든 수정 파일의 1행 버전을 일치시킵니다 (예: `// 2026.11.19 Ver. 2.4.26`).
2. 단위 테스트 및 타입 검사 (198개 테스트 100% 통과):
   ```bash
   deno check --allow-import main.ts excel.ts cron.ts
   deno test -A
   ```
3. Git 커밋 및 PR 생성 후 `main` 머지 시 Vercel 프로덕션에 자동 배포됩니다.

---

## 4. 2단계: Cloudflare Workers 저장소 (`Stevenkyjin/aguk1ing_cloudflare`) 복구 절차

작업 디렉터리: `aguk1ing_cloudflare`

### 4.1 `toonation-listener` 웹소켓 재가동
`POST /start` 엔드포인트를 호출하여 대기 모드를 풀고 투네이션 웹소켓을 다시 엽니다:
현재 제어 키를 비밀번호 관리자에서 PowerShell 세션 환경 변수 `CONTROL_SECRET`에 불러옵니다.

```powershell
if (-not $env:CONTROL_SECRET) { throw "CONTROL_SECRET is required" }
curl.exe -i -s -X POST "https://toonation-listener.qscesz0102.workers.dev/start" -H "x-control-key: $env:CONTROL_SECRET"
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

복구 완료 후 아래 6개 항목을 터미널에서 순서대로 호출하여 기대 결과와 일치하는지 확인합니다:

| 순번 | 검증 항목 | 명령어 | 기대 응답 |
| :---: | :--- | :--- | :--- |
| **1** | **Val Town 메인 헬스체크** | `curl.exe -s "https://aguking-stack.val.run/health"` | `{"ok":true,"service":"aguking-stack"}` |
| **2** | **투네이션 중계기 상태** | `curl.exe -s "https://toonation-listener.qscesz0102.workers.dev/health"` | `{"ok":true,"connected":true,"stopped":false}` |
| **3** | **공지 크론 워커 상태** | `curl.exe -s "https://aguking-announce-cron.qscesz0102.workers.dev/"` | `"예약 공지 발송기가 동작 중입니다..."` |
| **4** | **나이트봇 명령어 정상 복구** | `curl.exe -s "https://aguking-stack.val.run/?ch=아구&q=스택"` | 정상 스택 현황 텍스트 반환 |
| **5** | **🚨 수맘 랭킹 차단 유지 확인** | `curl.exe -s "https://aguking-stack.val.run/?ch=아구&q=수맘"` | **빈 문자열 (`""`) 무음 반환** |
| **6** | **🚨 수맘시청 차단 유지 확인** | `curl.exe -s "https://aguking-stack.val.run/?ch=아구&q=수맘시청"` | **빈 문자열 (`""`) 무음 반환** |

---

## 6. 비상 셧다운 재적용 (Emergency Shutdown)
만약 복구 후 다시 모든 기능을 전면 정지해야 할 경우:
1. `toonation-listener`: `curl.exe -X POST "https://toonation-listener.qscesz0102.workers.dev/stop" -H "x-control-key: $env:CONTROL_SECRET"`
2. `aguk1ing` (Val Town): `main.ts` / `cron.ts` / `notify.ts`의 플래그를 `false`로 되돌리고 배포.
3. `aguk1ing_cloudflare`: `wrangler.jsonc`의 `crons`를 `[]`로 변경 후 재배포.
