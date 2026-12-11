const SUPABASE_URL = "https://jvkdmfeoefrpkejjdmyk.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_tD3xBAd-rLkR4BW7fr1G9Q_xz1Fl_Fp";
const REST = `${SUPABASE_URL}/rest/v1`;
const MAX_ROWS = 500;
const ESP_URL = "http://192.168.4.1";
const CIRC = 2 * Math.PI * 44;

// One shared link builder so the "Open buoy page" button and the notice link are identical
const buoyUrl = (l) =>
  `${ESP_URL}/?lake=${encodeURIComponent(l.id)}&n=${encodeURIComponent(l.nickname || l.name)}`;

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
  toastTimer = setTimeout(() => (toastEl.hidden = true), 5000);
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
    renderLakes();
  } catch (e) {
    showToast("Could not load lakes");
  }
}

async function addLake(name, location, nickname) {
  await sb("lakes", { method: "POST", body: JSON.stringify({ name, location, nickname }) });
  await loadLakes();
}

// Start sync: mark pending. The buoy page flips it to active (with the buoy's timings
// and cycle start) when you tap "Send data & open main site" there.
async function startSync(id) {
  await patchLake(id, {
    status: "pending", requested_at: new Date().toISOString(),
    synced_at: null, read_sec: null, wifi_sec: null, sleep_sec: null,
  });
  await loadLakes();
  showToast("Waiting for sync. Join the LakeBuoy-2 wifi, then use the link above.");
}

// Stop sync: only stops the site tracking. The buoy keeps cycling on its own.
async function stopSync(id) {
  await patchLake(id, { status: "idle", synced_at: null, requested_at: null });
  await loadLakes();
  showToast("Sync stopped");
}

// ---------- Timer: reading -> wifi on -> sleeping, from the stored anchor and timings ----------
function cycleState(l) {
  const r = l.read_sec, w = l.wifi_sec, s = l.sleep_sec || 0;
  const period = r + w + s;
  const t = (Date.now() - new Date(l.synced_at).getTime()) / 1000;
  const e = ((t % period) + period) % period;
  let phase, next, start, len;
  if (e < r) { phase = "Reading"; next = "WiFi on"; start = 0; len = r; }
  else if (e < r + w) { phase = "WiFi on"; next = s > 0 ? "Sleeping" : "Reading"; start = r; len = w; }
  else { phase = "Sleeping"; next = "Reading"; start = r + w; len = s; }
  const left = start + len - e;
  const toWifi = phase === "Reading" ? left : phase === "WiFi on" ? 0 : left + r;
  return { phase, next, left, toWifi, frac: (e - start) / len };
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
  const active = lakes.find((l) => l.status === "active" && l.synced_at && l.read_sec && l.wifi_sec);
  if (!active) {
    $("lake-name").textContent = "No active buoy";
    $("lake-loc").textContent = "Location: --";
    $("wake-left").textContent = "--";
    $("phase-label").textContent = "start sync to begin";
    $("wifi-hint").textContent = "";
    arc.style.strokeDashoffset = CIRC;
    $("stop-active-btn").hidden = true;
    $("esp-open-btn").hidden = true;
    return;
  }
  const s = cycleState(active);
  $("lake-name").textContent = active.nickname || active.name;
  $("lake-loc").textContent = `Location: ${active.location || "--"}`;
  $("wake-left").textContent = fmt(s.left);
  $("phase-label").textContent = `${s.phase} · next: ${s.next}`;
  $("wifi-hint").textContent = s.phase === "WiFi on"
    ? `WiFi is ON now. Join LakeBuoy-2 (closes in ${fmt(s.left)})`
    : `WiFi opens in ${fmt(s.toWifi)}`;

  // Link to the buoy page; solid purple while the buoy wifi is on
  const espBtn = $("esp-open-btn");
  espBtn.href = buoyUrl(active);
  espBtn.hidden = false;
  espBtn.classList.toggle("ghost", s.phase !== "WiFi on");

  arc.style.strokeDashoffset = CIRC * (1 - s.frac);
  $("stop-active-btn").hidden = false;
  $("stop-active-btn").dataset.id = active.id;
}

function renderLakes() {
  const list = $("lake-list");
  list.innerHTML = lakes.length ? lakes.map((l) => {
    const pill = l.status === "active" ? `<span class="pill ok">Active</span>`
      : l.status === "pending" ? `<span class="pill pending">Waiting for sync</span>`
      : `<span class="pill">Idle</span>`;
    const btns = l.status === "idle"
      ? `<button class="btn sm" data-act="start" data-id="${l.id}">Start sync</button>`
      : l.status === "pending"
      ? `<button class="btn ghost sm" data-act="stop" data-id="${l.id}">Cancel</button>`
      : `<button class="btn sm" data-act="stop" data-id="${l.id}">Stop sync</button>`;
    return `<article class="card lake">
      <div class="lake-main">
        <strong>${esc(l.nickname || l.name)}</strong>
        <span class="muted">${esc(l.name)}${l.location ? " · " + esc(l.location) : ""}</span>
      </div>
      <div class="top-actions">${pill}${btns}
        <button class="btn ghost sm" data-act="data" data-id="${l.id}">Data</button></div>
    </article>`;
  }).join("") : `<p class="muted">No lakes yet. Add one to get started.</p>`;

  const pend = lakes.filter((l) => l.status === "pending");
  const n = $("esp-notice");
  n.hidden = !pend.length;
  if (pend.length) n.innerHTML = pend.map((l) => {
    const name = l.nickname || l.name;
    const href = buoyUrl(l);
    return `Waiting for <strong>${esc(name)}</strong>. Join the LakeBuoy-2 wifi while the buoy has it on, then
      <a href="${href}" style="color:var(--accent)">open the buoy page</a>. Once you're back online,
      tap “Send data &amp; open main site” there.`;
  }).join("<br>");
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
$("add-lake").addEventListener("click", () => { $("lake-form").reset(); $("lake-dialog").showModal(); });
document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

$("lake-form").addEventListener("submit", async (e) => {
  const f = new FormData(e.target);
  try { await addLake(f.get("name").trim(), f.get("location").trim(), f.get("nickname").trim()); showToast("Lake added"); }
  catch { showToast("Could not add lake"); }
});

$("lake-list").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b) return;
  try {
    if (b.dataset.act === "start") await startSync(b.dataset.id);
    else if (b.dataset.act === "stop") await stopSync(b.dataset.id);
    else if (b.dataset.act === "data") { loadHistory(b.dataset.id); showView("data"); }
  } catch { showToast("Something went wrong"); }
});

$("stop-active-btn").addEventListener("click", () => stopSync($("stop-active-btn").dataset.id).catch(() => showToast("Something went wrong")));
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
setInterval(tick, 1000);        // redraw the timer from the stored anchor
setInterval(loadLakes, 15000);  // pick up changes from other devices / the buoy page