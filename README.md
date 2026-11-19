# 🎙️ Aguking Stack (아구킹 스택)

<div align="center">

![Deno](https://img.shields.io/badge/Runtime-Deno%20v2.x-000000?style=for-the-badge&logo=deno&logoColor=white)
![Node.js](https://img.shields.io/badge/Runtime-Node.js%2024.x-339933?style=for-the-badge&logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vercel](https://img.shields.io/badge/Host-Vercel%20(agu.thenoir.dev)-000000?style=for-the-badge&logo=vercel&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-198%20Passed%20(100%25)-brightgreen?style=for-the-badge&logo=checkmarx&logoColor=white)
![Version](https://img.shields.io/badge/Version-v2.4.26%20(Vercel)-blue?style=for-the-badge)

<p align="center">
  <b>유튜브 라이브 방송 · 투네이션 후원 중계 · 나이트봇 채팅 · 텔레그램 관리자를 결합한 고가용성 방송 도우미 분산 봇 시스템</b><br>
  <code>https://agu.thenoir.dev</code>
</p>

</div>

---

> [!NOTE]  
> **현재 운영 버전: `2026.11.19 Ver. 2.4.26 (Vercel Production & agu.thenoir.dev)`**  
> - **공식 도메인**: `https://agu.thenoir.dev` (Vercel Serverless Node 24 / Tokyo Turso libSQL SQLite 배포)  
> - **운영 원칙**:
>   - **나이트봇 채팅 명령어**: 기본 **무음(Silent OFF / 200 OK 빈 응답)** 상태로 대기하며, 필요 시 환경 변수(`NIGHTBOT_CHAT_COMMANDS_ENABLED=1`, `EXCEL_CHAT_COMMANDS_ENABLED=1`)로 개별 활성화합니다.
>   - **핵심 백엔드 서비스**: 투네이션 후원 자동 적립, OBS 오버레이 3종, 텔레그램 원격 제어, 06:00 KST 스택 초기화, 1분 공지 크론, 도배 3단계 자동 채금은 **전면 가동(ON)** 상태입니다.
>   - **영구 제외 기능**: 수맘 랭킹 및 시청 체류시간 집계는 **영구 제외(OFF)**를 엄격히 유지합니다.
> - 상세 동작 명세는 [`operation_Guide.md`](./operation_Guide.md)(나이트봇 운영 가이드 & 런북), [`WORKERS.md`](./WORKERS.md)(외부 워커 연동 계약), [`AGENTS.md`](./AGENTS.md)(개발자 및 에이전트 가이드), [`VERCEL_MIGRATION.md`](./VERCEL_MIGRATION.md)(Vercel 이전 가이드)를 참고하세요.  
> - 시스템 복구 상세 내역은 [**`RESTORATION_WORKBOOK_20261104.md`**](./RESTORATION_WORKBOOK_20261104.md)를 참고합니다.

---

## 📌 목차 (Table of Contents)

1. [시스템 아키텍처](#-시스템-아키텍처-system-architecture)
2. [현재 시스템 상태 요약](#-현재-시스템-상태-요약-v2425)
3. [핵심 기능 안내](#-핵심-기능-key-features)
   - [채널 잠금 (Channel-Lock) & 라이선스 가드](#1-채널-잠금-channel-lock--라이선스-가드)
   - [유튜브 스튜디오 영구 차단 대조기](#2-유튜브-스튜디오-영구-차단-대조기-match-tool)
   - [후원 자동 적립 및 상쇄 엔진](#3-후원-자동-적립-및-상쇄-엔진)
   - [게스트 엑셀 정산 (SQLite)](#4-게스트-엑셀-정산-sqlite)
   - [라이브 채팅 제재 & 참여 기능](#5-라이브-채팅-제재--참여-기능)
4. [명령어 가이드](#-명령어-가이드-commands-reference)
   - [나이트봇 시청자 명령어](#1-나이트봇-채팅-명령어-현재-무음-대기)
   - [텔레그램 원격 관리 명령어](#2-텔레그램-원격-관리자-명령어)
5. [환경 변수 체크리스트](#-환경-변수-체크리스트-environment-variables)
6. [보안 및 동시성 제어 아키텍처](#-보안-및-동시성-제어-아키텍처)
7. [백업 및 재해 복구](#-백업-및-재해-복구-backup--dr)
8. [테스트 스위트 (190 Tests)](#-테스트-스위트-190-tests)
9. [버전 변경 이력 (Changelog)](#-버전-변경-이력-changelog)

---

## 🏛️ 시스템 아키텍처 (System Architecture)

Aguking Stack은 외부 웹훅, 1분 크론, 채팅 폴링, 서버리스 스토리지(Blob & SQLite) 간 유기적인 데이터 파이프라인으로 구성되어 있습니다.

```mermaid
flowchart TB
    subgraph Clients["외부 진입점 (Clients & Webhooks)"]
        YT["YouTube Live Chat"]
        NB["Nightbot (urlfetch)"]
        TN["Toonation (웹소켓)"]
        TG["Telegram (웹훅/관리자)"]
    end

    subgraph Edge["Cloudflare Workers (Edge Infrastructure)"]
        CF_CRON["aguking-announce-cron<br>(1분 주기 핑)"]
        CF_TOON["toonation-listener<br>(Durable Object 큐)"]
        CF_MON["aguking-health-monitor<br>(24시간 3각 감시망)"]
    end

    subgraph Core["Vercel Serverless / Edge Core (agu.thenoir.dev)"]
        GUARD["integrity.ts<br>(Channel-Lock / agu.thenoir.dev)"]
        AUTH["core.ts<br>(PBKDF2 / CSRF / Rate-Limit)"]
        ROUTER{"main.ts 라우터"}
        
        MOD["youtube_mod.ts<br>(차단 대조 / 채금)"]
        ENG["engagement.ts<br>(퀴즈 / 출석 / 활력)"]
        DON["donation.ts<br>(스택 적립 / 공배수)"]
        NOTIFY["notify.ts<br>(텔레그램 카드 알림)"]
    end

    subgraph Storage["영속 데이터 계층 (Persistence - storage.ts)"]
        BLOB[("Vercel KV / Upstash / Blob<br>(스택 장부 / 분산 락)")]
        SQLITE[("Turso libSQL / SQLite<br>(게스트 엑셀 / 영구차단 DB)")]
    end

    YT --> CF_CRON
    TN --> CF_TOON
    NB --> GUARD
    TG --> GUARD

    CF_CRON -->|POST /admin/run-due| GUARD
    CF_TOON -->|POST /api/donation| GUARD

    GUARD --> AUTH --> ROUTER

    ROUTER --> MOD
    ROUTER --> ENG
    ROUTER --> DON
    ROUTER --> NOTIFY

    MOD <--> BLOB
    MOD <--> SQLITE
    DON <--> BLOB
    ENG <--> BLOB
```

---

## ⚡ 현재 시스템 상태 요약 (v2.4.26)

수맘 랭킹/체류 시간 집계(영구 제외) 및 나이트봇 실시간 명령어(기본 무음 대기)를 제외한 **모든 핵심 서비스가 전면 복구(ON)**되어 Vercel 프로덕션 환경(`https://agu.thenoir.dev`)에서 안정적으로 가동 중입니다.

| 기능 영역 | 컴포넌트 | 현재 상태 | 동작 설명 |
| :--- | :--- | :---: | :--- |
| **핵심 보안** | **채널 잠금 (Channel-Lock)** | **🟢 ON** | `ch=아구`, `ch=암본이수혁aguking` 외 비인가 채널 무단 호출 즉각 차단 |
| **관리 도구** | **스튜디오 영구 차단 대조기** | **🟢 ON** | `/admin/youtube-match-bans` 유튜브 스튜디오 명단 대조 및 영구 보존 DB 관리 |
| **관리 도구** | **텔레그램 원격 봇 명령어** | **🟢 ON** | 봇 알림 및 `/status`, `/today`, `/stack`, `/excel` 등 원격 조작 인터페이스 |
| **방송 채팅** | **나이트봇 실시간 명령어** | **⚪ 기본 무음 (OFF)** | 기본 200 OK 빈 본문(무음 대기). 환경변수(`NIGHTBOT_CHAT_COMMANDS_ENABLED=1`) 설정 시 즉시 활성화 |
| **방송 채팅** | **수맘 랭킹 / 체류 시간 집계** | **🔴 OFF (영구 제외)** | `!수맘`, `!수맘시청`, `!내시청`, `!내기록`, VOD 수맘 댓글 완전 차단(빈 응답 200 무음) |
| **후원 연동** | **투네이션 실시간 자동 적립** | **🟢 ON** | 실시간 후원 수신 API 및 스택 자동 가산 정상 가동 |
| **배경 작업** | **06:00 스택 리셋 & 1분 크론** | **🟢 ON** | 매일 06:00 KST 스택 초기화 및 예약 공지/엑셀 타이머 수신 가동 |
| **화면 송출** | **OBS 3종 오버레이** | **🟢 ON** | `/monitor`(배지), `/goal`(후원바), `/draw`(추첨기) 정상 송출 |
| **제재 방어** | **도배 3단계 제재 & 자동 채금** | **🟢 ON** | 9자 이상 반복 도배 3단계 타임아웃 및 3인 이상 신고 누적 자동 채금 |
| **방송 종료** | **VOD 하이라이트 댓글 & 결산** | **🟢 ON** | 방송 종료 시 타임라인 댓글 생성 및 텔레그램 결산 리포트 발송 (수맘 제외) |
| **사용량 집계**| **API 탭 및 사용량 지표** | **🟢 ON (Vercel)**| Vercel 일일 서버리스 호출량 및 한도 모니터링 공식 전환 |

---

## 🌟 핵심 기능 (Key Features)

### 1. 채널 잠금 (Channel-Lock) & 라이선스 가드
- **파일**: [`integrity.ts`](./integrity.ts), [`main.ts`](./main.ts)
- **안티-카피 제어 흐름 평탄화**:
  - 소스코드가 공개(Fork)되더라도 허가되지 않은 도메인이나 타 채널명(`ch` 파라미터)으로 실행되는 것을 원천 차단합니다.
  - 공식 채널(`PRIMARY_CHANNEL`, `아구`, `아구이수혁` 등) 외 접근 감지 시 `reportSecurityIncident`를 통해 텔레그램 🚨 침해 경보를 즉시 발송합니다.

### 2. 유튜브 스튜디오 영구 차단 대조기 (Match Tool)
- **파일**: [`youtube_mod.ts`](./youtube_mod.ts), [`admin_panels.ts`](./admin_panels.ts)
- **유튜브 스튜디오 명단 대조**:
  - 유튜브 스튜디오 "숨겨진 사용자" 텍스트를 복사해 붙여넣으면 봇 DB와 대조하여 **일치 / 스튜디오 단독 / 봇 단독**으로 정밀 분류합니다.
- **7일 TTL 분리 영구 보존 DB**:
  - 일반 임시 차단(7일 TTL)과 달리 영구 제재 대상은 영구 보존 테이블(`yt_perm_ban_*`)에 영구 저장되며, KST 일시 및 사유를 CSV로 내보낼 수 있습니다.

### 3. 후원 자동 적립 및 상쇄 엔진
- **파일**: [`donation.ts`](./donation.ts), [`stack.ts`](./stack.ts)
- **단가별 자동 상쇄 규칙**:
  - `11,900원 (흡연)` ↔ `12,000원 (금연)` : 상호 차감 및 상쇄
  - `14,000원 (먹어)` ↔ `15,000원 (먹지마)` : 상호 차감 및 상쇄
- **공배수 우선 판정 알고리즘**:
  - 복수 단가의 배수인 경우 후원 메시지의 키워드를 대조하여 1순위로 자동 귀속하며, 판정이 모호한 경우 `선택 대기`로 격리 후 텔레그램 버튼으로 원클릭 수동 결정을 지원합니다.

### 4. 게스트 엑셀 정산 (SQLite)
- **파일**: [`excel.ts`](./excel.ts), [`excel_ui.ts`](./excel_ui.ts)
- **원자적 트랜잭션 기반 장부**:
  - Tokyo Turso libSQL SQLite를 백엔드로 사용하여 게스트별 실시간 후원액을 정산합니다.
  - `매일 06:00 KST` 방송일 변경 시 자동으로 이전 표를 보관하고 신규 표로 리셋하며, 정산 실수 시 "되돌리기(Undo)" 트랜잭션을 지원합니다.

### 5. 라이브 채팅 제재 & 참여 기능
- **파일**: [`ytchat.ts`](./ytchat.ts), [`engagement.ts`](./engagement.ts), [`report.ts`](./report.ts)
- **도배 3단계 차등 제재**:
  - `1차 60분 채금` ➔ `2차 3시간 채금` ➔ `3차 채널 영구 숨김 (/ban)`
  - 8자 이하 연호, 초성 웃음(ㅋㅋㅋ), 리액션, 명령어는 도배 채금에서 무조건 제외됩니다.
- **신고 누적 채금**:
  - 시청자 `!신고 @닉네임 [사유]` 접수 시 3명 누적마다 10분씩 단계적 타임아웃이 자동 부과됩니다.

---

## 💬 명령어 가이드 (Commands Reference)

### 1. 나이트봇 채팅 명령어 (⚪ 기본 무음 대기 / 옵트인 활성화)

> [!NOTE]
> 실시간 방송 채팅의 무결성을 위해 나이트봇 명령어는 **기본 무음(Silent OFF, 200 OK 빈 본문)**으로 동작합니다.  
> 환경 변수 `NIGHTBOT_CHAT_COMMANDS_ENABLED=1` (엑셀의 경우 `EXCEL_CHAT_COMMANDS_ENABLED=1`)을 설정하면 아래 명령어들이 즉시 활성화됩니다 (단, 수맘 랭킹 및 체류시간 집계는 영구 제외). 자세한 설정 및 점검은 [`operation_Guide.md`](./operation_Guide.md)를 참고하세요.

| 명령어 | 매개변수 | 설명 |
| :--- | :--- | :--- |
| `!스택` | `[추가/차감/삭제] [항목] [수량]` | 현재 스택 현황 조회 또는 스택 수량 변경 |
| `!엑셀` | `[이름] [금액]` / `어제` | 게스트 엑셀 현황 조회 또는 금액 가감 |
| `!출석` | — | 오늘 출석체크 (1인 1회 엄격 보장, 순번 부여) |
| `!참여` | `[내용]` | 방송 중 진행되는 즉석 룰렛/추첨에 참가 |
| `!호출` | `[대상]` | 관리자 호출 (텔레그램 즉시 긴급 호출 알림) |
| `!신고` | `@대상 [사유]` | 불량 시청자 신고 접수 (누적 시 자동 채금 연동) |

### 2. 텔레그램 원격 관리자 명령어

알림 채널 대화방에서 `/` 명령어로 방송 시스템을 원격 제어합니다.

| 명령어 | 한글 별칭 | 권한 | 동작 설명 |
| :--- | :---: | :---: | :--- |
| `/today` | `오늘` | 전체 | 오늘(06시 이후) 총 후원 건수, 금액, 적립 현황 종합 요약 |
| `/stack` | `스택` | 전체 | 현재 실시간 스택 현황 카드 표출 |
| `/excel` | `엑셀` | 전체 | 게스트 엑셀 현재 장부 및 합계 표출 |
| `/stream` | `방송` | 전체 | 현재 유튜브 방송 상태, 방송 시간, 리방 카운트다운 조회 |
| `/status` | `상태` | 전체 | 크론 수신 상태, 저장소 헬스체크, 미해결 인시던트 조회 |
| `/ban [닉네임]` | — | **관리자** | 대상 영구 차단 및 최근 채팅 10개 즉시 삭제 |
| `/tempchat [닉]` | — | **관리자** | 대상 N초간 실시간 채팅 금지 (기본 300초) |
| `/unban [ID]` | — | **관리자** | 유튜브 채널 ID 기준 차단 해제 |
| `/pause` / `/resume`| — | **관리자** | 긴급 방송 전체 기능 일시 정지 / 점검 해제 |

---

## 🛠️ 환경 변수 체크리스트 (Environment Variables)

### 1. 코어 및 Vercel 서버리스 설정

| 변수명 | 필수 여부 | 기본값 | 설명 |
| :--- | :---: | :---: | :--- |
| `ADMIN_ACCOUNTS` | **필수** | — | 관리자 Basic 인증 (`아이디:pbkdf2$반복횟수$salt$hash` 형태) |
| `STACK_API_SECRET` | **필수** | — | 내부 서버 간 통신 및 06시 스택 초기화 인증 시크릿 |
| `DONATION_API_SECRET`| **필수** | — | 투네이션 중계기 웹훅 전용 인증 키 (`POST /api/donation`) |
| `ANNOUNCEMENT_CRON_SECRET`| **필수** | — | Cloudflare 1분 크론 전용 인증 키 (`POST /admin/announcement-run-due`) |
| `TURSO_DATABASE_URL` | **필수** | — | Turso libSQL SQLite 클라우드 DB 접속 URL |
| `TURSO_AUTH_TOKEN` | **필수** | — | Turso libSQL SQLite 인증 토큰 |
| `KV_REST_API_URL` | **필수** | — | Upstash Redis / Vercel KV REST URL |
| `KV_REST_API_TOKEN` | **필수** | — | Upstash Redis / Vercel KV REST Token |
| `PRIMARY_CHANNEL` | 선택 | `암본이수혁aguking` | 시스템 기본 기준 채널 식별자 |
| `NIGHTBOT_CHAT_COMMANDS_ENABLED` | 선택 | `0` (기본 무음) | 나이트봇 실시간 명령어 응답 허용 여부 (`1` 설정 시 활성화) |
| `EXCEL_CHAT_COMMANDS_ENABLED` | 선택 | `0` (기본 무음) | 엑셀 실시간 명령어 응답 허용 여부 (`1` 설정 시 활성화) |
| `CRON_SECRET` | 선택 | — | Vercel 06:00 KST 크론 요청 Bearer 인증 키 |
| `CRON_RESET_ENABLED` | 선택 | `1` | Vercel 06:00 KST 스택 일일 초기화 가동 여부 |
| `VERCEL_DAILY_RUNS` | 선택 | `100000` | 일일 Vercel 서버리스 호출 한도 모니터링 기준치 |

### 2. 외부 서비스 연동

| 변수명 | 연동 대상 | 설명 |
| :--- | :---: | :--- |
| `TELEGRAM_BOT_TOKEN` | 텔레그램 | 관리자 알림 및 원격 제어 봇 토큰 |
| `TELEGRAM_CHAT_ID` | 텔레그램 | 알림을 수신할 대화방/그룹 고유 ID |
| `TELEGRAM_ADMIN_IDS` | 텔레그램 | 원격 제어 명령 및 승인 버튼 클릭 권한자 ID 목록 (쉼표 구분) |
| `YOUTUBE_CLIENT_ID` / `_SECRET` | YouTube | 모더레이터(스패너) 계정 OAuth 인증 정보 |
| `YOUTUBE_CHANNEL_ID` | YouTube | 방송 모니터링 대상 채널 고유 ID |
| `GEMINI_API_KEY` | Google AI | Gemini 기반 실시간 방송 스마트 요약 API 키 |

---

## 🔒 보안 및 동시성 제어 아키텍처

Aguking Stack은 실시간 방송의 특수 환경(순간 트래픽 폭증, 다중 동시 후원)에 대응하기 위해 다층 방어 체계를 갖추고 있습니다.

1. **2중 잠금 (Double-Locking Strategy)**:
   - **인메모리 락 (`withLocalLock`)**: `AsyncLocalStorage`를 활용하여 비동기 실행 흐름 간 재진입 데드락 방지.
   - **분산 Blob 리스 (`withBlobLease`)**: 서버리스 인스턴스 간 경쟁 상태를 원천 차단.
2. **CSRF 3중 검증 체계**:
   - 브라우저 메타데이터 `Sec-Fetch-Site: cross-site` 즉각 차단.
   - 관리자 전용 커스텀 헤더 `X-Requested-With: aguking-admin` 대조.
   - 관리자 세션 쿠키 `SameSite`, `HttpOnly`, `Secure` 격리.
3. **민감 정보 마스킹 (`maskSensitive`)**:
   - 에러 로그, 텔레그램 알림 발송 시 토큰, 비밀번호 해시, OAuth 시크릿이 절대 노출되지 않도록 전수 정규식 마스킹 처리.

---

## 💾 백업 및 재해 복구 (Backup & DR)

- **백업 다운로드**: `GET /admin/backup?safe=1` (Blob 화이트리스트 데이터 + SQLite 4개 테이블 통합 JSON)
- **트랜잭션 복원**: `POST /admin/restore` (적용 중 오류 발생 시 Blob 및 SQLite 스냅샷 롤백 자동 수행)
- **상세 복구 절차**: 셧다운된 기능을 원래 상태로 되돌리는 표준 가이드는 [**`RESTORATION_WORKBOOK_20261104.md`**](./RESTORATION_WORKBOOK_20261104.md)를 참조하세요.

---

## 🧪 테스트 스위트 (198 Tests)

본 프로젝트는 28개 테스트 스위트에서 **총 198개의 단위 및 통합 테스트가 100% 통과**하는 상태를 유지합니다.

```bash
# 전체 테스트 실행
deno test -A

# 타입 검사 실행
deno check --allow-import main.ts excel.ts cron.ts api/*.ts
```

```
✓ ban_matching_test.ts          (5 tests)  - 스튜디오 영구차단 대조, 파싱, 마이그레이션 검증
✓ call_test.ts                  (4 tests)  - 호출 쿨다운 및 중복 방어 검증
✓ card_format_test.ts           (6 tests)  - 텔레그램 카드 포맷 및 HTML 주입 방어
✓ core_test.ts                 (16 tests)  - 인증, 분산 락, DDoS 차단, 마스킹 검증
✓ donation_test.ts              (5 tests)  - 후원 단가 분류, 룰렛 집계 검증
✓ engagement_test.ts           (22 tests)  - 퀴즈, 출석 1인 1회 중복 방지, 닉네임 정규화
✓ excel_test.ts                 (7 tests)  - SQLite 장부 트랜잭션, 복구 안정성 검증
✓ goal_test.ts                  (3 tests)  - 후원 목표바 연산 및 표시 검증
✓ integrity_test.ts             (7 tests)  - 채널 잠금, 해시 대조, 변조 방지 검증
✓ monitor_drag_test.ts          (3 tests)  - UI 드래그 인터랙션 검증
✓ nightbot_oauth_test.ts        (2 tests)  - 나이트봇 토큰 갱신 및 검증
✓ ops_backup_test.ts            (3 tests)  - 전체 백업 및 스키마 검증
✓ ops_toonation_test.ts         (7 tests)  - 투네이션 헬스체크 및 큐 상태 검증
✓ report_test.ts               (11 tests)  - 신고 누적 타임아웃(10분 단위 누적) 검증
✓ restore_sqlite_test.ts        (4 tests)  - SQLite 롤백 및 복구 검증
✓ restore_transaction_test.ts   (2 tests)  - 원자적 트랜잭션 복구 검증
✓ review_regression_test.ts    (11 tests)  - v2.4.6~v2.4.26 회귀 버그 및 무음 응답 검증
✓ security_logging_test.ts      (3 tests)  - 보안 침해 사건 로깅 및 텔레그램 발송 검증
✓ stack_test.ts                 (6 tests)  - 스택 연산, 마일스톤 달성 검증
✓ stream_test.ts                (6 tests)  - 방송 상태 감지 및 결산 검증
✓ summary_test.ts               (2 tests)  - Gemini 방송 요약 및 캐시 검증
✓ timers_test.ts                (3 tests)  - 타이머 채널 식별 및 점검 모드 검증
✓ ytchat_test.ts               (31 tests)  - 도배 3단계 제재, 화력 하이라이트 검증
✓ archive/valtown/loader_test.ts(7 tests)  - 레거시 동적 번들 무결성 검증
✓ vercel/app_test.ts            (3 tests)  - Vercel 앱 진입점 및 Nightbot 무음 라우팅 검증
✓ vercel/bridge_test.ts         (3 tests)  - Deno-Node 브리지 환경변수/런타임 검증
✓ vercel/driver_test.ts         (3 tests)  - Vercel esbuild 빌드 드라이버 검증
✓ vercel/storage_test.ts        (9 tests)  - Turso SQLite 및 KV 스토리지 어댑터 검증

결과: 198 passed | 0 failed (소요 시간: ~19s)
```

---

## 📜 버전 변경 이력 (Changelog)

<details>
<summary><b>주요 릴리스 이력 펼치기 / 접기</b></summary>

| 버전 | 일자 | 주요 변경 내용 | 관련 모듈 |
| :---: | :---: | :--- | :--- |
| **v2.4.26** | 2026-11-19 | 나이트봇 실시간 명령어 전면 기본 무음화(Silent), KST 유틸 중앙화, 198개 테스트 완비 | `main.ts` `excel.ts` `shared.ts` |
| **v2.4.25** | 2026-11-14 | Vercel API 사용량 모니터링 공식 전환 및 Vercel 이전 가이드 완비 | `usage.ts` `admin_panels.ts` |
| **v2.4.24** | 2026-11-14 | 핵심 서비스 전면 복구 (수맘 랭킹 및 체류시간 집계 영구 제외 원칙 준수) | `main.ts` `cron.ts` `notify.ts` |
| **v2.4.22** | 2026-11-04 | 크론 스케줄러(06시 초기화, 1분 크론, 투네이션 수신 API) 전면 비활성화 (190개 테스트) | `cron.ts` `main.ts` |
| **v2.4.21** | 2026-11-04 | 텔레그램 원격 봇 명령어 전면 비활성화 및 완전 셧다운 (189개 테스트) | `notify.ts` |
| **v2.4.20** | 2026-11-04 | 핵심 3대 기능 제외 전면 셧다운 및 나이트봇 무음 처리 (`textResponse("")`) | `main.ts` `ytchat.ts` |
| **v2.4.19** | 2026-11-04 | 수맘 랭킹 관련 전체 기능 전면 비활성화 (VOD 댓글, 나이트봇 무음) | `engagement.ts` `announce.ts` |
| **v2.4.18** | 2026-11-03 | 시청기록 및 체류시간 집계 기능 전면 비활성화 | `engagement.ts` `main.ts` |
| **v2.4.17** | 2026-11-03 | 나이트봇 시청자 명령어 403 Forbidden 권한 오류 전면 해제 | `main.ts` `admin_parts.ts` |
| **v2.4.16** | 2026-11-02 | 수맘 랭킹 1위~10위 아이콘 뱃지 전수 적용 (`🥇`~`✨`) | `engagement.ts` `announce.ts` |
| **v2.4.15** | 2026-11-02 | 채널 잠금(Channel-Lock) '아구'·'아구이뽀' 허용 및 느낌표 쿼리 호환 | `integrity.ts` `main.ts` |
| **v2.4.14** | 2026-11-01 | 수맘 시청기록 및 체류시간 추적 집계 기능 (`!수맘시청`, `!내시청`) | `engagement.ts` `tg_commands.ts` |
| **v2.4.10** | 2026-10-31 | 나이트봇 계정 수맘 랭킹 집계 완전 제외 처리 | `engagement.ts` `summary.ts` |
| **v2.4.6** | 2026-10-30 | 유튜브 스튜디오 숨겨진 사용자 명단 대조 분석기(Match Tool) 및 영구 보존 DB 분리 | `youtube_mod.ts` `admin_panels.ts` |
| **v2.4.4** | 2026-10-28 | 도배 3단계 차등 제재 구축 (1차 60분 ➔ 2차 3시간 ➔ 3차 영구 숨김) | `ytchat.ts` `announce.ts` |
| **v2.2.0** | 2026-10-24 | 시청자 참여 3종 세트 (스피드 퀴즈 `/quiz`, 출석체크 `!출석`, OBS 즉석 룰렛 `/draw`) | `engagement.ts` `main.ts` |
| **v2.0.0** | 2026-10-22 | 시청자 신고 시스템(`!신고`) 폴리스 정식화 및 대시보드 구축 | `report.ts` `admin_panels.ts` |
| **v1.8.0** | 2026-10-16 | CSRF/Same-Origin 3중 방어, 분산 IP 차단 동기화, 백업 안전 모드 | `core.ts` `ops.ts` |

</details>

---

<div align="center">
  <sub>Copyright (c) 2026 Stevenkyjin. All rights reserved. 본 프로젝트는 허가 없이 무단 복제 및 전재를 금합니다.</sub>
</div>
