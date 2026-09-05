# aguking-stack

나이트봇 연동용 채널별 스택(카운터) 관리 서비스 (val.town 배포)

## 파일 구성
- `main.ts` — val.town 서버 코드 (API + /admin + /monitor + /history)
- `main.html` — 독립 실행형 모니터링 페이지 (참고용)

## 주요 엔드포인트
- `GET /?ch=채널&q=명령어` — 나이트봇 연동 API (추가/차감/빼기/삭제/초기화)
- `GET /monitor` — 조회 전용 모니터링 페이지
- `GET /history` — 기록 전용 모니터링 페이지
- `GET /admin` — 관리자 페이지 (Basic 인증 필요, 환경변수 ADMIN_USER/ADMIN_PASSWORD 설정 필요)

## 나이트봇 명령어 등록 예시

 Nightbot
- !스택 / $(urlfetch $(eval `https://aguking-stack.val.run/?ch=${encodeURIComponent("$(channel)")}&q=${encodeURIComponent("$(querystring)")}&key=A`))
- Timer / $(urlfetch $(eval `https://aguking-stack.val.run/?ch=${encodeURIComponent("$(channel)")}&q=&key=A`))
- !시간 / $(eval var d={"Monday":"월","Tuesday":"화","Wednesday":"수","Thursday":"목요일","Friday":"금","Saturday":"토","Sunday":"일"}; "한국 : $(time Asia/Seoul \"M월 D일\") "+d["$(time Asia/Seoul \"dddd\")"]+" $(time Asia/Seoul \"h:mm A\") | 영국 런던 : $(time Europe/London \"M월 D일\") "+d["$(time Europe/London \"dddd\")"]+" $(time Europe/London \"h:mm A\")")```
