# Val Town 배포 자산 아카이브 (Archived)

이 디렉토리는 Vercel 마이그레이션 진행에 따라 기존 Val Town 전용 배포 모듈, 로더, 크론 설정 및 관련 빌드 스크립트를 영구 보존하기 위해 아카이브된 공간입니다.

## 아카이브된 항목
- `valtown/`: Val Town 진입점 및 dynamic module loader
- `.vt/`, `.vtignore`: Val Town CLI 상태 설정
- `scripts/build-valtown.sh`: Val Town 번들 및 배포 스크립트
- `.github/workflows/deploy-valtown.yml`: Val Town 자동 배포 GitHub Action
- `loader_test.ts`: Val Town dynamic loader 전용 테스트
