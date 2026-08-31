// 데모용 기본 계정 (실제 사용 시 백엔드 인증으로 교체 필요)
const DEMO_ADMIN = { id: "admin", password: "aguking18" };

// 로컬 스토리지 키
const STORAGE_KEYS = {
  ADMIN_LOGGED: "aguk_admin_logged",
  CHANNELS: "aguk_channels",
  REFRESH_INTERVAL: "aguk_refresh_interval",
};

// 초기 채널 데이터 (없으면 기본값)
const DEFAULT_CHANNELS = [
  { value: "abc", name: "테스트 채널", status: "정상" },
  { value: "def", name: "운영 채널", status: "오류" },
];

// 상태
let isAdminLogged = false;
let channels = [];
let refreshInterval = 5;

// DOM
const loginSection = document.getElementById("loginSection");
const dashboardSection = document.getElementById("dashboardSection");
const loginForm = document.getElementById("loginForm");
const logoutBtn = document.getElementById("logoutBtn");
const addChannelForm = document.getElementById("addChannelForm");
const channelsTableBody = document.querySelector("#channelsTable tbody");
const tabs = document.querySelectorAll(".tab");
const tabContents = document.querySelectorAll(".tab-content");
const settingsForm = document.getElementById("settingsForm");
const refreshIntervalInput = document.getElementById("refreshInterval");
const currentIntervalSpan = document.getElementById("currentInterval");
const monitoringPreview = document.getElementById("monitoringPreview");

// 초기화
function init() {
  loadState();
  if (isAdminLogged) {
    showDashboard();
  } else {
    showLogin();
  }
  renderChannels();
  setupTabs();
  setupForms();
}

function loadState() {
  const logged = localStorage.getItem(STORAGE_KEYS.ADMIN_LOGGED);
  isAdminLogged = logged === "true";

  const storedChannels = localStorage.getItem(STORAGE_KEYS.CHANNELS);
  channels = storedChannels ? JSON.parse(storedChannels) : [...DEFAULT_CHANNELS];

  const storedInterval = localStorage.getItem(STORAGE_KEYS.REFRESH_INTERVAL);
  refreshInterval = storedInterval ? Number(storedInterval) : 5;
  refreshIntervalInput.value = refreshInterval;
  currentIntervalSpan.textContent = refreshInterval;
}

function saveState() {
  localStorage.setItem(STORAGE_KEYS.CHANNELS, JSON.stringify(channels));
  localStorage.setItem(STORAGE_KEYS.REFRESH_INTERVAL, String(refreshInterval));
}

function showLogin() {
  loginSection.classList.remove("hidden");
  dashboardSection.classList.add("hidden");
  logoutBtn.classList.add("hidden");
}

function showDashboard() {
  loginSection.classList.add("hidden");
  dashboardSection.classList.remove("hidden");
  logoutBtn.classList.remove("hidden");
}

// 로그인 / 로그아웃
loginForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const id = document.getElementById("adminId").value.trim();
  const password = document.getElementById("adminPassword").value;

  if (id === DEMO_ADMIN.id && password === DEMO_ADMIN.password) {
    isAdminLogged = true;
    localStorage.setItem(STORAGE_KEYS.ADMIN_LOGGED, "true");
    showDashboard();
    document.getElementById("adminId").value = "";
    document.getElementById("adminPassword").value = "";
  } else {
    alert("아이디 또는 비밀번호가 틀렸습니다.");
  }
});

logoutBtn.addEventListener("click", () => {
  isAdminLogged = false;
  localStorage.setItem(STORAGE_KEYS.ADMIN_LOGGED, "false");
  showLogin();
});

// 채널 관리
function renderChannels() {
  channelsTableBody.innerHTML = "";
  channels.forEach((ch, idx) => {
    const tr = document.createElement("tr");

    const valueTd = document.createElement("td");
    valueTd.textContent = ch.value;

    const nameTd = document.createElement("td");
    nameTd.textContent = ch.name;

    const statusTd = document.createElement("td");
    statusTd.textContent = ch.status;

    const actionTd = document.createElement("td");
    const editBtn = document.createElement("button");
    editBtn.textContent = "수정";
    editBtn.className = "action-btn";
    editBtn.addEventListener("click", () => editChannel(idx));

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "삭제";
    deleteBtn.className = "action-btn delete";
    deleteBtn.addEventListener("click", () => deleteChannel(idx));

    actionTd.appendChild(editBtn);
    actionTd.appendChild(deleteBtn);

    tr.appendChild(valueTd);
    tr.appendChild(nameTd);
    tr.appendChild(statusTd);
    tr.appendChild(actionTd);

    channelsTableBody.appendChild(tr);
  });
}

function editChannel(idx) {
  const ch = channels[idx];
  const newName = prompt("채널 이름을 수정하세요:", ch.name);
  if (newName === null) return;
  const newStatus = prompt("채널 상태를 수정하세요 (정상/오류 등):", ch.status);
  if (newStatus === null) return;

  channels[idx] = { ...ch, name: newName.trim(), status: newStatus.trim() };
  saveState();
  renderChannels();
}

function deleteChannel(idx) {
  if (!confirm("정말 삭제하시겠습니까?")) return;
  channels.splice(idx, 1);
  saveState();
  renderChannels();
}

addChannelForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const value = document.getElementById("newChannelValue").value.trim();
  const name = document.getElementById("newChannelName").value.trim();

  if (!value || !name) {
    alert("채널 값과 이름을 모두 입력하세요.");
    return;
  }

  channels.push({ value, name, status: "정상" });
  saveState();
  renderChannels();

  document.getElementById("newChannelValue").value = "";
  document.getElementById("newChannelName").value = "";
});

// 탭 전환
function setupTabs() {
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;

      tabs.forEach((t) => t.classList.remove("active"));
      tabContents.forEach((c) => c.classList.remove("active"));

      tab.classList.add("active");
      document.getElementById(`${target}Tab`).classList.add("active");

      if (target === "monitoring") {
        renderMonitoringPreview();
      }
    });
  });
}

function renderMonitoringPreview() {
  if (channels.length === 0) {
    monitoringPreview.innerHTML = "<p>등록된 채널이 없습니다.</p>";
    return;
  }

  const list = channels
    .map((ch) => `<div>• ${ch.name} (${ch.value}) – ${ch.status}</div>`)
    .join("");

  monitoringPreview.innerHTML = `
    <p>등록된 채널 목록:</p>
    ${list}
    <p style="margin-top:10px;font-size:0.85rem;color:#666;">
      실제 스택 데이터는 기존 index.html 과 연동되는 백엔드가 필요합니다.
      이 데모에서는 채널 목록만 표시합니다.
    </p>
  `;
}

// 설정
function setupForms() {
  settingsForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = Number(refreshIntervalInput.value);
    if (!val || val < 1 || val > 60) {
      alert("1~60 사이의 값을 입력하세요.");
      return;
    }
    refreshInterval = val;
    saveState();
    currentIntervalSpan.textContent = refreshInterval;
    alert("설정이 저장되었습니다.");
  });
}

// 실행
init();