// ---------------- state & helpers ----------------
const state = {
  token: localStorage.getItem('bngm_token') || null,
  roleInfo: null,
  boot: null, // accounts, associates, assumptions, months, wings, jobTypes, tools, fx
  activeDepts: [], // switcher roles (Super / Digital): departments currently in view ([] = all)
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const pct = (n) => (Number(n) * 100).toFixed(1) + '%';
// Actual gross-margin %: shown red when it's a negative margin (a loss), normal
// otherwise (user, 2026-12-29). Used for every ACTUAL margin figure across the reports;
// planned margins keep the default colour.
const gmActual = (n) => (Number(n) < 0) ? `<span style="color:var(--red)">${pct(n)}</span>` : pct(n);

// Friendly labels for the internal delivery departments (wing name → label) used in the
// internal-outsourcing picker and the Outsourcing report (user, 2026-09-18).
const DEPT_LABELS = { 'Content Creation': 'Content', 'Web Dev': 'Web Development', 'SEO': 'SEO', 'Performance Mktg': 'Performance Marketing', 'SMM': 'Social Media', 'Guest Posting': 'Guest Posting' };
const deptLabel = (w) => DEPT_LABELS[w] || w || '—';
const internalProviders = () => (state.boot && state.boot.internalProviders) || ['Content Creation', 'Web Dev', 'SEO', 'Performance Mktg', 'SMM'];

// Fixed cost split for common / shared tools (user, 2026-12-30). A shared tool's single
// total monthly cost is apportioned across the delivery departments by these shares
// (they sum to 100%). Mirrors COMMON_SPLIT on the server; the server stays authoritative.
const COMMON_SPLIT = [
  ['Content Creation', 0.33],
  ['SEO', 0.33],
  ['SMM', 0.14],
  ['Web Dev', 0.10],
  ['Performance Mktg', 0.05],
  ['Guest Posting', 0.05],
];
const splitCommonCost = (total) => {
  const t = Math.max(0, Number(total) || 0);
  return COMMON_SPLIT.map(([dept, p]) => ({ dept, pct: p, amt: Math.round(t * p * 100) / 100 }));
};
// Label for one outsourcing line — internal shows the provider department, external the job type.
const outLineText = (o) => (o && o.kind === 'internal') ? `Internal · ${deptLabel(o.provider)}` : ((o && o.jobType) || 'Others');

// A focused <input type=number> changes its value on mouse-wheel, so scrolling the
// page was silently nudging figures. Blur the field on wheel — the page still
// scrolls, but the number is left alone (user, 2026-08-26).
document.addEventListener('wheel', () => {
  const a = document.activeElement;
  if (a && a.tagName === 'INPUT' && a.type === 'number') a.blur();
}, { passive: true });

// ---- live USD conversion (rate fetched from server / frankfurter.app) ----
const fxRate = () => (state.boot && state.boot.fx && Number(state.boot.fx.rate)) || 87;
const usd = (inrAmt) => {
  const v = (Number(inrAmt) || 0) / fxRate();
  const digits = v > 0 && v < 10 ? 2 : 0; // keep small amounts readable
  return '$' + v.toLocaleString('en-US', { maximumFractionDigits: digits });
};
// INR figure; the USD conversion is hidden by default and revealed on hover
// or globally via the "$" toggle in the topbar (body.show-usd).
const inrUsd = (n) => `<span class="inr-cell" title="≈ ${usd(n)}">${inr(n)}<span class="usd">≈ ${usd(n)}</span></span>`;

// USD visibility toggle
function initUsdToggle() {
  const on = localStorage.getItem('bngm_usd') === '1';
  document.body.classList.toggle('show-usd', on);
  const btn = document.getElementById('usdToggle');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.onclick = () => {
      const now = !document.body.classList.contains('show-usd');
      document.body.classList.toggle('show-usd', now);
      btn.classList.toggle('active', now);
      localStorage.setItem('bngm_usd', now ? '1' : '0');
    };
  }
}

// #8 — when a switcher role (Super / Digital Marketing) has picked one or more
// departments, append them (comma-separated, 2026-09-25 multi-select) so
// bootstrap/dashboard/detail/tools are all scoped to that set of departments.
function withDept(path) {
  if (!state.activeDepts || !state.activeDepts.length) return path;
  const sep = path.includes('?') ? '&' : '?';
  return path + sep + 'dept=' + encodeURIComponent(state.activeDepts.join(','));
}

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch('/api' + path, { ...opts, headers });
  // A 401 only means an EXPIRED session when we were actually logged in (had a token).
  // A 401 during login (no token yet) is just a bad password — let the server's real
  // message ("Wrong role or password") through instead of "Session expired".
  if (res.status === 401 && state.token) { logout(); throw new Error('Session expired'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
}

// ---------------- password show/hide (👁) ----------------
// One delegated handler for every 👁 button. A button either names its input via
// data-target, or sits next to its input inside a .pw-wrap.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.pw-eye');
  if (!btn) return;
  e.preventDefault();
  const inp = btn.dataset.target ? document.getElementById(btn.dataset.target)
    : btn.closest('.pw-wrap') && btn.closest('.pw-wrap').querySelector('input');
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.classList.toggle('on', show);
  btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});
// Wrap any password inputs rendered without an eye (Settings, help bot) so they get one.
function addPasswordEyes(root) {
  $$('input[type=password]', root || document).forEach((inp) => {
    if (inp.closest('.pw-wrap')) return;
    const wrap = el('span', 'pw-wrap');
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    const btn = el('button', 'pw-eye', '👁');
    btn.type = 'button';
    btn.title = 'Show / hide password';
    btn.setAttribute('aria-label', 'Show password');
    wrap.appendChild(btn);
  });
}

// ---------------- sortable report tables (user, 2026-10-06) ----------------
// One delegated handler makes every column in every Reports table sortable: click a
// header to sort by it, click again to reverse. Delegated so it survives the frequent
// table re-renders (refresh / filter / month changes). Total rows (.row-total) stay
// pinned at the bottom, placeholder rows (single colspan cell) are left in place, and
// grouped tables flagged .no-sort opt out entirely.
(function wireSortableTables() {
  // Read a cell's sortable text, ignoring the hidden "≈ $…" USD conversion spans so a
  // revenue cell parses as one number rather than two concatenated ones.
  const cellText = (cell) => {
    if (!cell) return '';
    const c = cell.cloneNode(true);
    c.querySelectorAll('.usd').forEach((x) => x.remove());
    return c.textContent.trim();
  };
  // Parse a cell to a number when it is purely numeric (₹, %, commas, +, both minus
  // signs). Anything containing letters (month names, "hr", client names) stays text.
  const toNum = (s) => {
    if (!s || /[a-zA-Z]/.test(s)) return null;
    const cleaned = s.replace(/−/g, '-').replace(/[^0-9.\-]/g, '');
    if (!/[0-9]/.test(cleaned)) return null;
    const n = parseFloat(cleaned);
    return isNaN(n) ? null : n;
  };
  document.addEventListener('click', (e) => {
    // Sorting is offered on every report table, on every page/sheet (user, 2026-12-29);
    // tables that must not be flat-sorted opt out with .no-sort or a .dept-head group.
    const th = e.target.closest('table.data thead th');
    if (!th) return;
    const table = th.closest('table.data');
    if (!table || table.classList.contains('no-sort')) return;
    const tbody = table.tBodies[0];
    if (!tbody) return;
    // Grouped tables (dept-head sub-headers) can't be flat-sorted without scrambling.
    if (tbody.querySelector('.dept-head')) return;
    const headerCells = Array.from(th.parentNode.children);
    const col = headerCells.indexOf(th);
    if (col < 0) return;
    const rows = Array.from(tbody.rows);
    const totals = rows.filter((r) => r.classList.contains('row-total'));
    const sortable = rows.filter((r) => !r.classList.contains('row-total') && r.cells.length === headerCells.length);
    const others = rows.filter((r) => !totals.includes(r) && !sortable.includes(r));
    if (sortable.length < 2) return;

    const prevCol = Number(table.dataset.sortCol);
    const dir = (prevCol === col && table.dataset.sortDir === 'asc') ? 'desc' : 'asc';
    table.dataset.sortCol = String(col);
    table.dataset.sortDir = dir;

    // Column is numeric only if most non-empty cells parse as numbers.
    let numVotes = 0, totalVotes = 0;
    sortable.forEach((r) => {
      const t = cellText(r.cells[col]);
      if (!t || t === '—' || t === '-') return;
      totalVotes++;
      if (toNum(t) !== null) numVotes++;
    });
    const numeric = totalVotes > 0 && numVotes / totalVotes >= 0.6;

    sortable.sort((a, b) => {
      const ta = cellText(a.cells[col]), tb = cellText(b.cells[col]);
      let cmp;
      if (numeric) {
        const na = toNum(ta), nb = toNum(tb);
        if (na === null && nb === null) cmp = 0;
        else if (na === null) cmp = 1;        // blanks / dashes sort last
        else if (nb === null) cmp = -1;
        else cmp = na - nb;
      } else {
        cmp = ta.localeCompare(tb, undefined, { numeric: true, sensitivity: 'base' });
      }
      return dir === 'asc' ? cmp : -cmp;
    });

    // A non-sortable row that originally followed a data row is its child (e.g. a
    // drill-down entry's expandable sub-row); it must travel with its parent so the
    // pairing survives sorting (user, 2026-12-29).
    const childrenOf = new Map();
    for (let i = 0; i < rows.length; i++) {
      if (!sortable.includes(rows[i])) continue;
      const kids = [];
      let j = i + 1;
      while (j < rows.length && others.includes(rows[j])) { kids.push(rows[j]); j++; }
      if (kids.length) childrenOf.set(rows[i], kids);
    }
    // Re-append in order: each sorted data row with its children, leftover placeholders,
    // then pinned totals. Moving existing <tr> nodes keeps their click handlers intact.
    const placed = new Set();
    sortable.forEach((r) => {
      tbody.appendChild(r); placed.add(r);
      (childrenOf.get(r) || []).forEach((k) => { tbody.appendChild(k); placed.add(k); });
    });
    others.forEach((r) => { if (!placed.has(r)) tbody.appendChild(r); });
    totals.forEach((r) => tbody.appendChild(r));

    headerCells.forEach((h) => { h.classList.remove('sort-asc', 'sort-desc'); h.removeAttribute('aria-sort'); });
    th.classList.add(dir === 'asc' ? 'sort-asc' : 'sort-desc');
    th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
  });
})();

// ---------------- theme ----------------
function setTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('bngm_theme', t);
  const icon = t === 'dark' ? '☀️' : '🌙';
  $$('.theme-toggle').forEach((b) => (b.textContent = icon));
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  setTheme(cur === 'dark' ? 'light' : 'dark');
}
(function initTheme() {
  const saved = localStorage.getItem('bngm_theme');
  const sys = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  setTheme(saved || sys);
})();
$('#themeToggle').addEventListener('click', toggleTheme);
$('#themeToggleLogin').addEventListener('click', toggleTheme);

// ---------------- fx badge ----------------
function renderFx() {
  const b = $('#fxBadge');
  if (!state.boot || !state.boot.fx) { b.textContent = ''; return; }
  const f = state.boot.fx;
  b.innerHTML = `1 USD = <b>₹${Number(f.rate).toFixed(2)}</b> <span class="${f.live ? 'live' : 'cached'}">${f.live ? '↻ live' : '• cached'}</span>`;
  b.title = 'Live USD → INR rate — click to refresh';
}
$('#fxBadge').addEventListener('click', async () => {
  try {
    const f = await api('/fx?refresh=1');
    state.boot.fx = f; renderFx(); toast('Rate refreshed');
    if (!$('#view-dashboard').classList.contains('hidden')) loadDashboard();
    if (!$('#view-tools').classList.contains('hidden')) renderTools();
  } catch (e) { toast(e.message); }
});

// ---------------- auth ----------------
$('#loginBtn').addEventListener('click', doLogin);
$('#loginPassword').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });

// Populate the login dropdown from the server so Super's custom access profiles appear
// as sign-in options alongside the built-in roles. Falls back silently to the static
// list already in the HTML if the request fails.
async function populateLoginRoles() {
  const sel = $('#loginRole');
  if (!sel) return;
  try {
    const roles = await api('/roles');
    const keys = Object.keys(roles || {});
    if (!keys.length) return;
    const prev = sel.value;
    sel.innerHTML = keys.map((k) => `<option value="${esc(k)}">${esc(roles[k])}</option>`).join('');
    if (keys.includes(prev)) sel.value = prev;
  } catch { /* keep the static options */ }
}

async function doLogin() {
  const role = $('#loginRole').value;
  const password = $('#loginPassword').value;
  $('#loginError').textContent = '';
  try {
    const r = await api('/login', { method: 'POST', body: JSON.stringify({ role, password }) });
    state.token = r.token; localStorage.setItem('bngm_token', r.token);
    await startApp();
  } catch (e) { $('#loginError').textContent = e.message; }
}

function logout() {
  state.token = null; localStorage.removeItem('bngm_token');
  document.documentElement.removeAttribute('data-booting');
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
  $('#loginPassword').value = '';
  const fab = $('#helpFab'); if (fab) fab.classList.add('hidden');
  const hp = $('#helpPanel'); if (hp) hp.classList.add('hidden');
  populateLoginRoles(); // pick up any profiles added this session
}
$('#logoutBtn').addEventListener('click', logout);

async function startApp() {
  state.boot = await api(withDept('/bootstrap'));
  state.roleInfo = state.boot.roleInfo;
  document.documentElement.removeAttribute('data-booting');
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#roleBadge').textContent = state.roleInfo.label;
  $('#fyBadge').textContent = state.boot.assumptions.fy || '';
  renderFx();
  initUsdToggle();
  updateHelpFab();
  $$('.settings-only').forEach((e) => e.classList.toggle('hidden', !state.roleInfo.canEditSettings));
  $('#addToolBtn').classList.toggle('hidden', !(state.roleInfo.canAddTools || state.roleInfo.canManageTools));
  buildDeptSwitcher();

  // Read-only roles (Admin) get reports only — hide the Update tab and any
  // create buttons, and land on the dashboard.
  const ro = !!state.roleInfo.readOnly;
  $$('#tabs .tab[data-view="entry"]').forEach((t) => t.classList.toggle('hidden', ro));
  $('#addAccountBtn').classList.toggle('hidden', ro || !state.roleInfo.canCreateAccounts);

  // Opened as a detail tab (?view=detail…)? Show that breakdown instead of the normal
  // landing view — the drill-down works for every role that can see the data.
  if (maybeOpenDetail()) return;
  if (ro) { switchView('dashboard'); return; }

  switchView('entry');
  startEntry();
}

// ---------------- department switcher (#8) ----------------
// Super & Digital Marketing can pick one OR MORE departments (multi-select, 2026-09-25)
// to view AND edit everything as those departments. Nothing ticked = all departments
// (the full cross-department view). Rendered as a checkbox dropdown so several
// departments can be combined without Ctrl-clicking a native multi-select.
function buildDeptSwitcher() {
  const host = $('#deptSwitcher');
  if (!host) return;
  if (!state.roleInfo.canSwitchDept) { host.classList.add('hidden'); return; }
  const depts = state.boot.allDepartments || state.boot.wings || [];
  // Keep the active set to departments this role can actually see.
  state.activeDepts = (state.activeDepts || []).filter((d) => depts.includes(d));
  host.classList.remove('hidden');
  host.innerHTML = `
    <button type="button" id="deptSwitchBtn" class="dept-switcher" aria-haspopup="true" aria-expanded="false"></button>
    <div id="deptSwitchMenu" class="dept-menu hidden">
      <button type="button" id="deptAllBtn" class="dept-all-btn">🏢 All departments</button>
      ${depts.map((d) => `
        <label class="dept-opt"><input type="checkbox" value="${esc(d)}"${state.activeDepts.includes(d) ? ' checked' : ''}/> ${esc(d)}</label>`).join('')}
    </div>`;
  const btn = $('#deptSwitchBtn', host);
  const menu = $('#deptSwitchMenu', host);
  updateDeptSwitcherLabel();
  btn.onclick = (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle('hidden') === false;
    btn.setAttribute('aria-expanded', String(open));
  };
  menu.onclick = (e) => e.stopPropagation();
  // Explicit "All departments" button (user, 2026-12-29): clears the selection, which is
  // the full cross-department view. Previously you had to untick every box by hand.
  const allBtn = $('#deptAllBtn', menu);
  if (allBtn) allBtn.onclick = () => {
    if (!(state.activeDepts || []).length) { menu.classList.add('hidden'); return; } // already all
    $$('input[type=checkbox]', menu).forEach((c) => (c.checked = false));
    state.activeDepts = [];
    updateDeptSwitcherLabel();
    syncDeptSwitcher();
    menu.classList.add('hidden');
    onDeptSwitch();
  };
  $$('input[type=checkbox]', menu).forEach((cb) => {
    cb.onchange = () => {
      state.activeDepts = $$('input[type=checkbox]:checked', menu).map((c) => c.value);
      updateDeptSwitcherLabel();
      syncDeptSwitcher();
      onDeptSwitch();
    };
  });
  // Close the menu on an outside click (registered once).
  if (!buildDeptSwitcher._docBound) {
    document.addEventListener('click', () => {
      const m = $('#deptSwitchMenu'); const b = $('#deptSwitchBtn');
      if (m) m.classList.add('hidden');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
    buildDeptSwitcher._docBound = true;
  }
}
function updateDeptSwitcherLabel() {
  const btn = $('#deptSwitchBtn');
  if (!btn) return;
  const n = (state.activeDepts || []).length;
  btn.textContent = n === 0 ? '🏢 All departments'
    : n === 1 ? `🏢 ${state.activeDepts[0]}`
    : `🏢 ${n} departments`;
  btn.title = n === 0 ? 'Viewing all departments' : `Viewing: ${state.activeDepts.join(', ')}`;
}
// Re-point the switcher's checkboxes, the "All departments" highlight and the button
// label at the current state.activeDepts. Called on every view switch so the master
// filter always shows the same selection, whatever page you are on (user, 2026-12-29).
function syncDeptSwitcher() {
  const menu = $('#deptSwitchMenu');
  if (menu) {
    const active = state.activeDepts || [];
    $$('input[type=checkbox]', menu).forEach((cb) => (cb.checked = active.includes(cb.value)));
    const allBtn = $('#deptAllBtn', menu);
    if (allBtn) allBtn.classList.toggle('active', active.length === 0);
  }
  updateDeptSwitcherLabel();
}
async function onDeptSwitch() {
  try {
    state.boot = await api(withDept('/bootstrap'));
    state.roleInfo = state.boot.roleInfo;
  } catch (e) { toast(e.message); return; }
  // Re-render the view the user is on so the new scope takes effect immediately.
  const v = state.view || 'entry';
  if (v === 'entry') { switchView('entry'); }
  else if (v === 'dashboard') loadDashboard();
  else if (v === 'accounts') renderAccounts();
  else if (v === 'tools') renderTools();
  else switchView(v);
  const n = (state.activeDepts || []).length;
  toast(n === 0 ? 'Viewing all departments'
    : n === 1 ? `Now viewing: ${state.activeDepts[0]}`
    : `Now viewing: ${state.activeDepts.join(', ')}`);
}

// ---------------- nav ----------------
$('#tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab'); if (!btn) return;
  switchView(btn.dataset.view);
});
const _detailBack = $('#detailBack');
if (_detailBack) _detailBack.addEventListener('click', () => switchView('dashboard'));

function switchView(view) {
  state.view = view;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
  $$('.view').forEach((v) => v.classList.add('hidden'));
  $('#view-' + view).classList.remove('hidden');
  syncDeptSwitcher(); // the master department filter reads the same on every page

  if (view === 'entry') startEntry();
  if (view === 'dashboard') loadDashboard();
  if (view === 'accounts') renderAccounts();
  if (view === 'tools') renderTools();
  if (view === 'settings') renderSettings();
}

// ================= ENTRY (single-screen form) =================
// Flow: pick client → Planned/Actual → fill everything on one screen. All fields
// stay editable (fix mistakes any time); pick an existing client+month to edit it.
const entry = { accountId: null, clientName: null, month: null, mode: 'actual', data: null };

// ---- dynamic month keys (user, 2026-08-21) ----
// Entry date is now a free Year + Month pick, combined into a "Mon-YY" key. Any
// new Month-Year the user picks is created on the server on save.
const MONTHS3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function monthKey(monIdx, year) { return `${MONTHS3[monIdx]}-${String(year).slice(2)}`; }
function parseMonthKey(key) {
  const m = /^([A-Za-z]{3})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  const i = MONTHS3.indexOf(m[1][0].toUpperCase() + m[1].slice(1, 3).toLowerCase());
  if (i < 0) return null;
  return { monIdx: i, year: 2000 + Number(m[2]) };
}
// Unique client names → their accounts (one per service/department wing).
function clientGroups() {
  const map = new Map();
  for (const a of activeAccounts()) {
    if (!map.has(a.name)) map.set(a.name, []);
    map.get(a.name).push(a);
  }
  return map;
}
function yearRange() {
  const now = new Date().getFullYear();
  const ys = new Set();
  for (const m of (state.boot.months || [])) { const p = parseMonthKey(m); if (p) ys.add(p.year); }
  for (let y = now - 1; y <= now + 2; y++) ys.add(y);
  return [...ys].sort((a, b) => a - b);
}

const F = () => entry.mode === 'planned'
  ? { rev: 'revPlanned', wc: 'wcPlanned', res: 'resourcesPlan', out: 'outsourcingPlan', notes: 'notesPlan' }
  : { rev: 'revActual', wc: 'wcDelivered', res: 'resourcesActual', out: 'outsourcingActual', notes: 'notesActual' };

// Three employee categories (user, 2026-08-21): Senior / Middle / Junior — each
// drives its own ₹/hr rate tier.
const CATEGORIES = ['Senior', 'Middle', 'Junior'];
function categoryOf(assoc) {
  const raw = String((assoc && (assoc.category != null ? assoc.category : assoc.type)) || '').toLowerCase();
  if (raw.startsWith('sen') || raw.startsWith('sr')) return 'Senior';
  if (raw.startsWith('jun') || raw.startsWith('jr')) return 'Junior';
  if (raw.startsWith('mid')) return 'Middle';
  return 'Middle';
}
function rateFor(assoc) {
  const a = state.boot.assumptions;
  const cat = categoryOf(assoc);
  if (cat === 'Senior') return Number(a.srRate) || 0;
  if (cat === 'Junior') return Number(a.jrRate) || 0;
  return a.midRate != null ? Number(a.midRate) : Math.round(((Number(a.srRate) || 0) + (Number(a.jrRate) || 0)) / 2);
}
function isSenior(assoc) { return categoryOf(assoc) === 'Senior'; }
// Small coloured pill for a resource's category, with its ₹/hr rate in the title.
// Seniority is backend-only for everyone except Super Admin — regular users must not
// see the Senior / Middle / Junior tags (user, 2026-08-24).
function catTag(assoc) {
  if (!isSuper()) return '';
  const cat = categoryOf(assoc);
  return `<span class="cat-tag cat-${cat.toLowerCase()}" title="${cat} · ₹${rateFor(assoc)}/hr">${cat}</span>`;
}
// All clients visible to this role (the "active/inactive" flag was removed — user 2026-08-21).
function activeAccounts() {
  return state.boot.accounts || [];
}
function isSuper() { return !!state.roleInfo.canManageClients; }
function entryHint() {
  $('#entryBody').innerHTML = '<p class="muted entry-hint">Pick a client, service, year and month above to begin — then everything is one screen.</p>';
  renderPreview();
}

function startEntry() {
  // #10 — every client is pickable by every role (clients are open to all departments);
  // the department is chosen below and the account is created on save if it doesn't exist.
  const names = (state.boot.clientNames && state.boot.clientNames.length)
    ? state.boot.clientNames.slice()
    : [...clientGroups().keys()].sort((a, b) => a.localeCompare(b));
  // Client is now a type-to-search field (user, 2026-09-18) instead of a long dropdown.
  const clientInp = $('#e_client');
  clientInp.value = (entry.clientName && names.includes(entry.clientName)) ? entry.clientName : '';
  if (!clientInp.value) { entry.clientName = null; entry.accountId = null; entry.pendingWing = null; }
  wireClientSearch(names);

  fillServiceSelect();
  fillDateSelects();
  setModeButtons();

  $('#e_service').onchange = () => onServiceChange();
  $('#e_year').onchange = () => { rebuildMonth(); afterHeadChange(); };
  $('#e_monthName').onchange = () => { rebuildMonth(); afterHeadChange(); };
  $$('#e_mode button').forEach((b) => (b.onclick = () => { entry.mode = b.dataset.mode; setModeButtons(); afterHeadChange(); }));

  afterHeadChange();
  const sfClear = $('#sfClear');
  if (sfClear) sfClear.onclick = () => { state.saveFeed = []; renderSaveFeed(); };
  renderSaveFeed();
}

// Type-to-search client picker for the Update screen (user, 2026-09-18). Filters the
// existing client names; picking one sets it and fills the department select. New clients
// are still added from the Client List, not here.
function wireClientSearch(names) {
  const inp = $('#e_client');
  const box = $('#e_clientMatches');
  if (!inp || !box) return;
  const close = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  const show = () => {
    const q = inp.value.trim().toLowerCase();
    const matches = (q ? names.filter((n) => String(n).toLowerCase().includes(q)) : names).slice(0, 12);
    box.innerHTML = matches.length
      ? matches.map((n) => `<div class="res-match" data-name="${esc(n)}"><span class="rm-left">${esc(n)}</span></div>`).join('')
      : `<div class="res-match muted">No client matches “${esc(inp.value)}”. Add it in Client List.</div>`;
    box.classList.remove('hidden');
  };
  inp.oninput = show;
  inp.onfocus = show;
  const pick = (ev) => {
    const m = ev.target.closest('.res-match[data-name]');
    if (!m) return;
    ev.preventDefault();
    const name = m.getAttribute('data-name');
    inp.value = name;
    entry.clientName = name;
    entry.accountId = null;
    close();
    fillServiceSelect();
    afterHeadChange();
  };
  box.addEventListener('mousedown', pick);
  box.addEventListener('touchstart', pick, { passive: false });
  inp.onblur = () => setTimeout(close, 200);
}

// Live "recent updates" feed (user, 2026-08-26). Each saved entry is logged above the
// live costing panel — client name, month/mode, planned & actual revenue — so a long
// data-entry session (e.g. 25 clients back to back) shows exactly what has gone in.
function renderSaveFeed() {
  const wrap = $('#saveFeed'); const list = $('#saveFeedList');
  if (!wrap || !list) return;
  const items = state.saveFeed || [];
  wrap.classList.toggle('hidden', !items.length);
  list.innerHTML = items.map((it, i) => `
    <div class="sf-item" data-idx="${i}" title="Open ${esc(it.name)} — ${esc(it.month)} to view or edit">
      <div class="sf-top"><span class="sf-name">${esc(it.name)}${it.wing ? ` <span class="muted small">· ${esc(it.wing)}</span>` : ''}</span><span class="sf-when">${esc(it.month)} · ${it.mode === 'planned' ? 'Plan' : 'Actual'}</span></div>
      <div class="sf-figs"><span>Plan rev <b>${inr(it.planRev)}</b></span><span>Actual rev <b>${inr(it.actualRev)}</b></span></div>
    </div>`).join('');
  // Clicking a recent-update card jumps back to that client's entry (#2, user 2026-09-14).
  $$('.sf-item', list).forEach((elm) => (elm.onclick = () => reopenSaved(items[Number(elm.dataset.idx)])));
}

// Re-open a recently-saved entry in the Update screen (client, department, month, mode).
function reopenSaved(it) {
  if (!it) return;
  entry.clientName = it.name;
  entry.accountId = it.accountId || null;
  entry.pendingWing = it.accountId ? null : (it.wing || null);
  entry.month = it.month;
  entry.mode = it.mode || 'actual';
  switchView('entry'); // startEntry rebuilds the header from entry.* and loads the entry
}
function logSaveFeed() {
  const acc = state.boot.accounts.find((a) => a.id === entry.accountId);
  state.saveFeed = state.saveFeed || [];
  state.saveFeed.unshift({
    accountId: entry.accountId,
    name: entry.clientName || (acc && acc.name) || '—',
    wing: acc ? acc.wing : (entry.pendingWing || ''),
    month: entry.month,
    mode: entry.mode,
    planRev: Number(entry.data.revPlanned) || 0,
    actualRev: Number(entry.data.revActual) || 0,
    at: Date.now(),
  });
  state.saveFeed = state.saveFeed.slice(0, 40);
  renderSaveFeed();
}

// Populate the Service / Department select from the chosen client.
//  • Super sees EVERY department: existing ones select their account, missing ones
//    carry a "new:<wing>" sentinel that creates the account on selection.
//  • Department roles see only the department(s) that client is in (their own).
// Departments this role may log an entry under: the active department if one is
// picked, else every department a switcher role can reach, else the role's own wings.
function serviceWingsForRole() {
  if (state.activeDepts && state.activeDepts.length) return state.activeDepts.slice();
  if (state.roleInfo.canSwitchDept) return state.boot.allDepartments || state.boot.wings || [];
  return (state.roleInfo.wings || []).slice();
}

function fillServiceSelect() {
  const sel = $('#e_service');
  if (!entry.clientName) { sel.innerHTML = '<option value="">—</option>'; sel.disabled = true; entry.accountId = null; entry.pendingWing = null; return; }
  const accs = clientGroups().get(entry.clientName) || [];
  const byWing = {};
  accs.forEach((a) => { if (a.wing) byWing[a.wing] = a; });
  sel.disabled = false;

  // Offer every department this role may log under. An existing (client, department)
  // account selects it; a missing one carries a "new:<wing>" sentinel and the account
  // is created on save (#10 — clients are open to all departments).
  const wings = serviceWingsForRole();
  const opts = wings.length
    ? wings.map((w) => byWing[w] ? `<option value="${byWing[w].id}">${esc(w)}</option>` : `<option value="new:${esc(w)}">${esc(w)}</option>`)
    : ['<option value="">— no department assigned to your role —</option>'];
  sel.innerHTML = opts.join('');

  // Keep the current account if still valid; else select the first option and resolve it.
  if (entry.accountId && accs.some((a) => a.id === entry.accountId)) sel.value = String(entry.accountId);
  else if (sel.options[0]) sel.value = sel.options[0].value;
  resolveServiceValue();
}

// Turn the current service <select> value into either an accountId (existing) or a
// pendingWing (a department with no account yet — created on save).
function resolveServiceValue() {
  const v = $('#e_service').value || '';
  if (v.startsWith('new:')) { entry.accountId = null; entry.pendingWing = v.slice(4); }
  else if (v) { entry.accountId = Number(v) || null; entry.pendingWing = null; }
  else { entry.accountId = null; entry.pendingWing = null; }
}

function onServiceChange() {
  resolveServiceValue();
  afterHeadChange();
}

function fillDateSelects() {
  const yearSel = $('#e_year');
  const monSel = $('#e_monthName');
  const years = yearRange();
  yearSel.innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join('');
  monSel.innerHTML = MONTHS_FULL.map((m, i) => `<option value="${i}">${m}</option>`).join('');
  const now = new Date();
  let cur = parseMonthKey(entry.month) || { monIdx: now.getMonth(), year: now.getFullYear() };
  if (!years.includes(cur.year)) cur.year = years.includes(now.getFullYear()) ? now.getFullYear() : years[years.length - 1];
  yearSel.value = String(cur.year);
  monSel.value = String(cur.monIdx);
  entry.month = monthKey(cur.monIdx, cur.year);
}

function rebuildMonth() {
  const y = Number($('#e_year').value);
  const mi = Number($('#e_monthName').value);
  entry.month = monthKey(mi, y);
}

function afterHeadChange() {
  if (entry.accountId && entry.month) loadEntry();
  else if (entry.pendingWing && entry.clientName && entry.month) loadBlankEntry();
  else entryHint();
}

// A brand-new (client, department) combination with no account yet — show an empty
// form; the account is created when the entry is first saved (#10).
function loadBlankEntry() {
  entry.data = {
    accountId: null, month: entry.month,
    revPlanned: 0, revActual: 0, srHrs: 0, midHrs: 0, jrHrs: 0, srHrsPlan: 0, midHrsPlan: 0, jrHrsPlan: 0,
    resourcesActual: [], resourcesPlan: [], outsourcing: [], outsourcingPlan: [], outsourcingActual: [],
    wcPlanned: 0, wcDelivered: 0, notes: '', notesPlan: '', notesActual: '',
  };
  entry.capacity = (state.boot.assumptions && state.boot.assumptions.resourceMonthlyHours) || 180;
  entry.usageOther = {};
  entry.toolDeptMonthly = deptToolMonthlyClient(entry.pendingWing); // approx until first save
  entry.deptActualRevOther = 0;
  entry.resTouched = {}; // per-mode: did the user add/edit/remove resources this session?
  normalizeEntryData(entry.data);
  renderEntryBody();
}

// Approximate a department's monthly tool cost client-side (for the live preview on a
// brand-new client before its first save). The server computes the exact, month-aware
// figure on save.
function deptToolMonthlyClient(dept) {
  if (!dept) return 0;
  let sum = 0;
  (state.boot.tools || []).forEach((t) => {
    if (t.active === false) return;
    if (t.common && t.deptCosts && t.deptCosts[dept] != null) sum += amtInr(t.deptCosts[dept], t.currency);
    else if (!t.common && t.department === dept) sum += toolMonthlyInr(t);
  });
  return sum;
}

function setModeButtons() {
  $$('#e_mode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === entry.mode));
}

async function loadEntry() {
  if (!entry.accountId || !entry.month) return;
  const r = await api(`/entry?accountId=${entry.accountId}&month=${encodeURIComponent(entry.month)}&mode=${entry.mode}`);
  entry.data = r.entry;
  entry.capacity = r.capacity || 180;
  entry.usageOther = r.usageOther || {}; // hours booked on OTHER clients this month, per resource id
  entry.toolDeptMonthly = r.toolDeptMonthly || 0;      // this dept's monthly tool cost (₹)
  entry.deptActualRevOther = r.deptActualRevOther || 0; // other clients' actual revenue in this dept+month
  entry.resTouched = {}; // per-mode: did the user add/edit/remove resources this session?
  normalizeEntryData(entry.data);
  renderEntryBody();
}

// Fill in any missing arrays / split fields on a loaded or just-saved entry.
// Outsourcing & notes are split Plan vs Actual (user, 2026-08-24); each mode's field
// is seeded from the legacy shared field so pre-split entries stay editable and their
// planned outsourcing / notes still surface in the Actual reference block.
function normalizeEntryData(d) {
  d.resourcesActual = Array.isArray(d.resourcesActual) ? d.resourcesActual : [];
  d.resourcesPlan = Array.isArray(d.resourcesPlan) ? d.resourcesPlan : [];
  const legacyOut = Array.isArray(d.outsourcing) ? d.outsourcing : [];
  d.outsourcing = legacyOut;
  d.outsourcingPlan = Array.isArray(d.outsourcingPlan) ? d.outsourcingPlan : legacyOut.slice();
  d.outsourcingActual = Array.isArray(d.outsourcingActual) ? d.outsourcingActual : legacyOut.slice();
  const legacyNotes = d.notes || '';
  d.notesPlan = d.notesPlan != null ? d.notesPlan : legacyNotes;
  d.notesActual = d.notesActual != null ? d.notesActual : legacyNotes;
}

// "X of 180 hrs free" label for a resource, given hours used on other clients and
// the hours currently typed for this client.
function availLabel(usedElsewhere, current, cap) {
  const free = Math.max(0, cap - usedElsewhere - current);
  const base = `${free} of ${cap} hrs free`;
  return usedElsewhere > 0 ? `${base} · ${usedElsewhere} on other clients` : base;
}

// ---- resource helpers (per-employee hours for the current mode) ----
// Remember that the user changed the resource list for the current mode, so saveEntry
// sends the (possibly empty) array and a full removal actually sticks (user, 2026-09-17).
function markResTouched() { (entry.resTouched = entry.resTouched || {})[entry.mode] = true; }
function resArr() { entry.data[F().res] = entry.data[F().res] || []; return entry.data[F().res]; }
function resHours(id) { const r = resArr().find((x) => Number(x.id) === id); return r ? r.hours : 0; }
function setRes(id, hours) {
  const arr = resArr();
  const r = arr.find((x) => Number(x.id) === id);
  if (hours > 0) { if (r) r.hours = hours; else arr.push({ id, hours }); }
  else if (r) arr.splice(arr.indexOf(r), 1);
}
function assocById(id) { return (state.boot.associates || []).find((a) => a.id === Number(id)); }
// A resource's display name (its real name if we have one, otherwise the email).
function assocLabel(a) { return (a && (a.fullName || a.name)) || ''; }
function assocEmail(a) { return (a && a.name) || ''; }
// Department allocation rule (user, 2026-10-27): a resource may be booked freely on a
// client in a department they're assigned to. A resource with NO department set is
// unrestricted; booking an assigned resource outside their departments is allowed but
// flagged, so cross-department allocation is always a conscious choice.
function assocDepts(a) { return (a && Array.isArray(a.departments)) ? a.departments : []; }
function assocInDept(a, wing) { const ds = assocDepts(a); return !wing || !ds.length || ds.includes(wing); }
// The department (wing) of the entry currently being edited — a saved account's wing,
// or the pending wing for an unsaved entry.
function currentEntryWing() {
  const acc = state.boot.accounts.find((a) => a.id === entry.accountId);
  return acc ? acc.wing : entry.pendingWing;
}
// Small chips listing the departments a resource works in (for the Update screen).
function deptChips(a) {
  const ds = assocDepts(a);
  if (!ds.length) return '<span class="res-dept res-dept-any">any dept</span>';
  return ds.map((d) => `<span class="res-dept">${esc(d)}</span>`).join('');
}

// Planned hours booked for a resource (reference shown while filling Actuals).
function plannedHoursFor(id) {
  const r = (entry.data.resourcesPlan || []).find((x) => Number(x.id) === Number(id));
  return r ? Number(r.hours) || 0 : 0;
}
// Asana report URL for a resource — we identify people by email, which Asana search
// resolves to their tasks/assignments.
function asanaUrl(email) {
  return 'https://app.asana.com/0/search?q=' + encodeURIComponent(String(email || ''));
}
function openAsana(id) {
  const a = assocById(id);
  const email = a ? a.name : '';
  if (!email) { toast('No email for this resource'); return; }
  window.open(asanaUrl(email), '_blank', 'noopener');
}

// Planned-vs-actual reference block: while filling ACTUALS, show what was planned
// for this same client + month (user, 2026-08-21).
function plannedRefBlock() {
  if (entry.mode !== 'actual') return '';
  const d = entry.data;
  const planRev = Number(d.revPlanned) || 0;
  const planRes = d.resourcesPlan || [];
  const planOut = d.outsourcingPlan || [];
  const planNotes = (d.notesPlan || '').trim();
  // #18 — for Content clients, show the planned word count alongside the plan reference.
  const acc = state.boot.accounts.find((a) => a.id === entry.accountId);
  const isContent = acc && acc.wing === 'Content Creation';
  const planWc = Number(d.wcPlanned) || 0;
  const wcBlock = (isContent && planWc)
    ? `<div class="pr-line"><span>Planned word count</span><span class="val">${planWc.toLocaleString('en-IN')} words</span></div>` : '';
  if (!planRev && !planRes.length && !planOut.length && !planNotes && !(isContent && planWc)) return '';
  const resLines = planRes.length
    ? planRes.map((r) => {
      const a = assocById(r.id);
      const nm = a ? assocLabel(a) : ('#' + r.id);
      return `<div class="pr-line"><span title="${esc(a ? assocEmail(a) : '')}">${esc(nm)}${a ? ' ' + catTag(a) : ''}</span><span class="val">${r.hours} hr planned</span></div>`;
    }).join('')
    : '<div class="muted small">No resources were planned.</div>';
  const outBlock = planOut.length ? `
    <div class="pr-sub">Planned outsourcing</div>
    ${planOut.map((o) => `<div class="pr-line"><span>${esc(outLineText(o))}</span><span class="val">${inr(o.cost)}</span></div>`).join('')}` : '';
  const notesBlock = planNotes ? `
    <div class="pr-sub">Planned notes</div>
    <div class="pr-line"><span class="pr-notes">${esc(planNotes)}</span></div>` : '';
  return `<div class="planned-ref">
    <div class="pr-head">📋 Planned reference — what you budgeted for this client &amp; month</div>
    <div class="pr-line"><span>Planned revenue</span><span class="val">${inr(planRev)}</span></div>
    ${wcBlock}
    <div class="pr-sub">Planned resources &amp; expected hours</div>
    ${resLines}
    ${outBlock}
    ${notesBlock}
    <p class="muted small" style="margin:8px 0 0">These are your plan figures — now enter the <b>actual</b> hours each person really did below.</p>
  </div>`;
}

// Render the resources the user has picked (booked or just added) as hour rows.
// The full member list is intentionally NOT shown — resources are added by
// searching an email above.
function renderResRows() {
  const cont = $('#e_resRows');
  if (!cont) return;
  const cap = entry.capacity || 180;
  const usageOther = entry.usageOther || {};
  const ids = [...(entry.picked || new Set())];
  if (!ids.length) {
    cont.innerHTML = '<p class="muted small">No resources added yet — search an email above to add one.</p>';
    return;
  }
  const showPlan = entry.mode === 'actual';
  cont.innerHTML = ids.map((id) => {
    const a = assocById(id);
    const label = a ? assocLabel(a) : ('#' + id);
    const email = a ? assocEmail(a) : '';
    const used = usageOther[id] || 0;
    const cur = resHours(id) || 0;
    const maxForThis = Math.max(0, cap - used);
    const full = cap - used - cur <= 0;
    const ph = showPlan ? plannedHoursFor(id) : 0;
    const planTag = showPlan && ph ? `<span class="res-plan" title="Hours expected during planning">expected ${ph} hr</span>` : '';
    // Show the resource's department(s) and flag an out-of-department booking.
    const wing = currentEntryWing();
    const out = a && wing && !assocInDept(a, wing);
    const deptInfo = a ? `<span class="res-depts-inline">${deptChips(a)}${out ? ` <span class="res-dept res-dept-warn" title="Not assigned to ${esc(wing)}">⚠ ${esc(wing)}?</span>` : ''}</span>` : '';
    return `
    <label class="res-row ${full ? 'res-full' : ''}" data-id="${id}">
      <span class="res-name" title="${esc(email)}">${esc(label)}${a ? ' ' + catTag(a) : ' <span class="muted small">(removed)</span>'}${planTag}${deptInfo}</span>
      <input type="number" min="0" max="${maxForThis}" step="1" class="res-hrs" data-id="${id}"
             value="${cur || ''}" placeholder="${showPlan && ph ? ph + ' hrs?' : '0 hrs'}" />
      <span class="res-avail muted">${availLabel(used, cur, cap)}</span>
      <button type="button" class="btn btn-sm btn-ghost res-asana" data-id="${id}" title="Open Asana report for ${esc(email)}">📋 Asana</button>
      <button type="button" class="btn btn-sm btn-danger res-del" data-id="${id}" title="Remove">✕</button>
    </label>`;
  }).join('');

  const cap2 = cap;
  $$('.res-hrs', cont).forEach((inp) => (inp.oninput = () => {
    const id = Number(inp.dataset.id);
    const used = usageOther[id] || 0;
    const maxForThis = Math.max(0, cap2 - used);
    let v = Number(inp.value) || 0;
    if (v < 0) v = 0;
    if (v > maxForThis) { v = maxForThis; inp.value = v; toast(`Only ${maxForThis} hr free for this resource in ${entry.month}`); }
    markResTouched();
    setRes(id, v);
    const row = inp.closest('.res-row');
    const lbl = row && row.querySelector('.res-avail');
    if (lbl) lbl.textContent = availLabel(used, v, cap2);
    if (row) row.classList.toggle('res-full', cap2 - used - v <= 0);
    renderPreview();
  }));
  $$('.res-asana', cont).forEach((b) => (b.onclick = (ev) => { ev.preventDefault(); openAsana(Number(b.dataset.id)); }));
  $$('.res-del', cont).forEach((b) => (b.onclick = () => {
    const id = Number(b.dataset.id);
    markResTouched();
    setRes(id, 0);
    if (entry.picked) entry.picked.delete(id);
    renderResRows();
    renderPreview();
  }));
}

// Email search that adds a resource row when a match is clicked.
function wireResSearch() {
  const inp = $('#e_resSearch');
  const box = $('#e_resMatches');
  if (!inp || !box) return;
  const close = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  inp.oninput = () => {
    const q = inp.value.trim().toLowerCase();
    if (!q) { close(); return; }
    const picked = entry.picked || new Set();
    const wing = currentEntryWing();
    const matches = (state.boot.associates || [])
      .filter((a) => !picked.has(a.id) &&
        (String(a.fullName || '').toLowerCase().includes(q) ||
         String(a.name || '').toLowerCase().includes(q)))
      // Resources assigned to this department come first (the allocation rule).
      .sort((a, b) => (assocInDept(b, wing) ? 1 : 0) - (assocInDept(a, wing) ? 1 : 0))
      .slice(0, 8);
    if (!matches.length) {
      box.innerHTML = `<div class="res-match muted">No team member matches “${esc(inp.value)}”. Add them in Manage team.</div>`;
      box.classList.remove('hidden');
      return;
    }
    box.innerHTML = matches.map((a) => {
      const out = wing && !assocInDept(a, wing);
      const warn = out ? ` <span class="res-dept res-dept-warn" title="Not assigned to ${esc(wing)}">⚠ not in ${esc(wing)}</span>` : '';
      return `<div class="res-match${out ? ' res-match-out' : ''}" data-id="${a.id}"><span class="rm-left">${esc(assocLabel(a))} ${catTag(a)}</span><span class="rm-depts">${deptChips(a)}${warn}</span><span class="rm-email muted small">${esc(assocEmail(a))}</span></div>`;
    }).join('');
    box.classList.remove('hidden');
  };
  // Select on mousedown/touchstart (fires BEFORE the input's blur) and preventDefault so
  // focus never leaves the field — this fixes trackpads/laptops where the old blur-then-
  // click race dropped the selection (user, 2026-09-14).
  const pick = (ev) => {
    const m = ev.target.closest('.res-match[data-id]');
    if (!m) return;
    ev.preventDefault();
    const id = Number(m.dataset.id);
    if (!entry.picked) entry.picked = new Set();
    entry.picked.add(id);
    // Allocation rule: warn when a resource is booked outside their departments.
    const a = assocById(id); const wing = currentEntryWing();
    if (a && wing && !assocInDept(a, wing)) toast(`${assocLabel(a)} isn't assigned to ${wing} — allocating across departments`);
    markResTouched();
    inp.value = ''; close();
    renderResRows(); renderPreview();
  };
  box.addEventListener('mousedown', pick);
  box.addEventListener('touchstart', pick, { passive: false });
  inp.onblur = () => setTimeout(close, 200); // close only after a pick has had its chance
}

function renderEntryBody() {
  const acc = state.boot.accounts.find((a) => a.id === entry.accountId);
  const wing = acc ? acc.wing : entry.pendingWing; // pending (unsaved) entries have no acc yet
  const f = F();
  const canManageTeam = state.roleInfo.canEditSettings;
  const exists = !!entry.data.id;
  const cap = entry.capacity || 180;
  // Which resources are shown as rows right now = the ones already booked plus any
  // the user has just picked from the email search (even before typing hours). While
  // filling Actuals, also surface everyone who was in the plan so their real hours
  // can be entered against the expected ones (user, 2026-08-21).
  entry.picked = new Set((resArr() || []).map((r) => Number(r.id)));
  if (entry.mode === 'actual') {
    for (const r of (entry.data.resourcesPlan || [])) entry.picked.add(Number(r.id));
  }

  const body = `
    ${exists ? `<div class="entry-flag">✎ Editing existing ${entry.mode} numbers — adjust anything and save.</div>` : ''}
    ${plannedRefBlock()}

    <div class="entry-field">
      <label class="ef-label">Revenue (₹) — ${entry.mode === 'planned' ? 'planned / budget' : 'actual billed'}</label>
      <input id="e_rev" type="number" min="0" step="1" value="${entry.data[f.rev] || ''}" placeholder="e.g. 185000" />
      <div class="usd-hint usd">≈ <span id="e_rev_usd"></span></div>
    </div>

    <div class="entry-field">
      <div class="ef-head">
        <label class="ef-label">Resources (${entry.mode} hours)</label>
        ${canManageTeam ? `<button type="button" id="e_manageTeam" class="btn btn-sm btn-ghost" title="Add or adjust each resource's category (Senior / Middle / Junior)">⚙ Manage team</button>` : ''}
      </div>
      ${legacyHoursNote()}
      <div class="res-add">
        <input id="e_resSearch" type="search" autocomplete="off" placeholder="Type a name or email to add a resource…" />
        <div id="e_resMatches" class="res-matches hidden"></div>
      </div>
      <div id="e_resRows" class="res-list"></div>
      <p class="muted small res-cap-note">Each resource has ${cap} hrs/month across all clients. The box caps at what's still free.</p>
    </div>

    <div class="entry-field">
      <label class="ef-label">Outsourcing costs — ${entry.mode === 'planned' ? 'planned / budget' : 'actual'}</label>
      <p class="muted small" style="margin:2px 0 8px"><b>Internal</b> = work another JW department did for this client (pick the provider). <b>External</b> = a freelancer / outside vendor.</p>
      <div id="e_outList"></div>
      <div class="out-add">
        <select id="e_outKind" title="Internal (another department) or External (outside vendor)">
          <option value="external">External</option>
          <option value="internal">Internal</option>
        </select>
        <select id="e_outType" title="Job type">${(state.boot.jobTypes || ['Others']).map((j) => `<option value="${esc(j)}">${esc(j)}</option>`).join('')}</select>
        <select id="e_outProvider" class="hidden" title="Which department provided the work">${internalProviders().map((w) => `<option value="${esc(w)}">${esc(deptLabel(w))}</option>`).join('')}</select>
        <input id="e_outCost" type="number" min="0" step="1" placeholder="Cost ₹" />
        <button type="button" id="e_outAdd" class="btn btn-sm">+ Add</button>
      </div>
    </div>

    ${wing === 'Content Creation' ? `
    <div class="entry-field">
      <label class="ef-label">Word count — ${entry.mode === 'planned' ? 'planned' : 'delivered'}</label>
      <input id="e_wc" type="number" min="0" step="1" value="${entry.data[f.wc] || ''}" placeholder="e.g. 8000" />
    </div>` : ''}

    <div class="entry-field">
      <label class="ef-label">Notes (optional) — ${entry.mode === 'planned' ? 'planned' : 'actual'}</label>
      <input id="e_notes" value="${esc(entry.data[f.notes] || '')}" placeholder="Anything worth remembering…" />
    </div>

    <div class="entry-actions">
      <button id="e_save" class="btn btn-primary">${exists ? 'Update entry' : 'Save entry'}</button>
      <span id="e_saveMsg" class="muted"></span>
    </div>`;

  $('#entryBody').innerHTML = body;

  // wire revenue
  const revInp = $('#e_rev');
  const paintRevUsd = () => { $('#e_rev_usd').textContent = usd(Number(revInp.value) || 0); };
  revInp.oninput = () => { entry.data[f.rev] = Number(revInp.value) || 0; paintRevUsd(); renderPreview(); };
  paintRevUsd();

  // wire resources — an email search that adds rows, each with a live "free" label.
  renderResRows();
  wireResSearch();
  if (canManageTeam) $('#e_manageTeam').onclick = manageTeam;

  // outsourcing — Internal (provider department) vs External (job type)
  renderOutsourcing();
  const outKind = $('#e_outKind');
  const syncOutKind = () => {
    const internal = outKind.value === 'internal';
    $('#e_outProvider').classList.toggle('hidden', !internal);
    $('#e_outType').classList.toggle('hidden', internal);
  };
  outKind.onchange = syncOutKind; syncOutKind();
  $('#e_outAdd').onclick = () => {
    const cost = Number($('#e_outCost').value) || 0;
    if (!cost) return;
    const arr = entry.data[f.out] || (entry.data[f.out] = []);
    const kind = outKind.value === 'internal' ? 'internal' : 'external';
    if (kind === 'internal') {
      const provider = $('#e_outProvider').value;
      arr.push({ kind, provider, jobType: deptLabel(provider), cost, vendor: '' });
    } else {
      arr.push({ kind, provider: '', jobType: $('#e_outType').value, cost, vendor: '' });
    }
    $('#e_outCost').value = '';
    renderOutsourcing(); renderPreview();
  };

  const wc = $('#e_wc'); if (wc) wc.oninput = () => { entry.data[f.wc] = Number(wc.value) || 0; };
  $('#e_notes').oninput = () => { entry.data[f.notes] = $('#e_notes').value; };
  $('#e_save').onclick = saveEntry;

  renderPreview();
}

// Legacy entries carry aggregate sr/jr hours with no per-person breakdown.
function legacyHoursNote() {
  const d = entry.data;
  const plan = entry.mode === 'planned';
  const sr = (plan ? d.srHrsPlan : d.srHrs) || 0;
  const mid = (plan ? d.midHrsPlan : d.midHrs) || 0;
  const jr = (plan ? d.jrHrsPlan : d.jrHrs) || 0;
  const hasBreakdown = (d[F().res] || []).length > 0;
  if (hasBreakdown || (!sr && !mid && !jr)) return '';
  const parts = [];
  if (sr) parts.push(`${sr} senior`);
  if (mid) parts.push(`${mid} middle`);
  if (jr) parts.push(`${jr} junior`);
  return `<div class="entry-flag" style="background:color-mix(in srgb,var(--amber) 12%,transparent);border-color:color-mix(in srgb,var(--amber) 34%,transparent);color:var(--amber)">
    Saved earlier as totals: ${parts.join(' + ')} hrs (no per-person split). These stay as-is unless you enter per-person hours below, which will replace them.</div>`;
}

function renderOutsourcing() {
  const list = $('#e_outList');
  const key = F().out;
  const arr = entry.data[key] || [];
  if (!arr.length) { list.innerHTML = '<p class="muted" style="margin:4px 0">None added.</p>'; return; }
  // Each line shows whether it's Internal (with the provider department) or External
  // (with the job type), plus an EDITABLE ₹ amount that's always visible (2026-09-17/18).
  list.innerHTML = arr.map((o, i) => {
    const internal = o.kind === 'internal';
    const tag = internal
      ? '<span class="out-tag out-internal">Internal</span>'
      : '<span class="out-tag out-external">External</span>';
    const what = internal ? (deptLabel(o.provider) + ' team') : esc(o.jobType);
    return `
    <div class="out-row">
      <span class="out-job">${tag} ${esc(what)}</span>
      <span class="out-amt">₹ <input type="number" min="0" step="1" class="out-cost" data-i="${i}" value="${Number(o.cost) || 0}" aria-label="Outsourcing cost" /></span>
      <button type="button" class="btn btn-sm btn-danger out-del" data-i="${i}">✕</button>
    </div>`;
  }).join('');
  $$('.out-cost', list).forEach((inp) => (inp.oninput = () => {
    const row = (entry.data[key] || [])[Number(inp.dataset.i)];
    if (row) { row.cost = Number(inp.value) || 0; renderPreview(); }
  }));
  $$('.out-del', list).forEach((b) => (b.onclick = () => {
    (entry.data[key] || []).splice(Number(b.dataset.i), 1);
    renderOutsourcing(); renderPreview();
  }));
}

async function saveEntry() {
  const msg = $('#e_saveMsg');
  msg.textContent = 'Saving…';
  try {
    // #10 — first save of a new (client, department) combo creates the account.
    if (!entry.accountId && entry.pendingWing && entry.clientName) {
      const acc = await api('/accounts', { method: 'POST', body: JSON.stringify({ name: entry.clientName, wing: entry.pendingWing }) });
      entry.accountId = acc.id;
      entry.pendingWing = null;
      state.boot = await api(withDept('/bootstrap')); // pick up the new client/account
    }
    if (!entry.accountId) { msg.textContent = ''; toast('Pick a client and department first'); return; }
    const f = F();
    // Mode-scoped payload: only touch the fields for the current Planned/Actual view.
    // Resource arrays are sent only when the user actually entered per-person hours,
    // so a legacy entry's aggregate hours are never silently wiped.
    const payload = {
      accountId: entry.accountId,
      month: entry.month,
      mode: entry.mode,
      [f.rev]: Number(entry.data[f.rev]) || 0,
      [f.out]: entry.data[f.out] || [],
      [f.notes]: entry.data[f.notes] || '',
    };
    // Send the resources array when it has rows OR the user cleared it this session, so a
    // full removal via the ✕ button persists instead of leaving the old list (2026-09-17).
    if ((entry.data[f.res] || []).length || (entry.resTouched && entry.resTouched[entry.mode]))
      payload[f.res] = entry.data[f.res] || [];
    const acc = state.boot.accounts.find((a) => a.id === entry.accountId);
    if (acc && acc.wing === 'Content Creation') payload[f.wc] = Number(entry.data[f.wc]) || 0;
    const r = await api('/entry', { method: 'PUT', body: JSON.stringify(payload) });
    entry.data = r.entry;
    if (r.capacity) entry.capacity = r.capacity;
    if (r.usageOther) entry.usageOther = r.usageOther;
    if (r.toolDeptMonthly != null) entry.toolDeptMonthly = r.toolDeptMonthly;
    if (r.deptActualRevOther != null) entry.deptActualRevOther = r.deptActualRevOther;
    normalizeEntryData(entry.data);
    logSaveFeed();
    const c = r.computed;
    const stName = { healthy: '✅ Healthy', review: '⚠️ Review', atrisk: '🔴 At Risk', none: '—' }[c.status];
    renderPreview(c);
    msg.textContent = `Saved · GM ${pct(c.gm)} ${stName}`;
    toast('Entry saved');
    renderEntryBody();
    $('#e_saveMsg').textContent = `Saved · GM ${pct(c.gm)} ${stName}`;
  } catch (e) {
    msg.textContent = '';
    toast('Could not save: ' + e.message);
  }
}

// live local costing that mirrors the server GM engine (tool-share added on save)
function localCompute() {
  const a = state.boot.assumptions;
  const d = entry.data || {};
  const f = F();
  const revenue = Number(d[f.rev]) || 0;
  let manpower = 0;
  for (const r of (d[f.res] || [])) {
    const assoc = (state.boot.associates || []).find((x) => x.id === Number(r.id));
    if (!assoc) continue;
    manpower += (Number(r.hours) || 0) * rateFor(assoc);
  }
  const outsourcing = (d[f.out] || []).reduce((s, o) => s + (Number(o.cost) || 0), 0);
  // Live tool share = this department's monthly tool cost × this client's share of the
  // department's ACTUAL revenue this month (other clients' actual revenue comes from the
  // server; this client's is what's typed in Actual). Updates as you type.
  const actualRev = Number(d.revActual) || 0;
  const deptMonthly = Number(entry.toolDeptMonthly) || 0;
  const denom = actualRev + (Number(entry.deptActualRevOther) || 0);
  const toolShare = (deptMonthly > 0 && denom > 0) ? deptMonthly * (actualRev / denom) : 0;
  const totalCost = manpower + outsourcing + toolShare;
  const grossProfit = revenue - totalCost;
  const gm = revenue > 0 ? grossProfit / revenue : 0;
  let status = 'none';
  if (revenue > 0) status = gm >= a.gmHealthy ? 'healthy' : gm >= a.gmMin ? 'review' : 'atrisk';
  return { revenue, manpower, outsourcing, toolShare, totalCost, grossProfit, gm, status, approx: true };
}

function renderPreview(computed) {
  if (!entry.data) { $('#preview').innerHTML = '<p class="muted">Start an entry — figures update as you fill.</p>'; return; }
  const c = computed || localCompute();
  const stName = { healthy: '✅ Healthy', review: '⚠️ Review', atrisk: '🔴 At Risk', none: 'No revenue yet' }[c.status];
  const row = (label, val) => `<div class="prow"><span>${label}</span><span class="val">${val}</span></div>`;
  $('#preview').innerHTML =
    row('Revenue', inrUsd(c.revenue)) +
    row('Manpower', '− ' + inr(c.manpower)) +
    row('Outsourcing', '− ' + inr(c.outsourcing)) +
    row('Tool share', '− ' + inr(c.toolShare) + (c.approx ? ' *' : '')) +
    `<div class="prow total"><span>Gross profit</span><span class="val">${inrUsd(c.grossProfit)}</span></div>` +
    `<div class="gm-badge st-${c.status}">GM ${pct(c.gm)} · ${stName}</div>` +
    (c.approx ? '<p class="muted" style="font-size:11px;margin-top:10px">* Tool share = your department’s tool cost × your share of the department’s <b>actual</b> revenue this month. Finalised on save.</p>' : '');
}

// ---- team / resource manager (add / adjust senior vs junior) ----
function manageTeam() {
  const deptList = state.boot.allDepartments || state.boot.wings || [];
  const deptBoxes = (checked) => deptList.map((d) =>
    `<label class="dept-box"><input type="checkbox" class="tm-dept" value="${esc(d)}" ${(checked || []).includes(d) ? 'checked' : ''}/> ${esc(d)}</label>`).join('');
  const render = () => {
    const catOpts = (sel) => CATEGORIES.map((c) => `<option value="${c}" ${c === sel ? 'selected' : ''}>${c}</option>`).join('');
    const list = (state.boot.associates || []).slice().sort((a, b) => assocLabel(a).localeCompare(assocLabel(b)));
    const dateFields = (p) => `
      <div class="tm-dates">
        <label>Start date <input type="date" class="tm-start" value="${esc((p && p.startDate) || '')}" /></label>
        <label>End date <input type="date" class="tm-end" value="${esc((p && p.endDate) || '')}" /></label>
      </div>`;
    const rows = list.map((p) => `
      <div class="team-row" data-id="${p.id}" data-search="${esc(((p.fullName || '') + ' ' + (p.name || '')).toLowerCase())}">
        <input class="tm-fullname" type="text" value="${esc(p.fullName || '')}" placeholder="Full name" />
        <input class="tm-name" type="email" value="${esc(p.name)}" placeholder="email@domain" />
        <select class="tm-cat">${catOpts(categoryOf(p))}</select>
        <button class="btn btn-sm tm-save">Save</button>
        <button class="btn btn-sm btn-danger tm-del">✕</button>
        ${dateFields(p)}
        ${deptList.length ? `<div class="tm-depts dept-boxes">${deptBoxes(p.departments)}</div>` : ''}
      </div>`).join('');
    const body = el('div');
    body.innerHTML = `
      <p class="muted">Each resource has a <b>name</b> and an <b>email</b>; its category (<b>Senior · Middle · Junior</b>) drives the ₹/hr rate. Tick the <b>departments</b> each resource works in, and set their <b>start / end dates</b> if known. Emails must be unique — a duplicate is rejected.</p>
      <input id="tm_search" type="search" class="tm-search" autocomplete="off" placeholder="🔍 Search team by name or email…" />
      <div id="teamList">${rows || '<p class="muted">No resources yet.</p>'}</div>
      <p id="tm_noMatch" class="muted small hidden">No resource matches your search.</p>
      <div class="team-add">
        <input id="tm_newFullName" type="text" placeholder="New person's name" />
        <input id="tm_newName" type="email" placeholder="email@domain" />
        <select id="tm_newCat">${catOpts('Middle')}</select>
        <button id="tm_add" class="btn btn-sm btn-primary">+ Add</button>
        ${dateFields(null)}
        ${deptList.length ? `<div class="tm-depts dept-boxes" id="tm_newDepts">${deptBoxes([])}</div>` : ''}
      </div>`;
    openModalCustom('Manage team / resources', body);
    // Live search — filter the rows in place without rebuilding the modal (keeps focus).
    const search = body.querySelector('#tm_search');
    const noMatch = body.querySelector('#tm_noMatch');
    if (search) search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      let shown = 0;
      body.querySelectorAll('.team-row').forEach((r) => {
        const hit = !q || (r.dataset.search || '').includes(q);
        r.style.display = hit ? '' : 'none';
        if (hit) shown++;
      });
      if (noMatch) noMatch.classList.toggle('hidden', shown > 0);
    };
    body.querySelectorAll('.team-row').forEach((rowEl) => {
      const id = Number(rowEl.dataset.id);
      rowEl.querySelector('.tm-save').onclick = async () => {
        const departments = [...rowEl.querySelectorAll('.tm-dept:checked')].map((c) => c.value);
        try {
          await api('/associates/' + id, { method: 'PUT', body: JSON.stringify({
            name: rowEl.querySelector('.tm-name').value, fullName: rowEl.querySelector('.tm-fullname').value,
            category: rowEl.querySelector('.tm-cat').value, departments,
            startDate: rowEl.querySelector('.tm-start').value, endDate: rowEl.querySelector('.tm-end').value,
          }) });
          state.boot.associates = await api('/associates'); toast('Saved'); render();
        } catch (e) { toast(e.message); }
      };
      rowEl.querySelector('.tm-del').onclick = async () => {
        if (!confirm('Remove this person?')) return;
        try {
          await api('/associates/' + id, { method: 'DELETE' });
          state.boot.associates = await api('/associates'); toast('Removed'); render();
        } catch (e) { toast(e.message); }
      };
    });
    body.querySelector('#tm_add').onclick = async () => {
      const name = body.querySelector('#tm_newName').value.trim();
      const fullName = body.querySelector('#tm_newFullName').value.trim();
      if (!name) { toast('Email required'); return; }
      // Catch duplicates before the round-trip (the server rejects them too).
      if ((state.boot.associates || []).some((a) => String(a.name || '').trim().toLowerCase() === name.toLowerCase())) {
        toast('A resource with that email already exists'); return;
      }
      const departments = [...body.querySelectorAll('#tm_newDepts .tm-dept:checked')].map((c) => c.value);
      try {
        await api('/associates', { method: 'POST', body: JSON.stringify({
          name, fullName, category: body.querySelector('#tm_newCat').value, departments,
          startDate: body.querySelector('.team-add .tm-start').value, endDate: body.querySelector('.team-add .tm-end').value,
        }) });
        state.boot.associates = await api('/associates'); toast('Added'); render();
      } catch (e) { toast(e.message); }
    };
  };
  render();
}

// ================= DASHBOARD / REPORTS =================
$('#dashRefresh').addEventListener('click', loadDashboard);
{ const dm = $('#dashMode'); if (dm) dm.addEventListener('change', loadDashboard); }

// ---- CSV export of reports (#19, user 2026-09-14) ----
function csvCellText(cell) {
  const clone = cell.cloneNode(true);
  clone.querySelectorAll('.usd').forEach((u) => u.remove()); // drop hidden "≈ $x" hover text
  return (clone.textContent || '').replace(/\s+/g, ' ').trim();
}
function csvEscape(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function tableToCsvRows(table) {
  const rows = [];
  table.querySelectorAll('tr').forEach((tr) => {
    const cells = [...tr.children].filter((c) => c.tagName === 'TH' || c.tagName === 'TD');
    if (cells.length) rows.push(cells.map(csvCellText));
  });
  return rows;
}
function tableTitle(table) {
  let node = table.closest('.table-scroll') || table;
  while (node && node.previousElementSibling) {
    node = node.previousElementSibling;
    if (node.matches && node.matches('h3')) return node.textContent.trim();
    const h = node.querySelector && node.querySelector('h3');
    if (h) return h.textContent.trim();
  }
  return '';
}
function tablesToCsv(tables) {
  return tables.map((t) => {
    const rows = tableToCsvRows(t);
    if (!rows.length) return '';
    const title = tableTitle(t);
    const head = title ? [[title]] : [];
    return head.concat(rows).map((r) => r.map(csvEscape).join(',')).join('\r\n');
  }).filter(Boolean).join('\r\n\r\n');
}
function downloadCsv(filename, csv) {
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = el('a'); a.href = url; a.download = filename; document.body.appendChild(a);
  a.click(); a.remove(); URL.revokeObjectURL(url);
}
function downloadActiveReportCsv() {
  const tab = state.reportTab || 'overview';
  const block = document.querySelector(`#view-dashboard .report-block[data-report="${tab}"]`);
  const tables = block ? [...block.querySelectorAll('table.data')] : [];
  if (!tables.length) { toast('Nothing to download'); return; }
  downloadCsv(`bngm-${tab}-${new Date().toISOString().slice(0, 10)}.csv`, tablesToCsv(tables));
  toast('CSV downloaded');
}
{ const b = $('#dashDownload'); if (b) b.onclick = downloadActiveReportCsv; }
{ const b = $('#detailDownload'); if (b) b.onclick = () => {
  const tables = [...$('#detailBody').querySelectorAll('table.data')];
  if (!tables.length) { toast('Nothing to download'); return; }
  downloadCsv(`bngm-detail-${new Date().toISOString().slice(0, 10)}.csv`, tablesToCsv(tables));
  toast('CSV downloaded');
}; }

async function loadDashboard() {
  const mode = ($('#dashMode') && $('#dashMode').value) || 'auto';
  const sel = state.dashMonths || [];
  const q = '/dashboard?mode=' + mode + (sel.length ? '&months=' + encodeURIComponent(sel.join(',')) : '');
  const d = await api(withDept(q));
  state.dash = d;
  setupDashMonths(d.monthsWithData || []);  // global month filter (applies to every report)
  renderKpis(d.ytd);                       // portfolio KPIs (respect the month filter)
  renderMonthly(d.monthly);
  setupPlanActual(d.comparison, d.comparisonYtd); // Plan vs Actual w/ built-in month select
  setupClientCompare(d.comparisonByClient); // Plan vs Actual per customer
  setupResources(d.resourceByClient, d.resourceByPerson, d.resourceByDept); // Resources plan vs actual + Asana
  renderOutsourcingReport(d.outsourcingReport); // Outsourcing internal vs external
  renderToolsReport();                     // Tools budget vs actual spend
  renderWings(d.wingSummary);
  setupRanking(d.ranking);
  wireReportFilter();                      // show one report at a time
}

// ---- global month filter (user, 2026-09-17) ----
// One multi-select filter above every report. Ticking months re-fetches the dashboard
// with `?months=` so KPIs, monthly snapshot, plan-vs-actual, customers, resources,
// tools and ranking all recompute for exactly those months. Only months that carry
// data are ever offered, so stale/empty catalogue months never appear.
// Month key "Mon-YY" → full year string, e.g. "Sep-26" → "2026".
function monthYear(m) { const x = /-(\d{2})$/.exec(String(m || '')); return x ? '20' + x[1] : ''; }
function setupDashMonths(months) {
  const box = $('#dashMonths');
  if (!box) return;
  // Drop any previously-selected month that no longer has data.
  state.dashMonths = (state.dashMonths || []).filter((m) => months.includes(m));

  // ---- year filter (user, 2026-12-30): narrows which month chips are shown, so a
  // whole year can be ticked at once. It only scopes the visible chips; the data
  // reflects whatever months are ticked. ----
  const years = [...new Set(months.map(monthYear).filter(Boolean))].sort();
  const yearSel = $('#dashYear');
  if (state.dashYear && !years.includes(state.dashYear)) state.dashYear = '';
  if (yearSel) {
    yearSel.innerHTML = `<option value="">All years</option>` +
      years.map((y) => `<option value="${y}" ${state.dashYear === y ? 'selected' : ''}>${y}</option>`).join('');
    yearSel.onchange = () => { state.dashYear = yearSel.value; setupDashMonths(months); };
  }
  const visible = state.dashYear ? months.filter((m) => monthYear(m) === state.dashYear) : months;

  const on = new Set(state.dashMonths);
  box.innerHTML = visible.length
    ? visible.map((m) => `<label class="mp-chip ${on.has(m) ? 'mp-on' : ''}"><input type="checkbox" value="${m}" ${on.has(m) ? 'checked' : ''}/> ${m}</label>`).join('')
    : `<span class="muted small">${months.length ? 'No data for this year.' : 'No data yet.'}</span>`;
  // Tick/untick one month — merge into the running selection so a chip hidden by the
  // year filter keeps its state (never silently dropped).
  $$('#dashMonths input[type=checkbox]').forEach((cb) => (cb.onchange = () => {
    const picked = new Set(state.dashMonths);
    if (cb.checked) picked.add(cb.value); else picked.delete(cb.value);
    state.dashMonths = [...picked];
    loadDashboard();
  }));

  // "Tick all" ticks every visible month; clicking again (when all visible are on)
  // unticks them (user, 2026-12-30). With a year picked it acts on that year only.
  const allBtn = $('#dashMonthsAll');
  const allVisibleOn = visible.length > 0 && visible.every((m) => on.has(m));
  if (allBtn) {
    allBtn.textContent = allVisibleOn ? '✕ Untick all' : '✓ Tick all';
    allBtn.classList.toggle('active', allVisibleOn);
    allBtn.disabled = !visible.length;
    allBtn.onclick = () => {
      const picked = new Set(state.dashMonths);
      if (allVisibleOn) visible.forEach((m) => picked.delete(m));
      else visible.forEach((m) => picked.add(m));
      state.dashMonths = [...picked];
      loadDashboard();
    };
  }
  const lbl = $('#dashMonthsLabel');
  if (lbl) lbl.textContent = state.dashMonths.length
    ? `${state.dashMonths.length} of ${months.length} months`
    : (months.length ? `all ${months.length} months` : '');
}

// ---- report picker (user, 2026-08-26) ----
// Reports were one long scroll; now a pill bar at the top shows a single report at a
// time. Everything is still rendered on load — the filter just toggles visibility.
function applyReport(name) {
  state.reportTab = name;
  $$('#reportFilter .rf-pill').forEach((b) => b.classList.toggle('active', b.dataset.report === name));
  $$('#view-dashboard .report-block').forEach((b) => { b.hidden = b.dataset.report !== name; });
}
function wireReportFilter() {
  $$('#reportFilter .rf-pill').forEach((b) => (b.onclick = () => applyReport(b.dataset.report)));
  applyReport(state.reportTab || 'overview');
}

// ---- drill-down details (user, 2026-09-01) ----
// The whole report row is clickable: clicking anywhere on it opens a full breakdown
// for that month / client in a new browser tab (replaced the old per-cell 🔍 button).
function openDetailTab(type, key) {
  let url = `?view=detail&type=${encodeURIComponent(type)}&key=${encodeURIComponent(key)}`;
  if (state.activeDepts && state.activeDepts.length) url += `&dept=${encodeURIComponent(state.activeDepts.join(','))}`;
  // Carry the current month selection so a client drill-down matches the report scope.
  if ((state.dashMonths || []).length) url += `&months=${encodeURIComponent(state.dashMonths.join(','))}`;
  window.open(url, '_blank', 'noopener');
}
// Attributes that turn a <tr> into a clickable link to the drill-down detail tab.
function rowLink(type, key, extraClass) {
  return `class="row-link${extraClass ? ' ' + extraClass : ''}" data-dtype="${esc(type)}" data-dkey="${esc(String(key))}" title="Click for full details"`;
}
function wireRowLinks(root) {
  $$('tr.row-link', root || document).forEach((tr) => (tr.onclick = () => openDetailTab(tr.dataset.dtype, tr.dataset.dkey)));
}

// Costs are expenses, so reports show them as negative red figures (user, 2026-08-17).
const costSpan = (n) => `<span style="color:var(--red)">${(Number(n) || 0) ? '−' : ''}${inr(n)}</span>`;
const costCell = (n) => `<td>${costSpan(n)}</td>`;

function varCell(v, asPct) {
  const cls = v >= 0 ? 'style="color:var(--green)"' : 'style="color:var(--red)"';
  const sign = v > 0 ? '+' : '';
  const txt = asPct ? sign + (v * 100).toFixed(1) + '%' : sign + inr(v).replace('₹', '₹');
  return `<td ${cls}>${txt}</td>`;
}
// Cost / hours variance = actual − plan, where spending (or booking) LESS than planned
// is the good outcome, so the colours are the mirror of revenue variance.
function varCostCell(v) {
  const cls = v <= 0 ? 'style="color:var(--green)"' : 'style="color:var(--red)"';
  const sign = v > 0 ? '+' : (v < 0 ? '−' : '');
  return `<td ${cls}>${sign}${inr(Math.abs(v))}</td>`;
}
function varHrsCell(v) {
  const cls = v <= 0 ? 'style="color:var(--green)"' : 'style="color:var(--red)"';
  const sign = v > 0 ? '+' : (v < 0 ? '−' : '');
  return `<td ${cls}>${sign}${hrsFmt(Math.abs(v))}</td>`;
}
const hrsFmt = (n) => (Math.round((Number(n) || 0) * 10) / 10).toLocaleString('en-IN') + ' hr';

// ---- Plan vs Actual with a built-in month selector (user, 2026-08-21) ----
// Tick any months to total just those; none ticked = the full year. The KPI strip,
// the scope caption and the table's total row all recompute from the selection.
function sumComparison(rows) {
  const s = (f) => rows.reduce((a, r) => a + (Number(r[f]) || 0), 0);
  const planRevenue = s('planRevenue'), actualRevenue = s('actualRevenue');
  const planCost = s('planCost'), actualCost = s('actualCost');
  const planGP = s('planGP'), actualGP = s('actualGP');
  const planGM = planRevenue > 0 ? planGP / planRevenue : 0;
  const actualGM = actualRevenue > 0 ? actualGP / actualRevenue : 0;
  return {
    planRevenue, actualRevenue, planCost, actualCost, planGP, actualGP, planGM, actualGM,
    revVariance: actualRevenue - planRevenue,
    gpVariance: actualGP - planGP,
    gmVariance: actualGM - planGM,
  };
}

function setupPlanActual(rows, ytd) {
  // Month scoping is handled by the global Months filter above; the rows passed here are
  // already limited to the selection (user, 2026-09-17).
  state.cmpRows = rows || [];
  state.cmpYtd = ytd;
  renderPlanActual();
}

function renderPlanActual() {
  const rows = state.cmpRows || [];
  // Month scoping now lives in the global Months filter above every report, so the rows
  // handed here are already limited to the selection — total them all (user, 2026-09-17).
  const sel = [];
  const chosen = rows;
  const tot = sumComparison(chosen);

  const gsel = state.dashMonths || [];
  const scopeEl = $('#cmpScope');
  if (scopeEl) scopeEl.textContent = gsel.length
    ? `Totals for ${gsel.length} selected month${gsel.length > 1 ? 's' : ''}: ${gsel.join(', ')}`
    : 'Totals across all months with data — use the Months filter above to narrow every report.';

  // KPI strip (reflects the current selection)
  const k = (label, plan, actual, vr, asPct) => {
    const cls = vr >= 0 ? 'up' : 'down';
    const vtxt = asPct ? (vr > 0 ? '+' : '') + (vr * 100).toFixed(1) + '%' : (vr > 0 ? '+' : '') + inr(vr);
    return `<div class="cmp-kpi">
      <div class="label">${label}</div>
      <div class="cmp-two"><span class="plan">Plan ${asPct ? pct(plan) : inr(plan)}</span><span class="act">Actual ${asPct ? gmActual(actual) : inr(actual)}</span></div>
      <div class="cmp-var ${cls}">${vtxt}</div>
    </div>`;
  };
  const kpiEl = $('#cmpKpis');
  if (kpiEl) kpiEl.innerHTML =
    k('Revenue', tot.planRevenue, tot.actualRevenue, tot.revVariance, false) +
    k('Cost', tot.planCost, tot.actualCost, tot.actualCost - tot.planCost, false) +
    k('Margin', tot.planGM, tot.actualGM, tot.gmVariance, true);

  // table — every month row, selected ones highlighted, plus a scope total row
  const hasWc = rows.some((r) => (Number(r.planWc) || 0) || (Number(r.actualWc) || 0));
  const wcHead = hasWc ? ['Plan WC', 'Act WC'] : [];
  const head = ['Month', 'Plan Rev', 'Actual Rev', 'Δ Rev', 'Plan Margin', 'Actual Margin', 'Δ Margin'].concat(wcHead);
  const wcCells = (r) => hasWc ? `<td>${(Number(r.planWc) || 0).toLocaleString('en-IN')}</td><td>${(Number(r.actualWc) || 0).toLocaleString('en-IN')}</td>` : '';
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  const active = rows.filter((r) => r.planRevenue || r.actualRevenue);
  if (!active.length) html += `<tr><td colspan="${head.length}" class="l muted">No entries yet.</td></tr>`;
  const wcTot = { planWc: 0, actualWc: 0 };
  active.forEach((r) => {
    wcTot.planWc += Number(r.planWc) || 0; wcTot.actualWc += Number(r.actualWc) || 0;
    const on = sel.includes(r.month);
    html += `<tr ${rowLink('month', r.month, on ? 'row-sel' : '')}><td class="l sticky-col">${r.month}</td>` +
      `<td>${inr(r.planRevenue)}</td><td>${inr(r.actualRevenue)}</td>${varCell(r.revVariance)}` +
      `<td>${pct(r.planGM)}</td><td>${gmActual(r.actualGM)}</td>${varCell(r.gmVariance, true)}${wcCells(r)}</tr>`;
  });
  if (active.length) {
    const label = sel.length ? `Selected (${sel.length})` : 'Full year';
    // total word count reflects the selected months (chosen rows)
    const chosenWc = { planWc: 0, actualWc: 0 };
    chosen.forEach((r) => { chosenWc.planWc += Number(r.planWc) || 0; chosenWc.actualWc += Number(r.actualWc) || 0; });
    html += `<tr class="row-total"><td class="l sticky-col"><b>${label}</b></td>` +
      `<td>${inr(tot.planRevenue)}</td><td>${inr(tot.actualRevenue)}</td>${varCell(tot.revVariance)}` +
      `<td>${pct(tot.planGM)}</td><td>${gmActual(tot.actualGM)}</td>${varCell(tot.gmVariance, true)}${wcCells(chosenWc)}</tr>`;
  }
  $('#cmpTable').innerHTML = html + '</tbody>';
  wireRowLinks($('#cmpTable'));
}

// ---- Plan vs Actual per customer (user, 2026-08-24) ----
// One row per client (summed across its departments + months), showing planned vs
// actual revenue, cost, gross profit and margin with the variance. Filterable by name.
function setupClientCompare(rows) {
  state.clientCmp = rows || [];
  const search = $('#clientCmpSearch');
  if (search) search.oninput = renderClientCompare;
  renderClientCompare();
}

function renderClientCompare() {
  const q = (($('#clientCmpSearch') && $('#clientCmpSearch').value) || '').trim().toLowerCase();
  const rows = (state.clientCmp || []).filter((r) => !q || String(r.name || '').toLowerCase().includes(q));
  // #17/#3 — show planned/actual word count when any client in scope has some (Content).
  const hasWc = (state.clientCmp || []).some((r) => (Number(r.planWc) || 0) || (Number(r.actualWc) || 0));
  const wcHead = hasWc ? ['Plan WC', 'Act WC'] : [];
  const head = ['Client', 'Plan Rev', 'Actual Rev', 'Δ Rev', 'Plan Cost', 'Actual Cost', 'Plan Margin', 'Actual Margin', 'Δ Margin'].concat(wcHead);
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  if (!rows.length) html += `<tr><td colspan="${head.length}" class="l muted">${(state.clientCmp || []).length ? 'No clients match the filter.' : 'No entries yet.'}</td></tr>`;
  const wcCells = (r) => hasWc ? `<td>${(Number(r.planWc) || 0).toLocaleString('en-IN')}</td><td>${(Number(r.actualWc) || 0).toLocaleString('en-IN')}</td>` : '';
  const t = { planRevenue: 0, actualRevenue: 0, planCost: 0, actualCost: 0, planGP: 0, actualGP: 0, planWc: 0, actualWc: 0 };
  rows.forEach((r) => {
    Object.keys(t).forEach((k) => (t[k] += Number(r[k]) || 0));
    html += `<tr ${rowLink('client', r.name)}><td class="l sticky-col">${esc(r.name)}</td>` +
      `<td>${inr(r.planRevenue)}</td><td>${inr(r.actualRevenue)}</td>${varCell(r.revVariance)}` +
      `${costCell(r.planCost)}${costCell(r.actualCost)}` +
      `<td>${pct(r.planGM)}</td><td>${gmActual(r.actualGM)}</td>${varCell(r.gmVariance, true)}${wcCells(r)}</tr>`;
  });
  if (rows.length) {
    const pGM = t.planRevenue ? t.planGP / t.planRevenue : 0;
    const aGM = t.actualRevenue ? t.actualGP / t.actualRevenue : 0;
    html += `<tr class="row-total"><td class="l sticky-col"><b>Total</b></td>` +
      `<td>${inr(t.planRevenue)}</td><td>${inr(t.actualRevenue)}</td>${varCell(t.actualRevenue - t.planRevenue)}` +
      `${costCell(t.planCost)}${costCell(t.actualCost)}` +
      `<td>${pct(pGM)}</td><td>${gmActual(aGM)}</td>${varCell(aGM - pGM, true)}${wcCells(t)}</tr>`;
  }
  $('#clientCmpTable').innerHTML = html + '</tbody>';
  wireRowLinks($('#clientCmpTable'));
}

// ---- Resources: planned vs actual hours (user, 2026-08-26) ----
// Two scopes: "By client" (booked hours + ₹ cost per client) and "By resource"
// (each person's planned vs actual load, with a link to their Asana assignments).
function setupResources(byClient, byPerson, byDept) {
  state.resByClient = byClient || [];
  state.resByPerson = byPerson || [];
  state.resByDept = byDept || [];
  state.resScope = state.resScope || 'client';
  const seg = $('#resScope');
  if (seg) {
    $$('button', seg).forEach((b) => {
      b.classList.toggle('active', b.dataset.scope === state.resScope);
      b.onclick = () => {
        state.resScope = b.dataset.scope;
        $$('button', seg).forEach((x) => x.classList.toggle('active', x === b));
        renderResources();
      };
    });
  }
  const search = $('#resSearch');
  if (search) search.oninput = renderResources;
  renderResources();
}

function renderResources() {
  const table = $('#resourceTable');
  if (!table) return;
  const scope = state.resScope || 'client';
  const q = (($('#resSearch') && $('#resSearch').value) || '').trim().toLowerCase();

  if (scope === 'dept') {
    // #9 — segregated by department: each department, then the people who booked hours
    // in it, plan vs actual. Search matches a department name or a person's name.
    const depts = (state.resByDept || []).map((d) => ({
      ...d,
      people: d.people.filter((p) => !q || String(p.name || '').toLowerCase().includes(q)),
    })).filter((d) => !q || String(d.dept || '').toLowerCase().includes(q) || d.people.length);
    // Per-department utilisation & benching (user, 2026-10-27): capacity = monthly cap ×
    // months on screen × headcount; utilisation = actual ÷ capacity; benching = idle.
    const head = ['Department / resource', 'Plan hrs', 'Actual hrs', 'Δ hrs', 'Capacity', 'Utilisation', 'Benching hrs', 'Benching %'];
    const cols = head.length;
    let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
    if (!depts.length) html += `<tr><td colspan="${cols}" class="l muted">${(state.resByDept || []).length ? 'Nothing matches the filter.' : 'No resource hours logged yet.'}</td></tr>`;
    let ph = 0, ah = 0, capT = 0, benchT = 0;
    depts.forEach((d) => {
      ph += d.planHours; ah += d.actualHours; capT += (Number(d.capacity) || 0); benchT += (Number(d.benchingHours) || 0);
      const hc = d.headcount != null ? ` <span class="muted small">· ${d.headcount} ${d.headcount === 1 ? 'person' : 'people'}</span>` : '';
      html += `<tr class="dept-head"><td class="l sticky-col"><b>${esc(d.dept || '—')}</b>${hc}</td>` +
        `<td><b>${hrsFmt(d.planHours)}</b></td><td><b>${hrsFmt(d.actualHours)}</b></td>${varHrsCell(d.hoursVariance)}` +
        `<td><b>${hrsFmt(d.capacity)}</b></td><td>${utilCell(d.utilisation)}</td><td>${hrsFmt(d.benchingHours)}</td><td>${pct(d.benchingPct)}</td></tr>`;
      d.people.forEach((p) => {
        html += `<tr><td class="l sticky-col" style="padding-left:26px">${esc(p.name)}</td>` +
          `<td>${hrsFmt(p.planHours)}</td><td>${hrsFmt(p.actualHours)}</td>${varHrsCell(p.hoursVariance)}` +
          `<td>${hrsFmt(p.capacity)}</td><td>${utilCell(p.utilisation)}</td><td>${hrsFmt(p.benchingHours)}</td><td>${pct(p.benchingPct)}</td></tr>`;
      });
    });
    if (depts.length) {
      html += `<tr class="row-total"><td class="l sticky-col"><b>Total</b></td>` +
        `<td>${hrsFmt(ph)}</td><td>${hrsFmt(ah)}</td>${varHrsCell(ah - ph)}` +
        `<td>${hrsFmt(capT)}</td><td>${utilCell(capT ? ah / capT : 0)}</td><td>${hrsFmt(benchT)}</td><td>${pct(capT ? benchT / capT : 0)}</td></tr>`;
    }
    table.innerHTML = html + '</tbody>';
    table.classList.add('no-sort'); // grouped by department — not flat-sortable
    return;
  }
  table.classList.remove('no-sort');

  if (scope === 'client') {
    const rows = (state.resByClient || []).filter((r) => !q || String(r.name || '').toLowerCase().includes(q));
    const head = ['Client', 'Plan hrs', 'Actual hrs', 'Δ hrs', 'Plan cost', 'Actual cost', 'Δ cost'];
    let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
    if (!rows.length) html += `<tr><td colspan="7" class="l muted">${(state.resByClient || []).length ? 'No clients match the filter.' : 'No resource hours logged yet.'}</td></tr>`;
    let ph = 0, ah = 0, pc = 0, ac = 0;
    rows.forEach((r) => {
      ph += r.planHours; ah += r.actualHours; pc += r.planCost; ac += r.actualCost;
      html += `<tr ${rowLink('client', r.name)}><td class="l sticky-col">${esc(r.name)}</td>` +
        `<td>${hrsFmt(r.planHours)}</td><td>${hrsFmt(r.actualHours)}</td>${varHrsCell(r.hoursVariance)}` +
        `<td>${inr(r.planCost)}</td><td>${inr(r.actualCost)}</td>${varCostCell(r.costVariance)}</tr>`;
    });
    if (rows.length) {
      html += `<tr class="row-total"><td class="l sticky-col"><b>Total</b></td>` +
        `<td>${hrsFmt(ph)}</td><td>${hrsFmt(ah)}</td>${varHrsCell(ah - ph)}` +
        `<td>${inr(pc)}</td><td>${inr(ac)}</td>${varCostCell(ac - pc)}</tr>`;
    }
    table.innerHTML = html + '</tbody>';
    wireRowLinks(table);
  } else {
    const rows = (state.resByPerson || []).filter((r) => !q || String(r.name || '').toLowerCase().includes(q));
    const showCat = isSuper();
    // Per-resource load for the months in view (user, 2026-09-17): capacity = monthly
    // cap × months on screen; benching = idle capacity; hours-left = remaining bookable
    // capacity; benching % = idle ÷ capacity. Click a row for a full drill-down.
    const hoursLeftCell = (v) => `<td style="color:var(--${v < 0 ? 'red' : 'muted'})">${v < 0 ? '−' : ''}${hrsFmt(Math.abs(v))}</td>`;
    const head = ['Resource'].concat(showCat ? ['Category'] : [])
      .concat(['Plan hrs', 'Actual hrs', 'Capacity', 'Utilisation', 'Hrs left', 'Benching hrs', 'Benching %', 'Projects', 'Asana']);
    const cols = head.length;
    let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : (i === 1 && showCat ? 'l' : '')}">${h}</th>`).join('') + '</tr></thead><tbody>';
    if (!rows.length) html += `<tr><td colspan="${cols}" class="l muted">${(state.resByPerson || []).length ? 'No resources match the filter.' : 'No resource hours logged yet.'}</td></tr>`;
    let ph = 0, ah = 0, cap = 0, bench = 0;
    rows.forEach((r, idx) => {
      ph += r.planHours; ah += r.actualHours; cap += (Number(r.capacity) || 0); bench += (Number(r.benchingHours) || 0);
      const catCell = showCat
        ? `<td class="l">${r.category ? `<span class="cat-tag cat-${String(r.category).toLowerCase()}">${esc(r.category)}</span>` : ''}</td>`
        : '';
      html += `<tr class="res-person-row" data-idx="${idx}" title="Click for this resource's full breakdown"><td class="l sticky-col">${esc(r.name)}</td>${catCell}` +
        `<td>${hrsFmt(r.planHours)}</td><td>${hrsFmt(r.actualHours)}</td><td>${hrsFmt(r.capacity)}</td>` +
        `<td>${utilCell(r.utilisation)}</td>` +
        hoursLeftCell(Number(r.hoursLeft) || 0) +
        `<td>${hrsFmt(r.benchingHours)}</td><td>${pct(r.benchingPct)}</td>` +
        `<td>${r.projectCount || 0}</td>` +
        `<td><button type="button" class="btn btn-sm btn-ghost res-asana-rep" data-email="${esc(r.email || r.name)}" title="Open Asana assignments for ${esc(r.name)}">📋 Asana</button></td></tr>`;
    });
    if (rows.length) {
      const catTot = showCat ? '<td class="l"></td>' : '';
      const left = cap - ah;
      html += `<tr class="row-total"><td class="l sticky-col"><b>Total</b></td>${catTot}` +
        `<td>${hrsFmt(ph)}</td><td>${hrsFmt(ah)}</td><td>${hrsFmt(cap)}</td>` +
        `<td>${utilCell(cap ? ah / cap : 0)}</td>` +
        hoursLeftCell(left) +
        `<td>${hrsFmt(bench)}</td><td>${pct(cap ? bench / cap : 0)}</td><td></td><td></td></tr>`;
    }
    table.innerHTML = html + '</tbody>';
    // Row click → drill-down modal; the Asana button opens Asana without triggering it.
    $$('.res-person-row', table).forEach((tr) => (tr.onclick = (ev) => {
      if (ev.target.closest('.res-asana-rep')) return;
      openResourceDetail(rows[Number(tr.dataset.idx)]);
    }));
    $$('.res-asana-rep', table).forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); window.open(asanaUrl(b.dataset.email), '_blank', 'noopener'); }));
  }
}

// Resource drill-down (user, 2026-09-17): total hours, utilisation, benching and a
// per-project breakdown (how many hours on each client), all for the months in view.
function openResourceDetail(r) {
  if (!r) return;
  const projects = r.projectList || [];
  const monthsNote = (state.dashMonths || []).length
    ? `${state.dashMonths.length} selected month${state.dashMonths.length > 1 ? 's' : ''}`
    : 'all months with data';
  const stat = (label, val) => `<div class="rd-stat"><div class="rd-label">${label}</div><div class="rd-val">${val}</div></div>`;
  let html = `<p class="muted small">${esc(r.email || '')}${r.category ? ' · ' + esc(r.category) : ''} · scope: ${esc(monthsNote)}</p>`;
  html += '<div class="rd-stats">' +
    stat('Actual hours', hrsFmt(r.actualHours)) +
    stat('Planned hours', hrsFmt(r.planHours)) +
    stat('Capacity', hrsFmt(r.capacity)) +
    stat('Utilisation', utilCell(r.utilisation)) +
    stat('Benching hrs', hrsFmt(r.benchingHours)) +
    stat('Benching %', pct(r.benchingPct)) +
    stat('Hours left', hrsFmt(r.hoursLeft)) +
    stat('Projects', String(r.projectCount || 0)) +
    stat('Months worked', String(r.monthsWorked || 0)) +
    '</div>';
  html += '<h4 style="margin:16px 0 6px">Projects — hours per project</h4>';
  if (!projects.length) {
    html += '<p class="muted small">No project hours booked in this scope.</p>';
  } else {
    html += '<div class="table-scroll"><table class="data"><thead><tr>' +
      '<th class="l">Client</th><th class="l">Department</th><th>Plan hrs</th><th>Actual hrs</th><th>Δ hrs</th>' +
      '</tr></thead><tbody>';
    projects.forEach((p) => {
      const v = p.actualHours - p.planHours;
      const vcol = v <= 0 ? 'var(--green)' : 'var(--red)';
      const sign = v > 0 ? '+' : (v < 0 ? '−' : '');
      html += `<tr><td class="l">${esc(p.client)}</td><td class="l">${esc(p.dept || '—')}</td>` +
        `<td>${hrsFmt(p.planHours)}</td><td>${hrsFmt(p.actualHours)}</td>` +
        `<td style="color:${vcol}">${sign}${hrsFmt(Math.abs(v))}</td></tr>`;
    });
    html += '</tbody></table></div>';
  }
  const wrap = el('div', 'res-detail');
  wrap.innerHTML = html;
  openModalCustom(`${r.name} — resource summary`, wrap);
}

// Utilisation cell: green when comfortably loaded, amber when light, red when > 100%
// (over-booked vs the monthly hour cap).
function utilCell(u) {
  const p = (Number(u) || 0) * 100;
  const col = p > 100 ? 'var(--red)' : p >= 60 ? 'var(--green)' : 'var(--muted)';
  return `<span style="color:${col};font-weight:600">${p.toFixed(0)}%</span>`;
}

// ---- Outsourcing report: internal vs external (user, 2026-09-18) ----
// Internal outsourcing (work one department did for another) is shown both as a cost for
// the paying department and, mirrored, as internal-outsourcing income for the provider
// department. Respects the global month filter. Company-wide for Super / Digital
// Marketing; scoped to their own entries for department logins.
function renderOutsourcingReport(rep) {
  rep = rep || { byDept: [], byClient: [], totals: { external: 0, internal: 0, grand: 0 } };
  const note = $('#outScopeNote');
  if (note) note.innerHTML = (rep.scope === 'own'
    ? 'Your department\'s outsourcing only. '
    : 'Company-wide across every department. ') +
    'Internal = work another JW department delivered for a client (mirrored as that department\'s internal-outsourcing income). External = outside vendors / freelancers.';

  const t = rep.totals || { external: 0, internal: 0, grand: 0 };
  const kpi = (label, value, sub) => `<div class="kpi"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  const okp = $('#outKpis');
  if (okp) okp.innerHTML =
    kpi('Total outsourcing', costSpan(t.grand)) +
    kpi('External', costSpan(t.external)) +
    kpi('Internal', costSpan(t.internal), 'settled between departments');

  // By department: what each department PAID (external + internal) and what it EARNED as
  // an internal provider, with the net.
  const dRows = rep.byDept || [];
  const dHead = ['Department', 'External paid', 'Internal paid', 'Internal income', 'Net (income − paid)'];
  let dh = '<thead><tr>' + dHead.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  if (!dRows.length) dh += `<tr><td colspan="5" class="l muted">No outsourcing logged in this scope.</td></tr>`;
  const dt = { extPaid: 0, intPaid: 0, intIncome: 0 };
  dRows.forEach((r) => {
    dt.extPaid += r.extPaid; dt.intPaid += r.intPaid; dt.intIncome += r.intIncome;
    dh += `<tr><td class="l sticky-col">${esc(deptLabel(r.dept))}</td>` +
      `${costCell(r.extPaid)}${costCell(r.intPaid)}<td style="color:var(--green)">${r.intIncome ? inr(r.intIncome) : '—'}</td>` +
      `${netCell(r.net)}</tr>`;
  });
  if (dRows.length) {
    dh += `<tr class="row-total"><td class="l sticky-col"><b>Total</b></td>` +
      `${costCell(dt.extPaid)}${costCell(dt.intPaid)}<td style="color:var(--green)">${inr(dt.intIncome)}</td>` +
      `${netCell(dt.intIncome - dt.intPaid)}</tr>`;
  }
  const dTable = $('#outDeptTable'); if (dTable) dTable.innerHTML = dh + '</tbody>';

  // By client: external + internal outsourcing cost per client, flagged if Super marked
  // the client as an internal-outsourcing account.
  const cRows = rep.byClient || [];
  const cHead = ['Client', 'External', 'Internal', 'Total'];
  let ch = '<thead><tr>' + cHead.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  if (!cRows.length) ch += `<tr><td colspan="4" class="l muted">No outsourcing logged in this scope.</td></tr>`;
  const ct = { ext: 0, intPaid: 0, total: 0 };
  cRows.forEach((r) => {
    ct.ext += r.ext; ct.intPaid += r.intPaid; ct.total += r.total;
    const flag = r.internal ? ' <span class="out-tag out-internal">internal</span>' : '';
    ch += `<tr ${rowLink('client', r.name)}><td class="l sticky-col">${esc(r.name)}${flag}</td>` +
      `${costCell(r.ext)}${costCell(r.intPaid)}${costCell(r.total)}</tr>`;
  });
  if (cRows.length) {
    ch += `<tr class="row-total"><td class="l sticky-col"><b>Total</b></td>` +
      `${costCell(ct.ext)}${costCell(ct.intPaid)}${costCell(ct.total)}</tr>`;
  }
  const cTable = $('#outClientTable'); if (cTable) { cTable.innerHTML = ch + '</tbody>'; wireRowLinks(cTable); }

  // Internal-outsourcing matrix: rows = department that gave the work (payer),
  // columns = department that delivered it. Diagonal is blank (can't outsource to self).
  renderOutMatrix(rep.matrix);
}

// Matrix of internal outsourcing: who gave work (row) to whom (column). (user, 2026-09-23)
function renderOutMatrix(m) {
  const table = $('#outMatrixTable');
  if (!table) return;
  m = m || { depts: [], rows: [] };
  const depts = m.depts || [];
  const rows = m.rows || [];
  if (!depts.length) { table.innerHTML = '<tbody><tr><td class="l muted">No internal outsourcing logged in this scope.</td></tr></tbody>'; return; }
  let html = '<thead><tr><th class="l sticky-col">Gave ↓ / Delivered →</th>' +
    depts.map((d) => `<th>${esc(deptLabel(d))}</th>`).join('') +
    '<th>Total given</th></tr></thead><tbody>';
  const colTot = depts.map(() => 0);
  let grand = 0;
  rows.forEach((r) => {
    grand += r.total;
    html += `<tr><td class="l sticky-col">${esc(deptLabel(r.dept))}</td>` +
      r.cells.map((c, i) => {
        if (c === null) return '<td class="muted" style="background:var(--panel-2,rgba(128,128,128,.08))">—</td>';
        colTot[i] += c;
        return `<td>${c ? inr(c) : '·'}</td>`;
      }).join('') +
      `${costCell(r.total)}</tr>`;
  });
  html += `<tr class="row-total"><td class="l sticky-col"><b>Total received</b></td>` +
    colTot.map((c) => `<td>${c ? inr(c) : '·'}</td>`).join('') +
    `${costCell(grand)}</tr>`;
  table.innerHTML = html + '</tbody>';
}
// Net internal settlement cell: positive (net provider/earner) green, negative (net payer) red.
function netCell(v) {
  const n = Number(v) || 0;
  const col = n > 0 ? 'var(--green)' : n < 0 ? 'var(--red)' : 'var(--muted)';
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `<td style="color:${col};font-weight:600">${sign}${inr(Math.abs(n))}</td>`;
}

// ---- Tools: budget vs actual monthly spend, per department (user, 2026-08-26) ----
// Built client-side from the tools list + per-department budgets already in bootstrap.
function renderToolsReport() {
  const table = $('#toolReportTable');
  if (!table) return;
  const tools = state.boot.tools || [];
  const budgets = (state.boot && state.boot.toolBudgets) || {};
  const byDept = {};
  tools.filter((t) => t.active !== false).forEach((t) => {
    if (t.common && t.deptCosts && Object.keys(t.deptCosts).length) {
      for (const [d, amt] of Object.entries(t.deptCosts)) byDept[d] = (byDept[d] || 0) + amtInr(amt, t.currency);
    } else {
      const d = t.department || 'General';
      byDept[d] = (byDept[d] || 0) + toolMonthlyInr(t);
    }
  });
  const names = [...new Set([...Object.keys(byDept), ...Object.keys(budgets)])].sort();
  const head = ['Department', 'Monthly budget', 'Actual / mo', 'Δ (budget − actual)', 'Annual budget', 'Annual actual'];
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  if (!names.length) html += `<tr><td colspan="6" class="l muted">No tools or budgets yet.</td></tr>`;
  let tb = 0, ta = 0;
  names.forEach((d) => {
    const budget = Number(budgets[d]) || 0; const actual = byDept[d] || 0; tb += budget; ta += actual;
    const diff = budget - actual; const over = budget > 0 && actual > budget;
    const diffCls = diff >= 0 ? 'style="color:var(--green)"' : 'style="color:var(--red)"';
    html += `<tr><td class="l sticky-col">${esc(d)}</td>` +
      `<td>${budget ? inr(budget) : '—'}</td><td>${inr(actual)}</td>` +
      `<td ${diffCls}>${budget ? ((diff < 0 ? '−' : '') + inr(Math.abs(diff)) + (over ? ' ⚠' : '')) : '—'}</td>` +
      `<td>${budget ? inr(budget * 12) : '—'}</td><td>${inr(actual * 12)}</td></tr>`;
  });
  if (names.length) {
    const td = tb - ta;
    html += `<tr class="row-total"><td class="l sticky-col"><b>Total</b></td>` +
      `<td>${tb ? inr(tb) : '—'}</td><td>${inr(ta)}</td>` +
      `<td style="color:var(--${td >= 0 ? 'green' : 'red'})">${tb ? ((td < 0 ? '−' : '') + inr(Math.abs(td))) : '—'}</td>` +
      `<td>${tb ? inr(tb * 12) : '—'}</td><td>${inr(ta * 12)}</td></tr>`;
  }
  table.innerHTML = html + '</tbody>';
}

function renderKpis(y) {
  const kpi = (label, value, sub) => `<div class="kpi"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  $('#dashKpis').innerHTML =
    kpi('YTD Revenue', inr(y.revenue), '≈ ' + usd(y.revenue)) +
    kpi('YTD Cost', costSpan(y.totalCost), '≈ −' + usd(y.totalCost)) +
    kpi('Margin', gmActual(y.gm)) +
    kpi('Active accounts', y.activeAccounts) +
    kpi('✅ / ⚠️ / 🔴', `${y.healthy} / ${y.review} / ${y.atrisk}`);
}
function statusPill(s) {
  const name = { healthy: '✅ Healthy', review: '⚠️ Review', atrisk: '🔴 At Risk', none: '—' }[s] || '—';
  return `<span class="pill ${s}">${name}</span>`;
}
function renderMonthly(rows) {
  const head = ['Month', 'Revenue', 'Manpower', 'Outsource', 'Tool', 'Total Cost', 'Margin', 'Active', '✅', '⚠️', '🔴'];
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  const t = { revenue: 0, manpower: 0, outsourcing: 0, toolShare: 0, totalCost: 0, grossProfit: 0 };
  rows.forEach((r) => {
    Object.keys(t).forEach((k) => (t[k] += Number(r[k]) || 0));
    html += `<tr ${rowLink('month', r.month)}><td class="l">${r.month}</td><td>${inrUsd(r.revenue)}</td>${costCell(r.manpower)}${costCell(r.outsourcing)}${costCell(r.toolShare)}${costCell(r.totalCost)}<td>${gmActual(r.gm)}</td><td>${r.activeAccounts}</td><td>${r.healthy}</td><td>${r.review}</td><td>${r.atrisk}</td></tr>`;
  });
  if (rows.length) {
    const tgm = t.revenue ? t.grossProfit / t.revenue : 0;
    html += `<tr class="row-total"><td class="l"><b>Total</b></td><td>${inrUsd(t.revenue)}</td>${costCell(t.manpower)}${costCell(t.outsourcing)}${costCell(t.toolShare)}${costCell(t.totalCost)}<td>${gmActual(tgm)}</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>`;
  }
  $('#monthlyTable').innerHTML = html + '</tbody>';
  wireRowLinks($('#monthlyTable'));
}

function renderWings(rows) {
  const head = ['Department', 'Revenue', 'Total Cost', 'Margin', 'Status'];
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  const t = { revenue: 0, totalCost: 0, grossProfit: 0 };
  rows.forEach((r) => {
    Object.keys(t).forEach((k) => (t[k] += Number(r[k]) || 0));
    html += `<tr><td class="l">${r.wing}</td><td>${inrUsd(r.revenue)}</td>${costCell(r.totalCost)}<td>${gmActual(r.gm)}</td><td>${statusPill(r.status)}</td></tr>`;
  });
  if (rows.length) {
    const tgm = t.revenue ? t.grossProfit / t.revenue : 0;
    html += `<tr class="row-total"><td class="l"><b>Total</b></td><td>${inrUsd(t.revenue)}</td>${costCell(t.totalCost)}<td>${gmActual(tgm)}</td><td></td></tr>`;
  }
  $('#wingTable').innerHTML = html + '</tbody>';
}
// Ranking (the last "top revenue" report) with a department + name filter.
function setupRanking(rows) {
  state.rankRows = rows || [];
  const sel = $('#rankWingFilter');
  if (sel) {
    const wings = [...new Set(state.rankRows.map((r) => r.wing).filter(Boolean))].sort();
    const cur = sel.value;
    sel.innerHTML = '<option value="">All departments</option>' +
      wings.map((w) => `<option value="${esc(w)}">${esc(w)}</option>`).join('');
    if (wings.includes(cur)) sel.value = cur;
    sel.onchange = renderRanking;
  }
  const search = $('#rankSearch');
  if (search) search.oninput = renderRanking;
  renderRanking();
}

function renderRanking() {
  const wing = ($('#rankWingFilter') && $('#rankWingFilter').value) || '';
  const q = (($('#rankSearch') && $('#rankSearch').value) || '').trim().toLowerCase();
  const rows = (state.rankRows || []).filter((r) =>
    (!wing || r.wing === wing) && (!q || String(r.name || '').toLowerCase().includes(q)));

  const head = ['#', 'Account', 'Department', 'Revenue', 'Total Cost', 'Margin', 'Target', 'Variance', 'Status'];
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 1 || i === 2 ? 'l' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  if (!rows.length) html += `<tr><td colspan="9" class="l muted">${(state.rankRows || []).length ? 'No accounts match the filter.' : 'No entries yet — use the Update tab.'}</td></tr>`;
  const t = { revenue: 0, totalCost: 0, grossProfit: 0 };
  rows.forEach((r, i) => {
    Object.keys(t).forEach((k) => (t[k] += Number(r[k]) || 0));
    const vClass = r.variance >= 0 ? 'style="color:var(--green)"' : 'style="color:var(--red)"';
    html += `<tr ${rowLink('client', r.name)}><td class="l">${i + 1}</td><td class="l">${esc(r.name)}</td><td class="l">${esc(r.wing) || '—'}</td><td>${inrUsd(r.revenue)}</td>${costCell(r.totalCost)}<td>${gmActual(r.gm)}</td><td>${pct(r.budgetGM)}</td><td ${vClass}>${(r.variance * 100).toFixed(1)}%</td><td>${statusPill(r.status)}</td></tr>`;
  });
  if (rows.length) {
    const tgm = t.revenue ? t.grossProfit / t.revenue : 0;
    html += `<tr class="row-total"><td class="l"></td><td class="l"><b>Total</b></td><td class="l"></td><td>${inrUsd(t.revenue)}</td>${costCell(t.totalCost)}<td>${gmActual(tgm)}</td><td>—</td><td>—</td><td></td></tr>`;
  }
  $('#rankTable').innerHTML = html + '</tbody>';
  wireRowLinks($('#rankTable'));
}

// ================= DRILL-DOWN DETAIL VIEW (opens in its own tab) =================
// Reached only via ?view=detail&type=…&key=… (the 🔍 buttons in Reports). Shows every
// entry behind a month or a client — Plan and Actual side by side, with the resources,
// outsourcing and notes that make up each figure (user, 2026-08-24).
function maybeOpenDetail() {
  const p = new URLSearchParams(location.search);
  if (p.get('view') !== 'detail') return false;
  const type = p.get('type') === 'client' ? 'client' : 'month';
  const key = p.get('key') || '';
  if (p.get('dept') && state.roleInfo && state.roleInfo.canSwitchDept) {
    state.activeDepts = p.get('dept').split(',').map((x) => x.trim()).filter(Boolean);
  }
  state.detailMonths = (p.get('months') || '').split(',').map((x) => x.trim()).filter(Boolean);
  switchView('detail');
  loadDetail(type, key);
  return true;
}

async function loadDetail(type, key) {
  const host = $('#detailBody');
  $('#detailTitle').textContent = (type === 'client' ? 'Client · ' : 'Month · ') + key;
  document.title = `${type === 'client' ? 'Client' : 'Month'} · ${key} — BNGM`;
  host.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const months = (state.detailMonths || []);
    let path = `/detail?type=${encodeURIComponent(type)}&key=${encodeURIComponent(key)}`;
    if (months.length) path += `&months=${encodeURIComponent(months.join(','))}`;
    const d = await api(withDept(path));
    renderDetail(d);
  } catch (e) { host.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

function renderDetail(d) {
  const host = $('#detailBody');
  const p = d.planTotals || {}, a = d.actualTotals || {};
  const k = (label, plan, actual, asPct, cost) => {
    const vr = (Number(actual) || 0) - (Number(plan) || 0);
    const cls = (cost ? -vr : vr) >= 0 ? 'up' : 'down';
    const fmt = (v) => asPct ? pct(v) : inr(v);
    const vtxt = asPct ? (vr > 0 ? '+' : '') + (vr * 100).toFixed(1) + '%' : (vr > 0 ? '+' : '') + inr(vr);
    return `<div class="cmp-kpi">
      <div class="label">${label}</div>
      <div class="cmp-two"><span class="plan">Plan ${fmt(plan)}</span><span class="act">Actual ${asPct ? gmActual(actual) : fmt(actual)}</span></div>
      <div class="cmp-var ${cls}">${vtxt}</div>
    </div>`;
  };
  // #17 — word count is shown for Content entries only. Sum it across the items here.
  const hasContent = (d.items || []).some((it) => it.wing === 'Content Creation');
  const wcPlanTotal = (d.items || []).reduce((s, it) => s + (Number(it.wcPlanned) || 0), 0);
  const wcActTotal = (d.items || []).reduce((s, it) => s + (Number(it.wcDelivered) || 0), 0);
  const wcKpi = hasContent ? `<div class="cmp-kpi">
      <div class="label">Word count</div>
      <div class="cmp-two"><span class="plan">Plan ${wcPlanTotal.toLocaleString('en-IN')}</span><span class="act">Actual ${wcActTotal.toLocaleString('en-IN')}</span></div>
      <div class="cmp-var ${wcActTotal - wcPlanTotal >= 0 ? 'up' : 'down'}">${(wcActTotal - wcPlanTotal >= 0 ? '+' : '') + (wcActTotal - wcPlanTotal).toLocaleString('en-IN')}</div>
    </div>` : '';
  const totals = `<div class="cmp-row">
    ${k('Revenue', p.revenue, a.revenue, false)}
    ${k('Total cost', p.totalCost, a.totalCost, false, true)}
    ${k('Margin', p.gm, a.gm, true)}
    ${wcKpi}
  </div>`;

  if (!d.items || !d.items.length) {
    host.innerHTML = totals + '<p class="muted" style="margin-top:16px">No entries recorded here yet.</p>';
    return;
  }

  // Row/column table (user, 2026-08-26): one row per entry with the first column
  // (month or client) pinned. Each row expands (▸) to show the resources, outsourcing
  // and notes behind it, Plan vs Actual.
  const firstLabel = d.type === 'client' ? 'Month · Dept' : 'Client · Dept';
  const head = [firstLabel, 'Plan Rev', 'Act Rev', 'Plan Cost', 'Act Cost', 'Plan Margin', 'Act Margin']
    .concat(hasContent ? ['Plan WC', 'Act WC'] : []);
  const cols = head.length;
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i === 0 ? 'l sticky-col' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  const wcCells = (it) => hasContent
    ? `<td>${it.wing === 'Content Creation' ? (Number(it.wcPlanned) || 0).toLocaleString('en-IN') : '—'}</td><td>${it.wing === 'Content Creation' ? (Number(it.wcDelivered) || 0).toLocaleString('en-IN') : '—'}</td>`
    : '';
  // Can this login edit? Read-only roles (e.g. Admin) can still drill down but the
  // Update screen is hidden for them, so the click-to-edit loop is offered only when
  // they can actually edit (user, 2026-12-29).
  const canEdit = !(state.roleInfo && state.roleInfo.readOnly);
  d.items.forEach((it, idx) => {
    const first = d.type === 'client' ? `${esc(it.month)} · ${esc(it.wing || '—')}` : `${esc(it.name)} · ${esc(it.wing || '—')}`;
    const pp = it.plan || {}, aa = it.actual || {};
    const editAttrs = canEdit
      ? ` d-editable" data-eidx="${idx}" title="Click to open ${esc(it.name)} · ${esc(it.wing || '—')} · ${esc(it.month)} in Update"`
      : '"';
    const editHint = canEdit ? ' <span class="d-edit-hint" aria-hidden="true">✏️ edit</span>' : '';
    html += `<tr class="d-main${editAttrs}><td class="l sticky-col"><button type="button" class="d-exp" data-idx="${idx}" title="Show resources, outsourcing & notes">▸</button> ${first}${editHint}</td>` +
      `<td>${inr(pp.revenue)}</td><td>${inr(aa.revenue)}</td>` +
      `${costCell(pp.totalCost)}${costCell(aa.totalCost)}` +
      `<td>${pct(pp.gm)}</td><td>${gmActual(aa.gm)}</td>${wcCells(it)}</tr>`;
    html += `<tr class="d-sub hidden" data-sub="${idx}"><td colspan="${cols}" class="l">${detailSub(it)}</td></tr>`;
  });
  html += `<tr class="row-total"><td class="l sticky-col"><b>Total</b></td>` +
    `<td>${inr(p.revenue)}</td><td>${inr(a.revenue)}</td>` +
    `${costCell(p.totalCost)}${costCell(a.totalCost)}` +
    `<td>${pct(p.gm)}</td><td>${gmActual(a.gm)}</td>` +
    `${hasContent ? `<td>${wcPlanTotal.toLocaleString('en-IN')}</td><td>${wcActTotal.toLocaleString('en-IN')}</td>` : ''}</tr>`;

  host.innerHTML = totals + `<div class="table-scroll glass" style="margin-top:16px"><table class="data detail-table">${html}</tbody></table></div>`;
  $$('.d-exp', host).forEach((b) => (b.onclick = (ev) => {
    ev.stopPropagation(); // the ▸ toggle must not trigger the row's click-to-edit
    const sub = host.querySelector(`tr[data-sub="${b.dataset.idx}"]`);
    if (!sub) return;
    const open = sub.classList.toggle('hidden') === false;
    b.textContent = open ? '▾' : '▸';
  }));
  // Close the drill-down loop (user, 2026-12-29): clicking an entry row jumps straight to
  // the Update screen for that exact client · department · month, so any figure behind
  // any report can be edited from wherever you drilled in from.
  $$('tr.d-editable', host).forEach((tr) => (tr.onclick = () => {
    editEntryFromDetail(d.items[Number(tr.dataset.eidx)]);
  }));
}

// Jump from a drill-down row to the Update screen for that client · department · month.
// Reuses reopenSaved, which rebuilds the entry header and loads the entry. Defaults to the
// Actual view — the figure you clicked. Works in the detail tab because it is a full app.
function editEntryFromDetail(it) {
  if (!it) return;
  if (state.roleInfo && state.roleInfo.readOnly) {
    toast('This login is read-only — editing is disabled.');
    return;
  }
  reopenSaved({ name: it.name, accountId: it.accountId, wing: it.wing, month: it.month, mode: 'actual' });
}

// The plan-vs-actual breakdown (resources / outsourcing / notes) shown under an
// expanded detail row.
function detailSub(it) {
  const resList = (arr) => (arr && arr.length)
    ? arr.map((r) => `<div class="pr-line"><span>${esc(r.name)}${(isSuper() && r.category) ? ` <span class="cat-tag cat-${String(r.category).toLowerCase()}">${esc(r.category)}</span>` : ''}</span><span class="val">${r.hours} hr</span></div>`).join('')
    : '<div class="muted small">None</div>';
  const outList = (arr) => (arr && arr.length)
    ? arr.map((o) => `<div class="pr-line"><span>${esc(outLineText(o))}</span><span class="val">${inr(o.cost)}</span></div>`).join('')
    : '<div class="muted small">None</div>';
  const notes = (t) => t ? `<div class="d-notes">${esc(t)}</div>` : '<div class="muted small">—</div>';
  return `<div class="dc-cols">
    <div class="dc-col">
      <div class="pr-sub">Planned resources</div>${resList(it.resourcesPlan)}
      <div class="pr-sub">Planned outsourcing</div>${outList(it.outsourcingPlan)}
      <div class="pr-sub">Planned notes</div>${notes(it.notesPlan)}
    </div>
    <div class="dc-col">
      <div class="pr-sub">Actual resources</div>${resList(it.resourcesActual)}
      <div class="pr-sub">Actual outsourcing</div>${outList(it.outsourcingActual)}
      <div class="pr-sub">Actual notes</div>${notes(it.notesActual)}
    </div>
  </div>`;
}

// ================= TOOLS (table + cumulative panel) =================
$('#addToolBtn').addEventListener('click', () => editTool(null));

function amtInr(amount, currency) {
  const c = Number(amount) || 0;
  return currency === 'INR' ? c : c * fxRate();
}
function toolMonthlyInr(t) {
  // #15 — non-common tools multiply their unit cost by quantity (e.g. 3 seats).
  // Common tools' cost is already the sum of their per-department split.
  const q = t.common ? 1 : Math.max(1, Number(t.quantity) || 1);
  return amtInr(t.cost, t.currency) * q;
}
// Human-readable per-department split for a common tool (used as a tooltip).
function commonSplitLabel(t) {
  const dc = (t && t.deptCosts) || {};
  const parts = Object.entries(dc).map(([d, amt]) => `${d}: ${inr(amtInr(amt, t.currency))}`);
  return parts.length ? 'Split — ' + parts.join(', ') : 'Common (no split set)';
}
// Compact per-department split shown under a common tool's cost (user, 2026-12-30).
// Figures come from the stored deptCosts (which the server derives from the fixed
// COMMON_SPLIT); percentages are shown alongside so the rule is visible at a glance.
function commonSplitInline(t) {
  const total = toolMonthlyInr(t);
  if (total <= 0) return '';
  const rows = splitCommonCost(amtInr(t.cost, t.currency)).filter((r) => r.amt > 0).map((r) =>
    `<div class="cs-row"><span>${esc(deptLabel(r.dept))}</span><span>${inr(r.amt)} <em>${Math.round(r.pct * 100)}%</em></span></div>`).join('');
  return `<div class="common-split">${rows}</div>`;
}
// Wire the Tools view filter controls once (status seg, department & sort selects).
function wireToolFilters() {
  const seg = $('#toolStatusFilter');
  if (seg && !seg._wired) {
    seg._wired = true;
    $$('#toolStatusFilter button').forEach((b) => (b.onclick = () => { state.toolStatus = b.dataset.st || 'all'; renderTools(); }));
  }
  const dept = $('#toolDeptFilter');
  if (dept && !dept._wired) { dept._wired = true; dept.onchange = () => { state.toolDept = dept.value; renderTools(); }; }
  const sortSel = $('#toolSortSel');
  if (sortSel && !sortSel._wired) { sortSel._wired = true; sortSel.onchange = () => { state.toolSort = sortSel.value; renderTools(); }; }
}
function monthsElapsed(startDate, endDate) {
  if (!startDate) return 0;
  const s = new Date(startDate + 'T00:00:00');
  const e = endDate ? new Date(endDate + 'T00:00:00') : new Date();
  if (isNaN(s) || e < s) return 0;
  let m = (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
  if (e.getDate() >= s.getDate()) m += 1; // count the current partial month
  return Math.max(0, m);
}
function toolSpentToDate(t) {
  const end = t.active === false ? t.stopDate : '';
  return toolMonthlyInr(t) * monthsElapsed(t.startDate, end);
}

// A department can edit/stop only its OWN (non-shared) tool; Super manages everything
// and is the only role shown a Delete action, so no department can remove another's data.
function canEditToolRow(t) {
  if (state.roleInfo.canManageTools) return true;
  if (!state.roleInfo.canAddTools || t.common) return false;
  return (state.boot.wings || []).includes(t.department);
}

function renderTools() {
  const all = state.boot.tools || [];
  const canAdd = state.roleInfo.canAddTools || state.roleInfo.canManageTools;
  const canDelete = state.roleInfo.canManageTools;
  const canEdit = canAdd; // header/empty-state hint: any adder gets an actions column
  const tbody = $('#toolsTable');
  // #7 — wire the search box (idempotent) and filter by name / description / department.
  const searchEl = $('#toolSearch');
  if (searchEl && !searchEl._wired) { searchEl._wired = true; searchEl.oninput = () => { state.toolQuery = searchEl.value; renderTools(); }; }

  // ---- tool filters & sort (user, 2026-12-30) ----
  // Status segmented control (All / Active / Switched off), a department picker and a
  // cost sort. Switched-off tools always sink below active ones; the sort then orders
  // each group. Controls are wired once and re-render on change.
  wireToolFilters();
  const status = state.toolStatus || 'all';
  const sort = state.toolSort || 'default';
  const q = (state.toolQuery || '').trim().toLowerCase();

  // Department options reflect every department that actually owns a tool. A stale
  // selection (its last tool removed) falls back to "All departments".
  const deptNames = [...new Set(all.map((t) => (t.common ? 'All departments' : (t.department || 'General'))))].sort();
  if (state.toolDept && !deptNames.includes(state.toolDept)) state.toolDept = '';
  const deptF = state.toolDept || '';
  const deptSelEl = $('#toolDeptFilter');
  if (deptSelEl) {
    const want = `<option value="">All departments</option>` +
      deptNames.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    if (deptSelEl._opts !== want) { deptSelEl._opts = want; deptSelEl.innerHTML = want; }
    deptSelEl.value = deptF;
  }
  $$('#toolStatusFilter button').forEach((b) => b.classList.toggle('active', (b.dataset.st || 'all') === status));
  const sortSelEl = $('#toolSortSel'); if (sortSelEl) sortSelEl.value = sort;

  let tools = all.filter((t) => {
    const stopped = t.active === false;
    if (status === 'active' && stopped) return false;
    if (status === 'stopped' && !stopped) return false;
    const dName = t.common ? 'All departments' : (t.department || 'General');
    if (deptF && dName !== deptF) return false;
    if (q && !(
      String(t.name || '').toLowerCase().includes(q) ||
      String(t.description || '').toLowerCase().includes(q) ||
      String(t.common ? 'common all departments shared' : (t.department || '')).toLowerCase().includes(q))) return false;
    return true;
  });
  // Active first, switched-off last; then the chosen cost order (stable otherwise).
  tools = tools.map((t, i) => ({ t, i })).sort((a, b) => {
    const sa = a.t.active === false ? 1 : 0, sb = b.t.active === false ? 1 : 0;
    if (sa !== sb) return sa - sb;
    if (sort === 'costDesc') return toolMonthlyInr(b.t) - toolMonthlyInr(a.t);
    if (sort === 'costAsc') return toolMonthlyInr(a.t) - toolMonthlyInr(b.t);
    return a.i - b.i;
  }).map((x) => x.t);

  if (!all.length) {
    tbody.innerHTML = `<tbody><tr><td colspan="7" class="l muted">No tools yet.${canEdit ? ' Use “+ New tool”.' : ''}</td></tr></tbody>`;
    $('#toolsCumulative').innerHTML = '';
    return;
  }
  const head = ['Tool', 'Dept', 'Cost / mo', 'Started', 'Status', 'Spent to date', canEdit ? '' : ''];
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i < 2 ? 'l' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  if (!tools.length) html += `<tr><td colspan="7" class="l muted">No tools match the current filters.</td></tr>`;
  tools.forEach((t) => {
    const qty = t.common ? 1 : Math.max(1, Number(t.quantity) || 1);
    const unit = Number(t.cost) || 0;
    const unitTxt = !unit ? 'Free'
      : t.currency === 'INR' ? `${inrUsd(unit)}` : `<span class="inr-cell" title="≈ ${inr(unit * fxRate())}">$${unit.toLocaleString('en-US')}<span class="usd">≈ ${inr(unit * fxRate())}</span></span>`;
    // With a quantity > 1, show "unit × N" and the resulting monthly total. A common
    // tool shows its total plus the fixed per-department split underneath.
    const costTxt = t.common
      ? `${unitTxt}<span class="per">/mo</span>${commonSplitInline(t)}`
      : qty > 1
      ? `${unitTxt} × ${qty}<div class="muted small">${inr(toolMonthlyInr(t))}/mo</div>`
      : `${unitTxt}<span class="per">/mo</span>`;
    const stopped = t.active === false;
    const statusTxt = stopped ? `<span class="pill atrisk">■ Stopped</span>` : `<span class="pill healthy">▶ Active</span>`;
    html += `<tr class="tool-row ${stopped ? 'tool-stopped' : ''}" data-id="${t.id}">
      <td class="l"><b>${esc(t.name)}</b>${t.common ? ` <span class="muted small">(shared)</span>` : (qty > 1 ? ` <span class="muted small">×${qty}</span>` : '')}${t.description ? `<div class="muted small">${esc(t.description)}</div>` : ''}${t.why ? `<div class="why-inline">Why: ${esc(t.why)}</div>` : ''}</td>
      <td class="l">${t.common ? `<span class="tag-common" title="${esc(commonSplitLabel(t))}">All departments</span>` : esc(t.department || '')}</td>
      <td>${costTxt}</td>
      <td>${t.startDate || '—'}${stopped && t.stopDate ? `<div class="muted small">stopped ${t.stopDate}</div>` : ''}</td>
      <td>${statusTxt}</td>
      <td>${inr(toolSpentToDate(t))}</td>
      ${canEdit ? `<td class="tool-actions-cell">${canEditToolRow(t) ? `
        <button class="btn btn-sm tool-stop" data-id="${t.id}">${stopped ? 'Resume' : 'Stop'}</button>
        <button class="btn btn-sm edit-tool" data-id="${t.id}">Edit</button>
        <button class="btn btn-sm tool-copy" data-id="${t.id}" title="Make an editable copy">Copy</button>${canDelete ? `
        <button class="btn btn-sm btn-danger del-tool" data-id="${t.id}">Del</button>` : ''}` : ''}
      </td>` : '<td></td>'}
    </tr>`;
  });
  tbody.innerHTML = html + '</tbody>';
  $$('.edit-tool').forEach((b) => (b.onclick = () => editTool(Number(b.dataset.id))));
  $$('.del-tool').forEach((b) => (b.onclick = () => deleteTool(Number(b.dataset.id))));
  $$('.tool-stop').forEach((b) => (b.onclick = () => toggleToolActive(Number(b.dataset.id))));
  $$('.tool-copy').forEach((b) => (b.onclick = () => duplicateTool(Number(b.dataset.id))));
  // #15 — right-click a tool row for a "Make a copy" (+ edit/delete) context menu.
  // Only offered on rows the role may edit; Delete only for Super.
  if (canEdit) {
    $$('#toolsTable tr.tool-row').forEach((tr) => (tr.oncontextmenu = (e) => {
      const id = Number(tr.dataset.id);
      const t = (state.boot.tools || []).find((x) => x.id === id);
      if (!t || !canEditToolRow(t)) return; // fall through to the native menu
      e.preventDefault();
      const stopped = t && t.active === false;
      const items = [
        { label: '📄 Make a copy', fn: () => duplicateTool(id) },
        { label: '✎ Edit', fn: () => editTool(id) },
        { label: stopped ? '▶ Resume' : '■ Stop', fn: () => toggleToolActive(id) },
      ];
      if (canDelete) items.push({ label: '🗑 Delete', danger: true, fn: () => deleteTool(id) });
      showContextMenu(e.clientX, e.clientY, items);
    }));
  }

  // Keep the side summary in step with the table: when a search/department filter is
  // applied, the spend summary reflects the same filtered tools (user, 2026-12-29).
  renderToolsCumulative(tools);
}

// #15 — open the tool editor pre-filled with a copy of an existing tool (saved as new).
function duplicateTool(id) {
  const t = (state.boot.tools || []).find((x) => x.id === id);
  if (!t) return;
  const copy = JSON.parse(JSON.stringify(t));
  delete copy.id;
  copy.name = (t.name || 'Tool') + ' (copy)';
  editTool(null, copy);
}

// Lightweight floating context menu (used by the Tools right-click). One at a time.
function showContextMenu(x, y, items) {
  const old = $('#ctxMenu'); if (old) old.remove();
  const menu = el('div', 'ctx-menu'); menu.id = 'ctxMenu';
  items.forEach((it) => {
    const b = el('button', 'ctx-item' + (it.danger ? ' danger' : ''), it.label);
    b.type = 'button';
    b.onclick = () => { menu.remove(); it.fn(); };
    menu.appendChild(b);
  });
  document.body.appendChild(menu);
  // Keep the menu on-screen.
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.min(x, window.innerWidth - r.width - 8) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - r.height - 8) + 'px';
  const close = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('mousedown', close); document.removeEventListener('scroll', close, true); } };
  setTimeout(() => { document.addEventListener('mousedown', close); document.addEventListener('scroll', close, true); }, 0);
}

function renderToolsCumulative(tools) {
  const activeTools = tools.filter((t) => t.active !== false);
  const stoppedTools = tools.filter((t) => t.active === false);
  const monthlyActive = activeTools.reduce((s, t) => s + toolMonthlyInr(t), 0);
  const spentAll = tools.reduce((s, t) => s + toolSpentToDate(t), 0);
  const dates = tools.map((t) => t.startDate).filter(Boolean).sort();
  const since = dates[0] || '—';

  // per-department monthly (active only). Common tools spread their cost across the
  // departments named in their per-department split (user, 2026-08-21).
  const byDept = {};
  activeTools.forEach((t) => {
    if (t.common && t.deptCosts && Object.keys(t.deptCosts).length) {
      for (const [d, amt] of Object.entries(t.deptCosts)) byDept[d] = (byDept[d] || 0) + amtInr(amt, t.currency);
    } else {
      const d = t.department || 'General';
      byDept[d] = (byDept[d] || 0) + toolMonthlyInr(t);
    }
  });
  const budgets = (state.boot && state.boot.toolBudgets) || {};
  // every department that has either spend or an allocated budget
  const deptNames = [...new Set([...Object.keys(byDept), ...Object.keys(budgets)])];
  const deptRows = deptNames
    .map((d) => ({ d, spend: byDept[d] || 0, budget: Number(budgets[d]) || 0 }))
    .sort((a, b) => (b.budget || b.spend) - (a.budget || a.spend))
    .map(({ d, spend, budget }) => {
      const over = budget > 0 && spend > budget;
      const budgetTxt = budget > 0
        ? `<span class="tb-budget ${over ? 'over' : 'ok'}">${inr(spend)} / ${inr(budget)}${over ? ' ⚠' : ''}</span>`
        : `<span class="val">${inr(spend)}</span>`;
      return `<div class="prow"><span>${esc(d)}</span>${budgetTxt}</div>`;
    }).join('');

  const totalBudget = Object.values(budgets).reduce((s, v) => s + (Number(v) || 0), 0);

  const stat = (label, val, sub) => `<div class="cum-stat"><div class="label">${label}</div><div class="value">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  $('#toolsCumulative').innerHTML = `
    <h3>Spend summary</h3>
    ${stat('Active tools', activeTools.length, stoppedTools.length ? stoppedTools.length + ' stopped' : '')}
    ${stat('Monthly recurring', inr(monthlyActive), '≈ ' + usd(monthlyActive))}
    ${stat('Spent to date', inr(spentAll), 'since ' + since)}
    ${stat('Annualised', inr(monthlyActive * 12), '≈ ' + usd(monthlyActive * 12))}
    ${totalBudget > 0 ? stat('Monthly budget', inr(totalBudget), monthlyActive > totalBudget ? 'over by ' + inr(monthlyActive - totalBudget) : inr(totalBudget - monthlyActive) + ' left') : ''}
    ${deptRows ? `<h3 style="margin-top:16px">Monthly by department${totalBudget > 0 ? ' <span class="muted small">(spend / budget)</span>' : ''}</h3><div class="cum-list">${deptRows}</div>` : ''}
    <p class="muted small" style="margin-top:12px">Spend to date = monthly cost × months since start (until stop date for stopped tools). Shared tools are split across departments by fixed shares (Content 33%, SEO 33%, SMM 14%, Web Dev 10%, Perf. Mktg 5%, Guest Posting 5%). Budgets are set by Super Admin under Assumptions.</p>`;
}

async function toggleToolActive(id) {
  const t = (state.boot.tools || []).find((x) => x.id === id);
  if (!t) return;
  const nowStop = t.active !== false; // currently active → stopping
  const payload = { active: !nowStop };
  if (nowStop) payload.stopDate = new Date().toISOString().slice(0, 10);
  await api('/tools/' + id, { method: 'PUT', body: JSON.stringify(payload) });
  state.boot.tools = await api(withDept('/tools'));
  renderTools();
  toast(nowStop ? 'Tool stopped' : 'Tool resumed');
}

// Tool editor. `id` edits an existing tool; `copyFrom` (with id null) pre-fills a
// duplicate saved as a new tool (#15). Department "All departments" IS the shared /
// common tool, whose cost is split per department (#16 — "General" was removed).
function editTool(id, copyFrom) {
  const ALL = 'All departments';
  // Only Super may create a shared ("All departments") tool whose cost is split per
  // department; a department picks from its own wings only.
  const canCommon = isSuper();
  const t = id ? (state.boot.tools || []).find((x) => x.id === id) : (copyFrom || null);
  const wings = state.boot.wings || [];
  const curDept = t ? (t.common ? ALL : (t.department || wings[0] || ALL)) : (wings[0] || ALL);
  const deptChoices = canCommon ? [...wings, ALL] : [...wings];
  const deptOpts = [...new Set([curDept, ...deptChoices])]
    .map((d) => `<option value="${esc(d)}" ${d === curDept ? 'selected' : ''}>${esc(d)}</option>`).join('');
  const qty = t && !t.common ? Math.max(1, Number(t.quantity) || 1) : 1;
  const initCost = t ? (Number(t.cost) || 0) : '';
  const body = el('div');
  body.innerHTML = `
    <label class="field"><span>Tool name</span><input id="t_name" value="${t ? esc(t.name) : ''}" placeholder="e.g. Ahrefs" /></label>
    <label class="field"><span>What is it?</span><textarea id="t_desc" rows="2" placeholder="Short description">${t ? esc(t.description) : ''}</textarea></label>
    <div class="field-row">
      <label class="field"><span>Department</span><select id="t_dept">${deptOpts}</select></label>
      <label class="field"><span>Currency</span>
        <select id="t_cur">
          <option value="INR" ${!t || t.currency !== 'USD' ? 'selected' : ''}>INR (₹)</option>
          <option value="USD" ${t && t.currency === 'USD' ? 'selected' : ''}>USD ($)</option>
        </select>
      </label>
    </div>
    ${canCommon ? `<span class="muted small" style="display:block;margin:-6px 0 10px">Pick <b>All departments</b> for a shared tool — its total cost is split automatically by the fixed department shares shown below.</span>` : ''}
    <div class="field-row" id="t_costRow">
      <label class="field" id="t_costWrap"><span id="t_costLabel">Cost / month (per unit)</span><input id="t_cost" type="number" min="0" step="0.01" value="${initCost}" placeholder="0" /></label>
      <label class="field" id="t_qtyWrap"><span>Quantity</span><input id="t_qty" type="number" min="1" step="1" value="${qty}" /></label>
    </div>
    <div class="muted small" id="t_costTotal" style="margin:-6px 0 12px"></div>
    <div class="field-row">
      <label class="field"><span>Start date</span><input id="t_start" type="date" value="${t ? (t.startDate || '') : ''}" /></label>
      <label class="field"><span>Stop date (optional)</span><input id="t_stop" type="date" value="${t ? (t.stopDate || '') : ''}" /></label>
    </div>
    <div class="field" id="t_splitWrap" style="display:none">
      <span>Automatic split by department (fixed shares)</span>
      <div id="t_splitPreview" class="split-preview"></div>
    </div>
    <label class="field"><span>Why is it needed?</span><textarea id="t_why" rows="2" placeholder="Reason / use case">${t ? esc(t.why) : ''}</textarea></label>`;

  const deptSel = () => $('#t_dept');
  const isCommon = () => deptSel().value === ALL;
  const curSym = () => ($('#t_cur').value === 'INR' ? '₹' : '$');
  const fmtCur = (n) => curSym() + (Math.round(n * 100) / 100).toLocaleString('en-US');
  // Live preview of the fixed per-department split for a shared tool (user, 2026-12-30).
  const recalcSplitPreview = () => {
    const box = $('#t_splitPreview');
    if (!box) return;
    const total = Number($('#t_cost').value) || 0;
    box.innerHTML = splitCommonCost(total).map((r) =>
      `<div class="sp-row"><span>${esc(deptLabel(r.dept))} <em>${Math.round(r.pct * 100)}%</em></span><b>${fmtCur(r.amt)}</b></div>`).join('')
      + `<div class="sp-row sp-total"><span>Total / mo</span><b>${fmtCur(total)}</b></div>`;
  };
  // Keep the monthly total visible for a single-department tool with a quantity.
  const recalcUnitTotal = () => {
    const unit = Number($('#t_cost').value) || 0;
    const q = Math.max(1, Number($('#t_qty').value) || 1);
    const box = $('#t_costTotal');
    if (box) box.textContent = q > 1
      ? `Monthly total: ${curSym()}${(unit * q).toLocaleString('en-US')}  (${q} × ${curSym()}${unit.toLocaleString('en-US')})`
      : '';
  };
  const syncCommon = () => {
    const on = isCommon();
    $('#t_qtyWrap').style.display = on ? 'none' : '';
    $('#t_costLabel').textContent = on ? 'Total shared cost / month' : 'Cost / month (per unit)';
    $('#t_costTotal').style.display = on ? 'none' : '';
    $('#t_splitWrap').style.display = on ? '' : 'none';
    if (on) recalcSplitPreview(); else recalcUnitTotal();
  };

  openModal(id ? 'Edit tool' : (copyFrom ? 'Duplicate tool' : 'New tool'), body, async () => {
    const name = $('#t_name').value.trim();
    if (!name) { toast('Tool name required'); return false; }
    const common = isCommon();
    const payload = {
      name,
      description: $('#t_desc').value,
      currency: $('#t_cur').value,
      common,
      why: $('#t_why').value,
      startDate: $('#t_start').value,
      stopDate: $('#t_stop').value,
      cost: Number($('#t_cost').value) || 0,
    };
    if (common) {
      payload.department = ALL;
      payload.quantity = 1;
      // deptCosts are derived server-side from the fixed COMMON_SPLIT — no manual map.
    } else {
      payload.department = deptSel().value;
      payload.quantity = Math.max(1, Number($('#t_qty').value) || 1);
    }
    if (id) await api('/tools/' + id, { method: 'PUT', body: JSON.stringify(payload) });
    else await api('/tools', { method: 'POST', body: JSON.stringify(payload) });
    state.boot.tools = await api(withDept('/tools'));
    renderTools();
    toast('Saved');
    return true;
  });
  deptSel().onchange = syncCommon;
  const costInp = $('#t_cost'); if (costInp) costInp.oninput = () => { recalcUnitTotal(); recalcSplitPreview(); };
  const qtyInp = $('#t_qty'); if (qtyInp) qtyInp.oninput = recalcUnitTotal;
  $('#t_cur').addEventListener('change', () => { recalcUnitTotal(); recalcSplitPreview(); });
  syncCommon();
}

async function deleteTool(id) {
  const t = (state.boot.tools || []).find((x) => x.id === id);
  if (!confirm(`Delete “${t ? t.name : 'this tool'}”?`)) return;
  await api('/tools/' + id, { method: 'DELETE' });
  state.boot.tools = await api(withDept('/tools'));
  renderTools();
  toast('Deleted');
}

// ================= CLIENTS =================
function renderAccounts() {
  // #7 — wire the client search box once; re-render on input.
  const searchEl = $('#accountSearch');
  if (searchEl && !searchEl._wired) { searchEl._wired = true; searchEl.oninput = () => { state.accountQuery = searchEl.value; renderAccounts(); }; }
  if (isSuper()) renderAccountsSuper();
  else renderAccountsDept();
}
// Earliest createdAt among a client's department-accounts, as YYYY-MM-DD (or '—').
function clientAddedDate(accs) {
  const dates = (accs || []).map((a) => a.createdAt).filter(Boolean).sort();
  return dates.length ? String(dates[0]).slice(0, 10) : '—';
}

// Super: one row per client NAME with a checkbox per department, plus rename/delete.
// #10 — clients are open to all departments, so the Client List is a simple, UNSCOPED
// roster of client names (rename/delete act on the client everywhere). No per-department
// checkboxes; the department is chosen when logging an entry.
function allClientNames() {
  const q = (state.accountQuery || '').trim().toLowerCase();
  const names = (state.boot.clientNames && state.boot.clientNames.length)
    ? state.boot.clientNames.slice()
    : [...clientGroups().keys()];
  return names.filter((n) => !q || String(n).toLowerCase().includes(q)).sort((a, b) => String(a).localeCompare(String(b)));
}

function renderAccountsSuper() {
  const groups = clientGroups();
  const names = allClientNames();
  const internal = new Set(state.boot.internalClients || []);
  const head = ['Client', 'Added', 'Internal outsourcing', ''];
  let html = '<thead><tr>' + head.map((h, i) => `<th class="${i < 2 ? 'l' : ''}">${h}</th>`).join('') + '</tr></thead><tbody>';
  if (!names.length) html += `<tr><td colspan="4" class="l muted">${(state.boot.clientNames || []).length ? 'No clients match the search.' : 'No clients yet. Use “+ New client”.'}</td></tr>`;
  names.forEach((name) => {
    html += `<tr>
      <td class="l"><b>${esc(name)}</b></td>
      <td class="l muted small">${clientAddedDate(groups.get(name) || [])}</td>
      <td><label class="io-check" title="Mark this client as one where a department books outsourcing done by another department"><input type="checkbox" class="int-client" data-name="${esc(name)}" ${internal.has(name) ? 'checked' : ''}/> internal</label></td>
      <td class="client-actions">
        <button class="btn btn-sm rename-client" data-name="${esc(name)}">Rename</button>
        <button class="btn btn-sm btn-danger del-client" data-name="${esc(name)}">Delete</button>
      </td>
    </tr>`;
  });
  $('#accountsTable').innerHTML = html + '</tbody>';
  $$('.rename-client').forEach((b) => (b.onclick = () => renameClient(b.dataset.name)));
  $$('.del-client').forEach((b) => (b.onclick = () => deleteClient(b.dataset.name)));
  $$('.int-client').forEach((cb) => (cb.onchange = () => toggleInternalClient(cb.dataset.name, cb.checked)));
  $('#addAccountBtn').classList.remove('hidden');
  const allBtn = $('#allClientsAllDeptsBtn'); if (allBtn) allBtn.classList.add('hidden'); // retired with per-client dept checkboxes
}

// Departments: read-only roster of clients (they can add; only Super renames/deletes).
function renderAccountsDept() {
  const ro = !!state.roleInfo.readOnly;
  const names = allClientNames();
  const head = ['Client', 'Added'];
  let html = '<thead><tr>' + head.map((h) => `<th class="l">${h}</th>`).join('') + '</tr></thead><tbody>';
  if (!names.length) html += `<tr><td colspan="2" class="l muted">${(state.boot.clientNames || []).length ? 'No clients match the search.' : `No clients yet.${ro ? '' : ' Use “+ New client”.'}`}</td></tr>`;
  const groups = clientGroups();
  names.forEach((name) => {
    html += `<tr><td class="l">${esc(name)}</td><td class="l muted small">${clientAddedDate(groups.get(name) || [])}</td></tr>`;
  });
  $('#accountsTable').innerHTML = html + '</tbody>';
  $('#addAccountBtn').classList.toggle('hidden', ro || !state.roleInfo.canCreateAccounts);
  const allBtn = $('#allClientsAllDeptsBtn'); if (allBtn) allBtn.classList.add('hidden');
}

// Super — flag/unflag a client as an internal-outsourcing account (user, 2026-09-18).
async function toggleInternalClient(name, on) {
  try {
    const r = await api('/clients/internal', { method: 'PUT', body: JSON.stringify({ name, on }) });
    state.boot.internalClients = r.internalClients || [];
    toast(on ? `“${name}” marked internal-outsourcing` : `“${name}” unmarked`);
  } catch (e) { toast(e.message); renderAccounts(); }
}

// Super — tick/untick a department for a client. Ticking repurposes an unassigned
// row if there is one (keeping its data), else creates a new one; unticking deletes
// that department's account (and its data) after a confirm.
async function toggleClientDept(name, wing, checked) {
  try {
    const accs = clientGroups().get(name) || [];
    if (checked) {
      const empty = accs.find((a) => !a.wing);
      if (empty) await api('/accounts/' + empty.id, { method: 'PUT', body: JSON.stringify({ wing }) });
      else await api('/accounts', { method: 'POST', body: JSON.stringify({ name, wing }) });
    } else {
      const acc = accs.find((a) => (a.wing || '') === wing);
      if (acc) {
        if (!confirm(`Remove “${name}” from ${wing}? Any ${wing} data for this client will be permanently deleted.`)) { renderAccounts(); return; }
        await api('/accounts/' + acc.id, { method: 'DELETE' });
      }
    }
    state.boot = await api(withDept('/bootstrap'));
    renderAccounts();
    toast('Saved');
  } catch (e) { toast(e.message); renderAccounts(); }
}

// Super — tick (or clear) EVERY department for a client at once. Batches the account
// creates/repurposes (or deletes) and refreshes once at the end (user, 2026-08-24).
async function setAllClientDepts(name, checked) {
  const wings = state.boot.wings || [];
  if (!wings.length) return;
  const accs = clientGroups().get(name) || [];
  try {
    if (checked) {
      const missing = wings.filter((w) => !accs.some((a) => (a.wing || '') === w));
      if (!missing.length) { toast('Already in every department'); return; }
      const empties = accs.filter((a) => !a.wing); // repurpose empty-wing rows first, keeping their data
      for (const w of missing) {
        const empty = empties.shift();
        if (empty) await api('/accounts/' + empty.id, { method: 'PUT', body: JSON.stringify({ wing: w }) });
        else await api('/accounts', { method: 'POST', body: JSON.stringify({ name, wing: w }) });
      }
    } else {
      const assigned = accs.filter((a) => a.wing);
      if (!assigned.length) { toast('No departments to clear'); return; }
      if (!confirm(`Remove “${name}” from ALL departments? Every department's data for this client will be permanently deleted.`)) return;
      for (const a of assigned) await api('/accounts/' + a.id, { method: 'DELETE' });
    }
    state.boot = await api(withDept('/bootstrap'));
    renderAccounts();
    toast(checked ? 'Added to every department' : 'Removed from every department');
  } catch (e) { toast(e.message); renderAccounts(); }
}

// Super — one click: add EVERY client to EVERY department. This is a SINGLE
// server call (/accounts/assign-all-departments) that does all the work in one
// save, then one bootstrap refresh — so it no longer streams a request (and a
// whole-store save) per client-department pair (user, 2026-09-11).
async function assignAllClientsAllDepts() {
  const wings = state.boot.wings || [];
  const groups = clientGroups();
  const names = [...groups.keys()];
  if (!wings.length) { toast('No departments defined yet'); return; }
  if (!names.length) { toast('No clients yet'); return; }

  // Count the work up front so we can confirm with a real number and skip a no-op.
  let toAdd = 0;
  for (const name of names) {
    const accs = groups.get(name) || [];
    toAdd += wings.filter((w) => !accs.some((a) => (a.wing || '') === w)).length;
  }
  if (!toAdd) { toast('Every client is already in every department'); return; }
  if (!confirm(`Add ${names.length} client(s) to all ${wings.length} department(s)? This will create ${toAdd} client-department assignment(s).`)) return;

  const btn = $('#allClientsAllDeptsBtn');
  const orig = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Assigning…'; }
  try {
    const r = await api('/accounts/assign-all-departments', { method: 'POST', body: JSON.stringify({}) });
    state.boot = await api(withDept('/bootstrap'));
    renderAccounts();
    toast(`Done — ${r.added} assignment(s) across every department`);
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = orig; }
    toast(e.message);
    try { state.boot = await api(withDept('/bootstrap')); } catch { /* keep current view */ }
    renderAccounts();
  }
}

function renameClient(name) {
  const body = el('div');
  body.innerHTML = `<label class="field"><span>Client name</span><input id="m_name" value="${esc(name)}" /></label>
    <p class="muted small">Renames this client across every department it belongs to.</p>`;
  openModal('Rename client', body, async () => {
    const nn = $('#m_name').value.trim();
    if (!nn) { toast('Name required'); return false; }
    await api('/clients/rename', { method: 'PUT', body: JSON.stringify({ from: name, to: nn }) });
    state.boot = await api(withDept('/bootstrap')); renderAccounts(); toast('Renamed'); return true;
  });
}

async function deleteClient(name) {
  if (!confirm(`Delete client “${name}” and ALL its data across every department? This cannot be undone.`)) return;
  try {
    await api('/clients/' + encodeURIComponent(name), { method: 'DELETE' });
    state.boot = await api(withDept('/bootstrap')); renderAccounts(); toast('Client deleted');
  } catch (e) { toast(e.message); }
}

$('#addAccountBtn').addEventListener('click', newClient);

// New client. Super picks any set of departments; a department role is locked to its
// own department (it can only add, never choose another department — user 2026-08-21).
function newClient() {
  // #10 — a client is just a name, open to every department. Super/Digital Marketing
  // create it unassigned (the department is chosen when logging an entry). A plain
  // department role anchors it under its own department.
  const body = el('div');
  const canAllDepts = isSuper() || state.roleInfo.canSwitchDept;
  if (canAllDepts) {
    body.innerHTML = `<label class="field"><span>Client name</span><input id="m_name" placeholder="Client name" /></label>
      <p class="muted small">Clients are open to every department — pick the department when you log an entry.</p>`;
    openModal('New client', body, async () => {
      const name = $('#m_name').value.trim();
      if (!name) { toast('Name required'); return false; }
      // Anchor the client with an unassigned account so it appears in the roster.
      await api('/accounts', { method: 'POST', body: JSON.stringify({ name, wing: '' }) });
      state.boot = await api(withDept('/bootstrap')); renderAccounts(); toast('Client added'); return true;
    });
  } else {
    const own = (state.roleInfo.wings && state.roleInfo.wings.length) ? state.roleInfo.wings : [];
    const wingField = own.length > 1
      ? `<label class="field"><span>Department</span><select id="m_wing">${own.map((w) => `<option value="${esc(w)}">${esc(w)}</option>`).join('')}</select></label>`
      : '';
    const note = own.length === 1
      ? `<p class="muted small">Added under your department: <b>${esc(own[0])}</b>.</p>`
      : (own.length ? '' : `<p class="error">Your role has no department assigned — ask Super Admin.</p>`);
    body.innerHTML = `<label class="field"><span>Client name</span><input id="m_name" placeholder="Client name" /></label>${wingField}${note}`;
    openModal('New client', body, async () => {
      const name = $('#m_name').value.trim();
      if (!name) { toast('Name required'); return false; }
      if (!own.length) { toast('No department assigned to your role'); return false; }
      const wing = own.length > 1 ? $('#m_wing').value : own[0];
      await api('/accounts', { method: 'POST', body: JSON.stringify({ name, wing }) });
      state.boot = await api(withDept('/bootstrap')); renderAccounts(); toast('Client added'); return true;
    });
  }
}

// ================= ASSUMPTIONS (super only) =================
function renderJobTypes() {
  const box = $('#jobTypesList');
  if (!box) return;
  const list = state.jobTypesEdit || [];
  box.innerHTML = list.length
    ? list.map((j, i) => `<span class="jt-chip">${esc(j)}<button type="button" class="chip-x" data-i="${i}" title="Remove">✕</button></span>`).join('')
    : '<p class="muted small">No options yet — add one below.</p>';
  $$('.chip-x', box).forEach((b) => (b.onclick = () => {
    state.jobTypesEdit.splice(Number(b.dataset.i), 1);
    renderJobTypes();
  }));
}

async function renderSettings() {
  if (!state.roleInfo.canEditSettings) return;
  const s = await api('/settings');
  const a = s.assumptions;
  const af = $('#assumptionsForm');
  const fld = (id, label, val, step = '1') => `<label>${label}<input id="${id}" type="number" step="${step}" value="${val}" /></label>`;
  const midRate = a.midRate != null ? a.midRate : Math.round(((+a.srRate || 0) + (+a.jrRate || 0)) / 2);
  af.innerHTML =
    fld('a_srRate', 'Senior rate (₹/hr)', a.srRate) +
    fld('a_midRate', 'Middle rate (₹/hr)', midRate) +
    fld('a_jrRate', 'Junior rate (₹/hr)', a.jrRate) +
    fld('a_srCap', 'Sr capacity (hrs/mo)', a.srCapacity) +
    fld('a_midCap', 'Middle capacity (hrs/mo)', a.midCapacity != null ? a.midCapacity : a.jrCapacity) +
    fld('a_jrCap', 'Jr capacity (hrs/mo)', a.jrCapacity) +
    fld('a_resCap', 'Hours per resource / month', a.resourceMonthlyHours || 180) +
    fld('a_min', 'GM min % (At Risk below)', Math.round(a.gmMin * 100)) +
    fld('a_healthy', 'GM healthy % (✅ at/above)', Math.round(a.gmHealthy * 100));
  $('#saveAssumptions').onclick = async () => {
    await api('/settings/assumptions', { method: 'PUT', body: JSON.stringify({
      srRate: +$('#a_srRate').value, midRate: +$('#a_midRate').value, jrRate: +$('#a_jrRate').value,
      srCapacity: +$('#a_srCap').value, midCapacity: +$('#a_midCap').value, jrCapacity: +$('#a_jrCap').value,
      resourceMonthlyHours: +$('#a_resCap').value || 180,
      gmMin: (+$('#a_min').value) / 100, gmHealthy: (+$('#a_healthy').value) / 100,
    }) });
    state.boot = await api(withDept('/bootstrap')); renderFx(); toast('Assumptions saved');
  };

  // team / resources manager button
  $('#manageTeamBtn').onclick = manageTeam;

  // (The manual "tool pool" and "tool budget by department" cards were removed —
  // tool cost is now the real per-department tool spend apportioned by actual revenue.)

  // outsourcing options (job types) — Super can add / remove
  state.jobTypesEdit = (s.jobTypes || []).slice();
  renderJobTypes();
  $('#jt_add').onclick = () => {
    const v = $('#jt_new').value.trim();
    if (!v) return;
    if ((state.jobTypesEdit || []).some((x) => x.toLowerCase() === v.toLowerCase())) { toast('Already in the list'); return; }
    state.jobTypesEdit.push(v); $('#jt_new').value = ''; renderJobTypes();
  };
  $('#jt_new').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#jt_add').click(); } };
  $('#saveJobTypes').onclick = async () => {
    if (!(state.jobTypesEdit || []).length) { toast('Keep at least one option'); return; }
    const list = await api('/settings/jobtypes', { method: 'PUT', body: JSON.stringify({ jobTypes: state.jobTypesEdit }) });
    state.boot.jobTypes = list; toast('Outsourcing list saved');
  };

  // help bot (Groq) — super only
  const hb = $('#helpBotForm');
  if (hb) {
    let cfg = { hasKey: false, envKey: false, model: 'llama-3.3-70b-versatile' };
    try { cfg = await api('/settings/help'); } catch { /* ignore */ }
    const models = ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'meta-llama/llama-4-scout-17b-16e-instruct'];
    if (cfg.model && !models.includes(cfg.model)) models.unshift(cfg.model);
    hb.innerHTML =
      `<label>Groq API key ${cfg.hasKey ? `<span class="muted small">(a key is set${cfg.envKey ? ' via env' : ''})</span>` : ''}<span class="pw-wrap"><input id="hb_key" type="password" autocomplete="off" placeholder="${cfg.hasKey ? '•••••• leave blank to keep' : 'gsk_…'}" /><button type="button" class="pw-eye" data-target="hb_key" aria-label="Show key" title="Show / hide">👁</button></span></label>` +
      `<label>Model<select id="hb_model">${models.map((m) => `<option value="${esc(m)}" ${m === cfg.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>`;
    $('#saveHelpBot').onclick = async () => {
      const payload = { model: $('#hb_model').value };
      const key = $('#hb_key').value;
      if (key) payload.apiKey = key;
      try {
        const saved = await api('/settings/help', { method: 'PUT', body: JSON.stringify(payload) });
        state.boot.helpEnabled = saved.hasKey;
        $('#hb_key').value = '';
        updateHelpFab();
        toast('Help bot saved');
      } catch (e) { toast(e.message); }
    };
  }

  const pf = $('#passwordForm');
  pf.innerHTML = Object.entries(state.boot.roles).map(([role, label]) =>
    `<div class="pw-row"><span class="pw-wrap"><input type="password" id="pw_${role}" placeholder="New password for ${label}" autocomplete="new-password" /><button type="button" class="pw-eye" data-target="pw_${role}" aria-label="Show password" title="Show / hide password">👁</button></span>
     <button class="btn btn-sm" data-role="${role}">Set</button></div>`).join('');
  $$('#passwordForm button').forEach((b) => (b.onclick = async () => {
    const role = b.dataset.role; const v = $('#pw_' + role).value;
    if (!v || v.length < 4) { toast('Min 4 characters'); return; }
    try {
      await api('/settings/password', { method: 'PUT', body: JSON.stringify({ role, newPassword: v }) });
      $('#pw_' + role).value = ''; toast((state.boot.roles[role] || role) + ' password updated');
    } catch (e) { toast('Could not update password: ' + e.message); }
  }));

  // Access profiles / custom admin logins (super only)
  await renderProfiles();

  // 👁 show/hide on the freshly rendered Settings password fields (role passwords,
  // help-bot key).
  addPasswordEyes($('#view-settings'));

  // Backup — fetch the full store as a file and save it. Can't use api() (that
  // parses JSON); we need the raw body as a downloadable blob with the auth header.
  const dl = $('#downloadBackup');
  if (dl) dl.onclick = async () => {
    try {
      const res = await fetch('/api/backup', { headers: { Authorization: 'Bearer ' + state.token } });
      if (res.status === 401) { logout(); return; }
      if (!res.ok) { toast('Backup failed'); return; }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename="([^"]+)"/);
      const name = m ? m[1] : `bngm-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const url = URL.createObjectURL(blob);
      const a = el('a'); a.href = url; a.download = name; document.body.appendChild(a);
      a.click(); a.remove(); URL.revokeObjectURL(url);
      toast('Backup downloaded');
    } catch (e) { toast(e.message || 'Backup failed'); }
  };
}

// ---- Access profiles: custom admin logins (user, 2026-10-27) ----
// Super creates admin logins that see every department EXCEPT the ones unticked. Stored
// server-side as `except` (hidden departments); the UI works in the friendlier positive
// ("departments this login CAN see") and converts on save.
async function renderProfiles() {
  const card = $('#profilesCard');
  if (!card) return;
  if (!state.roleInfo.canManageUsers) { card.classList.add('hidden'); return; }
  card.classList.remove('hidden');
  const depts = state.boot.allDepartments || state.boot.wings || [];
  let profiles = [];
  try { profiles = await api('/settings/profiles'); } catch { profiles = []; }
  const boxes = (id, checked) => depts.map((d) =>
    `<label class="dept-box"><input type="checkbox" class="${id}" value="${esc(d)}" ${checked.includes(d) ? 'checked' : ''}/> ${esc(d)}</label>`).join('');
  const list = $('#profilesList');
  list.innerHTML = profiles.length ? profiles.map((p) => {
    const canSee = depts.filter((d) => !(p.except || []).includes(d));
    return `<div class="profile-row" data-key="${esc(p.key)}">
      <input class="pr-label" type="text" value="${esc(p.label)}" placeholder="Profile name" />
      <span class="pw-wrap"><input class="pr-pw" type="password" placeholder="Reset password (blank = keep)" autocomplete="new-password" /><button type="button" class="pw-eye" aria-label="Show password" title="Show / hide password">👁</button></span>
      <div class="profile-depts"><span class="muted small">Can see:</span><div class="dept-boxes">${boxes('pr-see', canSee)}</div></div>
      <div class="profile-actions"><button class="btn btn-sm pr-save">Save</button><button class="btn btn-sm btn-danger pr-del">Remove</button></div>
    </div>`;
  }).join('') : '<p class="muted small">No custom profiles yet — create one below.</p>';

  $$('.profile-row', list).forEach((row) => {
    const key = row.dataset.key;
    row.querySelector('.pr-save').onclick = async () => {
      const label = row.querySelector('.pr-label').value.trim();
      const see = [...row.querySelectorAll('.pr-see:checked')].map((c) => c.value);
      const except = depts.filter((d) => !see.includes(d));
      const pw = row.querySelector('.pr-pw').value;
      const body = { label, except };
      if (pw) body.password = pw;
      try {
        await api('/settings/profiles/' + encodeURIComponent(key), { method: 'PUT', body: JSON.stringify(body) });
        state.boot.roles = (await api(withDept('/bootstrap'))).roles;
        toast('Profile saved'); renderSettings();
      } catch (e) { toast(e.message); }
    };
    row.querySelector('.pr-del').onclick = async () => {
      if (!confirm('Remove this login profile? Anyone using it can no longer sign in.')) return;
      try {
        await api('/settings/profiles/' + encodeURIComponent(key), { method: 'DELETE' });
        toast('Profile removed'); renderSettings();
      } catch (e) { toast(e.message); }
    };
  });

  $('#pr_newDepts').innerHTML = boxes('pr-newsee', depts);
  $('#pr_add').onclick = async () => {
    const label = $('#pr_newLabel').value.trim();
    if (!label) { toast('Profile name required'); return; }
    const see = [...$$('#pr_newDepts .pr-newsee:checked')].map((c) => c.value);
    const except = depts.filter((d) => !see.includes(d));
    const pw = $('#pr_newPw').value;
    const body = { label, except };
    if (pw) body.password = pw;
    try {
      const r = await api('/settings/profiles', { method: 'POST', body: JSON.stringify(body) });
      $('#pr_newLabel').value = ''; $('#pr_newPw').value = '';
      if (r.defaultPassword) toast(`Created — default password: ${r.defaultPassword}`);
      else toast('Profile created');
      renderSettings();
    } catch (e) { toast(e.message); }
  };
}

// ================= HELP BOT (Groq) =================
const help = { messages: [], busy: false };

function updateHelpFab() {
  const fab = $('#helpFab');
  if (!fab) return;
  const on = !!(state.boot && state.boot.helpEnabled) && !!state.token;
  fab.classList.toggle('hidden', !on);
  if (!on) { $('#helpPanel').classList.add('hidden'); }
}

function renderHelpLog() {
  const log = $('#helpLog');
  if (!log) return;
  if (!help.messages.length) {
    log.innerHTML = `<div class="help-msg bot">Hi! Ask me how to use the tracker or about your reports — e.g. “How do I log actual hours?” or “What’s my YTD gross margin?”</div>`;
    return;
  }
  log.innerHTML = help.messages.map((m) =>
    `<div class="help-msg ${m.role === 'user' ? 'user' : 'bot'}">${esc(m.content).replace(/\n/g, '<br>')}</div>`).join('') +
    (help.busy ? '<div class="help-msg bot muted">…thinking</div>' : '');
  log.scrollTop = log.scrollHeight;
}

async function sendHelp() {
  const inp = $('#helpText');
  const q = inp.value.trim();
  if (!q || help.busy) return;
  help.messages.push({ role: 'user', content: q });
  inp.value = '';
  help.busy = true;
  renderHelpLog();
  try {
    const r = await api('/help', { method: 'POST', body: JSON.stringify({ messages: help.messages }) });
    help.messages.push({ role: 'assistant', content: r.reply || '(no answer)' });
  } catch (e) {
    help.messages.push({ role: 'assistant', content: '⚠️ ' + e.message });
  } finally {
    help.busy = false;
    renderHelpLog();
  }
}

(function wireHelpBot() {
  const fab = $('#helpFab');
  if (!fab) return;
  fab.addEventListener('click', () => {
    const panel = $('#helpPanel');
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) { renderHelpLog(); $('#helpText').focus(); }
  });
  $('#helpClose').addEventListener('click', () => $('#helpPanel').classList.add('hidden'));
  $('#helpSend').addEventListener('click', sendHelp);
  $('#helpText').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendHelp(); });
})();

// ================= MODAL =================
let modalOk = null;
function openModal(title, bodyNode, onOk) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = ''; $('#modalBody').appendChild(bodyNode);
  modalOk = onOk;
  $('#modalActions').classList.remove('hidden');
  $('#modal').classList.remove('hidden');
}
// modal with no OK/Cancel footer (its own inline buttons manage everything)
function openModalCustom(title, bodyNode) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = ''; $('#modalBody').appendChild(bodyNode);
  modalOk = null;
  $('#modalActions').classList.add('hidden');
  $('#modal').classList.remove('hidden');
}
$('#modalCancel').onclick = () => $('#modal').classList.add('hidden');
$('#modalClose').onclick = () => $('#modal').classList.add('hidden');
$('#modalOk').onclick = async () => {
  if (modalOk) { const close = await modalOk(); if (close === false) return; }
  $('#modal').classList.add('hidden');
};

// ---------------- boot ----------------
(async function init() {
  populateLoginRoles();
  if (state.token) {
    try { await startApp(); } catch { logout(); }
  }
})();
