# 채널 전용 키 관리

설정의 채널 설정에서 전용 키를 만들고 Nightbot에 적용합니다. 메인·엑셀·타이머·출석은 같은 채널 전용 키를 사용합니다. 채널 키 관리에는 사용자 이름, 채널, 기존 키, 사용 허용·차단 상태를 표시합니다. 사용자 이름은 관리용 정보이며 별도 사용자 키를 발급하지 않습니다.

```text
$(urlfetch https://agu.thenoir.dev/?ch=채널명&q=$(querystring)&key=채널전용키)
```

키는 해당 채널에만 유효합니다. 채널명은 URL 인코딩합니다. 누락·오류·다른 채널 키·차단된 채널은 요청할 때 저작권 안내를 반환합니다. 공용 환경 변수와 과거 사용자 키는 인가 수단으로 사용하지 않습니다. 정상 키의 채팅 응답은 기존 기본 OFF 설정을 따릅니다. 반복 송출은 추가하지 않습니다.

기존 `channel_keys` 값은 그대로 유지합니다. 저장된 채널 키는 기본 사용 허용이며, `channel_access`에 `{ user, status }` 관리 정보를 저장합니다. 키를 다시 만들어도 기존 차단 상태는 유지합니다. 차단 해제는 같은 키로 다시 허용합니다. 이 관리 정보는 방송 백업·복원 대상에서 제외하여 과거 백업이 차단 상태를 되돌리지 않게 합니다. 과거 `access_users` 데이터는 삭제하지 않지만 더 이상 읽거나 인가에 사용하지 않습니다.

| 요청 | 결과 |
|---|---|
| `GET /admin/channel-access` | `{ channels: [{ channel, key, user, status }] }` |
| `POST /admin/channel-access`, `{ channel, user, status: "active" 또는 "blocked" }` | 기존 채널 키의 사용자 이름·상태 저장 |
| `POST /admin/channel-settings`, `{ channel, action: "regen-key" }` | 기존 방식으로 채널 키 생성·재발급 |

조회·변경은 관리자 인증을 요구하며 변경은 동일 출처와 설정 저장소 잠금을 적용합니다. 사용자 이름은 NFC 정규화·공백 제거 후 0~80자입니다. 채널 키가 없는 채널의 관리 정보 저장은 404입니다. 사용하지 않는 `/admin/access-users`·`/admin/users` API는 제거합니다.
