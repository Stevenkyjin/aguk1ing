# Val Town 배포 안내 (레거시 아카이브)

> [!NOTE]
> **아카이브 안내 (2026-11-19)**:  
> 본 문서는 과거 Val Town 배포 시 사용되던 레거시 문서입니다.  
> 현재 Aguking Stack은 **Vercel Serverless (Node 24 / Tokyo Turso SQLite)** 환경(`https://agu.thenoir.dev`)으로 공식 전환되었으며, 최신 배포 및 운영 가이드는 [`VERCEL_MIGRATION.md`](../VERCEL_MIGRATION.md) 및 [`operation_Guide.md`](../operation_Guide.md)를 참고하세요.

---

이 저장소(비공개)가 **원본**입니다. Val Town 의 val **`Steven_Jin/aguking-bot`** 에는 작은 **로더**만 올라가고,
실제 코드는 번들로 묶어 이 저장소의 **`dist` 브랜치**에 둡니다. Val Town 에서 코드를 봐도 로더만 보입니다.
(https://www.val.town/x/Steven_Jin/aguking-bot)

> 대상 val 은 배포 워크플로의 `VAL_URL`(저장소 Variables) 로 바꿀 수 있고, 없으면 기본값 `Steven_Jin/aguking-bot` 을 쓴다.

```
main 에 push
  └─ deploy-valtown.yml
       1. 테스트
       2. main.ts · excel.ts · cron.ts 를 각각 하나의 JS 번들로 묶음 (scripts/build-valtown.sh bundle)
       3. 번들을 dist 브랜치에 커밋
       4. valtown/ 의 로더 + bundle.ts(dist 커밋 SHA · 파일별 SHA-256)를 Val Town 에 vt push

Val Town 요청/크론
  └─ valtown/main.ts (로더)
       1. Val Town blob 캐시(loader_bundle_*)에 같은 번들이 있으면 사용
       2. 없으면 GITHUB_TOKEN 으로 GitHub API 에서 dist 브랜치의 번들을 받아 캐시에 저장
       3. SHA-256 이 bundle.ts 와 같을 때만 실행
```

## 처음 한 번 설정

1. **GitHub 토큰 만들기** — GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens**
   - Repository access: **Only select repositories** → `Stevenkyjin/aguk1ing`
   - Permissions → Repository permissions → **Contents: Read-only** (나머지는 모두 No access)
   - 만료일을 정했다면, 만료 전에 새 토큰으로 바꿔야 합니다. (만료되면 캐시에 없는 새 번들을 못 받습니다)
2. **Val Town 환경 변수** — val 설정 → Environment variables (기존 val 의 `.env` 를 그대로 옮긴다)
   - `GITHUB_TOKEN` = 위 토큰 (로더가 번들을 받는 데 필요)
   - `STACK_API_SECRET` 등 기존 val 의 모든 환경 변수 (없으면 코드가 /health 외 전부 차단)
   - 서브도메인이 `aguking-stack.val.run` 그대로면 `STACK_URL` · `MASTER_LICENSE_OVERRIDE` 는 둘 다 필요 없다.
     (코드 도메인 잠금의 공식 주소가 `aguking-stack.val.run` 이라 그대로 통과한다.)
     주소를 바꾼 경우에만 `MASTER_LICENSE_OVERRIDE=1` 과 `STACK_URL=<새 주소>` 를 추가한다.
3. **이 설정을 마친 뒤에** main 에 합치세요. 토큰이 없으면 HTTP 는 503, 크론은 실패합니다.

## 수정할 때 주의할 점

- 코드는 **GitHub 에서만** 고칩니다. Val Town 웹 에디터에는 로더만 있고, 거기서 고친 것은 다음 배포 때 덮어써집니다.
  (그래서 Val Town → GitHub 가져오기 워크플로 `pull-from-valtown.yml` 은 1.9.0 에서 지웠습니다)
- `vt push` 는 로더에 없는 파일을 val 에서 삭제합니다. (원본 코드는 이 저장소에 그대로 있습니다)
- 커밋 메시지에 `[vt-sync]` 가 들어가면 배포되지 않습니다.
- 되돌리기: 예전 main 커밋으로 **Actions → Deploy to Val Town → Run workflow** 를 실행하거나, revert 커밋을 main 에 올리면 됩니다.
- `dist` 브랜치는 워크플로가 관리합니다. 직접 고치거나 지우지 마세요.

## 설정값

- **GitHub Secrets** `VAL_TOWN_API_KEY`: val.town/settings/api 에서 발급 (val 읽기+쓰기 권한)
- **Val Town 환경 변수** `GITHUB_TOKEN`: 위 "처음 한 번 설정" 참고
- **`.vt/state.json`**: 연결된 val·브랜치 정보. 삭제하지 마세요.

## 알아둘 점

- Val Town 의 **버전 기록(History)** 에는 1.9.0 이전에 올라간 전체 코드가 남아 있을 수 있습니다.
  공개 val 은 다른 사람도 예전 버전을 볼 수 있으니, 예전 코드까지 숨기려면 새 val 로 옮기는 것을 고려하세요.
- 번들은 압축(minify)하지 않았습니다. 오류 위치를 알아보기 쉽게 하기 위해서입니다.
