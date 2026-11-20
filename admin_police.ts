// 2026.11.20 Ver. 2.4.27
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// admin_police.ts — 관리자 화면 전용 채팅 폴리스(신고/도배/제재/스튜디오 대조) 클라이언트 JS 조각.
// admin_parts.ts 가 80,000자(80KB) 제한을 초과하지 않도록 분리했다.

export const ADMIN_POLICE_JS = `
let policeLogsData = [];
let policeTargetsData = [];
let policeBlockedData = [];
let policeEnvBlockedData = [];
let policeProtectedData = [];
let policeEnvProtectedData = [];

function escapePoliceHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function loadPoliceData(ch) {
  if (!ch) ch = chInput.value.trim();
  const statusEl = document.getElementById("policeStatus");
  if (statusEl) statusEl.textContent = "불러오는 중...";
  try {
    const data = await fetchJson(API + "admin/police-data?ch=" + encodeURIComponent(ch));
    if (!data || !data.ok) throw new Error(data && data.error || "불러오기 실패");

    const toggle = document.getElementById("policeEnabledToggle");
    if (toggle) toggle.checked = Boolean(data.enabled);

    policeTargetsData = Array.isArray(data.targets) ? data.targets : [];
    policeLogsData = Array.isArray(data.logs) ? data.logs : [];
    policeBlockedData = Array.isArray(data.blocked) ? data.blocked : [];
    policeEnvBlockedData = Array.isArray(data.envBlocked) ? data.envBlocked : [];
    policeProtectedData = Array.isArray(data.protectedTargets) ? data.protectedTargets : [];
    policeEnvProtectedData = Array.isArray(data.envProtected) ? data.envProtected : [];

    const targetCountEl = document.getElementById("policeTargetCount");
    if (targetCountEl) targetCountEl.textContent = policeTargetsData.length;
    const logCountEl = document.getElementById("policeLogCount");
    if (logCountEl) logCountEl.textContent = policeLogsData.length;
    const blockedCountEl = document.getElementById("policeBlockedCount");
    if (blockedCountEl) blockedCountEl.textContent = policeBlockedData.length;
    const protectedCountEl = document.getElementById("policeProtectedCount");
    if (protectedCountEl) protectedCountEl.textContent = policeProtectedData.length;

    renderPoliceBlacklist();
    renderPoliceProtected();
    renderPoliceTargets();
    renderPoliceLogs();

    if (statusEl) statusEl.textContent = "";
  } catch (e) {
    if (statusEl) {
      statusEl.textContent = "폴리스 데이터 조회 실패: " + errorMessage(e);
      statusEl.className = "card-note err";
    }
  }
}

function renderPoliceBlacklist() {
  const container = document.getElementById("policeBlackList");
  if (!container) return;
  if (!policeBlockedData.length) {
    container.innerHTML = '<span class="card-hint">등록된 차단 사용자가 없습니다.</span>';
    return;
  }
  container.innerHTML = policeBlockedData.map(u => {
    const isEnv = policeEnvBlockedData.some(x => String(x).toLowerCase() === String(u).toLowerCase());
    if (isEnv) {
      return '<span class="police-chip env">🛡️ ' + escapePoliceHtml(u) + ' <small style="font-size:11px;opacity:0.8;">(기본)</small></span>';
    }
    return '<span class="police-chip">🚫 ' + escapePoliceHtml(u) +
      ' <button type="button" title="차단 해제" data-unblock="' + escapePoliceHtml(u) + '">&times;</button></span>';
  }).join("");

  container.querySelectorAll("[data-unblock]").forEach(btn => {
    btn.onclick = async () => {
      const u = btn.dataset.unblock;
      if (!(await uiConfirm("차단을 해제할까요?", u + " 사용자의 신고 제한을 해제합니다.", "차단 해제"))) return;
      await runPoliceAction({ action: "unblock", caller: u });
    };
  });
}

function renderPoliceProtected() {
  const container = document.getElementById("policeProtectList");
  if (!container) return;
  if (!policeProtectedData.length) {
    container.innerHTML = '<span class="card-hint">등록된 보호 대상이 없습니다.</span>';
    return;
  }
  container.innerHTML = policeProtectedData.map(u => {
    const isEnv = policeEnvProtectedData.some(x => String(x).toLowerCase() === String(u).toLowerCase());
    if (isEnv) {
      return '<span class="police-chip env">🛡️ ' + escapePoliceHtml(u) + ' <small style="font-size:11px;opacity:0.8;">(기본)</small></span>';
    }
    return '<span class="police-chip">🛡️ ' + escapePoliceHtml(u) +
      ' <button type="button" title="보호 해제" data-unprotect="' + escapePoliceHtml(u) + '">&times;</button></span>';
  }).join("");

  container.querySelectorAll("[data-unprotect]").forEach(btn => {
    btn.onclick = async () => {
      const u = btn.dataset.unprotect;
      if (!(await uiConfirm("보호 대상을 해제할까요?", u + " 님을 보호 대상(신고 불가)에서 해제합니다.", "보호 해제"))) return;
      await runPoliceAction({ action: "unprotect", target: u });
    };
  });
}

function renderPoliceTargets() {
  const container = document.getElementById("policeTargetList");
  if (!container) return;
  if (!policeTargetsData.length) {
    container.innerHTML = '<p class="card-hint">이번 방송에 접수된 신고 대상이 없습니다.</p>';
    return;
  }
  container.innerHTML = policeTargetsData.map((t, idx) => {
    const reps = Array.isArray(t.reporters) ? t.reporters.join(", ") : "";
    return '<div class="police-target-item">' +
      '<div style="min-width:0;flex:1;">' +
        '<div style="display:flex;align-items:center;gap:6px;">' +
          '<b style="font-size:14px;">' + (idx + 1) + '. ' + escapePoliceHtml(t.target) + '</b>' +
          '<span class="badge" style="color:var(--c-danger);border-color:var(--c-danger);margin:0;">' + t.count + '명</span>' +
        '</div>' +
        '<div style="font-size:12px;color:var(--c-text-3);margin-top:2px;">신고자: ' + escapePoliceHtml(reps) + '</div>' +
      '</div>' +
      '<button class="btn btn-sm btn-quiet" type="button" data-del-target="' + escapePoliceHtml(t.target) + '">초기화</button>' +
    '</div>';
  }).join("");

  container.querySelectorAll("[data-del-target]").forEach(btn => {
    btn.onclick = async () => {
      const target = btn.dataset.delTarget;
      if (!(await uiConfirm("신고 기록을 초기화할까요?", target + " 대상의 이번 방송 신고 기록을 지웁니다.", "초기화", true))) return;
      await runPoliceAction({ action: "resetTarget", target });
    };
  });
}

function renderPoliceLogs() {
  const container = document.getElementById("policeLogTableContainer");
  if (!container) return;
  const q = (document.getElementById("policeLogSearch")?.value || "").trim().toLowerCase();
  const filtered = policeLogsData.filter(it => {
    if (!q) return true;
    return (it.caller || "").toLowerCase().includes(q) ||
      (it.target || "").toLowerCase().includes(q) ||
      (it.reason || "").toLowerCase().includes(q);
  });

  if (!filtered.length) {
    container.innerHTML = '<p class="card-hint" style="padding:16px 0;text-align:center;">접수된 신고 기록이 없습니다.</p>';
    return;
  }

  let html = '<table class="police-table"><thead><tr>' +
    '<th style="width:85px;">시각(KST)</th>' +
    '<th style="width:120px;">신고자</th>' +
    '<th style="width:140px;">신고대상</th>' +
    '<th>신고사유</th>' +
    '<th style="width:60px;text-align:center;">누적</th>' +
    '<th style="width:165px;">조치</th>' +
    '</tr></thead><tbody>';

  html += filtered.map(it => {
    return '<tr>' +
      '<td style="white-space:nowrap;color:var(--c-text-3);font-size:12px;">' + escapePoliceHtml(it.atKst || "") + '</td>' +
      '<td style="white-space:nowrap;"><b>' + escapePoliceHtml(it.caller || "시청자") + '</b></td>' +
      '<td style="white-space:nowrap;"><span class="police-target-badge">' + escapePoliceHtml(it.target || "") + '</span></td>' +
      '<td style="white-space:nowrap;max-width:380px;overflow:hidden;text-overflow:ellipsis;" title="' + escapePoliceHtml(it.reason || "") + '">' + escapePoliceHtml(it.reason || "") + '</td>' +
      '<td style="white-space:nowrap;text-align:center;"><b class="num">' + (it.count || 1) + '회</b></td>' +
      '<td style="white-space:nowrap;"><div class="police-act-btns">' +
        '<button class="btn btn-sm btn-quiet" type="button" data-act-block="' + escapePoliceHtml(it.caller || "") + '" title="신고자 차단">차단</button>' +
        '<button class="btn btn-sm btn-quiet" type="button" data-act-del-target="' + escapePoliceHtml(it.target || "") + '" title="대상 기록 초기화">대상초기화</button>' +
        '<button class="btn btn-sm btn-quiet btn-del-log" type="button" data-act-del-log="' + escapePoliceHtml(it.id || "") + '" title="로그 항목 삭제">삭제</button>' +
      '</div></td>' +
      '</tr>';
  }).join("");

  html += '</tbody></table>';
  container.innerHTML = html;

  container.querySelectorAll("[data-act-block]").forEach(btn => {
    btn.onclick = async () => {
      const u = btn.dataset.actBlock;
      if (!u || u === "시청자") return;
      if (!(await uiConfirm("신고자를 차단할까요?", u + " 님을 블랙리스트에 추가하여 신고 권한을 제한합니다.", "차단"))) return;
      await runPoliceAction({ action: "block", caller: u });
    };
  });
  container.querySelectorAll("[data-act-del-target]").forEach(btn => {
    btn.onclick = async () => {
      const target = btn.dataset.actDelTarget;
      if (!(await uiConfirm("신고 기록을 초기화할까요?", target + " 대상의 신고 집계와 로그를 삭제합니다.", "초기화", true))) return;
      await runPoliceAction({ action: "resetTarget", target });
    };
  });
  container.querySelectorAll("[data-act-del-log]").forEach(btn => {
    btn.onclick = async () => {
      const logId = btn.dataset.actDelLog;
      await runPoliceAction({ action: "deleteLog", logId });
    };
  });
}

async function runPoliceAction(payload) {
  const ch = chInput.value.trim();
  const statusEl = document.getElementById("policeStatus");
  if (statusEl) {
    statusEl.textContent = "처리 중...";
    statusEl.className = "card-note";
  }
  try {
    const res = await fetchJson(API + "admin/police-action", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, channel: ch })
    });
    if (!res || !res.ok) throw new Error(res && res.error || "요청 실패");
    showToast("처리 완료", [res.message || "정상적으로 반영되었습니다."]);
    await loadPoliceData(ch);
  } catch (e) {
    if (statusEl) {
      statusEl.textContent = "작업 실패: " + errorMessage(e);
      statusEl.className = "card-note err";
    }
  }
}

document.getElementById("policeRefreshBtn")?.addEventListener("click", () => {
  loadPoliceData(chInput.value.trim());
});

document.getElementById("policeEnabledToggle")?.addEventListener("change", function() {
  runPoliceAction({ action: "toggle", enabled: this.checked });
});

document.getElementById("policeResetAllBtn")?.addEventListener("click", async () => {
  if (!(await uiConfirm("신고 기록을 전체 초기화할까요?", "이번 방송의 모든 누적 신고 현황과 상세 접수 기록이 초기화됩니다. 되돌릴 수 없어요.", "전체 초기화", true))) return;
  await runPoliceAction({ action: "resetAll" });
});

document.getElementById("policeBlackAddBtn")?.addEventListener("click", () => {
  const input = document.getElementById("policeBlackInput");
  const val = (input?.value || "").trim();
  if (!val) return;
  runPoliceAction({ action: "block", caller: val }).then(() => {
    if (input) input.value = "";
  });
});

document.getElementById("policeBlackInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    document.getElementById("policeBlackAddBtn")?.click();
  }
});

document.getElementById("policeProtectAddBtn")?.addEventListener("click", () => {
  const input = document.getElementById("policeProtectInput");
  const val = (input?.value || "").trim();
  if (!val) return;
  runPoliceAction({ action: "protect", target: val }).then(() => {
    if (input) input.value = "";
  });
});

document.getElementById("policeProtectInput")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    document.getElementById("policeProtectAddBtn")?.click();
  }
});

document.getElementById("policeLogSearch")?.addEventListener("input", () => {
  renderPoliceLogs();
});

// ── YouTube 숨겨진 사용자 명단 대조기 (Match Tool) ──────────────────
let banMatchItems = [];
let banMatchFilter = "all";

function renderBanMatchTable() {
  const container = document.getElementById("banMatchTableContainer");
  if (!container) return;
  const q = (document.getElementById("banMatchSearch")?.value || "").trim().toLowerCase();

  const filtered = banMatchItems.filter(item => {
    if (banMatchFilter === "matched" && item.status !== "matched") return false;
    if (banMatchFilter === "studio_only" && item.status !== "studio_only") return false;
    if (banMatchFilter === "bot_only" && item.status !== "bot_only") return false;

    if (!q) return true;
    return (item.displayName || "").toLowerCase().includes(q) ||
      (item.channelId || "").toLowerCase().includes(q) ||
      (item.handle || "").toLowerCase().includes(q) ||
      (item.reason || "").toLowerCase().includes(q);
  });

  if (!filtered.length) {
    container.innerHTML = '<p class="card-hint" style="padding:16px 0;text-align:center;">조건에 일치하는 대조 결과가 없습니다.</p>';
    return;
  }

  let html = '<table class="police-table"><thead><tr>' +
    '<th style="width:110px;">상태</th>' +
    '<th style="width:160px;">시청자(이름/핸들)</th>' +
    '<th style="width:170px;">채널 ID</th>' +
    '<th>제재 사유</th>' +
    '<th style="width:150px;white-space:nowrap;">제재 일시(KST)</th>' +
    '<th style="width:110px;text-align:center;">관리 작업</th>' +
    '</tr></thead><tbody>';

  html += filtered.map(item => {
    let statusBadge = '';
    if (item.status === 'matched') {
      statusBadge = '<span class="badge" style="color:var(--c-go);border-color:var(--c-go);margin:0;">' + escapePoliceHtml(item.statusLabel || "🟢 일치") + '</span>';
    } else if (item.status === 'studio_only') {
      statusBadge = '<span class="badge" style="color:var(--c-warn);border-color:var(--c-warn);margin:0;">' + escapePoliceHtml(item.statusLabel || "🟡 유튜브 단독") + '</span>';
    } else {
      statusBadge = '<span class="badge" style="color:var(--c-danger);border-color:var(--c-danger);margin:0;">' + escapePoliceHtml(item.statusLabel || "🔴 봇 단독") + '</span>';
    }

    const channelLink = item.channelId && item.channelId.startsWith("UC")
      ? '<a href="https://www.youtube.com/channel/' + encodeURIComponent(item.channelId) + '" target="_blank" rel="noopener noreferrer" style="color:var(--c-accent);text-decoration:none;">' + escapePoliceHtml(item.channelId) + '</a>'
      : (item.channelId ? escapePoliceHtml(item.channelId) : '<span style="color:var(--c-text-3);">-</span>');

    let actionBtn = '';
    if (item.status === 'studio_only') {
      actionBtn = '<button class="btn btn-sm btn-quiet" type="button" data-sync-studio="' + escapePoliceHtml(item.channelId || item.displayName) + '" data-sync-name="' + escapePoliceHtml(item.displayName) + '" title="봇 영구 DB에 등록">+ 봇DB 등록</button>';
    } else {
      actionBtn = '<button class="btn btn-sm btn-quiet" type="button" data-unban-target="' + escapePoliceHtml(item.channelId || item.displayName) + '" title="차단 해제">해제</button>';
    }

    return '<tr>' +
      '<td style="white-space:nowrap;">' + statusBadge + '</td>' +
      '<td style="white-space:nowrap;"><b>' + escapePoliceHtml(item.displayName) + '</b>' + (item.handle ? ' <small style="color:var(--c-text-3);">(' + escapePoliceHtml(item.handle) + ')</small>' : '') + '</td>' +
      '<td style="white-space:nowrap;font-family:monospace;font-size:12px;">' + channelLink + '</td>' +
      '<td style="max-width:320px;overflow:hidden;text-overflow:ellipsis;" title="' + escapePoliceHtml(item.reason || "") + '">' + escapePoliceHtml(item.reason || "-") + '</td>' +
      '<td style="white-space:nowrap;font-size:12px;color:var(--c-text-2);">' + escapePoliceHtml(item.bannedAt || "-") + '</td>' +
      '<td style="white-space:nowrap;text-align:center;">' + actionBtn + '</td>' +
      '</tr>';
  }).join("");

  html += '</tbody></table>';
  container.innerHTML = html;

  // 동기화 등록 버튼 이벤트
  container.querySelectorAll("[data-sync-studio]").forEach(btn => {
    btn.onclick = async () => {
      const cid = btn.dataset.syncStudio;
      const dName = btn.dataset.syncName || cid;
      btn.disabled = true;
      btn.textContent = "등록 중...";
      try {
        const res = await fetchJson(API + "admin/youtube-permanent-ban-save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channelId: cid, displayName: dName, reason: "유튜브 스튜디오 직접 등록 동기화" })
        });
        if (!res || !res.ok) throw new Error(res && res.error || "등록 실패");
        const it = banMatchItems.find(x => (x.channelId === cid || x.displayName === dName));
        if (it) {
          it.status = "matched";
          it.statusLabel = "🟢 일치 (동기화 완료)";
          it.reason = "유튜브 스튜디오 직접 등록 동기화";
        }
        renderBanMatchTable();
      } catch (err) {
        alert("동기화 등록 실패: " + errorMessage(err));
        btn.disabled = false;
        btn.textContent = "+ 봇DB 등록";
      }
    };
  });

  // 차단 해제 버튼 이벤트
  container.querySelectorAll("[data-unban-target]").forEach(btn => {
    btn.onclick = async () => {
      const target = btn.dataset.unbanTarget;
      if (!(await uiConfirm("차단 해제 확인", target + " 대상의 차단을 해제하시겠습니까?", "해제", false))) return;
      btn.disabled = true;
      btn.textContent = "해제 중...";
      try {
        const res = await fetchJson(API + "admin/youtube-unban", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target })
        });
        if (!res || !res.ok) throw new Error(res && res.error || "해제 실패");
        banMatchItems = banMatchItems.filter(x => x.channelId !== target && x.displayName !== target);
        renderBanMatchTable();
      } catch (err) {
        alert("차단 해제 실패: " + errorMessage(err));
        btn.disabled = false;
        btn.textContent = "해제";
      }
    };
  });
}

async function runBanMatching() {
  const inputEl = document.getElementById("banMatchInput");
  const statusEl = document.getElementById("banMatchStatus");
  const input = (inputEl?.value || "").trim();
  if (!input) {
    alert("YouTube 스튜디오의 숨겨진 사용자 명단을 붙여넣어 주세요.");
    inputEl?.focus();
    return;
  }
  if (statusEl) {
    statusEl.textContent = "명단 대조 분석 중...";
    statusEl.className = "card-hint";
  }

  try {
    const res = await fetchJson(API + "admin/youtube-match-bans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input })
    });
    if (!res || !res.ok) throw new Error(res && res.error || "분석 실패");

    banMatchItems = Array.isArray(res.items) ? res.items : [];

    const summary = res.summary || {};
    document.getElementById("banMatchMatchedCount").textContent = summary.matchedCount || 0;
    document.getElementById("banMatchStudioOnlyCount").textContent = summary.studioOnlyCount || 0;
    document.getElementById("banMatchBotOnlyCount").textContent = summary.botOnlyCount || 0;
    document.getElementById("banMatchBotTotalCount").textContent = summary.totalBot || 0;

    document.getElementById("banMatchSummaryGrid").style.display = "grid";
    document.getElementById("banMatchFilterBar").style.display = "flex";

    renderBanMatchTable();
    if (statusEl) {
      statusEl.textContent = "분석 완료 (" + (summary.analyzedAt || "") + ")";
      statusEl.className = "card-hint";
    }
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = "분석 오류: " + errorMessage(err);
      statusEl.className = "card-note err";
    }
  }
}

async function loadBotPermanentBans() {
  const statusEl = document.getElementById("banMatchStatus");
  if (statusEl) {
    statusEl.textContent = "봇 영구 숨김 목록 불러오는 중...";
    statusEl.className = "card-hint";
  }
  try {
    const res = await fetchJson(API + "admin/youtube-permanent-bans");
    if (!res || !res.ok) throw new Error(res && res.error || "조회 실패");

    const bans = Array.isArray(res.bans) ? res.bans : [];
    banMatchItems = bans.map(b => ({
      status: "bot_only",
      statusLabel: "🔴 봇 DB 등록",
      displayName: b.displayName || b.channelId,
      channelId: b.channelId,
      reason: b.reason || "영구 숨김 (/ban)",
      bannedAt: b.kstTime || "-",
      timestamp: b.timestamp || 0,
      kind: "permanent"
    }));

    document.getElementById("banMatchMatchedCount").textContent = "0";
    document.getElementById("banMatchStudioOnlyCount").textContent = "0";
    document.getElementById("banMatchBotOnlyCount").textContent = bans.length;
    document.getElementById("banMatchBotTotalCount").textContent = bans.length;

    document.getElementById("banMatchSummaryGrid").style.display = "grid";
    document.getElementById("banMatchFilterBar").style.display = "flex";

    renderBanMatchTable();
    if (statusEl) {
      statusEl.textContent = "봇 영구 DB " + bans.length + "명 조회 완료";
      statusEl.className = "card-hint";
    }
  } catch (err) {
    if (statusEl) {
      statusEl.textContent = "조회 실패: " + errorMessage(err);
      statusEl.className = "card-note err";
    }
  }
}

document.getElementById("banMatchBtn")?.addEventListener("click", runBanMatching);
document.getElementById("banLoadPermBtn")?.addEventListener("click", loadBotPermanentBans);
document.getElementById("banMatchClearBtn")?.addEventListener("click", () => {
  const inputEl = document.getElementById("banMatchInput");
  if (inputEl) inputEl.value = "";
  const statusEl = document.getElementById("banMatchStatus");
  if (statusEl) statusEl.textContent = "";
  banMatchItems = [];
  document.getElementById("banMatchSummaryGrid").style.display = "none";
  document.getElementById("banMatchFilterBar").style.display = "none";
  const container = document.getElementById("banMatchTableContainer");
  if (container) container.innerHTML = "";
});

document.querySelectorAll("[data-match-filter]").forEach(btn => {
  btn.addEventListener("click", () => {
    banMatchFilter = btn.dataset.matchFilter || "all";
    document.querySelectorAll("[data-match-filter]").forEach(b => {
      b.className = b.dataset.matchFilter === banMatchFilter ? "btn btn-sm btn-primary" : "btn btn-sm btn-quiet";
    });
    renderBanMatchTable();
  });
});

document.getElementById("banMatchSearch")?.addEventListener("input", () => {
  renderBanMatchTable();
});

document.getElementById("banMatchCsvBtn")?.addEventListener("click", () => {
  if (!banMatchItems.length) {
    alert("내보낼 대조 결과 데이터가 없습니다.");
    return;
  }
  const rows = [
    ["상태", "시청자(이름)", "핸들", "채널ID", "제재사유", "제재일시(KST)"]
  ];
  for (const it of banMatchItems) {
    rows.push([
      it.statusLabel || it.status,
      it.displayName || "",
      it.handle || "",
      it.channelId || "",
      it.reason || "",
      it.bannedAt || ""
    ]);
  }
  const csvContent = rows.map(r => r.map(cell => '"' + String(cell).replace(/"/g, '""') + '"').join(",")).join("\\r\\n");
  const blob = new Blob(["\\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const u = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = u;
  a.download = "youtube_hidden_ban_match_" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(u);
});
`;