const SUPABASE_URL = "https://jvkdmfeoefrpkejjdmyk.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_tD3xBAd-rLkR4BW7fr1G9Q_xz1Fl_Fp";
const REST = `${SUPABASE_URL}/rest/v1`;
const MAX_ROWS = 500;
const ESP_URL = "http://192.168.4.1";
const CIRC = 2 * Math.PI * 44;

const $ = (id) => document.getElementById(id);
const views = { home: $("home"), data: $("data") };
const toastEl = $("toast");
let toastTimer = null;
let lakes = [];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 3000);
}
function showView(name) {
  Object.entries(views).forEach(([k, el]) => { if (el) el.hidden = k !== name; });
}

// ---------- Supabase helper ----------
async function sb(path, opts = {}) {
  const r = await fetch(`${REST}/${path}`, {
    ...opts,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(opts.headers || {}),
    },
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}
const patchLake = (id, body) =>
  sb(`lakes?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(body) });

// ---------- Lakes ----------
async function loadLakes() {
  try {
    lakes = await sb("lakes?select=*&order=created_at.asc");
    await detectSyncs();
    renderLakes();
  } catch (e) {
    showToast("Could not load lakes");
  }
}

// A pending lake becomes ACTIVE once a reading tagged with its id arrives
// after the moment Start cycle was clicked.
async function detectSyncs() {
  for (const l of lakes.filter((x) => x.status === "pending")) {
    try {
      const rows = await sb(
        `sensor_readings?select=created_at&lake_id=eq.${l.id}` +
        `&created_at=gt.${encodeURIComponent(l.requested_at)}&order=created_at.asc&limit=1`
      );
      if (rows.length) {
        const [u] = await patchLake(l.id, { status: "active", synced_at: rows[0].created_at });
        Object.assign(l, u);
      }
    } catch {}
  }
}

async function addLake(name, location, nickname) {
  await sb("lakes", { method: "POST", body: JSON.stringify({ name, location, nickname }) });
  await loadLakes();
}

async function startCycle(lake, { wifi, read, sleep }) {
  // open ESP page synchronously (inside the click) so popup blockers allow it
  const qs = new URLSearchParams({ lake: lake.id, wifi, read, sleep });
  window.open(`${ESP_URL}/?${qs}`, "_blank", "noopener");
  await patchLake(lake.id, {
    status: "pending", wifi_sec: wifi, read_sec: read, sleep_min: sleep,
    requested_at: new Date().toISOString(), synced_at: null,
  });
  await loadLakes();
}

async function confirmSync(id) {
  await patchLake(id, { status: "active", synced_at: new Date().toISOString() });
  await loadLakes();
  showToast("Marked active");
}

async function stopCycle(id) {
  await patchLake(id, { status: "idle", synced_at: null, requested_at: null });
  await loadLakes();
  showToast("Cycle stopped");
}

// ---------- Timer (computed from stored timestamps, so it survives closing the page) ----------
function cycleState(l) {
  const wifi = l.wifi_sec, read = l.read_sec, sleep = Math.round(l.sleep_min * 60);
  const period = wifi + read + sleep;
  const e = ((Date.now() - new Date(l.synced_at).getTime()) / 1000) % period;
  let phase, left, label;
  if (e < wifi) { phase = "WiFi on"; left = wifi - e; label = "WiFi window left"; }
  else if (e < wifi + read) { phase = "Reading"; left = wifi + read - e; label = "reading left"; }
  else { phase = "Sleeping"; left = period - e; label = "until next wake"; }
  return { phase, left, label, frac: e / period };
}
function fmt(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

const arc = $("ring-arc");
arc.style.strokeDasharray = CIRC;

function tick() {
  const active = lakes.find((l) => l.status === "active" && l.synced_at);
  if (!active) {
    $("lake-name").textContent = "No active buoy";
    $("lake-loc").textContent = "Location: --";
    $("wake-left").textContent = "--";
    $("phase-label").textContent = "start a cycle to begin";
    arc.style.strokeDashoffset = CIRC;
    $("stop-active-btn").hidden = true;
    return;
  }
  const s = cycleState(active);
  $("lake-name").textContent = active.nickname || active.name;
  $("lake-loc").textContent = `Location: ${active.location || "--"}`;
  $("wake-left").textContent = fmt(s.left);
  $("phase-label").textContent = `${s.phase} · ${s.label}`;
  arc.style.strokeDashoffset = CIRC * (1 - s.frac);
  $("stop-active-btn").hidden = false;
  $("stop-active-btn").dataset.id = active.id;
}

function renderLakes() {
  const list = $("lake-list");
  list.innerHTML = lakes.length ? lakes.map((l) => {
    const pill = l.status === "active" ? `<span class="pill ok">Active</span>`
      : l.status === "pending" ? `<span class="pill pending">Waiting for ESP sync</span>`
      : `<span class="pill">Idle</span>`;
    const btns = l.status === "idle"
      ? `<button class="btn sm" data-act="start" data-id="${l.id}">Start cycle</button>`
      : l.status === "pending"
      ? `<button class="btn sm" data-act="sync" data-id="${l.id}">Mark synced</button>
         <button class="btn ghost sm" data-act="stop" data-id="${l.id}">Cancel</button>`
      : `<button class="btn sm" data-act="stop" data-id="${l.id}">Stop cycle</button>`;
    return `<article class="card lake">
      <div class="lake-main">
        <strong>${esc(l.nickname || l.name)}</strong>
        <span class="muted">${esc(l.name)}${l.location ? " · " + esc(l.location) : ""}</span>
      </div>
      <div class="top-actions">${pill}${btns}
        <button class="btn ghost sm" data-act="data" data-id="${l.id}">Data</button></div>
    </article>`;
  }).join("") : `<p class="muted">No lakes yet. Add one to get started.</p>`;

  const waiting = lakes.some((l) => l.status === "pending");
  const n = $("esp-notice");
  n.hidden = !waiting;
  if (waiting) n.innerHTML = `Waiting for the buoy to sync. Join the LakeBuoy-2 wifi and keep the <a href="${ESP_URL}" style="color:var(--accent)">192.168.4.1</a> tab open, then come back online. The lake turns active once its first reading uploads (or tap “Mark synced”).`;
  tick();
}

// ---------- History ----------
const fmtPh = (v) => (v !== null && v !== undefined && v >= 0 ? Number(v).toFixed(2) : "--");
async function loadHistory(lakeId) {
  const body = $("history-body");
  body.innerHTML = `<tr><td colspan="4">Loading...</td></tr>`;
  try {
    const filter = lakeId ? `&lake_id=eq.${lakeId}` : "";
    const rows = await sb(`sensor_readings?select=created_at,ph,tds,turbidity&order=created_at.desc&limit=${MAX_ROWS}${filter}`);
    body.innerHTML = rows.length
      ? rows.map((r) => `<tr><td>${new Date(r.created_at).toLocaleString()}</td><td>${fmtPh(r.ph)}</td><td>${r.tds}</td><td>${r.turbidity}</td></tr>`).join("")
      : `<tr><td colspan="4">No readings saved yet.</td></tr>`;
  } catch {
    body.innerHTML = `<tr><td colspan="4">Could not load readings. Check your connection and try again.</td></tr>`;
  }
}

// ---------- Events ----------
let cycleTarget = null;

$("add-lake").addEventListener("click", () => { $("lake-form").reset(); $("lake-dialog").showModal(); });
document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

$("lake-form").addEventListener("submit", async (e) => {
  const f = new FormData(e.target);
  try { await addLake(f.get("name").trim(), f.get("location").trim(), f.get("nickname").trim()); showToast("Lake added"); }
  catch { showToast("Could not add lake"); }
});

$("cycle-form").addEventListener("submit", async (e) => {
  const f = new FormData(e.target);
  const cfg = { wifi: +f.get("wifi"), read: +f.get("read"), sleep: +f.get("sleep") };
  try { await startCycle(cycleTarget, cfg); showToast("Cycle saved. Join the LakeBuoy-2 wifi to sync."); }
  catch { showToast("Could not start cycle"); }
});

$("lake-list").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  const lake = lakes.find((l) => l.id === b.dataset.id);
  try {
    if (b.dataset.act === "start") {
      cycleTarget = lake;
      $("cycle-lake-name").textContent = lake.nickname || lake.name;
      $("cycle-dialog").showModal();
    } else if (b.dataset.act === "sync") await confirmSync(lake.id);
    else if (b.dataset.act === "stop") await stopCycle(lake.id);
    else if (b.dataset.act === "data") { loadHistory(lake.id); showView("data"); }
  } catch { showToast("Something went wrong"); }
});

$("stop-active-btn").addEventListener("click", () => stopCycle($("stop-active-btn").dataset.id));
document.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => showView("home")));
$("history-btn").addEventListener("click", () => {
  const a = lakes.find((l) => l.status === "active");
  loadHistory(a?.id); showView("data");
});
$("analysis-toggle")?.addEventListener("change", (e) => ($("analysis").hidden = !e.target.checked));
$("print-btn")?.addEventListener("click", () => window.print());

// ---------- Boot ----------
showView("home");
loadLakes();
setInterval(tick, 1000);          // redraw timer from stored timestamps
setInterval(loadLakes, 15000);    // pick up changes made on other devices + detect ESP sync