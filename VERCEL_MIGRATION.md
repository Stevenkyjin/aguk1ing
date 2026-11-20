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

메인·엑셀 나이트봇 요청은 관리자 화면에서 발급한 사용자별 무작위 키로 인가합니다. 기본 인가 사용자나 채널은 없으며, 등록된 키가 작동 중일 때만 허용합니다. 차단한 키는 다음 요청부터 저작권 안내를 반환합니다. `NIGHTBOT_API_SECRET` 등 기존 공용 키로 대체하지 않습니다. 관리자는 `/admin`의 사용자 키 관리 링크에서 발급·조회·차단할 수 있습니다. 자세한 계약은 [ACCESS_KEYS.md](./ACCESS_KEYS.md)를 참조합니다.

허용된 요청은 기본 무응답을 유지합니다. 비인가 요청은 HTTP 200으로 차단 사유와 `Copyright (c) 2026 Stevenkyjin. All rights reserved.`를 반환합니다. `NIGHTBOT_CHAT_COMMANDS_ENABLED`, `EXCEL_CHAT_COMMANDS_ENABLED`는 공백 제거 후 `1`일 때만 명령 응답을 활성화합니다. 수맘 랭킹과 시청기록 집계는 계속 제외합니다.

상태 점검 수정본의 `/health`와 `/ping`은 저장소 읽기 실패 시 503과 `ok:false`를 반환합니다. Cloudflare 감시는 정상 HTTP 응답과 `ok:true`를 함께 확인합니다. 이 계약의 로컬 검증과 실제 운영 배포 여부는 구분합니다.

검사 명령은 [README.md](./README.md)의 검증 절을 따릅니다. 배포와 Google 권한 동의는 별도 확인 단계입니다.

저작권 문구는 비인가 요청의 HTTP 응답으로만 반환합니다. 요청이 없을 때 자동 발송하지 않으며, 30초 주기 반복 송출은 요구사항에서 제외합니다.
