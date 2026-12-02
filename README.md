# 🎙️ Aguking Stack (아구킹 스택)

<div align="center">

![Deno](https://img.shields.io/badge/Runtime-Deno%20v2.x-000000?style=for-the-badge&logo=deno&logoColor=white)
![Node.js](https://img.shields.io/badge/Runtime-Node.js%2024.x-339933?style=for-the-badge&logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vercel](https://img.shields.io/badge/Host-Vercel%20(agu.thenoir.dev)-000000?style=for-the-badge&logo=vercel&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)
![Version](https://img.shields.io/badge/Version-v2.4.34%20(Vercel)-blue?style=for-the-badge)

<p align="center">
  <b>유튜브 라이브 방송 · 투네이션 후원 중계 · 나이트봇 채팅 · 텔레그램 관리자를 결합한 고가용성 방송 도우미 분산 봇 시스템</b><br>
  <code>https://agu.thenoir.dev</code>
</p>

</div>

---

> **소스 버전 v2.4.34 · 문서 점검 2026-12-03**
>
> 공식 주소는 `https://agu.thenoir.dev`입니다. 기본 Vercel 빌드는 Node.js 24에서 스택 `/`과 엑셀 `/excel/`을 함께 제공합니다.
>
> 운영자는 [나이트봇 운영 가이드](./operation_Guide.md)와 [채널 키 관리](./CHANNEL_KEYS.md)에서 등록 URL과 기대 응답을 확인할 수 있습니다. 배포·OAuth 설정은 [Vercel 가이드](./VERCEL_MIGRATION.md), 외부 연동은 [Workers 문서](./WORKERS.md), 개발 규칙은 [AGENTS.md](./AGENTS.md)에 있습니다.

---

## 📌 목차 (Table of Contents)

1. [시스템 아키텍처](#-시스템-아키텍처-system-architecture)
2. [기능과 실행 조건](#-기능과-실행-조건)
3. [핵심 기능 안내](#-핵심-기능-key-features)
   - [채널 잠금 (Channel-Lock) & 라이선스 가드](#1-채널-잠금-channel-lock--라이선스-가드)
   - [유튜브 스튜디오 영구 차단 대조기](#2-유튜브-스튜디오-영구-차단-대조기-match-tool)
   - [후원 자동 적립 및 상쇄 엔진](#3-후원-자동-적립-및-상쇄-엔진)
   - [게스트 엑셀 정산 (SQLite)](#4-게스트-엑셀-정산-sqlite)
   - [라이브 채팅 제재 & 참여 기능](#5-라이브-채팅-제재--참여-기능)
4. [명령어 가이드](#-명령어-가이드-commands-reference)
   - [나이트봇 시청자 명령어](#1-나이트봇-채팅-명령어-채널-키--nightbot-헤더-인가-on)
   - [텔레그램 원격 관리 명령어](#2-텔레그램-원격-관리자-명령어)
5. [환경 변수 체크리스트](#-환경-변수-체크리스트-environment-variables)
6. [보안 및 동시성 제어 아키텍처](#-보안-및-동시성-제어-아키텍처)
7. [백업 및 재해 복구](#-백업-및-재해-복구-backup--dr)
8. [검증](#-검증)
9. [버전 변경 이력 (Changelog)](#-버전-변경-이력-changelog)

---

## 🏛 시스템 아키텍처 (System Architecture)

Vercel이 스택과 엑셀 HTTP 요청을 받아 처리합니다. Cloudflare의 1분 공지와 Vercel의 일일 초기화는 각각 다른 경로를 호출합니다.

```mermaid
flowchart TD
    N["Nightbot"] -->|스택 명령·타이머| M["main.ts"]
    N -->|엑셀 명령·타이머| E["excel.ts"]
    W["Cloudflare 공지 Worker"] -->|POST /admin/announcement-run-due| M
    T["투네이션 중계기"] -->|POST /api/donation| M
    V["Vercel Cron"] -->|GET /api/cron| C["cron.ts"]
    C -->|POST /api/stack| M
    M --> J["스택·설정 JSON"]
    E --> J
    E --> S["Turso 장부"]
    M -->|엑셀 백업·복원| S
```

메인은 텔레그램 웹훅과 OBS 화면도 제공합니다. JSON 저장소는 기본으로 Turso를 사용하며, KV REST 주소와 토큰을 지정하면 Upstash KV를 사용합니다. [저장소 어댑터](./storage.ts) · [Vercel 진입점](./vercel/entry.ts)

---

## ⚡ 기능과 실행 조건

| 기능 | 소스 기준 동작 | 운영 확인 위치 |
| --- | --- | --- |
| 나이트봇 스택·엑셀 | 허용된 채널 키와 Nightbot 헤더로 명령·타이머를 처리합니다. | 채널 설정, 방송 채팅, Nightbot 타이머 |
| 수맘 랭킹·체류시간 | `!수맘`, `!수맘시청`, `!내시청`, `!내기록`과 VOD 수맘 댓글은 영구 제외입니다. | 채팅 응답 및 VOD 댓글 |
| 후원 적립·OBS | 후원 중계기를 통해 스택을 갱신하고 `/monitor`, `/goal`, `/draw` 화면을 제공합니다. | 중계기 상태, 후원 이력, OBS 소스 |
| 일일 초기화·1분 공지 | 스택 초기화는 KST 06시 Vercel Cron, 공지·엑셀 타이머 동기화는 Cloudflare 1분 호출에서 처리합니다. | 채널별 초기화 이력, 공지 처리 기록 |
| 유튜브 채팅·제재·방송 종료 | 모더레이터 OAuth와 기능 설정에 따라 채팅 수집, 자동 채금, VOD 하이라이트와 결산을 처리합니다. | 관리자 봇 탭, 방송 로그, 결산 알림 |
| 관리자 도구 | 스튜디오 영구 차단 명단 대조, 텔레그램 원격 관리, 일일 사용량 집계를 제공합니다. | 관리자 화면, 텔레그램, API 탭 |

실제 가동 상태는 대상 배포의 SHA, 연결 계정, 채널별 설정과 처리 기록을 대조해 확인합니다.

---

## 🌟 핵심 기능 (Key Features)

### 1. 채널 잠금 (Channel-Lock) & 라이선스 가드
- **파일**: [`integrity.ts`](./integrity.ts), [`main.ts`](./main.ts)
- **안티-카피 제어 흐름 평탄화**:
  - 배포 도메인 검사를 유지하며, 메인·엑셀 나이트봇 요청에는 활성 채널의 전용 키를 요구합니다.
  - 기본 인가 채널 목록은 없습니다. 기존 채널명이나 `PRIMARY_CHANNEL`도 키가 없거나 다르면 비인가이며, 비인가 요청마다 차단 사유와 저작권 문구를 반환합니다.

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
  - 채널의 자동 비우기가 켜져 있으면 KST 06시 이후 첫 인가된 요청에서 현재 표를 비우고 이력을 남깁니다. 정산 실수는 관리자 이력에서 되돌릴 수 있습니다.

### 5. 라이브 채팅 제재 & 참여 기능
- **파일**: [`ytchat.ts`](./ytchat.ts), [`engagement.ts`](./engagement.ts), [`report.ts`](./report.ts)
- **도배 3단계 차등 제재**:
  - `1차 60분 채금` ➔ `2차 3시간 채금` ➔ `3차 채널 영구 숨김 (/ban)`
  - 8자 이하 연호, 초성 웃음(ㅋㅋㅋ), 리액션, 명령어는 도배 채금에서 무조건 제외됩니다.
- **신고 누적 채금**:
  - 시청자 `!신고 @닉네임 [사유]` 접수 시 3명 누적마다 10분씩 단계적 타임아웃이 자동 부과됩니다.

---

## 💬 명령어 가이드 (Commands Reference)

### 1. 나이트봇 채팅 명령어 (채널 키 & Nightbot 헤더 인가 ON)

메인·엑셀 나이트봇 경로는 해당 채널의 전용 키(`channel_keys`)가 일치하고 `channel_access`에서 차단되지 않았을 때만 허용합니다. 키가 없는 채널은 비인가이며, 비인가 요청(구형 타이머 경로 포함)이 차단되면 차단 사유와 `Copyright (c) 2026 Stevenkyjin. All rights reserved.`를 HTTP 200으로 반환합니다.

> [!NOTE]
> 유효한 채널 키가 있더라도 `Nightbot-User` 및 타이머(`Nightbot-Channel`) 헤더가 없는 일반 HTTP 호출에는 HTTP 200 빈 본문(`""`)으로 무응답 처리합니다. 수맘 랭킹 및 체류시간 집계(`!수맘`, `!수맘시청`, `!내시청`, `!내기록`)는 영구 제외입니다. 자세한 운영 절차는 [`operation_Guide.md`](./operation_Guide.md)를 참고하세요.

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

## 🛠 환경 변수 체크리스트 (Environment Variables)

### 1. 코어 및 Vercel 서버리스 설정

| 변수명 | 필수 여부 | 기본값 | 설명 |
| :--- | :---: | :---: | :--- |
| `ADMIN_ACCOUNTS` | **필수** | — | 관리자 Basic 인증 (`아이디:pbkdf2$반복횟수$salt$hash` 형태) |
| `STACK_API_SECRET` | **필수** | — | 내부 서버 간 통신 및 06시 스택 초기화 인증 시크릿 |
| `DONATION_API_SECRET`| **필수** | — | 후원 전송 및 ID 대조 전용 키. 중계기는 같은 이름의 Secret을 `x-donation-key`로 보냅니다. |
| `ANNOUNCEMENT_CRON_SECRET`| **필수** | — | Cloudflare 1분 크론 전용 인증 키 (`POST /admin/announcement-run-due`) |
| `TURSO_DATABASE_URL` | **필수** | — | Turso libSQL SQLite 클라우드 DB 접속 URL |
| `TURSO_AUTH_TOKEN` | **필수** | — | Turso libSQL SQLite 인증 토큰 |
| `KV_REST_API_URL` | **선택** | — | Upstash Redis / Vercel KV REST URL (`SCAN` 기반 `list()` 지원, 미설정 시 Turso `app_json_store` 사용) |
| `KV_REST_API_TOKEN` | **선택** | — | Upstash Redis / Vercel KV REST Token |
| `PRIMARY_CHANNEL` | 선택 | `암본이수혁aguking` | 시스템 기본 기준 채널 식별자 |
| `APP_ENTRY` | 선택 | `main` | 기본 빌드에서 스택과 `/excel`을 함께 제공. `excel`은 별도 엑셀 빌드 |
| `STACK_URL` | 선택 | `https://agu.thenoir.dev` | 메인 서비스 주소 |
| `EXCEL_URL` | 선택 | 메인 오리진 + `/excel` | 엑셀 링크 생성에 사용할 주소. 별도 프로젝트라면 해당 서비스 주소 지정 |
| `CRON_SECRET` | 일일 초기화 사용 시 필수 | — | Vercel 06:00 KST 크론 요청 Bearer 인증 키 (`GET /api/cron`) |
| `CRON_RESET_ENABLED` | 선택 | 활성 | 설정 시 앞뒤 공백을 제거한 `1`만 활성. `0`, 빈 값, `true`는 비활성 |
| `VERCEL_DAILY_RUNS` | 선택 | `100000` | 일일 Vercel 서버리스 호출 한도 모니터링 기준치 |

### 2. 외부 서비스 연동

| 변수명 | 연동 대상 | 설명 |
| :--- | :---: | :--- |
| `TELEGRAM_BOT_TOKEN` | 텔레그램 | 관리자 알림 및 원격 제어 봇 토큰 |
| `TELEGRAM_CHAT_ID` | 텔레그램 | 알림을 수신할 대화방/그룹 고유 ID |
| `TELEGRAM_ADMIN_IDS` | 텔레그램 | 원격 제어 명령 및 승인 버튼 클릭 권한자 ID 목록 (쉼표 구분) |
| `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` | YouTube | 모더레이터(스패너) 계정 OAuth 인증 정보 |
| `YOUTUBE_CHANNEL_ID` | YouTube | 방송 모니터링 대상 채널 고유 ID |
| `GEMINI_API_KEY` | Google AI | Gemini 기반 실시간 방송 스마트 요약 API 키 |

---

## 🔒 보안 및 동시성 제어 아키텍처

- 스택과 장부 변경은 로컬 잠금과 저장소 잠금으로 조정합니다. 메인 공개 명령의 잠금 충돌은 빈 응답, 엑셀 장부 잠금 충돌은 재시도 가능한 HTTP 503으로 처리합니다.
- 관리자 경로는 Basic 인증을 사용하며, 브라우저에서 보내는 변경 요청은 `sameOrigin()` 검사를 거칩니다.
- 보안 감사 기록과 알림에서 요청 URL 및 오류의 민감값을 마스킹합니다. [공통 처리](./core.ts) · [알림과 로그](./notify.ts)

---

## 💾 백업 및 재해 복구 (Backup & DR)

- **공유용 백업**은 `GET /admin/backup?safe=1`에서 받습니다. 채널 키, 방송 화면 편집 토큰, 텔레그램 설정을 제외합니다. 스택 기록과 엑셀 장부는 포함됩니다.
- **복구용 백업**은 `GET /admin/backup`에서 받습니다. 두 형식 모두 관리자 로그인이 필요합니다.
- 관리자 복원에서 파일을 고르면 채널·표별 추가, 변경, 삭제 건수와 개별 변경 최대 100건을 표시합니다. 확인 뒤 장부가 바뀌면 다시 미리보기를 요구합니다.
- **트랜잭션 복원**: `POST /admin/restore` (적용 중 오류 발생 시 Blob 및 SQLite 스냅샷 롤백 자동 수행)
- 배포 복구와 엑셀 되돌리기 절차는 [운영 가이드](./operation_Guide.md#장애-대응과-복구)에 있습니다. 11월 4일 셧다운 당시 작업은 [과거 복구 기록](./RESTORATION_WORKBOOK_20261104.md)에서 확인할 수 있습니다.

---

## 채널 키 관리

`/admin`의 설정 → 채널 설정에서 전용 키를 만들고 Nightbot에 적용합니다. 같은 **채널 키 관리** 영역에서 사용자 이름·사용 허용·차단 상태도 함께 관리합니다. 다른 채널은 화면 위에서 선택합니다. 별도 사용자 키는 발급하지 않습니다. 기존 키는 유지하며 차단은 메인·엑셀의 다음 요청부터 적용합니다. 자세한 계약은 [CHANNEL_KEYS.md](./CHANNEL_KEYS.md)를 참조합니다.

## 🧪 검증

PR과 main 푸시에서 Deno 검사와 Node 24 타입 검사·번들 회귀 테스트·두 빌드를 실행합니다. 로컬에서는 Node.js 24와 Deno 2.x에서 저장소 루트를 기준으로 실행합니다.

```bash
npm ci
deno check --allow-import main.ts excel.ts cron.ts
deno test -A
npm run check:vercel
npm run test:vercel
npm run build
APP_ENTRY=excel npm run build
```

Val Town 전용 배포 로더와 해당 로더의 테스트는 제거했습니다. 활성 애플리케이션의 회귀 테스트는 유지합니다. 검사 통과 여부는 각 실행 결과로 확인하며, 로컬 검사와 프로덕션 동작 확인을 구분합니다.

현재 Vercel 빌드는 `esm.town` Blob·SQLite import를 `vercel/storage.ts`·`vercel/sqlite.ts`로 치환합니다. 남아 있는 import는 실행 경로의 일부이며, Val Town 전용 배포 자료를 제거하면서 함께 삭제하지 않습니다.

---

## 📜 버전 변경 이력 (Changelog)

<details>
<summary><b>주요 릴리스 이력 펼치기 / 접기</b></summary>

| 버전 | 일자 | 주요 변경 내용 | 관련 모듈 |
| :---: | :---: | :--- | :--- |
| **v2.4.34** | 2026-12-03 | 스택 수량과 이력 동시 저장, 미전송 예약 보호, 엑셀 기록 CSV 전체 내려받기, 06시 초기화 실패 응답 | `stack.ts` `announce.ts` `excel.ts` `cron.ts` |
| **v2.4.33** | 2026-12-01 | 후원 수신 장부 대조와 지연 경보, 채널·행별 복원 미리보기, PR에서 Node 24 검증 | `donation.ts` `ops.ts` `restore_preview.ts` |
| **v2.4.32** | 2026-12-01 | Nightbot 명령 인증, 채팅 제재 출처 검증, 공유용 백업 토큰 제거, 방송 요약 오류 비공개 | `main.ts` `ops.ts` `summary.ts` |
| **v2.4.31** | 2026-11-28 | 채널 전용 키·`channel_access` 인가 일원화, 스토리지 어댑터 통일, Nightbot 명령·타이머 실시간 응답(ON), Turso 백업/복원 Row 정규화, `/excel` 통합 마운트·KV `SCAN` 지원 | `storage.ts` `ops.ts` `timers.ts` `excel.ts` `excel_ui.ts` `admin_parts.ts` |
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
