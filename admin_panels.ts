// 2026.12.01 Ver. 2.4.32
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

import { icon } from "./theme.ts";
import { EXCEL_ADMIN_URL } from "./admin_parts.ts";

export const ADMIN_SIDE_HTML = `<aside class="side" id="adminSide">
  <section class="stack-home" data-tab="stack">
    <h1 class="headline" id="stackHeadline">스택을<br>불러오는 중이에요</h1>
    <div class="action-bar">
      <button type="button" id="sendStackBtn" disabled>${icon("send")}<span>채팅에 보내기</span></button>
      <span class="action-sep" aria-hidden="true"></span>
      <button type="button" id="openAddBtn">${icon("plus")}<span>항목 추가</span></button>
    </div>
    <div class="card">
      <p class="card-title">현재 스택 <span class="card-hint">숫자를 누르면 직접 입력해요</span></p>
      <div id="stackItems"></div>
    </div>
    <div class="card" id="pendCard" hidden>
      <p class="card-title"><span>선택 대기 후원 <b class="attn num" id="pendCount"></b></span>
        <button class="btn btn-sm btn-quiet" id="pendRefreshBtn" type="button">${icon("refresh")} 새로고침</button></p>
      <div id="pendList"></div>
      <p class="card-hint" id="pendStatus">어느 항목으로 적립할지 정해지지 않은 후원이 여기 남아요. 버튼을 누르면 그 항목으로 적립돼요.</p>
    </div>
    <a class="link-row" id="monitorLink" href="/monitor">${icon("device-tv")}<span>방송 화면에 띄우기</span>${icon("chevron-right")}</a>
    <a class="link-row" id="excelLink" href="${EXCEL_ADMIN_URL}">${icon("table")}<span>게스트 후원 엑셀</span>${icon("chevron-right")}</a>
  </section>

  <h1 class="page-title" data-tab="announce">공지<span class="page-sub" id="announceAdminName"></span></h1>
  <section class="card" data-tab="announce">
    <p class="card-title"><label for="announceMessage">보낼 문구</label></p>
    <textarea id="announceMessage" class="field" maxlength="380" rows="3" placeholder="오늘 방송은 11시까지예요" disabled></textarea>
    <div class="field-foot"><span>앞에 [공지]가 붙어요. Ctrl+Enter로 바로 보내요.</span><span class="num" id="announceCount">0 / 380</span></div>
    <div class="btn-row">
      <button class="btn" id="presetSaveBtn" type="button">${icon("plus")} 문구 저장</button>
      <button class="btn btn-primary" id="announceBtn" type="button" disabled>${icon("send")} 지금 보내기</button>
    </div>
    <p class="card-note" id="announceStatus"></p>
  </section>
  <section class="card" data-tab="announce">
    <p class="card-title">자주 쓰는 문구</p>
    <div class="preset-list" id="announcePresets"></div>
  </section>
  <section class="card" data-tab="announce">
    <p class="card-title">예약 <span class="card-hint">이 기기 시간 기준</span></p>
    <div class="schedule-form">
      <input id="announceScheduleAt" class="field" type="datetime-local" step="60" aria-label="보낼 시각">
      <button class="btn" id="announceScheduleBtn" type="button" disabled>${icon("clock")} 예약</button>
    </div>
    <div id="announceSchedules"></div>
  </section>
  <section class="card" data-tab="announce">
    <p class="card-title">보낸 내역 <button class="icon-btn" id="announceRefreshBtn" type="button" aria-label="보낸 내역 새로고침">${icon("refresh")}</button></p>
    <div id="announceLogs"></div>
  </section>

  <h1 class="page-title" data-tab="nightbot">Nightbot</h1>
  <section class="card" data-tab="nightbot">
    <div class="list-row">
      <span class="tile" id="nightbotTile">${icon("robot")}</span>
      <div class="grow">
        <div class="row-title" id="nightbotStatus">연결 상태를 확인하는 중이에요</div>
        <div class="row-sub" id="nightbotDetail" hidden></div>
      </div>
      <button class="btn btn-sm btn-primary" id="nightbotConnectBtn" type="button">연결</button>
      <button class="btn btn-sm btn-danger" id="nightbotDisconnectBtn" type="button" hidden>해제</button>
    </div>
    <p class="card-note">공지, 후원 응답, 아래 타이머·명령어·레귤러 관리에 쓰여요.</p>
  </section>
  <section class="card" data-tab="nightbot">
    <div class="list-row">
      <span class="tile" id="youtubeTile">${icon("device-tv")}</span>
      <div class="grow">
        <div class="row-title" id="youtubeStatus">연결 상태를 확인하는 중이에요</div>
        <div class="row-sub" id="youtubeDetail" hidden></div>
      </div>
      <button class="btn btn-sm btn-primary" id="youtubeConnectBtn" type="button">연결</button>
      <button class="btn btn-sm btn-danger" id="youtubeDisconnectBtn" type="button" hidden>해제</button>
    </div>
    <p class="card-note">YouTube 생방송 채금/숨김에 쓰여요. 모더레이터 계정으로 연결하세요.</p>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
      <input class="field" type="text" id="ytBanTarget" maxlength="200" autocomplete="off" style="flex:2;min-width:140px" placeholder="닉네임 또는 채널ID (UC…)">
      <select id="ytBanKind" class="field" style="flex:0 0 auto"><option value="timeout">타임아웃</option><option value="permanent">영구 채금</option></select>
      <input class="field" type="number" id="ytBanSeconds" min="1" max="86400" value="300" style="flex:0 0 90px" aria-label="차단 초">
      <button class="btn btn-sm btn-primary" id="ytBanBtn" type="button">채금</button>
    </div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px">
      <input class="field" type="text" id="ytUnbanTarget" maxlength="200" autocomplete="off" style="flex:1;min-width:0" placeholder="해제: 채널ID (UC…) 또는 banId">
      <button class="btn btn-sm" id="ytUnbanBtn" type="button">해제</button>
    </div>
    <p class="card-note" id="ytBanStatus"></p>
  </section>
  <section class="card" data-tab="nightbot">
    <div class="card-title"><button class="cmd-toggle fold-title" type="button" aria-expanded="false" data-fold="nbTimersBody">${icon("chevron-right")}<span>타이머</span></button>
      <span class="head-btns">
        <button class="btn btn-sm" id="nbTimerNewBtn" type="button" data-fold-open="nbTimersBody">${icon("plus")} 새 타이머</button>
        <button class="icon-btn" id="nbTimersRefreshBtn" type="button" aria-label="타이머 새로고침">${icon("refresh")}</button>
      </span>
    </div>
    <p class="card-note" id="nbTimersStatus">Nightbot을 연결하면 보여요.</p>
    <div id="nbTimersBody" hidden>
      <div class="nb-edit" id="nbTimerEditor" hidden></div>
      <div id="nbTimersList"></div>
      <div class="nb-auto" id="nbAutoBox" hidden>
        <label class="field-label" for="nbAutoSelect">엑셀 기록이 있는 날 자동으로 켤 타이머</label>
        <div class="select-wrap"><select id="nbAutoSelect" class="field"></select></div>
        <p class="card-note" id="nbAutoStatus"></p>
      </div>
    </div>
  </section>
  <section class="card" data-tab="nightbot">
    <div class="card-title"><button class="cmd-toggle fold-title" type="button" aria-expanded="false" data-fold="nbCmdBody">${icon("chevron-right")}<span>명령어</span></button>
      <span class="head-btns">
        <button class="btn btn-sm" id="nbCmdNewBtn" type="button" data-fold-open="nbCmdBody">${icon("plus")} 새 명령어</button>
        <button class="icon-btn" id="nbCmdRefreshBtn" type="button" aria-label="명령어 새로고침">${icon("refresh")}</button>
      </span>
    </div>
    <p class="card-note" id="nbCmdStatus">Nightbot을 연결하면 보여요.</p>
    <div id="nbCmdBody" hidden>
      <div class="nb-edit" id="nbCmdEditor" hidden></div>
      <div id="nbCmdList"></div>
    </div>
  </section>
  <section class="card" data-tab="nightbot">
    <div class="card-title">레귤러 <span class="card-hint" id="nbRegCount"></span>
      <span class="head-btns">
        <button class="icon-btn" id="nbRegRefreshBtn" type="button" aria-label="레귤러 새로고침">${icon("refresh")}</button>
      </span>
    </div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:4px">
      <input class="field" type="text" id="nbRegName" maxlength="200" autocomplete="off" style="flex:1;min-width:0" placeholder="YouTube 채널 주소 (https://www.youtube.com/@…)">
      <button class="btn btn-sm btn-primary" id="nbRegAddBtn" type="button">${icon("plus")} 추가</button>
    </div>
    <p class="card-note">Nightbot 대시보드의 레귤러 목록과 같아요. YouTube는 채널 주소로 추가해요. 레귤러는 !스택·!엑셀 변경 명령과 온/오프를 쓸 수 있어요.</p>
    <input class="field" type="search" id="nbRegFilter" placeholder="목록에서 찾기" style="margin-top:8px" hidden>
    <div id="nbRegList"></div>
    <p class="card-note" id="nbRegStatus">Nightbot을 연결하면 보여요.</p>
  </section>

  <h1 class="page-title" data-tab="police">폴리스<span class="page-sub">시청자 신고 및 블랙리스트 관리</span></h1>
  <section class="card" data-tab="police">
    <div class="card-title">신고 기능 및 현황
      <span class="head-btns">
        <button class="icon-btn" id="policeRefreshBtn" type="button" aria-label="폴리스 새로고침">${icon("refresh")}</button>
      </span>
    </div>
    <div class="set-rows">
      <label class="set-row">
        <span>시청자 신고 접수 활성화<small>채팅 !신고 및 텔레그램 긴급 알림 접수 여부 (OFF 시 접수 중단)</small></span>
        <input class="switch" type="checkbox" id="policeEnabledToggle">
      </label>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;margin-top:14px;">
      <div style="background:var(--c-field);padding:12px;border-radius:12px;text-align:center;">
        <div style="font-size:12px;color:var(--c-text-3);font-weight:600;">신고 접수 대상</div>
        <div style="font-size:24px;font-weight:800;color:var(--c-text);margin-top:2px;" id="policeTargetCount">0</div>
      </div>
      <div style="background:var(--c-field);padding:12px;border-radius:12px;text-align:center;">
        <div style="font-size:12px;color:var(--c-text-3);font-weight:600;">상세 접수 로그</div>
        <div style="font-size:24px;font-weight:800;color:var(--c-accent);margin-top:2px;" id="policeLogCount">0</div>
      </div>
      <div style="background:var(--c-field);padding:12px;border-radius:12px;text-align:center;">
        <div style="font-size:12px;color:var(--c-text-3);font-weight:600;">블랙리스트</div>
        <div style="font-size:24px;font-weight:800;color:var(--c-danger);margin-top:2px;" id="policeBlockedCount">0</div>
      </div>
      <div style="background:var(--c-field);padding:12px;border-radius:12px;text-align:center;">
        <div style="font-size:12px;color:var(--c-text-3);font-weight:600;">보호 대상</div>
        <div style="font-size:24px;font-weight:800;color:var(--c-go);margin-top:2px;" id="policeProtectedCount">0</div>
      </div>
    </div>
    <div class="btn-row" style="margin-top:14px;">
      <button class="btn btn-danger" id="policeResetAllBtn" type="button">${icon("trash")} 신고 기록 전체 초기화</button>
    </div>
    <p class="card-note" id="policeStatus"></p>
  </section>

  <section class="card" data-tab="police">
    <div class="card-title">신고자(블랙리스트) <span class="card-hint">허위·도배 신고자 차단</span></div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:4px;">
      <input class="field" type="text" id="policeBlackInput" maxlength="100" autocomplete="off" style="flex:1;min-width:0" placeholder="차단할 시청자 닉네임 (예: 홍길동 또는 @홍길동)">
      <button class="btn btn-sm btn-primary" id="policeBlackAddBtn" type="button">${icon("ban")} 차단 추가</button>
    </div>
    <p class="card-note">차단된 사용자가 채팅에서 !신고를 입력하면 접수되지 않고 권한 제한 안내가 출력됩니다.</p>
    <div id="policeBlackList" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;"></div>
  </section>

  <section class="card" data-tab="police">
    <div class="card-title">피신고자 보호 대상(화이트리스트) <span class="card-hint">신고 접수 불가 대상</span></div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:4px;">
      <input class="field" type="text" id="policeProtectInput" maxlength="100" autocomplete="off" style="flex:1;min-width:0" placeholder="보호할 닉네임 (스트리머, 매니저, 게스트 등)">
      <button class="btn btn-sm btn-primary" id="policeProtectAddBtn" type="button">${icon("shield")} 보호 추가</button>
    </div>
    <p class="card-note">등록된 대상은 시청자가 !신고로 지목해도 접수되지 않고 보호 안내가 출력됩니다.</p>
    <div id="policeProtectList" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;"></div>
  </section>

  <section class="card" data-tab="police">
    <div class="card-title">YouTube 숨겨진 사용자 명단 매칭 (유튜브 스튜디오 ↔ 봇 DB 대조)
      <span class="card-hint">구글 API 제약 해결 도구</span>
    </div>
    <p class="card-note" style="margin-top:4px;">
      구글 정책상 YouTube Studio의 숨겨진 사용자 목록은 API 조회가 제공되지 않습니다.
      <strong>YouTube 스튜디오(설정 → 커뮤니티 → 자동화된 필터 → 숨겨진 사용자)</strong> 명단을 복사해 아래에 붙여넣으면, 봇의 영구 차단 DB와 대조하여 <strong>제재 사유</strong>와 <strong>시간</strong>을 분석합니다.
    </p>
    <div style="margin-top:10px;">
      <textarea class="field" id="banMatchInput" rows="4" style="width:100%;box-sizing:border-box;font-family:monospace;font-size:12px;resize:vertical;" placeholder="YouTube 스튜디오의 숨겨진 사용자를 복사하여 여기에 붙여넣으세요. (이름, @핸들, 채널URL 등 줄바꿈이나 쉼표로 자유롭게 입력)&#10;예시)&#10;@user-abc123&#10;홍길동&#10;https://www.youtube.com/channel/UC1234567890123456789012"></textarea>
    </div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap;">
      <button class="btn btn-primary" id="banMatchBtn" type="button">${icon("search")} 명단 대조 분석</button>
      <button class="btn btn-quiet" id="banLoadPermBtn" type="button">${icon("list-numbers")} 봇 영구 숨김 전체 목록</button>
      <button class="btn btn-quiet" id="banMatchClearBtn" type="button">${icon("trash")} 입력 비우기</button>
      <span id="banMatchStatus" class="card-hint" style="margin-left:auto;"></span>
    </div>

    <!-- 분석 결과 요약 통계 -->
    <div id="banMatchSummaryGrid" style="display:none;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-top:14px;">
      <div style="background:var(--c-field);padding:10px;border-radius:10px;text-align:center;">
        <div style="font-size:11px;color:var(--c-text-3);font-weight:600;">🟢 일치 (양쪽 모두 등록)</div>
        <div style="font-size:20px;font-weight:800;color:var(--c-go);margin-top:2px;" id="banMatchMatchedCount">0</div>
      </div>
      <div style="background:var(--c-field);padding:10px;border-radius:10px;text-align:center;">
        <div style="font-size:11px;color:var(--c-text-3);font-weight:600;">🟡 유튜브 단독 (스튜디오 직접 차단)</div>
        <div style="font-size:20px;font-weight:800;color:var(--c-warn);margin-top:2px;" id="banMatchStudioOnlyCount">0</div>
      </div>
      <div style="background:var(--c-field);padding:10px;border-radius:10px;text-align:center;">
        <div style="font-size:11px;color:var(--c-text-3);font-weight:600;">🔴 봇 단독 (스튜디오 미등록/해제)</div>
        <div style="font-size:20px;font-weight:800;color:var(--c-danger);margin-top:2px;" id="banMatchBotOnlyCount">0</div>
      </div>
      <div style="background:var(--c-field);padding:10px;border-radius:10px;text-align:center;">
        <div style="font-size:11px;color:var(--c-text-3);font-weight:600;">📋 봇 영구 DB 총원</div>
        <div style="font-size:20px;font-weight:800;color:var(--c-text);margin-top:2px;" id="banMatchBotTotalCount">0</div>
      </div>
    </div>

    <!-- 필터 및 검색 바 -->
    <div id="banMatchFilterBar" style="display:none;align-items:center;gap:8px;margin-top:12px;flex-wrap:wrap;">
      <div class="head-btns" style="display:flex;gap:4px;">
        <button class="btn btn-sm btn-primary" type="button" data-match-filter="all">전체</button>
        <button class="btn btn-sm btn-quiet" type="button" data-match-filter="matched">🟢 일치만</button>
        <button class="btn btn-sm btn-quiet" type="button" data-match-filter="studio_only">🟡 유튜브 단독</button>
        <button class="btn btn-sm btn-quiet" type="button" data-match-filter="bot_only">🔴 봇 단독</button>
      </div>
      <input class="field" type="search" id="banMatchSearch" placeholder="닉네임, 채널ID, 사유 검색..." style="flex:1;min-width:180px;height:32px;font-size:12px;">
      <button class="btn btn-sm btn-quiet" id="banMatchCsvBtn" type="button">${icon("download")} 결과 CSV</button>
    </div>

    <!-- 대조 결과 테이블 -->
    <div id="banMatchTableContainer" style="margin-top:10px;overflow-x:auto;"></div>
  </section>

  <section class="card" data-tab="police">
    <div class="card-title">이번 방송 신고 대상 현황 <span class="card-hint">/reports 집계</span></div>
    <div id="policeTargetList" style="margin-top:8px;"></div>
  </section>

  <section class="card" data-tab="police">
    <div class="card-title">상세 신고 접수 이력
      <span class="card-hint" id="policeLogHint">최신 접수 순</span>
    </div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px;">
      <input class="field" type="search" id="policeLogSearch" placeholder="신고자, 피신고대상, 사유 검색..." style="flex:1;min-width:0;">
    </div>
    <div id="policeLogTableContainer" style="margin-top:10px;overflow-x:auto;"></div>
  </section>

  <h1 class="page-title" data-tab="settings">설정</h1>
  <section class="card" data-tab="settings">
    <p class="card-title">점검 모드</p>
    <div class="set-rows">
      <label class="set-row"><span>모든 기능 점검<small>스택·엑셀 명령과 타이머, 후원 채팅 답장, 예약 공지, 리방 안내를 모두 멈춰요</small></span><input class="switch" type="checkbox" id="maintenanceFullToggle"></label>
      <label class="set-row"><span>모든 채널 점검<small>모든 채널의 스택봇이 점검 중이라고 답하고 스택 타이머가 꺼져요</small></span><input class="switch" type="checkbox" id="maintenanceToggle"></label>
      <label class="set-row"><span>이 채널 스택봇 점검 <b id="maintenanceChannelName"></b><small>채팅 !스택 오프 · !스택 온 과 같아요</small></span><input class="switch" type="checkbox" id="maintenanceChannelToggle"></label>
      <label class="set-row"><span>이 채널 엑셀봇 점검 <b id="maintenanceExcelName"></b><small>채팅 !엑셀 오프 · !엑셀 온 과 같아요</small></span><input class="switch" type="checkbox" id="maintenanceExcelToggle"></label>
    </div>
    <p class="card-note" id="maintenanceStatus">상태를 확인하는 중이에요</p>
  </section>

  <section class="card" data-tab="settings">
    <p class="card-title">상태 점검 <button class="icon-btn" id="opsRefreshBtn" type="button" aria-label="상태 다시 확인">${icon("refresh")}</button></p>
    <div id="opsList"><p class="card-note">확인하는 중이에요</p></div>
  </section>

  <section class="card" data-tab="api">
    <div class="card-title">API 사용량 <span class="card-hint" id="apiCheckedAt"></span>
      <span class="head-btns"><button class="btn btn-sm btn-quiet" id="apiRefreshBtn" type="button">${icon("refresh")} 새로 고침</button></span>
    </div>
    <p class="card-note" style="margin-top:0">하루 한도가 있는 서비스예요. 70%를 넘으면 노랑, 90%를 넘으면 빨강으로 바뀌고 텔레그램으로도 알려요.</p>
    <div class="api-list" id="apiList"><p class="card-note">불러오는 중이에요</p></div>
    <p class="card-note">텔레그램·Nightbot은 하루 한도 대신 짧은 시간 제한(1초·5초)이 있어서, 걸리면 기다렸다 다시 보내도록 되어 있어요.</p>
  </section>

  <section class="card" data-tab="settings">
    <p class="card-title">텔레그램 알림</p>
    <p class="card-note" style="margin-top:0">오류는 한 번 알리고, 계속되면 같은 알림에 답장으로 다시 알려요(20분·40분·80분… 간격). 고쳐지면 답장으로 "해결됨"을 조용히 보내요. 알림 아래 버튼(적립·확인 완료·보류)으로 바로 처리해요. 봇에게 /help 를 보내면 명령어 목록이 나와요. (/today 오늘 요약 · /stack · /excel · /stream · /pending · /maint · /stackoff · /say …)</p>
    <p class="card-note" id="tgStatus">확인하는 중이에요</p>
    <div class="btn-row">
      <button class="btn btn-sm" id="tgDetectBtn" type="button">연결 확인</button>
      <button class="btn btn-sm btn-quiet" id="tgTestBtn" type="button" hidden>테스트 보내기</button>
    </div>
    <p class="sub-title">알려 주는 알림</p>
    <div class="set-rows">
      <label class="set-row"><span>🟣 방송 시작·종료<small>시작 · 9·10·11시간 리방 안내 · 종료와 방송 시간</small></span><input class="switch" type="checkbox" data-tg-event="stream" checked></label>
      <label class="set-row"><span>🟤 관리 변경<small>점검 모드 · key · 백업 복원 · Nightbot 명령어·타이머 · 엑셀 초기화 등을 누가 했는지</small></span><input class="switch" type="checkbox" data-tg-event="admin" checked></label>
    </div>
  </section>

  <section class="card" data-tab="settings">
    <p class="card-title">채널 설정 <span class="card-hint" id="chSetName"></span></p>
    <div class="set-rows">
      <label class="set-row"><span>매일 06시 자동 초기화<small>이 채널의 스택을 매일 한국시간 06시에 비워요</small></span><input class="switch" type="checkbox" id="autoResetToggle"></label>
    </div>
    <p class="sub-title" id="channelAccess">채널 키 관리 <span class="card-hint" id="chAccessState" role="status"></span></p>
    <div class="key-box">
      <code id="chKeyValue" class="masked">-</code>
      <button class="icon-btn" id="chKeyShowBtn" type="button" aria-label="key 보기" aria-pressed="false">${icon("eye")}</button>
      <button class="icon-btn" id="chKeyCopyBtn" type="button" aria-label="key 복사">${icon("copy")}</button>
    </div>
    <div class="btn-row" style="margin-top:0">
      <button class="btn btn-sm" id="chKeyRegenBtn" type="button">새로 만들기</button>
      <button class="btn btn-sm btn-danger" id="chKeyDeleteBtn" type="button" hidden>삭제</button>
    </div>
    <label class="field-label" for="chAccessUser" style="margin-top:12px">사용자 이름</label>
    <input class="field" id="chAccessUser" maxlength="80" placeholder="관리용 사용자 이름" autocomplete="off" disabled>
    <div class="btn-row">
      <button class="btn btn-sm" id="chAccessSave" type="button" disabled>이름 저장</button>
      <button class="btn btn-sm btn-danger" id="chAccessToggle" type="button" disabled>차단</button>
    </div>
    <p class="card-note">선택한 채널의 키 하나로 메인·엑셀을 사용해요. 차단하면 다음 요청부터 저작권 안내를 반환해요.</p>
    <p class="card-note" id="chAccessNotice" role="status" aria-live="polite"></p>
    <p class="sub-title">Nightbot에 넣을 명령어</p>
    <div id="chCmdList"></div>
    <p class="card-note" id="chSetStatus"></p>
  </section>

  <section class="card" data-tab="settings">
    <p class="card-title">화면과 알림</p>
    <div class="seg" id="themeSeg" role="group" aria-label="화면 테마">
      <button type="button" data-v="dark" aria-pressed="false">다크</button>
      <button type="button" data-v="light" aria-pressed="false">라이트</button>
      <button type="button" data-v="system" aria-pressed="false">기기 설정</button>
    </div>
    <div class="set-rows">
      <label class="set-row"><span>새 기록 알림<small>이 브라우저에서 새 기록이 생기면 알려줘요</small></span><input class="switch" type="checkbox" id="notifyToggle"></label>
      <label class="set-row off" id="soundLabel"><span>알림 소리</span><input class="switch" type="checkbox" id="soundToggle" checked disabled></label>
    </div>
  </section>

  <section class="card" data-tab="settings">
    <div class="card-title">🛡️ 최근 보안 차단 기록 <span class="card-hint" id="secLogsCount"></span>
      <span class="head-btns">
        <button class="icon-btn" id="secLogsRefreshBtn" type="button" aria-label="보안 기록 새로고침">${icon("refresh")}</button>
      </span>
    </div>
    <p class="card-note" style="margin-top:0">비인가 채널 요청, 무단 복제 실행, 비밀키 불일치 등 실시간 차단된 내역(발생 시각, 요청 경로, 접속 IP)을 표시합니다.</p>
    <div id="secLogsList" style="margin-top:8px;font-size:12px;display:flex;flex-direction:column;gap:6px"></div>
    <p class="card-note" id="secLogsStatus"></p>
  </section>

  <section class="card" data-tab="settings">
    <p class="card-title">백업</p>
    <p class="card-note" style="margin-top:0">공유용은 채널 키·방송 화면 토큰·텔레그램 설정을 제외해요. 두 파일 모두 스택 기록과 엑셀 장부가 들어 있어요. 복구용은 안전하게 보관하고, 복원한 뒤에는 Nightbot·YouTube를 다시 연결하세요.</p>
    <div class="btn-row">
      <button class="btn" id="safeBackupBtn" type="button">${icon("download")} 공유용 백업 받기</button>
      <button class="btn" id="backupBtn" type="button">${icon("download")} 복구용 백업 받기</button>
      <button class="btn" id="restoreBtn" type="button">${icon("upload")} 백업으로 되돌리기</button>
    </div>
    <input type="file" id="restoreFile" accept="application/json,.json" hidden>
    <p class="card-note" id="backupStatus"></p>
  </section>

  <section class="card danger" data-tab="settings">
    <p class="card-title">되돌릴 수 없는 작업</p>
    <div class="btn-row" style="margin-top:4px">
      <button class="btn btn-danger" id="resetBtn" type="button">스택 모두 비우기</button>
      <button class="btn btn-danger" id="resetHistoryBtn" type="button">기록 모두 지우기</button>
    </div>
    <p class="card-note">실행 결과는 기록에 바로 남아요.</p>
  </section>

  <button class="btn btn-block" id="logoutBtn" type="button" data-tab="settings">${icon("logout")} 로그아웃</button>
</aside>`;


// 설정 탭 "텔레그램 알림" (notify.ts /admin/telegram). admin_ui.ts 가 ADMIN_SIDE_JS 뒤에 넣는다.
export const ADMIN_TELEGRAM_JS = `
const tgStatusEl = document.getElementById("tgStatus");
const tgDetectBtn = document.getElementById("tgDetectBtn");
const tgTestBtn = document.getElementById("tgTestBtn");
const tgEventInputs = document.querySelectorAll("[data-tg-event]");
function paintTgEvents(ev) {
  tgEventInputs.forEach(i => { i.checked = !ev || ev[i.dataset.tgEvent] !== false; });
}
// 켜고 끄면 바로 저장한다. 바뀐 내용은 텔레그램에도 한 번 알린다. (notify.ts action "events")
tgEventInputs.forEach(i => i.addEventListener("change", async () => {
  const on = i.checked;
  i.disabled = true;
  try {
    const d = await nbPost("admin/telegram", { action: "events", events: { [i.dataset.tgEvent]: on } });
    paintTgEvents(d.status && d.status.events);
  } catch (e) {
    i.checked = !on;
    tgStatusEl.textContent = "알림 설정을 저장하지 못했어요: " + errorMessage(e);
  } finally {
    i.disabled = false;
  }
}));
function paintTelegram(st) {
  paintTgEvents(st && st.events);
  tgTestBtn.hidden = !(st && st.tokenSet && st.chatSet);
  if (!st || !st.tokenSet) {
    tgStatusEl.textContent = "1) 텔레그램 @BotFather 에게 /newbot 을 보내 봇을 만들고\\n2) 받은 토큰을 Vercel 환경 변수 TELEGRAM_BOT_TOKEN 에 넣은 뒤\\n3) \\"연결 확인\\"을 누르면 나오는 8자리 번호만 봇에게 보내고 한 번 더 눌러 주세요.";
    return;
  }
  if (!st.chatSet) {
    tgStatusEl.textContent = "봇 토큰은 있어요. \\"연결 확인\\"을 누르면 나오는 8자리 번호만 봇에게 보내고 한 번 더 눌러 주세요.";
    return;
  }
  const who = st.chatFromEnv ? "TELEGRAM_CHAT_ID 로 정한 곳" : (st.name || "연결된 대화");
  const active = (st.active || []).map(a => a.title + (a.acked ? " (확인함)" : ""));
  const b = st.buttons || {};
  const buttons = b.on
    ? "\\n알림 버튼: 켜짐" + (b.error ? " · 최근 오류: " + b.error : "")
    : "\\n알림 버튼: 꺼짐 — \\"테스트 보내기\\"를 누르면 켜져요" + (b.error ? " (" + b.error + ")" : "");
  tgStatusEl.textContent = "연결됨: " + who + (active.length ? "\\n지금 알린 문제: " + active.join(", ") : "\\n지금 알린 문제는 없어요.") + buttons;
}
async function loadTelegram() {
  try {
    const d = await fetchJson(API + "admin/telegram");
    paintTelegram(d.status);
  } catch (e) {
    tgStatusEl.textContent = "상태를 확인하지 못했어요: " + errorMessage(e);
  }
}
async function telegramAction(action, btn, busyText, doneTitle, extra) {
  btn.disabled = true;
  tgStatusEl.textContent = busyText;
  try {
    const d = await nbPost("admin/telegram", Object.assign({ action }, extra || {}));
    // 번호를 보낸 대화를 찾았으면 저장하기 전에 맞는 대화인지 확인받는다. (1.3.0)
    if (d.needConfirm) {
      const c = d.needConfirm;
      const kind = c.type === "private" ? "개인 대화" : (c.type === "group" || c.type === "supergroup") ? "그룹" : (c.type || "대화");
      const yes = await uiConfirm(
        "이 대화로 알림을 보낼까요?",
        (c.name || "이름 없음") + " · " + kind + " · " + c.chatId +
          "\\n모르는 대화면 취소하고 연결 확인을 다시 눌러 새 번호로 해 주세요." +
          (kind === "그룹" ? "\\n그룹이면 알림 버튼·바꾸는 명령은 그룹 관리자만 쓸 수 있어요." : ""),
        "연결"
      );
      if (!yes) {
        tgStatusEl.textContent = "연결을 취소했어요.";
        return;
      }
      return await telegramAction(action, btn, busyText, doneTitle, { confirm: c.chatId });
    }
    paintTelegram(d.status);
    showToast(doneTitle, ["텔레그램에서 테스트 메시지를 확인해 보세요."]);
  } catch (e) {
    tgStatusEl.textContent = errorMessage(e);
  } finally {
    btn.disabled = false;
  }
}
tgDetectBtn.onclick = () => telegramAction("detect", tgDetectBtn, "연결 번호를 확인하는 중이에요", "텔레그램을 연결했어요");
tgTestBtn.onclick = () => telegramAction("test", tgTestBtn, "테스트 메시지를 보내는 중이에요", "테스트 메시지를 보냈어요");
loadTelegram();

function renderSecurityLogs(listEl, logs) {
  listEl.replaceChildren();
  const textNode = (tag, text, style) => {
    const node = document.createElement(tag);
    node.textContent = String(text == null ? "" : text);
    if (style) node.style.cssText = style;
    return node;
  };
  if (!logs.length) {
    listEl.append(textNode("div", "저장된 보안 차단 기록이 없습니다. 전체 접근 이력을 뜻하지는 않습니다.", "color:var(--c-text-2);padding:6px 0"));
    return;
  }
  for (const r of logs.slice(0, 20)) {
    if (!r || typeof r !== "object") continue;
    const row = textNode("div", "", "padding:8px 10px;border-radius:8px;background:var(--c-field);border:1px solid var(--c-border);display:flex;flex-direction:column;gap:3px");
    const heading = textNode("div", "", "display:flex;justify-content:space-between;align-items:center");
    heading.append(
      textNode("span", "🕒 " + (r.kstTime || r.timestamp || ""), "font-weight:700;color:var(--c-accent)"),
      textNode("code", "IP: " + (r.ip || ""), "font-size:11px;padding:2px 6px;border-radius:4px")
    );
    const route = textNode("div", "", "font-size:11px;word-break:break-all");
    route.append(textNode("b", "[" + (r.method || "") + "] "), textNode("code", r.path || ""));
    row.append(heading, route, textNode("div", "사유: " + (r.reason || "비인가 접근 차단"), "font-size:11px;color:var(--c-text-2)"));
    listEl.append(row);
  }
}
async function loadSecurityLogs() {
  const listEl = document.getElementById("secLogsList");
  const countEl = document.getElementById("secLogsCount");
  const statusEl = document.getElementById("secLogsStatus");
  if (!listEl) return;
  listEl.textContent = "불러오는 중...";
  if (statusEl) statusEl.textContent = "";
  try {
    const res = await fetch("/admin/security-logs");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    const logs = Array.isArray(data.logs) ? data.logs : [];
    if (countEl) countEl.textContent = logs.length ? logs.length + "건" : "";
    renderSecurityLogs(listEl, logs);
  } catch (err) {
    listEl.replaceChildren();
    if (statusEl) statusEl.textContent = "보안 로그 조회 실패: " + err.message;
  }
}
const secRefreshBtn = document.getElementById("secLogsRefreshBtn");
if (secRefreshBtn) secRefreshBtn.onclick = loadSecurityLogs;
document.querySelectorAll('[data-tab-btn="settings"]').forEach(btn => {
  btn.addEventListener("click", () => setTimeout(loadSecurityLogs, 100));
});
loadSecurityLogs();
`;


// "API" 탭 (usage.ts /admin/api-usage). 탭을 열 때와 새로 고침 버튼, 탭이 열려 있으면 1분마다 불러온다.
export const ADMIN_API_JS = `
const apiListEl = document.getElementById("apiList");
const apiCheckedEl = document.getElementById("apiCheckedAt");
const API_ROWS = [
  ["vercel", "Vercel", "회", "하루 실행"],
  ["cloudflare", "Cloudflare Workers", "회", "하루 요청"],
  ["youtube", "YouTube API", "단위", "하루 할당량"]
];
function apiRow(key, name, unit, what, u) {
  const off = u.enabled === false;
  const pct = off || !u.limit ? 0 : Math.floor(u.used / u.limit * 100);
  const item = document.createElement("div");
  item.className = "api-item" + (off ? " off" : pct >= 90 ? " danger" : pct >= 70 ? " warn" : "");
  const head = document.createElement("div");
  head.className = "api-head";
  const nm = document.createElement("span");
  nm.className = "api-name";
  nm.textContent = name;
  const badge = document.createElement("span");
  badge.className = "api-badge" + (u.source === "api" ? " real" : "");
  badge.textContent = off ? "안 씀" : u.source === "api" ? "실제" : "추정";
  const big = document.createElement("span");
  big.className = "api-pct num";
  big.textContent = off ? "–" : pct + "%";
  head.append(nm, badge, big);
  const bar = document.createElement("div");
  bar.className = "api-bar";
  const fill = document.createElement("i");
  fill.style.width = Math.min(100, pct) + "%";
  bar.appendChild(fill);
  const meta = document.createElement("div");
  meta.className = "api-meta num";
  meta.textContent = what + " " + u.used.toLocaleString("ko-KR") + " / " + u.limit.toLocaleString("ko-KR") + unit + " · " + u.reset + " 초기화";
  const note = document.createElement("p");
  note.className = "api-note";
  note.textContent = u.error || u.note || "";
  if (u.error) note.classList.add("err");
  item.append(head, bar, meta, note);
  return item;
}
async function loadApiUsage() {
  try {
    const d = await fetchJson(API + "admin/api-usage");
    apiListEl.replaceChildren(...API_ROWS.map(([k, n, unit, what]) => apiRow(k, n, unit, what, d[k] || (k === "vercel" ? d["valtown"] : undefined))));
    apiCheckedEl.textContent = clockKST(Date.now()) + " 기준";
  } catch (e) {
    apiListEl.textContent = "불러오지 못했어요: " + errorMessage(e);
  }
}
document.querySelector('[data-tab-btn="api"]').addEventListener("click", loadApiUsage);
document.getElementById("apiRefreshBtn").onclick = loadApiUsage;
if (readPref("stack-admin-tab") === "api") loadApiUsage();
setInterval(() => { if (!document.hidden && !apiListEl.closest(".tab-off")) loadApiUsage(); }, 60000);
`;

// 설정 탭 "점검 모드" (main.ts /admin/maintenance-status · /admin/maintenance). admin_ui.ts 가 ADMIN_SIDE_JS 앞에 넣는다.
// (예전에는 admin_parts.ts 에 있었다. 그 파일이 80,000자 제한에 가까워 옮김)
// 채팅(!스택 온/오프 · !엑셀 온/오프)으로 바뀐 것도 보이게, 설정 탭이 보이는 동안 10초마다 다시 읽는다.
// 설정 탭을 열 때와 브라우저로 돌아올 때도 바로 읽는다. (예전에는 페이지를 열 때·채널을 바꿀 때만 읽었다)
export const ADMIN_MAINTENANCE_JS = `
const maintenanceFullToggle = document.getElementById("maintenanceFullToggle");
const maintenanceToggle = document.getElementById("maintenanceToggle");
const maintenanceChannelToggle = document.getElementById("maintenanceChannelToggle");
const maintenanceExcelToggle = document.getElementById("maintenanceExcelToggle");
const maintenanceStatusEl = document.getElementById("maintenanceStatus");
const maintenanceChannelNameEl = document.getElementById("maintenanceChannelName");
const maintenanceExcelNameEl = document.getElementById("maintenanceExcelName");
let maintenanceChannel = "";
let maintenanceSeq = 0; // 늦게 도착한 옛 응답이 새 상태를 덮지 않게
let maintenanceBusy = false; // 스위치를 바꾸는 중에는 다시 읽지 않는다

function renderMaintenanceStatus(data) {
  const full = !!data.full;
  maintenanceFullToggle.checked = full;
  maintenanceToggle.checked = !!data.all;
  maintenanceChannelToggle.checked = !!data.channelOn;
  maintenanceExcelToggle.checked = !!data.excelOn;
  maintenanceChannelNameEl.textContent = data.channel || "";
  maintenanceExcelNameEl.textContent = data.channel || "";
  // 모든 기능 점검 중에는 아래 스위치가 의미가 없어서 흐리게 하고 잠근다. (풀면 원래 설정대로 돌아간다)
  [maintenanceToggle, maintenanceChannelToggle, maintenanceExcelToggle].forEach(el => {
    el.closest(".set-row").classList.toggle("off", full);
  });
  maintenanceToggle.disabled = full;
  maintenanceChannelToggle.disabled = full || !data.channel;
  maintenanceExcelToggle.disabled = full || !data.channel;
  const stack = Array.isArray(data.channels) ? data.channels : [];
  const excel = Array.isArray(data.excel) ? data.excel : [];
  const lines = [];
  if (full) {
    lines.push("모든 기능이 멈춰 있어요. !스택·!엑셀은 점검 중이라고만 답하고, 타이머·후원 채팅 답장·예약 공지·리방 안내가 나가지 않아요.");
  } else if (data.all) {
    lines.push("모든 채널의 스택봇이 멈춰 있어요.");
  }
  if (stack.length) lines.push("스택봇을 끈 채널: " + stack.join(", "));
  if (excel.length) lines.push("엑셀봇을 끈 채널: " + excel.join(", "));
  if (!lines.length) lines.push("모든 기능이 정상으로 움직이고 있어요.");
  if (full || data.all || stack.length) lines.push("후원 적립은 멈추지 않아요.");
  const t = data.timers;
  if (t && (t.off || t.on)) {
    lines.push("Nightbot 타이머 " + [t.off ? t.off + "개 끔" : "", t.on ? t.on + "개 다시 켬" : ""].filter(Boolean).join(" · "));
  }
  if (data.timerError) lines.push("타이머를 바꾸지 못했어요: " + data.timerError + " (1분마다 다시 시도해요)");
  maintenanceStatusEl.textContent = lines.join("\\n");
  maintenanceStatusEl.style.whiteSpace = "pre-line";
}
async function loadMaintenanceStatus(ch) {
  if (typeof ch === "string") maintenanceChannel = ch.trim();
  const seq = ++maintenanceSeq;
  try {
    const data = await fetchJson(
      API + "admin/maintenance-status?ch=" + encodeURIComponent(maintenanceChannel)
    );
    if (seq === maintenanceSeq) renderMaintenanceStatus(data);
  } catch (e) {
    if (seq === maintenanceSeq) maintenanceStatusEl.textContent = "점검 모드 상태 오류: " + errorMessage(e);
  }
}
function refreshMaintenanceIfShown() {
  if (document.hidden || maintenanceBusy || maintenanceStatusEl.closest(".tab-off")) return;
  loadMaintenanceStatus();
}
setInterval(refreshMaintenanceIfShown, 10000);
document.addEventListener("visibilitychange", refreshMaintenanceIfShown);
window.addEventListener("focus", refreshMaintenanceIfShown);
// 탭 버튼의 원래 동작(showAdminTab)이 끝난 뒤에 확인한다.
document.querySelectorAll('[data-tab-btn="settings"]').forEach(btn => {
  btn.addEventListener("click", () => setTimeout(refreshMaintenanceIfShown, 0));
});
async function changeMaintenance(scope, on, toggleEl) {
  if (scope === "full" && on && !(await uiConfirm(
    "모든 기능을 점검할까요?",
    "스택·엑셀 명령과 타이머, 후원 채팅 답장, 예약 공지, 리방 안내가 모두 멈춰요. 후원 적립은 계속돼요.",
    "점검 시작",
    true
  ))) {
    toggleEl.checked = false;
    return;
  }
  maintenanceStatusEl.textContent = "바꾸는 중이에요";
  toggleEl.disabled = true;
  maintenanceBusy = true;
  const seq = ++maintenanceSeq;
  try {
    const data = await fetchJson(API + "admin/maintenance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ on, scope, channel: maintenanceChannel })
    });
    if (seq === maintenanceSeq) renderMaintenanceStatus(data);
  } catch (err) {
    maintenanceStatusEl.textContent = "변경 실패: " + errorMessage(err);
    toggleEl.checked = !on;
  } finally {
    maintenanceBusy = false;
    toggleEl.disabled = false;
    if (scope !== "full") toggleEl.disabled = maintenanceFullToggle.checked;
  }
}
function needChannel(e) {
  if (maintenanceChannel) return false;
  e.target.checked = false;
  maintenanceStatusEl.textContent = "위에서 채널을 먼저 고르세요.";
  return true;
}
maintenanceFullToggle.addEventListener("change", e => changeMaintenance("full", e.target.checked, maintenanceFullToggle));
maintenanceToggle.addEventListener("change", e => changeMaintenance("all", e.target.checked, maintenanceToggle));
maintenanceChannelToggle.addEventListener("change", e => {
  if (!needChannel(e)) changeMaintenance("channel", e.target.checked, maintenanceChannelToggle);
});
maintenanceExcelToggle.addEventListener("change", e => {
  if (!needChannel(e)) changeMaintenance("excel", e.target.checked, maintenanceExcelToggle);
});
`;

// 봇 탭 "레귤러" (timers.ts /admin/nightbot-regulars). admin_ui.ts 가 ADMIN_SIDE_JS 앞에 넣는다.
// admin_parts.ts 의 loadNightbotStatus() 가 연결 상태를 확인한 뒤 loadNightbotRegulars() 를 부른다.
export const ADMIN_REGULARS_JS = `
const nbRegListEl = document.getElementById("nbRegList");
const nbRegStatusEl = document.getElementById("nbRegStatus");
const nbRegCountEl = document.getElementById("nbRegCount");
const nbRegNameEl = document.getElementById("nbRegName");
const nbRegAddBtn = document.getElementById("nbRegAddBtn");
const nbRegFilterEl = document.getElementById("nbRegFilter");
let nbRegulars = [];
function nbRegDate(iso) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const k = new Date(t + 9 * 3600000).toISOString();
  return k.slice(0, 4) + "." + k.slice(5, 7) + "." + k.slice(8, 10) + " 추가";
}
function renderNightbotRegulars() {
  const q = nbRegFilterEl.value.trim().toLowerCase();
  const list = q
    ? nbRegulars.filter(r => (r.displayName + " " + r.name).toLowerCase().includes(q))
    : nbRegulars;
  nbRegCountEl.textContent = nbRegulars.length ? nbRegulars.length + "명" : "";
  nbRegFilterEl.hidden = nbRegulars.length < 8;
  nbRegListEl.innerHTML = list.map(r =>
    '<div class="list-row nb-row"><div class="grow">' +
    '<div class="row-title">' + escHtml(r.displayName || r.name) + "</div>" +
    '<div class="row-sub">' + escHtml([r.name !== r.displayName ? r.name : "", r.provider, nbRegDate(r.createdAt)].filter(Boolean).join(" · ")) + "</div></div>" +
    '<button class="btn btn-sm btn-quiet" type="button" data-del-reg="' + escHtml(r.id) + '">삭제</button></div>'
  ).join("");
  nbRegStatusEl.textContent = !nbRegulars.length
    ? "레귤러가 없어요. 위에 채널 주소를 넣고 추가하세요."
    : q && !list.length ? "찾는 사람이 없어요." : "";
  nbRegStatusEl.hidden = !nbRegStatusEl.textContent;
  nbRegListEl.querySelectorAll("[data-del-reg]").forEach(btn => {
    btn.onclick = async () => {
      const r = nbRegulars.find(x => x.id === btn.dataset.delReg);
      if (!r) return;
      if (!(await uiConfirm("레귤러에서 뺄까요?", (r.displayName || r.name) + " 님을 Nightbot 레귤러에서 빼요.", "삭제", true))) return;
      btn.disabled = true;
      try {
        await nbPost("admin/nightbot-regulars", { action: "delete", id: r.id });
        await loadNightbotRegulars();
        showToast("레귤러에서 뺐어요", [r.displayName || r.name]);
      } catch (e) {
        btn.disabled = false;
        nbRegStatusEl.hidden = false;
        nbRegStatusEl.textContent = "삭제 실패: " + errorMessage(e);
      }
    };
  });
}
async function loadNightbotRegulars() {
  nbRegStatusEl.hidden = false;
  if (!nightbotConnected) {
    nbRegulars = [];
    nbRegListEl.innerHTML = "";
    nbRegCountEl.textContent = "";
    nbRegFilterEl.hidden = true;
    nbRegStatusEl.textContent = "Nightbot을 연결하면 보여요.";
    return;
  }
  nbRegStatusEl.textContent = "레귤러를 불러오는 중이에요";
  try {
    const data = await fetchJson(API + "admin/nightbot-regulars");
    nbRegulars = Array.isArray(data.regulars) ? data.regulars : [];
    renderNightbotRegulars();
  } catch (e) {
    nbRegulars = [];
    nbRegListEl.innerHTML = "";
    nbRegStatusEl.textContent = errorMessage(e);
  }
}
async function addNightbotRegular() {
  const name = nbRegNameEl.value.trim();
  if (!name) {
    nbRegNameEl.focus();
    return;
  }
  nbRegAddBtn.disabled = true;
  nbRegStatusEl.hidden = false;
  nbRegStatusEl.textContent = "추가하는 중이에요";
  try {
    const data = await nbPost("admin/nightbot-regulars", { action: "add", name });
    nbRegNameEl.value = "";
    await loadNightbotRegulars();
    showToast("레귤러를 추가했어요", [(data.regular && data.regular.displayName) || name]);
  } catch (e) {
    nbRegStatusEl.textContent = "추가 실패: " + errorMessage(e);
  } finally {
    nbRegAddBtn.disabled = false;
  }
}
nbRegAddBtn.onclick = addNightbotRegular;
nbRegNameEl.addEventListener("keydown", e => { if (e.key === "Enter") addNightbotRegular(); });
nbRegFilterEl.addEventListener("input", renderNightbotRegulars);
document.getElementById("nbRegRefreshBtn").onclick = () => loadNightbotRegulars();
`;

// 봇 탭 타이머·명령어 카드 접기/펼치기. 페이지를 열 때마다 접힌 상태로 시작한다.
// 접혀 있어도 제목 아래 한 줄(켜진 타이머 수 · 명령어 수 · 오류)은 보인다.
// "새 타이머"·"새 명령어"를 누르면 먼저 펼친다. admin_ui.ts 가 ADMIN_SIDE_JS 앞에 넣는다.
export const ADMIN_FOLD_JS = `
function setFold(bodyId, open) {
  const body = document.getElementById(bodyId);
  if (!body) return;
  body.hidden = !open;
  document.querySelectorAll('[data-fold="' + bodyId + '"]').forEach(btn => {
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  });
}
document.querySelectorAll("[data-fold]").forEach(btn => {
  btn.addEventListener("click", () => setFold(btn.dataset.fold, btn.getAttribute("aria-expanded") !== "true"));
});
document.querySelectorAll("[data-fold-open]").forEach(btn => {
  btn.addEventListener("click", () => setFold(btn.dataset.foldOpen, true));
});
`;
