// History comes from Supabase, which the buoy page (192.168.4.1) writes to.
const SUPABASE_URL = "https://jvkdmfeoefrpkejjdmyk.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_tD3xBAd-rLkR4BW7fr1G9Q_xz1Fl_Fp";
const REST_URL = `${SUPABASE_URL}/rest/v1/sensor_readings`;
const MAX_ROWS = 500;

const views = {
  home: document.getElementById("home"),
  data: document.getElementById("data"),
};
const toastEl = document.getElementById("toast");
const historyBody = document.getElementById("history-body");

let toastTimer = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 3000);
}

function showView(name) {
  Object.entries(views).forEach(([k, el]) => { if (el) el.hidden = k !== name; });
}

const fmtPh = (v) => (v !== null && v !== undefined && v >= 0 ? Number(v).toFixed(2) : "--");

function rowHtml(r) {
  return `<tr><td>${new Date(r.time).toLocaleString()}</td><td>${fmtPh(r.ph)}</td><td>${r.tds}</td><td>${r.turbidity}</td></tr>`;
}

// Previous data: read saved readings from Supabase (newest first).
async function loadHistory() {
  historyBody.innerHTML = `<tr><td colspan="4">Loading...</td></tr>`;
  try {
    const r = await fetch(
      `${REST_URL}?select=created_at,ph,tds,turbidity&order=created_at.desc&limit=${MAX_ROWS}`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } }
    );
    if (!r.ok) throw new Error(r.status);
    const rows = await r.json();
    historyBody.innerHTML = rows.length
      ? rows.map((x) => rowHtml({ time: x.created_at, ph: x.ph, tds: x.tds, turbidity: x.turbidity })).join("")
      : `<tr><td colspan="4">No readings saved yet. Join the LakeBuoy-2 wifi, open 192.168.4.1, then come back online.</td></tr>`;
  } catch (e) {
    historyBody.innerHTML = `<tr><td colspan="4">Could not load readings. Check your connection and try again.</td></tr>`;
  }
}

document.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => showView("home")));
document.getElementById("history-btn")?.addEventListener("click", () => { loadHistory(); showView("data"); });
document.getElementById("schedule-btn")?.addEventListener("click", () => showToast("Schedule connection: coming soon"));

const analysisToggle = document.getElementById("analysis-toggle");
const analysisBox = document.getElementById("analysis");
analysisToggle?.addEventListener("change", () => (analysisBox.hidden = !analysisToggle.checked));
document.getElementById("print-btn")?.addEventListener("click", () => window.print());

showView("home");