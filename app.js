// Reads live data from the ESP only (no Supabase, no bridge).
const ESP_URL = "http://192.168.4.1/api/latest";
const POLL_INTERVAL_MS = 2000;
const MAX_ROWS = 500;
const FETCH_TIMEOUT_MS = 1500;

const views = {
  home: document.getElementById("home"),
  data: document.getElementById("data"),
  bridge: document.getElementById("bridge"),
};

const bridgeBtn = document.getElementById("bridge-btn");
const toastEl = document.getElementById("toast");
const espNotice = document.getElementById("esp-notice");

const phEl = document.getElementById("ph-value");
const tdsEl = document.getElementById("tds-value");
const turbEl = document.getElementById("turb-value");
const updatedEl = document.getElementById("last-updated");
const bridgeHistoryBody = document.getElementById("bridge-history-body");
const statusEl = document.getElementById("status");
const historyBody = document.getElementById("history-body");

let pollTimer = null;
let lastSeq = null;
let hasRows = false;
let toastTimer = null;
let wasConnected = false;
const session = []; // readings received this session

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 3000);
}

function showView(name) {
  Object.entries(views).forEach(([key, el]) => {
    if (el) el.hidden = key !== name;
  });
  bridgeBtn?.classList.toggle("active", name === "bridge");
}

const fmtPh = (v) => (v !== null && v !== undefined ? Number(v).toFixed(2) : "--");

function rowHtml(r) {
  return `<tr><td>${new Date(r.time).toLocaleTimeString()}</td><td>${fmtPh(r.ph)}</td><td>${r.tds ?? "--"}</td><td>${r.turbidity ?? "--"}</td></tr>`;
}

function renderHistory() {
  historyBody.innerHTML = session.length
    ? session.slice().reverse().map(rowHtml).join("")
    : `<tr><td colspan="4">No readings yet. Connect to the ESP wifi.</td></tr>`;
}

function setConnected(ok) {
  espNotice.hidden = ok;
  statusEl.textContent = ok ? "Live" : "No ESP";
  statusEl.className = ok ? "pill ok" : "pill";
  if (ok && !wasConnected) showToast("ESP connected");
  wasConnected = ok;
}

async function pollEsp() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(ESP_URL, { cache: "no-store", signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    setConnected(true);
    if (!d.ready || d.seq === lastSeq) return;
    lastSeq = d.seq;

    const r = { time: Date.now(), ph: d.ph, tds: d.tds, turbidity: d.turbidity };
    session.push(r);
    if (session.length > MAX_ROWS) session.shift();

    if (!hasRows) {
      bridgeHistoryBody.innerHTML = "";
      hasRows = true;
    }
    bridgeHistoryBody.insertAdjacentHTML("afterbegin", rowHtml(r));
    while (bridgeHistoryBody.rows.length > MAX_ROWS) bridgeHistoryBody.deleteRow(-1);

    phEl.textContent = fmtPh(r.ph);
    tdsEl.textContent = r.tds ?? "--";
    turbEl.textContent = r.turbidity ?? "--";
    updatedEl.textContent = new Date(r.time).toLocaleString();
    if (!views.data.hidden) renderHistory();
  } catch (err) {
    setConnected(false);
  } finally {
    clearTimeout(t);
  }
}

pollEsp();
pollTimer = setInterval(pollEsp, POLL_INTERVAL_MS);

bridgeBtn?.addEventListener("click", () => showView(views.bridge.hidden ? "bridge" : "home"));
document.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => showView("home")));

document.getElementById("schedule-btn")?.addEventListener("click", () => {
  showToast("Notifying ESP32 to stay awake and enable Wi-Fi...");
});
document.getElementById("history-btn")?.addEventListener("click", () => {
  renderHistory();
  showView("data");
});

const analysisToggle = document.getElementById("analysis-toggle");
const analysisBox = document.getElementById("analysis");
analysisToggle?.addEventListener("change", () => (analysisBox.hidden = !analysisToggle.checked));
document.getElementById("print-btn")?.addEventListener("click", () => window.print());

showView("home");