# aguk1ing

이 저장소는 Val Town의 val **`Steven_Jin/Aguking_Stack`** 과 GitHub Actions로 양방향 동기화됩니다.

## 동기화 방식

| 방향 | 언제 | 워크플로 |
|---|---|---|
| GitHub → Val Town | `main`에 push할 때마다 | `deploy-to-val-town.yml` (`vt push`) |
| Val Town → GitHub | 정해진 주기 + 수동 실행 | `pull-from-val-town.yml` (`vt pull -f`) |

Val Town에서 가져온 변경사항은 `[vt-sync]`로 시작하는 커밋으로 기록됩니다.

## 수정할 때 주의할 점

- 충돌이 나면 **마지막에 동기화된 쪽이 이깁니다** (병합 없음). 덮어쓰인 내용은 git 기록이나 Val Town 버전 기록에서 복구할 수 있습니다.
- Val Town 웹 에디터에서 수정했다면, GitHub에서 수정하기 전에 **Actions → Pull from Val Town**을 먼저 실행하세요. 그러지 않으면 다음 push 때 웹에서 수정한 내용이 덮어쓰입니다.
- 커밋 메시지에 `[vt-sync]`가 들어가면 Val Town으로 배포되지 않습니다.

## 설정값

- **Secrets** `VAL_TOWN_API_KEY`: val.town/settings/api 에서 발급 (val 읽기+쓰기 권한)
- **Variables** `VAL_URL`: 연결할 val (`핸들/val이름` 형식)
- **`.vt/state.json`**: 어떤 val·브랜치와 연결됐는지 기록한 파일입니다. 삭제하지 마세요.

## Val Town으로 올라가지 않는 파일

`.vtignore`에 적힌 `.github/`, `.gitignore`, `README.md`는 GitHub에만 있고 Val Town에는 동기화되지 않습니다.
