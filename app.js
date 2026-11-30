// Live readings over Web Bluetooth (works from an https site).
// History comes from Supabase, which the buoy page (192.168.4.1) and this site both write to.
const SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const CHAR_UUID    = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

// Optional: also save each Bluetooth reading to Supabase.
const UPLOAD = true;
const SUPABASE_URL = "https://jvkdmfeoefrpkejjdmyk.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_tD3xBAd-rLkR4BW7fr1G9Q_xz1Fl_Fp";
const REST_URL = `${SUPABASE_URL}/rest/v1/sensor_readings`;
const MAX_ROWS = 500;

const views = {
  home: document.getElementById("home"),
  data: document.getElementById("data"),
  bridge: document.getElementById("bridge"),
};
const bridgeBtn = document.getElementById("bridge-btn");
const bleBtn = document.getElementById("ble-btn");
const toastEl = document.getElementById("toast");
const espNotice = document.getElementById("esp-notice");

const phEl = document.getElementById("ph-value");
const tdsEl = document.getElementById("tds-value");
const turbEl = document.getElementById("turb-value");
const updatedEl = document.getElementById("last-updated");
const bridgeHistoryBody = document.getElementById("bridge-history-body");
const historyBody = document.getElementById("history-body");
const statusEl = document.getElementById("status");

let device = null;
let hasRows = false;
let toastTimer = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 3000);
}

function showView(name) {
  Object.entries(views).forEach(([k, el]) => { if (el) el.hidden = k !== name; });
  bridgeBtn?.classList.toggle("active", name === "bridge");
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

function setStatus(text, ok) {
  statusEl.textContent = text;
  statusEl.className = ok ? "pill ok" : "pill";
  espNotice.hidden = ok;
}

async function upload(r) {
  if (!UPLOAD) return;
  try {
    await fetch(REST_URL, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ turbidity: r.turbidity, tds: r.tds, ph: r.ph }),
    });
  } catch (e) { /* offline: keep going */ }
}

function onValue(event) {
  const text = new TextDecoder().decode(event.target.value);   // "turb,tds,ph"
  const [t, d, p] = text.split(",");
  const r = {
    time: Date.now(),
    turbidity: parseInt(t, 10),
    tds: parseInt(d, 10),
    ph: parseFloat(p) < 0 ? null : parseFloat(p),
  };
  if ([r.turbidity, r.tds].some(Number.isNaN)) return;

  if (!hasRows) { bridgeHistoryBody.innerHTML = ""; hasRows = true; }
  bridgeHistoryBody.insertAdjacentHTML("afterbegin", rowHtml(r));
  while (bridgeHistoryBody.rows.length > MAX_ROWS) bridgeHistoryBody.deleteRow(-1);

  phEl.textContent = fmtPh(r.ph);
  tdsEl.textContent = r.tds;
  turbEl.textContent = r.turbidity;
  updatedEl.textContent = new Date(r.time).toLocaleString();
  upload(r);
}

async function connectGatt() {
  setStatus("Connecting...", false);
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(SERVICE_UUID);
  const ch = await service.getCharacteristic(CHAR_UUID);
  ch.addEventListener("characteristicvaluechanged", onValue);
  await ch.startNotifications();
  setStatus("Live (Bluetooth)", true);
}

async function connectBle() {
  if (!navigator.bluetooth) {
    showToast("Bluetooth not supported here. Use Chrome on Android or desktop.");
    return;
  }
  try {
    device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: "LakeBuoy" }],
      optionalServices: [SERVICE_UUID],
    });
    device.addEventListener("gattserverdisconnected", async () => {
      setStatus("Disconnected, retrying...", false);
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        try { await connectGatt(); return; } catch (e) { /* try again */ }
      }
      setStatus("Disconnected", false);
      showToast("Lost the buoy. Tap Connect Bluetooth.");
    });
    await connectGatt();
    showToast("Buoy connected");
    showView("bridge");
  } catch (err) {
    setStatus("Not connected", false);
    if (err.name !== "NotFoundError") showToast("Bluetooth error: " + err.message);
  }
}

bleBtn?.addEventListener("click", connectBle);
bridgeBtn?.addEventListener("click", () => showView(views.bridge.hidden ? "bridge" : "home"));
document.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => showView("home")));
document.getElementById("history-btn")?.addEventListener("click", () => { loadHistory(); showView("data"); });
document.getElementById("schedule-btn")?.addEventListener("click", () => showToast("Schedule connection: coming soon"));

const analysisToggle = document.getElementById("analysis-toggle");
const analysisBox = document.getElementById("analysis");
analysisToggle?.addEventListener("change", () => (analysisBox.hidden = !analysisToggle.checked));
document.getElementById("print-btn")?.addEventListener("click", () => window.print());

setStatus("Not connected", false);
showView("home");