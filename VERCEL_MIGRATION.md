# Vercel 운영 및 남은 인증 점검

공식 주소는 `https://agu.thenoir.dev`입니다. Val Town 서비스는 더 이상 사용하지 않습니다. 기존 이전 기록에서는 Vercel 전환을 완료로, YouTube 모더레이터 OAuth 인증을 마지막 대기 단계로 기록했습니다. 이 기록을 현재 운영 상태의 재검증 결과로 간주하지 않습니다.

## 남은 YouTube 확인

1. Google OAuth 클라이언트의 승인된 리디렉션 URI에 `https://agu.thenoir.dev/youtube/callback`을 등록합니다. `YOUTUBE_REDIRECT_URI`를 별도로 설정했다면 관리자 상태 응답의 `redirectUri`와 일치하는지 확인합니다.
2. `https://agu.thenoir.dev/admin`의 봇 탭에서 대상 방송의 모더레이터 계정으로 연결합니다.
3. 인증된 `GET /admin/youtube-status`에서 `configured`, `connected`, `needsReconnect`, `warning`, `redirectUri`를 확인합니다. 계정 연결이나 재연결에는 사용자의 Google 동의가 필요합니다.
4. 대상 방송의 실제 모더레이터 권한과 API 응답을 확인합니다. 상태 API는 설정과 저장된 토큰 정보를 읽으며, Google API에 요청해 현재 권한을 확인하지 않습니다. `connected:true`만으로 권한 점검을 완료했다고 판단하지 않습니다.

실제 채금·숨김·댓글 작성처럼 방송에 영향을 주는 확인은 실행 전에 승인받습니다. 관리자 인증 없는 상태에서는 현재 연결 계정이나 권한 점검 완료 여부를 확인할 수 없습니다.

## 유지하는 실행 구성

| 구성 | 역할 |
|---|---|
| `scripts/build-vercel.mjs` | Node.js 24용 메인·엑셀 함수 빌드 |
| `vercel/entry.ts` | HTTP 요청과 인증된 `/api/cron` 라우팅 |
| `vercel/storage.ts`, `vercel/sqlite.ts` | Turso의 JSON 저장소와 엑셀 SQL 어댑터 |
| `storage.ts` | KV 설정 시 해당 어댑터 선택, 그 외 빌드에서 치환되는 저장소 사용 |
| Cloudflare Workers | 후원 중계, 1분 공지 호출, 외부 상태 감시 |

`esm.town` import는 Vercel 빌드에서 로컬 어댑터로 치환됩니다. 현재 소스에서 이 import를 삭제하면 빌드 계약을 바꾸게 되므로, Val Town 배포 자료와 구분합니다. 개발·회귀 검사에 쓰는 Deno 런타임도 계속 사용합니다.

## 제거한 전용 자료

- `archive/valtown/`의 로더, 진입점, 배포 워크플로, CLI 설정과 전용 로더 테스트.
- `scripts/build-valtown.sh`의 중복 배포 스크립트.
- `.github/SYNC.md`의 Val Town 동기화 안내.
- 사용되지 않는 Val Town 전역 타입 선언 다운로드 설정.

이 정리는 저장소 파일에만 적용합니다. 외부 서비스, 운영 데이터, 환경 변수와 자격 증명은 삭제하지 않습니다.

## 운영 원칙

메인 나이트봇 요청은 `?key=` 또는 `x-nightbot-key`를 `NIGHTBOT_API_SECRET`과 비교합니다. 기본 인가 채널은 없으며, 채널명과 관계없이 키가 누락되거나 다르면 비인가입니다. 키가 일치한 요청은 기본 무응답을 유지합니다. 이용 허용 검사에 실패한 나이트봇 요청은 HTTP 200으로 차단 사유와 `Copyright (c) 2026 Stevenkyjin. All rights reserved.`를 반환해 채팅에 저작권 안내를 표시합니다. 환경 변수 `NIGHTBOT_CHAT_COMMANDS_ENABLED`, `EXCEL_CHAT_COMMANDS_ENABLED`는 공백 제거 후 `1`일 때만 각각 활성화합니다. 수맘 랭킹과 시청기록 집계는 계속 제외하며, 해당 코드의 보존 정책도 유지합니다.

상태 점검 수정본의 `/health`와 `/ping`은 저장소 읽기 실패 시 503과 `ok:false`를 반환합니다. Cloudflare 감시는 정상 HTTP 응답과 `ok:true`를 함께 확인합니다. 이 계약의 로컬 검증과 실제 운영 배포 여부는 구분합니다.

검사 명령은 [README.md](./README.md)의 검증 절을 따릅니다. 배포와 Google 권한 동의는 별도 확인 단계입니다.

저작권 문구는 비인가 요청마다 HTTP 응답으로 반환합니다. 현재 Nightbot 송신은 연결된 계정의 채널만 대상으로 하므로, 임의의 비인가 채널에 30초마다 반복 전송하는 기능은 구현하지 않았습니다. 해당 채널의 송신 권한과 주기 실행 경로를 확보해야 별도로 구현할 수 있습니다.
