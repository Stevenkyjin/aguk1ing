# Val Town 동기화 안내

이 저장소는 Val Town의 val **`Steven_Jin/Aguking_Stack`** 과 GitHub Actions로 양방향 동기화됩니다.
(https://www.val.town/x/Steven_Jin/Aguking_Stack)

## 동기화 방식

| 방향 | 언제 | 워크플로 |
|---|---|---|
| GitHub → Val Town | `main`에 push할 때마다 | `deploy-to-val-town.yml` (`vt push`) |
| Val Town → GitHub | 정해진 주기 + 수동 실행 | `pull-from-val-town.yml` (`vt pull -f`) |

Val Town에서 가져온 변경사항은 `[vt-sync]`로 시작하는 커밋으로 기록됩니다.

## 수정할 때 주의할 점

- 충돌이 나면 **마지막에 동기화된 쪽이 이깁니다** (병합 없음). 덮어쓰인 내용은 git 기록이나 Val Town History에서 복구할 수 있습니다.
- Val Town 웹 에디터에서 수정했다면, GitHub에서 수정하기 전에 **Actions → Pull from Val Town**을 먼저 실행하세요.
- `vt push`는 저장소에 없는 파일을 val에서 삭제합니다. 파일을 지울 때는 실수가 없는지 확인하세요.
- 커밋 메시지에 `[vt-sync]`가 들어가면 Val Town으로 배포되지 않습니다.

## 설정값

- **Secrets** `VAL_TOWN_API_KEY`: val.town/settings/api 에서 발급 (val 읽기+쓰기 권한)
- **Variables** `VAL_URL`: `Steven_Jin/Aguking_Stack`
- **`.vt/state.json`**: 연결된 val·브랜치 정보. 삭제하지 마세요.

## Val Town으로 올라가지 않는 파일

`.vtignore`에 적힌 `.github/`(이 문서 포함)와 `.gitignore`는 GitHub에만 있습니다.
