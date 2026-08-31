# aguk1ing-stack

나이트봇 연동용 채널별 스택(카운터) 관리 서비스 (val.town 배포)

## 파일 구성
- `main.ts` — val.town 서버 코드 (API + /admin + /monitor)
- `stack-monitor.html` — 독립 실행형 모니터링 페이지 (참고용)

## 주요 엔드포인트
- `GET /?ch=채널&q=명령어` — 나이트봇 연동 API (추가/차감/빼기/삭제/초기화)
- `GET /monitor` — 조회 전용 모니터링 페이지
- `GET /admin` — 관리자 페이지 (Basic 인증 필요, 환경변수 ADMIN_USER/ADMIN_PASSWORD 설정 필요)

## 나이트봇 명령어 등록 예시
```
$(urlfetch https://aguk1ing-stack.val.run/?ch=$(eval encodeURIComponent("$(channel)"))&q=$(querystring))
```
