/* Shop Order Tracking Details frontend. No build step. All access control is enforced by the backend. */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const state = {
    token: null, email: '', role: null, fields: [], byKey: {}, intake: null,
    dash: null, view: [], page: 0, pageSize: 50, chip: 'all', sort: 'progress', stage: '', mat: '',
    current: null, dirty: false, saving: false, scans: [], tab: 0, users: [], bootstrap: []
  };
  const LOOKUP_KEYS = ['steel_type', 'router_bar_size', 'qty_per_bar'];
  const BAR_KEYS = ['so_release_status_bar', 'mat_status_bar'];
  // Editable sections of an SO, grouped the way a buyer works through it.
  // Tabs mirror the lifecycle stepper: [title, stages covered, fields (a..b = a field range in column order)]
  const TAB_DEFS = [
    ['Decide & quantity', [1, 2], ['so_required', 'so_required_note', 'champion', 'customer', 'part_no', 'part_rev', 'part_price', 'so_qty', 'due_date']],
    ['Quote', [3, 4], ['steel_type..update_mat_cost_date', 'supplier', 'quote_expected_date', 'quote_valid_until', 'quote_analysis']],
    // a 4th element adds boxes shown above the tab's own fields: [[legend, keys], ...]
    ['SO request & number', [5, 6], ['kanban_or_po', 'so_type', 'so_req_date', 'req_by', 'appr_date', 'gap', 'so_no', 'so_no_received_date'], [['Quote approval', ['quote_approve_date', 'quote_approved_by', 'quote_approve_note']]]],
    ['PO & acknowledgment', [7, 8], ['po_receive_date', 'po_no_1', 'po_mention_bar_size', 'router_vs_po', 'price_on_po', 'quote_vs_po_price', 'po_approve_date', 'ack_status', 'ack_date', 'ack_note']],
    ['Documents & release', [9, 10], ['print_traveller..update_date']],
    ['Material arrival', [11, 11], ['po_no_2', 'po_due_date', 'mat_required_date', 'mat_receive_date_stockroom', 'verify_date', 'qty_in_stockroom']],
    ['Closure', [12, 13], ['note', 'expected_closure_date', 'so_close_date', 'closure_verified_date', 'closure_note']]
  ];
  const ALWAYS_KEYS = ['status', 'notes'];   // shown above the tabs on every stage
  // not used for now: kept in the database, but not shown on the SO page (invoice checks, the follow-up stage)
  const HIDDEN_ITEMS = ['invoice_received_finance..diff_updated_po_invoice', 'invoice_checked_by', 'owner', 'last_followup_date', 'next_followup_date', 'escalated', 'blocker'];
  let tabCache = null;
  function tabList() {
    if (tabCache && tabCache.n === state.fields.length) return tabCache.list;
    const order = state.fields.map((f) => f.key), used = new Set();
    const take = (items) => { const keys = []; items.forEach((it) => { const [a, b] = it.split('..'); const i = order.indexOf(a), j = b ? order.indexOf(b) : i; if (i >= 0) order.slice(i, j + 1).forEach((k) => { if (!used.has(k)) { used.add(k); keys.push(k); } }); }); return keys; };
    const list = TAB_DEFS.map(([title, stages, items, pre]) => {
      const boxes = (pre || []).map(([legend, ks]) => [legend, take(ks)]).filter(([, ks]) => ks.length);
      return [title, stages, take(items), boxes];
    });
    take(HIDDEN_ITEMS);   // marks them used so they do not fall onto the last tab
    // anything unlisted lands on the last tab, except the two progress bars (already shown in the page header)
    const rest = order.filter((k) => !used.has(k) && k !== 'record_id' && !ALWAYS_KEYS.includes(k) && !BAR_KEYS.includes(k)); list[list.length - 1][2].push(...rest);
    tabCache = { n: state.fields.length, list }; return list;
  }
  const tabForStage = (n) => { const i = tabList().findIndex((t) => t[1].includes(n)); return i < 0 ? 0 : i; };
  const PEOPLE_KEYS = ['champion', 'req_by', 'owner', 'quote_approved_by'];
  const VIEWS = ['view-loading', 'view-users', 'view-login', 'view-home', 'view-admin', 'view-new', 'view-detail', 'view-subcon', 'view-dash', 'view-scdetail', 'view-bpo', 'view-sotracker', 'view-soreview', 'view-ask', 'view-rich'];

  // ---------- helpers
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach((c) => n.append(c));
    return n;
  }
  const norm = (v) => (v === null || v === undefined ? '' : String(v));
  const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const fmtWhen = (iso) => { const d = new Date(iso); return isNaN(d) ? norm(iso) : d.toLocaleString(); };
  const daysAgo = (iso) => { const d = new Date(iso); return isNaN(d) ? null : Math.floor((Date.now() - d.getTime()) / 86400000); };
  const money = (n) => (n === null || n === undefined ? '—' : '$' + Number(n).toFixed(2));
  const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  // The sheet shows dates as MM/DD/YY; typed dates come back as ISO.
  function parseDate(s) {
    s = norm(s).trim(); let m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) return new Date(+m[1], +m[2] - 1, +m[3]);
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s))) return new Date(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]);
    return null;
  }
  const daysUntil = (d) => (d ? Math.round((d.getTime() - startOfToday().getTime()) / 86400000) : null);
  const shortDate = (d) => (d ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' }) : '');
  function parseMoney(s) { const c = norm(s).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1'); return /^-?\d+(\.\d+)?$/.test(c) ? parseFloat(c) : null; }
  const initials = (email) => email.split('@')[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
  const niceName = (email) => email.split('@')[0].split(/[._-]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');
  function store(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) { return null; } }
  // Refresh only does something on these views, so it is hidden everywhere else
  const REFRESH_VIEWS = ['view-admin', 'view-dash', 'view-detail'];
  function show(id) { VIEWS.forEach((v) => { $(v).hidden = v !== id; }); $('btn-refresh').hidden = !state.token || !REFRESH_VIEWS.includes(id); navSync(id); window.scrollTo(0, 0); }
  const CRUMBS = { 'view-dash': 'Dashboard', 'view-admin': 'Inhouse', 'view-detail': 'Inhouse › Shop order', 'view-new': 'Inhouse › Open an SO', 'view-users': 'Administration › Users', 'view-home': 'Home', 'view-scdetail': 'Subcontractor › Order', 'view-bpo': 'Subcontractor › BPO', 'view-sotracker': 'Planning › SO Tracker', 'view-rich': 'Rich’s Tracker' };
  // sidebar badges: how many things need you in each area
  function navBadge(id, n, tone) { const b = $(id); if (!b) return; b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n || ''); b.className = 'navbadge ' + (tone || 'warn'); }
  function setNavCollapsed(on) { document.body.classList.toggle('nav-collapsed', on); try { localStorage.setItem('navCollapsed', on ? '1' : '0'); } catch (e) { /* private mode */ } const t = $('nav-toggle'); t.title = on ? 'Expand the menu' : 'Collapse the menu'; }
  function navSync(id) {
    const hide = id === 'view-login' || id === 'view-loading';
    $('sidenav').hidden = hide; document.body.classList.toggle('has-nav', !hide); $('nav-burger').hidden = hide; document.body.classList.remove('nav-open');
    $('crumb').textContent = hide ? '' : id === 'view-subcon' ? (SC.section === 'leads' ? 'Planning › Lead Time Calculation' : SC.section === 'price' ? 'Planning › Price Increase Tracking' : 'Subcontractor') : (CRUMBS[id] || '');
    const on = id === 'view-scdetail' || id === 'view-bpo' ? 'nav-subcon' : id === 'view-subcon' ? (SC.section === 'leads' ? 'nav-lead' : SC.section === 'price' ? 'nav-price' : 'nav-subcon') : id === 'view-dash' ? 'nav-dash' : id === 'view-sotracker' ? 'nav-sotracker' : id === 'view-soreview' ? 'nav-soreview' : id === 'view-ask' ? 'nav-ask' : id === 'view-rich' ? 'nav-rich' : 'nav-inhouse';
    ['nav-dash', 'nav-inhouse', 'nav-subcon', 'nav-rich', 'nav-lead', 'nav-sotracker', 'nav-price', 'nav-soreview', 'nav-ask'].forEach((n) => { $(n).classList.toggle('on', n === on); if (n === on) $(n).setAttribute('aria-current', 'page'); else $(n).removeAttribute('aria-current'); });
  }
  function toast(msg, isErr) {
    const t = $('toast'); t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, isErr ? 8000 : 3500);
  }
  // Escape closes a <dialog> without changing returnValue, so clear it first: otherwise Escape would repeat the last OK.
  // SheetJS turns a Date into an Excel serial in LOCAL time, so a date cell must be local midnight (UTC midnight shows a day early in the US)
  const localMidnight = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  function openModal(d) { d.returnValue = ''; if (!d.open) d.showModal(); }
  $('dlg-cancel').addEventListener('click', () => $('dlg').close('cancel'));
  function confirmDialog(title, bodyNode, okLabel, danger) {
    return new Promise((resolve) => {
      const d = $('dlg'); $('dlg-title').textContent = title;
      const b = $('dlg-body'); b.replaceChildren(bodyNode);
      const ok = $('dlg-ok'); ok.textContent = okLabel || 'OK'; ok.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
      d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
      openModal(d);
      const first = b.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
      if (first) first.focus(); else if (!danger) ok.focus();   // Enter confirms; for delete-type questions Cancel keeps the focus
    });
  }
  function banner(id, kind, msg, node) { const b = $(id); b.className = kind; b.replaceChildren(node || msg || ''); }

  // Progress bar: 100% = solid green; below that the colour progresses red -> orange -> yellow -> green.
  function pctOf(text) { const n = parseFloat(String(text).replace('%', '')); return isNaN(n) || !/%/.test(String(text)) ? null : Math.max(0, Math.min(100, n)); }
  function barNode(text) {
    const p = typeof text === 'number' ? Math.max(0, Math.min(100, text)) : pctOf(text);
    if (p === null || p === undefined) return el('span', { class: 'muted', text: '—' });
    const color = p >= 100 ? 'hsl(135 65% 38%)' : 'hsl(' + Math.round(p * 1.1) + ' 80% 45%)';
    return el('div', { class: 'bar' + (p >= 100 ? ' bar-done' : ''), title: p + '%', role: 'progressbar', 'aria-valuenow': String(p), 'aria-valuemin': '0', 'aria-valuemax': '100' },
      el('i', { style: 'width:' + p + '%;background:' + color }), el('span', { text: (p % 1 ? p.toFixed(1) : p) + '%' }));
  }
  function statusPill(s) {
    s = norm(s).trim(); if (!s) return el('span', { class: 'muted', text: '—' });
    const cls = /OPEN/.test(s) ? 's-open' : /HOLD/.test(s) ? 's-hold' : /CLOSE/.test(s) ? 's-close' : /ANALYSIS|ANR|RFS/.test(s) ? 's-analysis' : '';
    return el('span', { class: 'pill ' + cls, text: s.replace(/^\d\.\s*/, '') });
  }
  // Due-date cell: date plus a relative badge (overdue = red, within a week = amber).
  function dueNode(d, closed) {
    if (!d) return el('span', { class: 'muted', text: '—' });
    const n = daysUntil(d);
    let cls = '', label = n === 0 ? 'today' : n > 0 ? 'in ' + n + ' d' : Math.abs(n) + ' d overdue';
    if (!closed) { if (n < 0) cls = 'bad'; else if (n <= 7) cls = 'warn'; } else label = 'closed';
    return el('span', { class: 'due ' + cls }, shortDate(d), el('small', { text: label }));
  }

  // ---- stockroom price / STEEL USAGE check indicators ----
  function priceBadge(rec) {
    const c = rec.priceCheck; if (!c || c.state === 'none') return '';
    if (c.state === 'ok') return el('span', { class: 'chk', title: 'Price matches stockroom sheet (' + money(c.appPrice) + ')', text: '✓' });
    return el('button', { class: 'issue', type: 'button', title: c.reason + ' — click for details', text: '!', onclick: () => showPriceDialog(rec) });
  }
  function showPriceDialog(rec) {
    const c = rec.priceCheck;
    $('dp-title').textContent = 'Price issue · part ' + norm(rec.values.part_no);
    $('dp-body').replaceChildren(
      el('p', { text: c.reason + '.' }),
      el('div', { class: 'prow' }, el('span', { text: 'Worksheet PART PRICE' }), el('strong', { text: money(c.appPrice) })),
      el('div', { class: 'prow' }, el('span', { text: 'Stockroom sheet price' }), el('strong', { text: c.stockPrices.length ? c.stockPrices.map(money).join(', ') : 'not listed' })));
    openModal($('dlg-price'));
  }
  function lookupBadge(rec, key) {
    const c = rec.lookupChecks && rec.lookupChecks[key]; if (!c) return '';
    if (c.state === 'ok') return el('span', { class: 'chk', title: 'Found in STEEL USAGE', text: '✓' });
    if (c.state === 'na') return '';
    return el('button', { class: 'issue', type: 'button', title: c.reason, text: '!', onclick: () => {
      $('dp-title').textContent = 'Missing data · part ' + norm(rec.values.part_no);
      $('dp-body').replaceChildren(el('p', { text: c.reason + '.' }), el('p', { class: 'muted', text: 'An admin can fix this by uploading STEEL USAGE data that includes this part number.' }));
      openModal($('dlg-price'));
    } });
  }

  // ---------- API
  async function api(action, body) {
    const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 90000);
    try {
      const res = await fetch(CFG.API_URL, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal,
        body: JSON.stringify(Object.assign({ action, idToken: state.token }, body || {}))
      });
      if (!res.ok) return { ok: false, code: 'HTTP', error: 'Server responded with HTTP ' + res.status + '.' };
      return await res.json();
    } catch (e) {
      return { ok: false, code: 'NETWORK', error: e.name === 'AbortError' ? 'The server took too long to respond.' : 'Cannot reach the server. Check your internet connection and try again.' };
    } finally { clearTimeout(to); }
  }

  // ---------- auth
  async function renderSignIn(container, onToken) {
    if (CFG.DEV_MODE) {
      container.replaceChildren(el('button', { class: 'btn btn-primary', text: 'Dev sign-in (editor)', onclick: () => onToken('tok-editor') }),
        ' ', el('button', { class: 'btn', text: 'Dev sign-in (viewer)', onclick: () => onToken('tok-viewer') }),
        ' ', el('button', { class: 'btn', text: 'Dev sign-in (stranger)', onclick: () => onToken('tok-stranger') }),
        ' ', el('button', { class: 'btn', text: 'Dev sign-in (admin)', onclick: () => onToken('tok-admin') }));
      return;
    }
    const msg = el('p', { class: 'error', role: 'alert' });
    const email = el('input', { type: 'email', autocomplete: 'username', placeholder: 'Email', required: true, 'aria-label': 'Email' });
    const pw = el('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Password', required: true, 'aria-label': 'Password' });
    const go = el('button', { class: 'btn btn-primary', type: 'submit', text: 'Sign in' });
    const form = el('form', { class: 'loginform' }, email, pw, go, msg);
    email.value = store('lastEmail') || '';
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); go.disabled = true; go.textContent = 'Signing in…'; msg.textContent = '';
      const r = await api('login', { email: email.value, password: pw.value });
      go.disabled = false; go.textContent = 'Sign in';
      if (!r.ok) { msg.textContent = r.error || 'Could not sign in.'; pw.value = ''; pw.focus(); return; }
      store('lastEmail', r.email); onToken(r.token);
    });
    container.replaceChildren(form);
    (email.value ? pw : email).focus();
  }
  async function onSignedIn(token) { state.token = token; store('tok', token); $('login-msg').textContent = ''; await start(); }
  function signOut() {
    if (state.token && !CFG.DEV_MODE) api('logout');
    state.token = null; store('tok', null); state.dash = null; state.current = null; state.dirty = false;
    state.dashAll = null; state.dashAt = 0; state.dashRaw = null; state.dashListAt = 0; state.stSum = null; state.stSumAt = 0; SC.data = null; RT.data = null; PU.rows = null;
    ['nb-dash', 'nb-inhouse', 'nb-subcon'].forEach((n) => navBadge(n, 0)); $('userchip').hidden = true; $('btn-signout').hidden = true; $('btn-pw').hidden = true; $('btn-refresh').hidden = true; $('refreshed').textContent = '';
    showLogin('');
  }
  async function showLogin(msg) {
    show('view-login'); $('login-msg').textContent = msg || '';
    try { await renderSignIn($('g-signin'), onSignedIn); } catch (e) { $('login-msg').textContent = e.message; }
  }

  // ---------- start / home
  async function start() {
    show('view-loading');
    const r = await api('start', { today: today(), includeClosed: true });
    if (!r.ok) {
      if (r.code === 'UNAUTHENTICATED') return showLogin(r.error);
      if (r.code === 'FORBIDDEN') { signOut(); return showLogin(r.error); }
      return showLogin(r.error || 'Could not reach the server.');
    }
    Object.assign(state, { email: r.email, role: r.role, fields: r.fields, intake: r.intake });
    state.byKey = Object.fromEntries(r.fields.map((f) => [f.key, f]));
    $('avatar').textContent = initials(r.email); $('user-name').textContent = niceName(r.email); $('user-role').textContent = r.role;
    $('userchip').hidden = false; $('btn-signout').hidden = false; $('btn-pw').hidden = CFG.DEV_MODE;
    state.dirty = false; state.current = null; updateSaveBar();
    // admins get the inhouse list in the same round trip
    if (r.dashboard) { setDashMode(); state.dashAll = r.dashboard; state.dashAt = Date.now(); applyDashboard(withoutClosed(r.dashboard)); }
    openDash();
    if (RT.pending) richImport();   // a copy from Rich's tracker arrived before sign-in
  }
  const isAdmin = () => state.role === 'admin';
  const canSeeAll = () => state.role === 'admin' || state.role === 'editor';
  // the dashboard data is fetched once and reused for a minute; any save, upload or delete makes it stale
  const FRESH_MS = 60000, isFresh = (at) => !!at && Date.now() - at < FRESH_MS;
  const staleDash = () => { state.dashAll = null; state.dashAt = 0; state.dashListAt = 0; };
  const withoutClosed = (r) => Object.assign({}, r, { rows: r.rows.filter((x) => !/CLOSE/.test(norm(x.status))) });
  function setDashMode() {
    const admin = isAdmin();
    $('dash-title').textContent = 'Inhouse';
    $('dash-sub').textContent = 'Progress of every sales order that is not closed.';
    $('fresh-cards').hidden = state.role === 'viewer'; $('admin-users').hidden = !admin; $('nav-price').hidden = false; $('nav-soreview').hidden = true;   // removed from the menu
    $('nav-sotracker').hidden = !admin; $('nav-rich').hidden = !admin;   // SO Tracker and Rich's Tracker: admins only
    $('admin-new').hidden = state.role === 'viewer';
  }
  function goHome() {
    state.dirty = false; state.current = null; updateSaveBar();
    return loadDashboard();
    $('btn-refresh').hidden = true; $('refreshed').textContent = '';
    $('home-greet').textContent = 'Welcome, ' + niceName(state.email).split(' ')[0];
    $('home-new').hidden = state.role === 'viewer'; $('home-msg').textContent = ''; $('home-find-input').value = '';
    show('view-home');
  }
  async function leaveGuard() {
    if (!state.dirty) return true;
    return confirmDialog('Discard unsaved changes?', el('p', { text: 'You have unsaved changes. If you leave they will be lost.' }), 'Discard and leave', true);
  }

  // ---------- find an SO
  async function findSO(text, msgEl) {
    msgEl.textContent = ''; const so = text.trim();
    if (!so) { msgEl.textContent = 'Enter an SO number.'; return; }
    const r = await api('findSO', { so_no: so });
    if (!r.ok) {
      if (r.code === 'UNAUTHENTICATED') return showLogin(r.error);
      msgEl.textContent = r.error; return;
    }
    if (r.records.length === 1) return openRecord(r.records[0]);
    $('dp-title').textContent = r.records.length + ' SOs share this number';
    $('dp-body').replaceChildren(el('p', { text: 'Choose which one to open:' }), ...r.records.map((rec) => el('div', { class: 'prow' },
      el('span', { text: 'Part ' + norm(rec.values.part_no) + ' · ' + norm(rec.values.customer) + ' · ' + norm(rec.values.status) }),
      el('button', { class: 'btn', type: 'button', text: 'Open', onclick: () => { $('dlg-price').close(); openRecord(rec); } }))));
    openModal($('dlg-price'));
  }

  // ---------- dashboard: overview of inhouse and subcontractor work
  const DASH_LIST = 8;
  async function openDash() {
    if (!state.token || !state.role) return;
    if (!(await leaveGuard())) return;
    state.dirty = false; state.current = null; updateSaveBar(); setDashMode();
    show('view-dash'); $('btn-refresh').hidden = false; $('dash2-new').hidden = state.role === 'viewer';
    return loadDash(false);
  }
  async function loadDash(fresh) {
    const st = $('dash2-status'); st.className = 'statusline'; st.textContent = 'Loading…';
    $('btn-refresh').disabled = true;
    const reuse = !fresh && state.dashAll && isFresh(state.dashAt);
    const [inh, sc] = await Promise.all([reuse ? Promise.resolve(state.dashAll) : api(canSeeAll() ? 'dashboard' : 'mySOs', { includeClosed: true, fresh: !!fresh, today: today() }), api('scList', { today: today() })]);
    $('btn-refresh').disabled = false;
    const bad = [inh, sc].find((x) => !x.ok);
    if (bad && bad.code === 'UNAUTHENTICATED') return showLogin(bad.error);
    if (sc.ok) SC.data = sc;
    state.dashAll = inh.ok ? inh : null; if (inh.ok && !reuse) state.dashAt = Date.now();
    st.className = 'statusline' + (bad ? ' err' : ''); st.textContent = bad ? bad.error + ' (some data unavailable)' : '';
    renderDash(state.dashAll, sc.ok ? sc : null);
    if (isAdmin() && (fresh || !state.stSumAt || Date.now() - state.stSumAt > 5 * 60000)) loadStSummary();
  }
  const REPORT_CAP = 8;
  const SECTIONS = [['A', 'Immediate actions', 'Needs you now', 'warn'], ['B', 'Blocked shop orders', 'Waiting on someone else', 'info'], ['C', 'Material and production risks', 'Late or at-risk material', 'bad'],
    ['D', 'Upcoming SO due dates', 'Due within 14 days, in monitoring', 'info'], ['E', 'Overdue SOs', 'Past due without verified closure', 'bad'], ['F', 'Completed', 'Verified closures, last 14 days', 'ok']];
  function reportSections(dash) {
    const by = {}; SECTIONS.forEach(([k]) => { by[k] = []; });
    (dash ? dash.rows : []).forEach((r) => {
      const lc = r.lc; if (!lc || !lc.section) return;
      if (lc.section === 'F') { const n = lc.closedOn ? daysUntil(parseDate(lc.closedOn)) : null; if (n === null || n < -14) return; }
      by[lc.section].push(r);
    });
    Object.values(by).forEach((a) => a.sort((x, y) => x.lc.rank - y.lc.rank));
    return by;
  }
  const soLabel = (r) => (norm(r.so_no) ? 'SO ' + norm(r.so_no) : 'Part check');
  function reportItem(r, sec) {
    const lc = r.lc;
    const lines = sec === 'F' ? [['Closed', dshort(lc.closedOn)]] : [['Action', lc.next || '—'], [lc.owner === 'me' ? 'Who' : 'Waiting on', lc.owner === 'me' ? 'Me' : (lc.waitingOn || '—')], ['Do by', lc.actionDate ? dshort(lc.actionDate) : '—'], ['Follow-up', lc.followup ? dshort(lc.followup) : '—']];
    return el('button', { class: 'ditem ritem', type: 'button', onclick: () => openById(r.id) },
      el('span', { class: 'so', text: soLabel(r) }),
      el('span', { class: 'dmain' }, el('b', { text: norm(r.part_no) + ' · ' + norm(r.customer) + (norm(r.qty) ? ' · ' + norm(r.qty) + ' pcs' : '') }), el('small', { text: r.stage + ' · ' + lc.status + (norm(r.due) ? ' · due ' + dshort(toIso(norm(r.due))) : '') }),
        lc.reasons.length ? el('span', { class: 'nextwhy' }, lc.reasons.slice(0, 4).map((x) => el('span', { class: 'badge ' + (x.level === 'crit' ? 'sc-bad' : x.level === 'warn' ? 'sc-warn' : 'sc-muted'), text: x.text }))) : ''),
      el('span', { class: 'rlines' }, lines.map(([k, v]) => el('span', {}, el('small', { text: k }), ' ', v))));
  }
  const toIso = (s) => { const d = parseDate(s); return d ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : ''; };
  function reportText() {
    const by = reportSections(state.dashAll), out = ['SHOP ORDER REPORT: ' + today(), ''];
    SECTIONS.forEach(([k, title]) => {
      out.push(k + '. ' + title.toUpperCase() + ' (' + by[k].length + ')');
      if (!by[k].length) out.push('  none');
      by[k].forEach((r) => { const lc = r.lc; out.push('- ' + [norm(r.part_no), soLabel(r), r.stage + ' / ' + lc.status, k === 'F' ? 'closed ' + lc.closedOn : 'Action: ' + (lc.next || '—'), lc.owner === 'me' ? 'Who: me' : lc.waitingOn ? 'Waiting on: ' + lc.waitingOn : '', lc.actionDate ? 'By: ' + lc.actionDate : '', lc.followup ? 'Follow-up: ' + lc.followup : '', lc.reasons.length ? 'Issues: ' + lc.reasons.map((x) => x.text).join('; ') : ''].filter(Boolean).join(' | ')); });
      out.push('');
    });
    if (SC.data) SC.data.sectionDefs.forEach((s) => { const ids = SC.data.sections[s.key]; out.push('SUBCONTRACTOR: ' + s.label.toUpperCase() + ' (' + ids.length + ')'); if (!ids.length) out.push('  none');
      ids.forEach((id) => { const o = SC.data.lines.find((l) => l.id === id); if (o) out.push('- ' + [o.part_no, o.so_no ? 'SO ' + o.so_no : '', o.stage + ' / ' + o.status, o.next ? 'Action: ' + o.next : '', o.owner_role === 'me' ? 'Who: me' : o.waitingOn ? 'Waiting on: ' + o.waitingOn : '', o.followup ? 'Follow-up: ' + o.followup : ''].filter(Boolean).join(' | ')); }); out.push(''); });
    return out.join('\n');
  }
  // the dashboard's stage tiles open the board on the matching columns
  const SC_GROUP_COLUMNS = { 'Decision': ['request'], 'Quotation': ['request', 'quoteReq', 'quoteRcv', 'review'], 'SO request & number': ['order'], 'PO': ['order'], 'Production': ['production'], 'Shipment & arrival': ['ready', 'transit', 'arrived'] };
  async function openScFiltered(chip, stage) { await openSubcon('subcon'); Object.assign(BF, { chip: 'active', q: '', vendor: '', since: '', stages: SC_GROUP_COLUMNS[stage] || null }); $('sc-q').value = ''; renderScBoard(); }
  const LONG_DATE = () => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const within = (iso, n) => { if (!isIso(iso || '')) return false; const d = daysUntil(parseDate(iso)); return d !== null && d >= 0 && d <= n; };
  // a BPO needs you when it is late, has gone quiet, has a critical part, or the next step is yours (counted per BPO, not per part)
  const scNeeds = (sc) => ((sc && sc.board) || []).filter((b) => b.stage !== 'closed' && (b.overdue || b.stale || b.crit > 0 || b.nextWho === 'Me'));
  // everything that needs you, inhouse and subcontractor together, most urgent first
  function dashActions(dash, sc) {
    const items = [];
    (dash ? dash.rows : []).forEach((r) => {
      const lc = r.lc; if (!lc || !['A', 'C', 'E'].includes(lc.section)) return; const crit = lc.reasons.some((x) => x.level === 'crit');
      items.push({ id: r.id, kind: 'Inhouse', crit, rank: lc.rank, title: (norm(r.so_no) ? 'SO ' + norm(r.so_no) : 'Part check') + ' · ' + norm(r.part_no), sub: [norm(r.customer), norm(r.qty) ? norm(r.qty) + ' pcs' : '', r.stage].filter(Boolean).join(' · '),
        action: lc.next || lc.status, who: lc.owner === 'me' ? 'Me' : lc.waitingOn, by: lc.actionDate || lc.followup, why: lc.reasons.slice(0, 2), open: () => openById(r.id) });
    });
    scNeeds(sc).forEach((b) => {
      const crit = b.color === 'red';
      items.push({ kind: 'Subcontractor', crit, rank: (crit ? 0 : 100000) + 5000, title: bpoName(b) + ' · ' + b.parts + (b.parts === 1 ? ' part' : ' parts'), sub: b.summary || boardLabel(b.stage),
        action: b.next || boardLabel(b.stage), who: b.nextWho, by: b.nextBy, why: b.flags.slice(0, 2).map((t) => ({ level: crit ? 'crit' : 'warn', text: t })), open: () => openBpo(b) });
    });
    return items.sort((a, b) => (b.crit - a.crit) || (a.rank - b.rank));
  }
  // SO due dates and subcontractor arrivals in the next n days (overdue ones are on the to-do list instead)
  function dashUpcoming(dash, sc, n) {
    const out = [];
    (dash ? dash.rows : []).filter((r) => rowOpen(r) && dueWithin(r, n)).forEach((r) => out.push({ date: toIso(norm(r.due)), kind: 'Inhouse', title: (norm(r.so_no) ? 'SO ' + norm(r.so_no) : 'Part check') + ' · ' + norm(r.part_no), sub: 'Due · ' + r.stage, open: () => openById(r.id) }));
    (sc ? sc.lines : []).filter((o) => o.open && within(o.expected, n)).forEach((o) => out.push({ date: o.expected, kind: 'Subcontractor', title: o.part_no + ' · ' + qtyFmt(o.qty) + ' pcs', sub: 'Arrives at CAMCO' + (o.bpo_no ? ' · ' + o.bpo_no : ''), open: () => scEditLine(o) }));
    return out.filter((x) => x.date).sort((a, b) => a.date.localeCompare(b.date));
  }
  const kindTag = (k) => el('span', { class: 'tag-kind ' + (k === 'Inhouse' ? 'in' : 'sub'), text: k });
  // SO Tracker counts from the planner's last run (summary only: the report itself is ~1 MB)
  async function loadStSummary() {
    const r = await api('stGet', { summary: true });
    state.stSum = r.ok ? r : null; state.stSumAt = Date.now();
    if (!$('view-dash').hidden && state.dashAll) renderDash(state.dashAll, SC.data);
  }
  // horizontal bar chart: [[label, count, onclick]]
  function barChart(items, emptyText) {
    const max = Math.max(1, ...items.map((i) => i[1]));
    if (!items.some((i) => i[1])) return el('p', { class: 'muted', text: emptyText });
    return el('div', { class: 'hbars' }, ...items.map(([label, n, go]) => el('button', { class: 'hbar', type: 'button', onclick: go, disabled: !n, title: n + ' · ' + label },
      el('span', { class: 'hbl', text: label }), el('span', { class: 'hbt' }, el('span', { class: 'hbf', style: 'width:' + Math.round(n / max * 100) + '%' })), el('b', { class: 'hbn', text: String(n) }))));
  }
  function renderDash(dash, sc) {
    const rows = dash ? dash.rows.filter(rowOpen) : [], open = sc ? sc.lines.filter((o) => o.open) : [];
    const needSc = scNeeds(sc), actions = dashActions(dash, sc);
    const mine = actions.filter((a) => a.who === 'Me' || a.kind === 'Subcontractor');   // a flagged BPO is on you to chase
    const lateIn = rows.filter((r) => r.lc && r.lc.daysToDue !== null && r.lc.daysToDue < 0).length, lateSc = open.filter((o) => o.section === 'overdue').length;
    const soonIn = rows.filter((r) => dueWithin(r, 14)).length, soonSc = open.filter((o) => within(o.expected, 14)).length;
    const pcsIn = rows.reduce((t, r) => t + (parseFloat(norm(r.qty).replace(/,/g, '')) || 0), 0);
    navBadge('nb-dash', mine.length, mine.some((a) => a.crit) ? 'bad' : 'warn'); navBadge('nb-inhouse', mine.filter((a) => a.kind === 'Inhouse').length); navBadge('nb-subcon', needSc.length);
    $('dash2-sub').textContent = LONG_DATE() + (mine.length ? ' · ' + mine.length + ' thing' + (mine.length === 1 ? '' : 's') + ' need you' : ' · nothing needs you right now');
    const goIn = (chip, stage) => () => { state.chip = chip; state.stage = stage || ''; state.mat = ''; goHome(); };
    const jump = (id) => () => { const t = $(id); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    // 1) key numbers
    const kpi = (tone, n, label, sub, go, extra) => el('button', { class: 'kpi ' + tone, type: 'button', onclick: go }, el('span', { class: 'kpil', text: label }), el('span', { class: 'kpin', text: String(n) }), el('small', { text: sub }), extra || '');
    const st = state.stSum, stc = st && st.counts ? st.counts : null;
    $('dash2-tiles').replaceChildren(
      kpi('info', rows.length, 'Open SOs', fmtN(pcsIn, 0) + ' pcs · ' + open.length + ' subcontract lines', goIn('all')),
      kpi(mine.length ? 'warn' : 'ok', mine.length, 'Need you', 'Inhouse ' + mine.filter((a) => a.kind === 'Inhouse').length + ' · Subcontractor ' + mine.filter((a) => a.kind !== 'Inhouse').length, jump('dash2-actions')),
      kpi(lateIn + lateSc ? 'bad' : 'ok', lateIn + lateSc, 'Overdue', 'SOs ' + lateIn + ' · subcontract ' + lateSc, jump('dash2-actions')),
      kpi('info', soonIn + soonSc, 'Due or arriving · 14 days', 'SOs ' + soonIn + ' · subcontract ' + soonSc, jump('dash2-coming')),
      !isAdmin() ? '' : kpi(stc && stc['OPEN SO'] ? 'warn' : 'ok', stc ? (stc['OPEN SO'] || 0) : '—', 'SO Tracker: open SO now', stc ? 'Urgent review ' + (stc['URGENT REVIEW REQUIRED'] || 0) + ' · ' + (st.parts || 0) + ' parts checked' : (st === null ? 'not available' : 'loading…'), openSoTracker,
        st && st.run_at ? el('small', { class: 'kpit', text: 'Planner run ' + st.run_at }) : ''));
    // 1b) how many open SOs sit in Analysis / ANR / RFS, per customer section, and for how long
    const ageH = (r) => (r.statusSince && !isNaN(Date.parse(r.statusSince)) ? (Date.now() - Date.parse(r.statusSince)) / 3600000 : null);
    const ageTxt = (h) => { const x = Math.floor(h), d = Math.floor(x / 24); return d ? d + ' d ' + (x % 24) + ' h' : x + ' h'; };
    const goWait = (seg, st) => () => { state.seg = seg; try { localStorage.setItem('inhouseSeg', seg); } catch (e) { /* private mode */ } state.chip = st; state.stage = ''; state.mat = ''; goHome(); };
    const segsHere = SEGMENTS.filter(([s]) => s !== 'OTHER' || rows.some((r) => segOf(r.customer) === 'OTHER'));
    const waitRows = [];
    Object.keys(WAIT_NAMES).forEach((st) => segsHere.forEach(([seg, segLabel]) => {
      const list = rows.filter((r) => norm(r.status).trim() === st && segOf(r.customer) === seg), hs = list.map(ageH).filter((h) => h !== null);
      if (!list.length) return;
      waitRows.push({ st, seg, segLabel, n: list.length, a: hs.filter((h) => h <= 24).length, b: hs.filter((h) => h > 24 && h <= 48).length, c: hs.filter((h) => h > 48).length, max: hs.length ? Math.max(...hs) : null });
    }));
    const wcell = (n, tone) => el('td', { class: 'num' + (n && tone ? ' ' + tone : '') }, n ? String(n) : '–');
    $('dash2-wait').replaceChildren(el('div', { class: 'sechead' }, el('h3', { text: 'Waiting in Analysis, ANR and RFS' }), el('span', { class: 'muted small', text: 'open SOs by time in their current status · click a row to open the list' })),
      waitRows.length ? el('div', { class: 'tablewrap' }, el('table', { class: 'datatable waittable' },
        el('thead', {}, el('tr', {}, ['Status', 'Section', 'SOs', 'Under 24 h', '24–48 h', 'Over 48 h', 'Longest'].map((h) => el('th', { text: h })))),
        el('tbody', {}, ...waitRows.map((w) => el('tr', { tabindex: 0, title: 'Show these SOs in Inhouse · ' + w.segLabel, onclick: goWait(w.seg, w.st), onkeydown: (e) => { if (e.key === 'Enter') goWait(w.seg, w.st)(); } },
          el('td', {}, el('b', { text: WAIT_NAMES[w.st] })), el('td', { text: w.segLabel }), el('td', { class: 'num' }, el('b', { text: String(w.n) })),
          wcell(w.a), wcell(w.b, 'warn'), wcell(w.c, 'bad'),
          el('td', { class: 'num' + (w.max > 48 ? ' bad' : w.max > 24 ? ' warn' : '') , text: w.max === null ? '—' : ageTxt(w.max) })))))) : el('p', { class: 'muted', text: 'No open SOs in Analysis, ANR or RFS.' }));
    // 2) where things are
    const inhStages = STAGE_GROUPS.map((g) => g[0]);
    $('dash2-inh').replaceChildren(el('div', { class: 'sechead' }, el('h3', { text: 'Inhouse SOs by stage' }), el('button', { class: 'btn btn-sm', type: 'button', text: 'Open Inhouse ›', onclick: goIn('all') })),
      barChart(inhStages.map((n) => [n, rows.filter((r) => groupOf(r) === n).length, goIn('all', n)]), 'No open SOs.'),
      el('p', { class: 'muted small', text: rows.filter(isWaiting).length + ' waiting on others · ' + rows.filter(matRisk).length + ' with material late or at risk' }));
    $('dash2-sc').replaceChildren(el('div', { class: 'sechead' }, el('h3', { text: 'Subcontractor pipeline' }), el('button', { class: 'btn btn-sm', type: 'button', text: 'Open Subcontractor ›', onclick: () => openSubcon('subcon') })),
      sc ? barChart(SC_GROUPS.filter((g) => g[1].length).map((g) => [g[0], open.filter((o) => scGroupOf(o) === g[0]).length, () => openScFiltered('all', g[0])]), 'No open subcontract lines.') : el('p', { class: 'muted', text: 'Subcontractor data is unavailable.' }),
      sc ? el('p', { class: 'muted small', text: qtyFmt(open.reduce((t, o) => t + (o.remaining || 0), 0)) + ' pcs still to arrive · ' + needSc.length + ' BPO' + (needSc.length === 1 ? '' : 's') + ' need attention' }) : '');
    // 3) to do: today, this week, waiting on others
    const t0 = today();
    const todayL = mine.filter((a) => a.crit || !a.by || a.by <= t0), weekL = mine.filter((a) => !todayL.includes(a));
    const waitMap = new Map();
    actions.filter((a) => !mine.includes(a)).concat(rows.filter((r) => isWaiting(r) && !actions.some((a) => a.id === r.id)).map((r) => ({ id: r.id, kind: 'Inhouse', title: soLabel(r) + ' · ' + norm(r.part_no), action: r.lc.next || r.lc.status, who: r.lc.waitingOn, by: r.lc.followup, open: () => openById(r.id) })))
      .forEach((a) => { const k = a.who || 'Someone else'; if (!waitMap.has(k)) waitMap.set(k, []); waitMap.get(k).push(a); });
    const item = (a) => el('button', { class: 'todo' + (a.crit ? ' crit' : ''), type: 'button', onclick: a.open },
      el('span', { class: 'todot' }, kindTag(a.kind), ' ', el('b', { text: a.title })), el('span', { class: 'todoa', text: a.action || '' }),
      el('small', { text: [a.by ? (a.by < t0 ? 'was due ' : 'by ') + dshort(a.by) : '', (a.why || []).map((x) => x.text).slice(0, 1).join('')].filter(Boolean).join(' · ') }));
    const CAP = 6, all = state.dashAllActions;
    const col = (title, list, emptyText, tone) => el('div', { class: 'todocol ' + (tone || '') }, el('h4', {}, title, el('b', { text: String(list.length) })),
      list.length ? el('div', { class: 'todolist' }, ...list.slice(0, all ? list.length : CAP).map(item)) : el('p', { class: 'muted small', text: emptyText }),
      list.length > CAP && !all ? el('button', { class: 'btn btn-sm', type: 'button', text: 'Show all ' + list.length, onclick: () => { state.dashAllActions = true; renderDash(dash, sc); } }) : '');
    const waits = [...waitMap.entries()].sort((a, b) => b[1].length - a[1].length);
    const waitCol = el('div', { class: 'todocol' }, el('h4', {}, 'Waiting on others', el('b', { text: String(waits.reduce((t, w) => t + w[1].length, 0)) })),
      waits.length ? el('div', { class: 'waitlist' }, ...waits.slice(0, all ? waits.length : 6).map(([who, list]) => el('details', { class: 'waitgrp' }, el('summary', {}, el('span', { text: who }), el('b', { text: String(list.length) })), el('div', { class: 'todolist' }, ...list.map(item))))) : el('p', { class: 'muted small', text: 'Nobody else owes you anything.' }));
    $('dash2-actions').replaceChildren(el('div', { class: 'sechead' }, el('h3', { text: 'To do' }), el('span', { class: 'muted small', text: 'most urgent first' }), all ? el('button', { class: 'btn btn-sm', type: 'button', text: 'Show fewer', onclick: () => { state.dashAllActions = false; renderDash(dash, sc); } }) : ''),
      el('div', { class: 'todocols' }, col('Today', todayL, 'Nothing due today.', 'today'), col('This week and later', weekL, 'Nothing else on your list.'), waitCol));
    // 4) how far each inhouse SO is (SO release status bar from the sheet; material bar alongside)
    const withPct = rows.filter((r) => r.soBar !== null && r.soBar !== undefined).sort((a, b) => a.soBar - b.soBar);
    const avg = withPct.length ? Math.round(withPct.reduce((t, r) => t + r.soBar, 0) / withPct.length) : null;
    const CAPC = 10, allC = state.dashAllComp;
    const pbar = (v, cls) => el('span', { class: 'pbar ' + (cls || '') }, el('span', { style: 'width:' + Math.max(0, Math.min(100, v)) + '%' }));
    $('dash2-comp').replaceChildren(el('div', { class: 'sechead' }, el('h3', { text: 'SO completion' }), el('span', { class: 'muted small', text: withPct.length ? 'average ' + avg + '% · least complete first' : '' })),
      withPct.length ? el('div', { class: 'complist' }, ...withPct.slice(0, allC ? withPct.length : CAPC).map((r) => el('button', { class: 'comp', type: 'button', onclick: () => openById(r.id), title: 'SO release ' + r.soBar + '%' + (r.matBar !== null && r.matBar !== undefined ? ' · material ' + r.matBar + '%' : '') },
        el('span', { class: 'compt' }, el('b', { text: soLabel(r) }), el('small', { text: norm(r.part_no) + ' · ' + (r.stage || '') })),
        el('span', { class: 'compb' }, pbar(r.soBar, r.soBar >= 80 ? 'hi' : r.soBar >= 40 ? 'mid' : 'lo'), r.matBar !== null && r.matBar !== undefined ? pbar(r.matBar, 'mat') : ''),
        el('b', { class: 'compn', text: Math.round(r.soBar) + '%' })))) : el('p', { class: 'muted', text: 'No open SOs with a completion % yet.' }),
      withPct.length > CAPC ? el('button', { class: 'btn btn-sm', type: 'button', text: allC ? 'Show fewer' : 'Show all ' + withPct.length, onclick: () => { state.dashAllComp = !allC; renderDash(dash, sc); } }) : '',
      withPct.length ? el('p', { class: 'muted small', text: 'Thick bar: SO release progress. Thin bar: material.' }) : '');
    // 5) next 30 days, by week
    const up = dashUpcoming(dash, sc, 30), weeks = [0, 1, 2, 3, 4].map((i) => ({ i, items: [] }));
    up.forEach((u) => { const w = Math.min(4, Math.floor(daysUntil(parseDate(u.date)) / 7)); weeks[w].items.push(u); });
    const wkName = (i) => { const s = new Date(startOfToday().getTime() + i * 7 * 86400000), e = new Date(s.getTime() + 6 * 86400000); return (i === 0 ? 'Next 7 days' : shortDate(s).replace(/, \d+$/, '') + ' – ' + shortDate(e).replace(/, \d+$/, '')); };
    $('dash2-coming').replaceChildren(el('div', { class: 'sechead' }, el('h3', { text: 'Next 30 days' }), el('span', { class: 'muted small', text: 'SO due dates and subcontractor arrivals' })),
      up.length ? el('div', { class: 'tline' }, ...weeks.filter((w) => w.i < 4 || w.items.length).map((w) => el('div', { class: 'tweek' }, el('h4', {}, wkName(w.i), el('b', { text: String(w.items.length) })),
        w.items.length > 6 && !state.dashAllTl ? el('button', { class: 'btn btn-sm tmore', type: 'button', text: '+' + (w.items.length - 6) + ' more', onclick: () => { state.dashAllTl = true; renderDash(dash, sc); } }) : '',
        w.items.length ? el('div', { class: 'tlist' }, ...w.items.slice(0, state.dashAllTl ? w.items.length : 6).map((u) => el('button', { class: 'titem ' + (u.kind === 'Inhouse' ? 'in' : 'sub'), type: 'button', onclick: u.open },
          el('span', { class: 'tdate', text: shortDate(parseDate(u.date)).replace(/, \d+$/, '') }), el('span', { class: 'tmain' }, el('b', { text: u.title }), el('small', { text: u.kind + ' · ' + u.sub }))))) : el('p', { class: 'muted small', text: 'Nothing.' })))) : el('p', { class: 'muted', text: 'No SO due dates or arrivals in the next 30 days.' }));
  }

  // ---------- inhouse list
  async function loadDashboard(fresh) {
    setDashMode(); show('view-admin'); $('btn-refresh').hidden = false;
    if (!fresh && state.dashRaw && isFresh(state.dashListAt) && state.dashClosed === $('incl-closed').checked) { applyDashboard(state.dashRaw); return; }
    $('grid').tBodies[0].replaceChildren(el('tr', {}, el('td', { colspan: 8, class: 'muted', text: 'Loading…' })));
    const ls = $('list-status'); ls.className = 'statusline'; ls.textContent = '';
    $('btn-refresh').disabled = true;
    const r = await api(canSeeAll() ? 'dashboard' : 'mySOs', { includeClosed: $('incl-closed').checked, fresh: !!fresh, today: today() });
    $('btn-refresh').disabled = false;
    if (!r.ok) {
      if (r.code === 'UNAUTHENTICATED') return showLogin(r.error);
      ls.className = 'statusline err'; ls.textContent = r.error + ' (data unavailable)'; return;
    }
    state.dashListAt = Date.now(); state.dashClosed = $('incl-closed').checked;
    applyDashboard(r);
  }
  // Inhouse is split by customer: each section has its own list, tiles, stages and material totals
  const SEGMENTS = [['RAYMOND', 'Raymond'], ['IR', 'IR'], ['OTHER', 'Other customers']];
  const segOf = (cust) => { const c = norm(cust).trim().toUpperCase(); return /^IR\b/.test(c) ? 'IR' : /RAYMOND/.test(c) ? 'RAYMOND' : 'OTHER'; };
  state.seg = (() => { try { const s = localStorage.getItem('inhouseSeg'); return SEGMENTS.some((x) => x[0] === s) ? s : 'RAYMOND'; } catch (e) { return 'RAYMOND'; } })();
  function setSeg(s) {
    state.seg = s; try { localStorage.setItem('inhouseSeg', s); } catch (e) { /* private mode */ }
    state.chip = 'all'; state.stage = ''; state.mat = ''; $('q').value = '';
    if (state.dashRaw) applyDashboard(state.dashRaw);
  }
  function renderSegTabs(raw) {
    const n = {}; raw.rows.filter(rowOpen).forEach((r) => { const s = segOf(r.customer); n[s] = (n[s] || 0) + 1; });
    const has = {}; raw.rows.forEach((r) => { has[segOf(r.customer)] = true; }); Object.keys(raw.custCounts || {}).forEach((c) => { has[segOf(c)] = true; });
    $('segtabs').replaceChildren(...SEGMENTS.filter(([s]) => s !== 'OTHER' || has.OTHER || state.seg === 'OTHER').map(([s, label]) =>
      el('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(state.seg === s), onclick: () => { if (state.seg !== s) setSeg(s); } }, label, el('span', { class: 'tc', text: String(n[s] || 0), title: (n[s] || 0) + ' open' }))));
  }
  function applyDashboard(raw) {
    state.dashRaw = raw;
    const seg = state.seg, counts = {};
    if (raw.custCounts) Object.entries(raw.custCounts).forEach(([c, by]) => { if (segOf(c) !== seg) return; Object.entries(by).forEach(([st, k]) => { counts[st] = (counts[st] || 0) + k; }); });
    const r = Object.assign({}, raw, { rows: raw.rows.filter((x) => segOf(x.customer) === seg), counts: raw.custCounts ? counts : null });
    state.dash = r;
    navBadge('nb-inhouse', raw.rows.filter((x) => rowOpen(x) && isMine(x)).length);
    $('dash-title').textContent = 'Inhouse · ' + (SEGMENTS.find((x) => x[0] === seg) || [, ''])[1];
    renderSegTabs(raw);
    $('refreshed').textContent = 'Updated ' + new Date(r.refreshedAt).toLocaleTimeString();
    renderKpis(r.rows); renderPipeline(r.rows); renderMatReq(r.rows); if (r.stock) renderCards(r); buildChips(); applyView();
  }
  const rowClosed = (r) => /CLOSE/.test(norm(r.status));
  const rowDue = (r) => parseDate(r.due);
  const rowProgress = (r) => { const a = [r.soBar, r.matBar].filter((x) => x !== null); return a.length ? Math.min.apply(null, a) : 1000; };
  const awaitingQuote = (r) => norm(r.reqQuote).trim().toUpperCase() === 'YES' && !/^(y|stock|req|rec)/i.test(norm(r.quoteReceived).trim());
  const isMine = (r) => !!r.lc && r.lc.owner === 'me', isWaiting = (r) => !!r.lc && r.lc.owner !== 'me' && r.lc.owner !== 'none';
  const matRisk = (r) => !!r.lc && (r.lc.matStatus === 'Late' || r.lc.matStatus === 'At Risk'), dueWithin = (r, n) => !!r.lc && r.lc.daysToDue !== null && r.lc.daysToDue >= 0 && r.lc.daysToDue <= n;
  function renderKpis(rows) {
    const open = rows.filter(rowOpen), mine = open.filter(isMine), waiting = open.filter(isWaiting), risk = open.filter(matRisk), soon = open.filter((r) => dueWithin(r, 14)), late = open.filter((r) => r.lc && r.lc.daysToDue !== null && r.lc.daysToDue < 0);
    const pcs = open.reduce((t, r) => t + (parseFloat(norm(r.qty).replace(/,/g, '')) || 0), 0), plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    $('dash-sub').textContent = open.length ? plural(open.length, 'open SO') + ' · ' + fmtN(pcs, 0) + ' pcs · ' + mine.length + ' need your action' : 'No open SOs.';
    const fc = (tone, n, label, sub, go) => el('button', { class: 'fc ' + tone, type: 'button', onclick: go }, el('span', { class: 'fcn', text: String(n) }), el('span', { class: 'fcl', text: label }), el('small', { text: sub }));
    const go = (c) => () => { state.chip = c; state.stage = ''; state.mat = ''; renderPipeline(state.dash.rows); renderMatReq(state.dash.rows); buildChips(); applyView(); $('grid').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    const by = {}; waiting.forEach((r) => { const w = r.lc.waitingOn || 'Others'; by[w] = (by[w] || 0) + 1; });
    const who = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([w, n]) => w + ' ' + n).join(' · ');
    const dueNow = mine.filter((r) => r.lc.followupDue).length, lateMat = risk.filter((r) => r.lc.matStatus === 'Late').length;
    $('kpis').replaceChildren(fc(mine.length ? 'warn' : 'ok', mine.length, 'Needs my action', dueNow ? dueNow + ' follow-up' + (dueNow === 1 ? '' : 's') + ' due now' : mine.length ? 'on your list' : 'nothing waiting for you', go('mine')),
      fc('info', waiting.length, 'Waiting on others', who || 'nobody to chase', go('waiting')),
      fc(risk.length ? 'bad' : 'ok', risk.length, 'Material at risk', risk.length ? lateMat + ' late · ' + (risk.length - lateMat) + ' at risk' : 'deliveries on track', go('risk')),
      fc(late.length ? 'bad' : soon.length ? 'warn' : 'ok', soon.length, 'Due in 14 days', late.length ? late.length + ' already overdue' : 'none overdue', go('soon')));
  }
  // ---------- inhouse planning: pipeline by stage, material roll-up
  const STAGE_GROUPS = TAB_DEFS.filter((t) => t[1].length);   // same groups as the SO page
  const groupOf = (r) => { const g = r.lc ? STAGE_GROUPS.find((t) => t[1].includes(r.lc.stage)) : null; return g ? g[0] : ''; };
  const rowOpen = (r) => !rowClosed(r) && !(r.lc && (r.lc.status === 'Closed — Verified' || r.lc.status === 'Cancelled / Not Required'));
  const matKey = (r) => (r.steelType ? [r.steelType, r.barType, r.barSize].map((x) => x || '?').join(' | ') : '');
  const fmtN = (n, d) => (n === null || n === undefined ? '—' : Number(n).toLocaleString(undefined, { maximumFractionDigits: d === undefined ? 1 : d }));
  function renderPipeline(rows) {
    const open = rows.filter(rowOpen);
    $('pipeline').replaceChildren(...STAGE_GROUPS.map(([title, stages]) => {
      const here = open.filter((r) => groupOf(r) === title), mine = here.filter(isMine).length, late = here.filter((r) => r.lc && r.lc.daysToDue !== null && r.lc.daysToDue < 0).length;
      return el('li', {}, el('button', { class: 'fstep' + (state.stage === title ? ' on' : '') + (here.length ? '' : ' empty'), type: 'button', 'aria-pressed': String(state.stage === title), title: here.length ? [mine ? mine + ' need you' : '', late ? late + ' overdue' : ''].filter(Boolean).join(' · ') || 'on track' : 'none',
        onclick: () => { state.stage = state.stage === title ? '' : title; renderPipeline(state.dash.rows); applyView(); } },
        el('span', { class: 'fsn', text: String(here.length) }), el('b', { text: title }), mine ? el('i', { class: 'fdot warn', title: mine + ' need you' }) : '', late ? el('i', { class: 'fdot bad', title: late + ' overdue' }) : ''));
    }));
  }
  function renderMatReq(rows) {
    const need = rows.filter((r) => rowOpen(r) && !r.matReceived && !(r.lc && r.lc.stage < 6));
    const groups = {}, nodata = [];
    need.forEach((r) => {
      const k = matKey(r); if (!k) { nodata.push(r); return; }
      const g = groups[k] || (groups[k] = { key: k, steel: r.steelType, bar: r.barType, size: r.barSize, sos: 0, bars: 0, ft: 0, lbs: 0, short: 0, unknown: 0 });
      g.sos++; g.bars += r.reqBar || 0; g.ft += r.reqFt || 0; g.lbs += r.reqLbs || 0;
      if (r.reqFt === null || r.availFt === null) g.unknown++; else if (r.availFt < r.reqFt) g.short++;
    });
    const list = Object.values(groups).sort((x, y) => y.lbs - x.lbs), tot = list.reduce((t, g) => ({ bars: t.bars + g.bars, lbs: t.lbs + g.lbs }), { bars: 0, lbs: 0 });
    $('matreq-sub').textContent = need.length ? need.length + ' SO' + (need.length === 1 ? '' : 's') + ' · ' + fmtN(Math.ceil(tot.bars), 0) + ' bars · ' + fmtN(tot.lbs, 0) + ' lbs' : '';
    const pick = (k) => () => { state.mat = state.mat === k ? '' : k; renderMatReq(state.dash.rows); applyView(); if (state.mat) $('grid').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    const CAP = 6, shown = state.matAll ? list : list.slice(0, CAP);
    const row = (g) => el('button', { class: 'mrow' + (state.mat === g.key ? ' picked' : ''), type: 'button', onclick: pick(g.key), title: 'Show the SOs that need this material' },
      el('span', { class: 'mmain' }, el('b', { text: [g.steel, g.bar].filter(Boolean).join(' ') }), el('small', { text: (g.size || '') + (g.size ? ' · ' : '') + g.sos + ' SO' + (g.sos === 1 ? '' : 's') })),
      el('span', { class: 'mnum' }, el('b', { text: fmtN(Math.ceil(g.bars), 0) + ' bars' }), el('small', { text: fmtN(g.ft, 0) + ' ft · ' + fmtN(g.lbs, 0) + ' lbs' })),
      g.short ? el('span', { class: 'badge sc-bad', text: g.short + ' short' }) : g.unknown === g.sos ? el('span', { class: 'badge sc-muted', text: 'no stock data' }) : el('span', { class: 'badge sc-ok', text: 'in stock' }));
    const kids = shown.map(row);
    if (nodata.length) kids.push(el('button', { class: 'mrow' + (state.mat === 'none' ? ' picked' : ''), type: 'button', onclick: pick('none') }, el('span', { class: 'mmain' }, el('b', { text: 'No steel data' }), el('small', { text: nodata.length + ' SO' + (nodata.length === 1 ? '' : 's') + ': part missing from STEEL USAGE' })), el('span'), el('span', { class: 'badge sc-warn', text: 'fix' })));
    if (list.length > CAP) kids.push(el('button', { class: 'btn btn-sm dmore', type: 'button', text: state.matAll ? 'Show fewer' : 'Show all ' + list.length + ' ›', onclick: () => { state.matAll = !state.matAll; renderMatReq(rows); } }));
    $('matreq-list').replaceChildren(...(kids.length ? kids : [el('p', { class: 'muted', text: need.length ? 'Nothing to show.' : 'Every open SO has its material.' })]));
  }
  function freshness(cardId, whenId, subId, whenIso, subText, emptyText, staleDays) {
    const card = $(cardId), w = $(whenId), s = $(subId);
    card.classList.remove('stale', 'never');
    if (!whenIso) { w.textContent = emptyText; s.textContent = 'Upload a file to enable checks.'; card.classList.add('never'); return; }
    const d = daysAgo(whenIso);
    w.textContent = fmtWhen(whenIso);
    s.textContent = (d === null ? '' : d === 0 ? 'Updated today' : 'Updated ' + d + ' day' + (d === 1 ? '' : 's') + ' ago') + (subText ? ' · ' + subText : '');
    if (d !== null && d > (staleDays || 30)) card.classList.add('stale');
  }
  function renderCards(r) {
    const dc = $('data-card'), inv = r.stock && r.stock.meta ? daysAgo(r.stock.meta.uploadedAt) : null, needs = !r.stock || !r.stock.has || inv === null || inv > 1 || !(r.steel && r.steel.meta);
    $('data-sub').textContent = !r.stock || !r.stock.has ? '· inventory never uploaded' : inv > 1 ? '· inventory is ' + inv + ' days old: upload today\'s file' : '· inventory up to date'; $('data-sub').className = 'small ' + (needs ? 'tone-bad' : 'muted');
    if (needs && !state.dataSeen) { dc.open = true; state.dataSeen = true; }
    const sm = r.stock.meta || {};
    freshness('card-stock', 'stock-when', 'stock-sub', r.stock.has ? sm.uploadedAt : null,
      r.stock.count.toLocaleString() + ' parts' + (sm.uploadedBy ? ' · by ' + sm.uploadedBy : '') + (sm.fileName ? ' · ' + sm.fileName : '') + (daysAgo(sm.uploadedAt) > 1 ? ' · upload today\'s file' : ''), 'Never uploaded', 1);
    const st = r.steel.meta;
    freshness('card-steel', 'steel-when', 'steel-sub', st ? st.at : null,
      st ? st.count + ' rows' + (st.by ? ' · by ' + st.by : '') + (st.fileName ? ' · ' + st.fileName : '') : '', 'Not updated through the app yet');
  }
  // the status tiles on the Inhouse board: [status, label, explanation]
  const METRIC_LIST = [['1. ANALYSIS', 'Analysis', 'analysis for SO release'], ['1.ANR', 'ANR', 'approved, not released'], ['2.RFS', 'RFS', 'request for SO'], ['3.OPEN', 'Open', 'SO open'], ['5.HOLD', 'On hold', ''], ['4.CLOSE', 'Closed', '']];
  const WAIT_LIMITS = { '1. ANALYSIS': [24], '1.ANR': [24], '2.RFS': [24, 48] };   // hours shown on the status tiles
  const WAIT_NAMES = { '1. ANALYSIS': 'Analysis', '1.ANR': 'ANR', '2.RFS': 'RFS' };
  // short, readable field name for the Missing fields column ("PO APPROVE DATE" -> "PO approve date")
  const fieldShort = (k) => { const f = state.byKey[k]; let t = String(f ? f.label : k).replace(/\(.*?\)/g, '').replace(/[?:]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    t = t.replace(/\b(po|so|ft|lbs|qty)\b/g, (m) => m.toUpperCase()); return t.charAt(0).toUpperCase() + t.slice(1); };
  function pctCell(p) {
    if (p === null || p === undefined) return el('span', { class: 'muted', text: '—' });
    const v = Math.max(0, Math.min(100, Math.round(p))), tone = v >= 80 ? 'hi' : v >= 40 ? 'mid' : 'lo';
    return el('span', { class: 'bpct ' + tone, title: 'SO release ' + v + '% complete' }, el('b', { text: v + '%' }), el('span', { class: 'pbar ' + tone }, el('span', { style: 'width:' + v + '%' })));
  }
  // the SO's current stage first (what to fill in now), then the stages before it, then the ones after
  // copy one stage table as tab-separated text: pastes as a table into Excel, Google Sheets, Outlook or Word
  async function copyStage(title, rows) {
    const cell = (v) => String(v === null || v === undefined ? '' : v).replace(/[\t\r\n]+/g, ' ').trim();
    const head = ['SO #', 'Part', 'Customer', 'Qty', 'Status', 'Next action', 'Complete %', 'Missing fields', 'Who', 'Do by', 'Material', 'Time in status', 'Due'];
    const lines = [head.join('\t')].concat(rows.map((r) => {
      const lc = r.lc || {}, mine = lc.owner === 'me', by = mine ? lc.actionDate : lc.followup;
      const h = r.statusSince && !isNaN(Date.parse(r.statusSince)) ? Math.floor((Date.now() - Date.parse(r.statusSince)) / 3600000) : null;
      return [norm(r.so_no) || 'Part check', norm(r.part_no), norm(r.customer), norm(r.qty), norm(r.status), lc.next || '', r.soBar === null || r.soBar === undefined ? '' : Math.round(r.soBar) + '%',
        missingOrdered(r.missing, r).map(fieldShort).join(', '), mine ? 'You' : (lc.waitingOn || ''), by || '', lc.matStatus || '',
        h === null ? '' : (h >= 24 ? Math.floor(h / 24) + ' d ' + (h % 24) + ' h' : h + ' h'), norm(r.due)].map(cell).join('\t');
    }));
    try { await navigator.clipboard.writeText(lines.join('\n')); toast(rows.length + ' row' + (rows.length === 1 ? '' : 's') + ' of ' + title + ' copied: paste into Excel or an email.'); }
    catch (e) { toast('Copy was blocked by the browser. Use Export CSV instead.', true); }
  }
  function missingOrdered(keys, r) {
    const tabs = tabList(), cur = r && r.lc ? tabForStage(r.lc.stage) : 0, rank = {};
    tabs.forEach(([, , ks], i) => { const pri = i === cur ? 0 : i < cur ? 1 : 2; ks.forEach((k, j) => { rank[k] = pri * 1000 + i * 100 + j; }); });
    return (keys || []).slice().sort((x, y) => (rank[x] ?? 9e9) - (rank[y] ?? 9e9));
  }
  function missingCell(keys, r) {
    const list = missingOrdered(keys, r).map(fieldShort);
    if (!list.length) return el('span', { class: 'bmiss none', text: keys ? 'Nothing missing' : '—' });
    const SHOW = 3, box = el('span', { class: 'bmiss', title: list.length + ' missing:\n' + list.join('\n') });
    const draw = (all) => box.replaceChildren(...(all ? list : list.slice(0, SHOW)).map((t) => el('span', { class: 'mchip', text: t })),
      list.length > SHOW ? el('button', { class: 'mmore', type: 'button', text: all ? 'show less' : '+' + (list.length - SHOW) + ' more', onclick: (e) => { e.stopPropagation(); draw(!all); }, onkeydown: (e) => e.stopPropagation() }) : '');
    draw(false); return box;
  }
  const titleCase = (s) => String(s || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  // how long an open SO has sat in Analysis / ANR / RFS (from the status clock); '' for other statuses
  function waitCell(r) {
    const st = norm(r.status).trim();
    if (!WAIT_NAMES[st] || !rowOpen(r) || !r.statusSince || isNaN(Date.parse(r.statusSince))) return el('span', { class: 'bwait muted', text: '' });
    const h = Math.max(0, Math.floor((Date.now() - Date.parse(r.statusSince)) / 3600000)), d = Math.floor(h / 24);
    const txt = d ? d + ' d ' + (h % 24) + ' h' : h + ' h';
    return el('span', { class: 'bwait ' + (h > 48 ? 'bad' : h > 24 ? 'warn' : 'ok'), title: 'In ' + WAIT_NAMES[st] + ' since ' + new Date(r.statusSince).toLocaleString() },
      el('b', { text: txt }), el('small', { text: 'in ' + WAIT_NAMES[st] }));
  }
  const METRIC_NAMES =Object.fromEntries(METRIC_LIST.map(([k, l]) => [k, 'status ' + l]));
  const CHIPS = [['all', 'All'], ['mine', 'Needs my action'], ['waiting', 'Waiting on others'], ['soon', 'Due in 14 days'], ['late', 'Overdue'], ['risk', 'Material risk'], ['check', 'Part checks'], ['5.HOLD', 'On hold'], ['nr', 'Not required'], ['4.CLOSE', 'Closed']];
  function chipMatch(r, c) {
    if (c === 'all') return true; if (c === 'mine') return rowOpen(r) && isMine(r); if (c === 'waiting') return rowOpen(r) && isWaiting(r);
    if (c === 'soon') return rowOpen(r) && dueWithin(r, 14); if (c === 'late') return rowOpen(r) && !!r.lc && r.lc.daysToDue !== null && r.lc.daysToDue < 0;
    if (c === 'nr') return !rowClosed(r) && !!r.lc && r.lc.status === 'Cancelled / Not Required';   // SO REQUIRED? = NO but not closed
    if (c === 'risk') return rowOpen(r) && matRisk(r); if (c === 'check') return rowOpen(r) && /ANALYSIS|ANR/.test(norm(r.status).toUpperCase());
    return norm(r.status).trim() === c;
  }
  function buildChips() {
    const rows = state.dash ? state.dash.rows : [];
    $('chips').replaceChildren(...CHIPS.filter(([c]) => (c !== '4.CLOSE' || $('incl-closed').checked) && (c !== 'nr' || rows.some((r) => chipMatch(r, 'nr')))).map(([c, label]) => { const n = rows.filter((r) => chipMatch(r, c)).length;
      return el('button', { class: 'chip' + (state.chip === c ? ' on' : ''), type: 'button', 'aria-pressed': String(state.chip === c), onclick: () => { state.chip = c; buildChips(); applyView(); } }, label, el('b', { text: String(n) })); }));
  }
  function applyView() {
    const q = $('q').value.trim().toLowerCase();
    const rows = (state.dash ? state.dash.rows : []).filter((r) => chipMatch(r, state.chip) && (!state.stage || (rowOpen(r) && groupOf(r) === state.stage)) && (!state.mat || (rowOpen(r) && !r.matReceived && (state.mat === 'none' ? !matKey(r) : matKey(r) === state.mat))) && (!q || [r.so_no, r.part_no, r.customer, r.steelType].some((v) => norm(v).toLowerCase().includes(q))));
    const soNum = (r) => { const n = parseFloat(norm(r.so_no).replace(/\D/g, '')); return isNaN(n) ? -1 : n; };
    if (state.sort === 'due') rows.sort((a, b) => { const x = rowDue(a), y = rowDue(b); return (x ? x.getTime() : 9e15) - (y ? y.getTime() : 9e15); });
    else if (state.sort === 'so') rows.sort((a, b) => soNum(b) - soNum(a));
    else rows.sort((a, b) => (a.lc ? a.lc.rank : 9e9) - (b.lc ? b.lc.rank : 9e9));
    state.view = rows; state.page = 0; renderTable();
  }
  // simple view: open SOs grouped by the stage they are in, each with what to do next
  function setSimple(on) {
    state.simple = on; if (on && state.chip !== 'mine') state.chip = 'all'; $('view-admin').classList.toggle('simple', on); $('btn-view').textContent = on ? 'Detailed view' : 'Simple view';
  }
  function renderBoard() {
    const rows = state.view.filter(rowOpen), mineN = (state.dash ? state.dash.rows : []).filter((r) => rowOpen(r) && isMine(r)).length, allN = (state.dash ? state.dash.rows : []).filter(rowOpen).length;
    const scope = (c, label, n) => el('button', { class: 'chip' + (state.chip === c && !state.stage && !state.mat ? ' on' : ''), type: 'button', onclick: () => { state.chip = c; state.stage = ''; state.mat = ''; applyView(); } }, label, el('b', { text: String(n) }));
    // filters set from the dashboard (stage, material, a status/risk chip) are otherwise invisible in this view
    const chipName = (CHIPS.find((c) => c[0] === state.chip) || [])[1] || (METRIC_NAMES[state.chip] || '');
    const active = [state.stage ? 'stage ' + state.stage : '', state.mat ? (state.mat === 'none' ? 'no steel data' : 'material ' + state.mat.split(' | ')[0]) : '', !['all', 'mine'].includes(state.chip) && chipName ? chipName : ''].filter(Boolean);
    const filterNote = active.length ? el('p', { class: 'filternote' }, 'Showing only: ' + active.join(' and ') + ' ', el('button', { class: 'btn btn-sm', type: 'button', text: 'Clear filter', onclick: () => { state.chip = 'all'; state.stage = ''; state.mat = ''; applyView(); } })) : '';
    const groups = STAGE_GROUPS.map(([title]) => [title, rows.filter((r) => groupOf(r) === title)]);
    const other = rows.filter((r) => !groupOf(r)); if (other.length) groups.push(['On hold / other', other]);
    // each stage is a table: one aligned column per fact, so rows read across and the width is used
    const BCOLS = ['SO #', 'Part', 'Qty', 'Next action', 'Complete', 'Missing fields', 'Who', 'Do by', 'Material', 'Time in status', 'Due', ''];
    const mpillB = (m) => el('span', { class: 'badge ' + (m === 'Late' ? 'sc-bad' : m === 'At Risk' ? 'sc-warn' : m === 'Unknown' ? 'sc-muted' : 'sc-ok'), text: m });
    const sec = groups.filter(([, g]) => g.length).map(([title, g]) => el('section', { class: 'bstage' },
      el('h3', {}, title, el('b', { text: String(g.length) }), g.some(isMine) ? el('span', { class: 'badge sc-warn', text: g.filter(isMine).length + ' need you' }) : '',
        el('button', { class: 'btn btn-sm bcopy', type: 'button', text: 'Copy', title: 'Copy this table (paste into Excel, Sheets or an email)', onclick: () => copyStage(title, g) })),
      el('div', { class: 'brow bhead', 'aria-hidden': 'true' }, ...BCOLS.map((h, i) => el('span', { class: 'bc' + i, text: h }))),
      ...g.map((r) => { const lc = r.lc, d = rowDue(r), mine = lc && lc.owner === 'me', by = lc ? (mine ? lc.actionDate : lc.followup) : '';
        return el('div', { class: 'brow' + (lc && lc.reasons.some((x) => x.level === 'crit') ? ' crit' : ''), tabindex: 0, onclick: openRow(r.id), onkeydown: (e) => { if (e.key === 'Enter') openById(r.id); } },
          el('span', { class: 'bc0 bso' }, el('b', { text: norm(r.so_no) || 'Part check' })),
          el('span', { class: 'bc1 bpart' }, el('span', { text: norm(r.part_no) || '—' }), el('small', { text: norm(r.customer) })),
          el('span', { class: 'bc2 bnum', text: norm(r.qty) ? Number(norm(r.qty).replace(/,/g, '')).toLocaleString() : '—' }),
          el('span', { class: 'bc3 bnext', text: lc && lc.next ? lc.next : '—' }),
          el('span', { class: 'bc4' }, pctCell(r.soBar)),
          el('span', { class: 'bc5' }, missingCell(r.missing, r)),
          el('span', { class: 'bc6 bwho' + (mine ? ' me' : '') }, mine ? 'You' : lc && lc.waitingOn ? el('span', {}, el('small', { text: 'Waiting on' }), titleCase(lc.waitingOn)) : '—'),
          el('span', { class: 'bc7 bby' + (by && by < today() ? ' late' : ''), text: by ? dshort(by) : '—' }),
          el('span', { class: 'bc8' }, lc && lc.matStatus ? mpillB(lc.matStatus) : el('span', { class: 'muted', text: '—' })),
          el('span', { class: 'bc9' }, waitCell(r)),
          el('span', { class: 'bc10' }, dueNode(d, false)),
          el('span', { class: 'bc11' }, dupBtn(r))); })));
    const cnt = state.dash && state.dash.counts ? state.dash.counts : null, all = state.dash ? state.dash.rows : [];
    const METRICS = METRIC_LIST;
    // open statuses count the open SOs the list shows (SO required = No counts as cancelled, not open); Closed uses the server total
    const tile = ([st, label, sub]) => { const closed = st === '4.CLOSE', ofSt = all.filter((r) => norm(r.status).trim() === st);
      const n = closed ? (cnt ? cnt[st] || 0 : null) : ofSt.filter(rowOpen).length, gone = closed ? 0 : ofSt.length - n;
      const note = [sub, gone ? '+' + gone + ' not required' : ''].filter(Boolean).join(' · ');
      // how many of these open SOs have sat in this status longer than 24 h (and 48 h for RFS), from the status clock
      const lims = WAIT_LIMITS[st], timed = lims ? ofSt.filter((r) => rowOpen(r) && r.statusSince && !isNaN(Date.parse(r.statusSince))) : [];
      const hrs = (r) => (Date.now() - Date.parse(r.statusSince)) / 3600000;
      const waits = lims && timed.length ? lims.map((h) => [h, timed.filter((r) => hrs(r) > h).length]) : null;
      const waitNode = waits ? el('small', { class: 'mwait' + (waits.some((w) => w[1]) ? ' late' : ''), title: 'Open SOs that have been in this status longer than the time shown' },
        waits.map(([h, k]) => 'Waiting over ' + h + ' h: ' + k).join(' · ')) : '';
      return el('button', { class: 'mtile' + (state.chip === st ? ' on' : ''), type: 'button', title: closed ? 'Show the closed SOs' : note, onclick: closed ? () => openClosed() : () => { state.chip = state.chip === st ? 'all' : st; applyView(); } },
        el('b', { text: n === null ? '—' : String(n) }), el('span', { text: label }), note ? el('small', { text: note }) : '', waitNode); };
    $('board').replaceChildren(el('div', { class: 'metrics' }, ...METRICS.map(tile)), el('div', { class: 'chips' }, scope('all', 'All open', allN), scope('mine', 'Needs my action', mineN)), filterNote, ...(sec.length ? sec : [el('p', { class: 'muted', text: 'No open SOs match.' })]));
  }
  // Closed SOs are not loaded by default: tick "closed", load them, and show them in the detailed list
  async function openClosed() {
    state.chip = '4.CLOSE'; state.stage = ''; state.mat = ''; setSimple(false);
    if (!$('incl-closed').checked) { $('incl-closed').checked = true; await loadDashboard(); } else applyView();
    buildChips();
  }
  function renderTable() {
    if (state.simple) { renderBoard(); const ls = $('list-status'); ls.className = 'statusline'; ls.textContent = ''; return; }
    $('grid').tHead.replaceChildren(el('tr', {}, ['', 'SO / PART', 'STAGE', 'NEXT ACTION', 'TIME IN STATUS', 'DUE', 'MATERIAL', ''].map((h) => el('th', { text: h }))));
    const pages = Math.max(1, Math.ceil(state.view.length / state.pageSize));
    state.page = Math.min(state.page, pages - 1);
    const slice = state.view.slice(state.page * state.pageSize, (state.page + 1) * state.pageSize);
    const body = $('grid').tBodies[0];
    const mpill = (m) => el('span', { class: 'badge ' + (m === 'Late' ? 'sc-bad' : m === 'At Risk' ? 'sc-warn' : m === 'Unknown' ? 'sc-muted' : 'sc-ok'), text: m });
    if (!slice.length) body.replaceChildren(el('tr', {}, el('td', { colspan: 8, class: 'muted', text: state.dash && state.dash.rows.length ? 'No SOs match your filter.' : 'No open SOs.' })));
    else body.replaceChildren(...slice.map((r) => { const lc = r.lc, att = lc && lc.reasons.some((x) => x.level === 'crit') ? 'crit' : lc && lc.reasons.length ? 'warn' : 'ok';
      return el('tr', { tabindex: 0, onclick: openRow(r.id), onkeydown: (e) => { if (e.key === 'Enter') openById(r.id); } },
        el('td', {}, el('span', { class: 'dot sc-dot-' + att, title: att === 'crit' ? 'Critical' : att === 'warn' ? 'Needs attention' : 'On track' })),
        el('td', {}, el('div', { class: 'cell2' }, el('span', {}, el('b', { text: norm(r.so_no) || 'Part check' }), el('span', { class: 'muted', text: '  ' + norm(r.part_no) })), el('small', { text: [norm(r.customer), norm(r.qty) ? norm(r.qty) + ' pcs' : ''].filter(Boolean).join(' · ') }))),
        el('td', {}, el('div', { class: 'cell2' }, el('span', { class: 'stagepill', text: r.stage || '—' }), el('small', { text: lc ? lc.status : norm(r.status) }))),
        el('td', {}, el('div', { class: 'cell2' }, el('span', { text: lc && lc.next ? lc.next : '—' }), el('small', { text: lc ? (lc.owner === 'me' ? 'Me' + (lc.actionDate ? ' · by ' + dshort(lc.actionDate) : '') : lc.waitingOn ? 'Waiting on ' + lc.waitingOn + (lc.followup ? ' · follow up ' + dshort(lc.followup) : '') : '') : '' }))),
        el('td', {}, waitCell(r)),
        el('td', {}, dueNode(rowDue(r), rowClosed(r))),
        el('td', {}, el('div', { class: 'cell2' }, lc && lc.matStatus ? mpill(lc.matStatus) : el('span', { class: 'muted', text: r.steelType ? 'not ordered' : 'no steel data' }), el('small', { text: r.steelType ? [r.steelType, r.reqBar !== null ? fmtN(Math.ceil(r.reqBar), 0) + ' bars' : ''].filter(Boolean).join(' · ') : '' }))),
        el('td', { class: 'chev' }, dupBtn(r), '›')); }));
    $('pg-info').textContent = 'Page ' + (state.page + 1) + ' of ' + pages;
    $('pg-prev').disabled = state.page === 0; $('pg-next').disabled = state.page >= pages - 1;
    const ls = $('list-status'); ls.className = 'statusline';
    ls.textContent = state.view.length + ' of ' + (state.dash ? state.dash.rows.length : 0) + ' SOs';
    if (state.stage || state.mat) ls.append(' · filtered by ' + (state.stage ? 'stage ' + state.stage : '') + (state.stage && state.mat ? ' and ' : '') + (state.mat ? (state.mat === 'none' ? 'no steel data' : 'material ' + state.mat.split(' | ')[0]) : '') + ' ', el('button', { class: 'btn btn-sm', type: 'button', text: 'Clear filter', onclick: () => { state.stage = ''; state.mat = ''; renderPipeline(state.dash.rows); renderMatReq(state.dash.rows); applyView(); } }));
  }
  async function deleteSO(id, label) {
    if (state.role === 'viewer') return;
    if (!(await confirmDialog('Delete this SO?', el('p', { text: 'SO ' + (label || '') + ' will be permanently removed from the sheet. This cannot be undone. Only unfinished SOs can be deleted.' }), 'Delete SO', true))) return;
    const r = await api('deleteSO', { id });
    if (!r.ok) {
      if (r.code === 'UNAUTHENTICATED') return showLogin(r.error);
      toast(r.error || 'Could not delete the SO.', true); return;
    }
    staleDash(); toast('SO deleted.'); state.dirty = false; state.current = null; updateSaveBar();
    if (canSeeAll()) loadDashboard(true); else goHome();
  }
  // a click that only finished selecting text (to copy it) does not open anything
  const selecting = () => { const t = window.getSelection ? String(window.getSelection()) : ''; return t.trim().length > 0; };
  const openRow = (id) => () => { if (!selecting()) openById(id); };
  async function openById(id) {
    const r = await api('get', { id });
    if (!r.ok) { toast(r.error || 'Could not open the SO.', true); return; }
    openRecord(r.record);
  }
  const loadList = () => { staleDash(); return loadDashboard(true); };
  function exportCsv() {
    const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const head = ['SO#', 'Part', 'Customer', 'Qty', 'Status', 'Stage', 'Steel', 'Bar', 'Bar size', 'Bars', 'Feet', 'Lbs', 'Due date', 'SO release %', 'Material %'];
    const lines = [head.map(q).join(',')].concat(state.view.map((r) => [norm(r.so_no), norm(r.part_no), norm(r.customer), norm(r.qty), norm(r.status), norm(r.stage), norm(r.steelType), norm(r.barType), norm(r.barSize), r.reqBar === null ? '' : r.reqBar, r.reqFt === null ? '' : r.reqFt, r.reqLbs === null ? '' : r.reqLbs, norm(r.due), r.soBar === null ? '' : r.soBar, r.matBar === null ? '' : r.matBar].map((v) => q(/^[=+@-]/.test(String(v)) ? "'" + v : v)).join(',')));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob); const link = el('a', { href: url, download: 'shop-orders-' + today() + '.csv' });
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $('btn-csv').onclick = exportCsv;

  // ---------- open a new SO
  const NEW_CHECK = ['part_no', 'customer', 'so_qty', 'notes'];
  const NEW_SO = ['so_no', 'so_req_date', 'due_date', 'so_type', 'kanban_or_po', 'champion', 'req_by'];
  function newField(key) {
    const f = state.byKey[key]; const req = state.intake.checkRequired.includes(key); const id = 'nf-' + key;
    let input;
    if (key === 'champion' || key === 'req_by') {
      const names = (state.intake.people || []).slice();
      input = el('select', { id }, ['', ...names].map((o) => el('option', { value: o, text: o === '' ? '— choose a person —' : o })));
    } else if (f.type === 'enum') input = el('select', { id }, ['', ...f.options].map((o) => el('option', { value: o, text: o === '' ? '— choose —' : o })));
    else if (f.type === 'date') input = el('input', { id, type: 'date', value: '' });
    else if (f.type === 'longtext') input = el('textarea', { id });
    else input = el('input', { id, type: 'text', inputmode: f.type === 'number' ? 'decimal' : 'text' });
    input.dataset.key = key;
    input.addEventListener('input', () => { const w = input.closest('.field'); w.classList.remove('invalid'); w.querySelector('.ferr')?.remove(); state.dirty = true; });
    return el('div', { class: 'field' + (req ? ' mandatory' : '') + (f.type === 'longtext' ? ' wide' : '') },
      el('label', { for: id }, f.label, req ? el('span', { class: 'req', title: 'Required', text: ' *' }) : el('span', { class: 'tag', text: 'optional' })), input);
  }
  function openNewForm() {
    state.dirty = false; updateSaveBar();
    const grid = (keys) => el('div', { class: 'grid' }, keys.filter((k) => state.intake.keys.includes(k)).map(newField));
    $('new-form').replaceChildren(el('fieldset', {}, el('legend', { text: 'Part check' }), grid(NEW_CHECK)),
      el('details', { class: 'newdetails card' }, el('summary', { text: 'Already have the SO? Add the SO details now (otherwise request the SO after the quote)' }), grid(NEW_SO)));
    // the process in order, grouped by the STATUS the SO has while it is in those steps
    const steps = ['Open part check'].concat(TAB_DEFS.map((t) => t[0])).concat(['SO closed']);
    const PHASES = [['1. ANALYSIS', 'part check', [0, 1, 2]], ['2.RFS', 'SO requested', [3]], ['1.ANR', 'SO# received, not released', [4, 5]], ['3.OPEN', 'released to the shop', [6, 7]], ['4.CLOSE', 'done', [8]]];
    $('new-steps').replaceChildren(...PHASES.map(([st, what, idx], p) => el('li', { class: 'phase' + (p === 0 ? ' now' : '') },
      el('div', { class: 'phead' }, el('span', { class: 'pst', text: st }), el('small', { text: what })),
      el('div', { class: 'psteps' }, ...idx.map((i) => el('span', { class: 'pstep' + (i === 0 ? ' now' : '') }, el('b', { text: String(i + 1) }), steps[i]))))));
    banner('new-banner', '', ''); show('view-new');
    // opened from the IR or Raymond section: start with that customer (it can still be changed)
    const cust = $('nf-customer'); if (cust && state.seg !== 'OTHER') cust.value = state.seg;
    $('nf-part_no').focus();
  }
  // Duplicate: a new SO with every editable value of the source copied. SO# stays blank (it must be unique) and the
  // status starts as a part check (1. ANALYSIS needs no SO#); calculated fields recalculate. Scans and the log are not copied.
  const DUP_SKIP = ['so_no', 'status'];
  const soName = (v) => norm(v.so_no) ? 'SO ' + norm(v.so_no) : 'part check ' + (norm(v.part_no) || '');
  let duplicating = false;
  async function duplicateSO(id) {
    if (state.role === 'viewer' || duplicating) return;
    if (!(await leaveGuard())) return;
    const g = await api('get', { id });
    if (!g.ok) { toast(g.error || 'Could not open the SO to copy.', true); return; }
    const src = g.record.values, name = soName(src);
    const all = {};
    state.fields.forEach((f) => { if (f.editable && !DUP_SKIP.includes(f.key)) { const v = norm(src[f.key]).trim(); if (v) all[f.key] = v; } });
    const st = norm(src.status).trim(); if (['1. ANALYSIS', '2.RFS', '5.HOLD'].includes(st)) all.status = st;   // ANR / OPEN / CLOSE need an SO#
    const n = Object.keys(all).length;
    if (!(await confirmDialog('Duplicate ' + name + '?', el('div', {},
      el('p', { text: 'A new SO is created now with all ' + n + ' filled-in details of ' + name + ' copied (part, customer, qty, dates, material, quote, PO and the rest).' }),
      el('p', { class: 'muted', text: 'SO# is left blank because it must be unique; enter the new SO# on the new SO. The stage and status follow the copied details (an OPEN or ANR SO starts as a part check until it has its SO#). Scans and the follow-up log are not copied.' })), 'Duplicate'))) return;
    duplicating = true; toast('Duplicating ' + name + '…');
    try {
      // 1) create with the intake fields, 2) save every other field on the new SO
      const intake = {}; state.intake.keys.forEach((k) => { if (k in all) intake[k] = all[k]; });
      const skipped = [];
      let c = await api('createSO', { changes: intake });
      if (!c.ok && c.code === 'INVALID' && c.fieldErrors) {   // e.g. a champion who is no longer active
        Object.keys(c.fieldErrors).forEach((k) => { if (k in intake && !state.byKey[k].required && !state.intake.checkRequired.includes(k)) { skipped.push(k); delete intake[k]; } });
        c = await api('createSO', { changes: intake });
      }
      if (!c.ok) { if (c.code === 'UNAUTHENTICATED') return showLogin(c.error); toast(c.error || 'Could not create the copy.', true); return; }
      staleDash();
      const rest = {}; Object.keys(all).forEach((k) => { if (!(k in intake) && !skipped.includes(k)) rest[k] = all[k]; });
      let rec = c.record;
      if (Object.keys(rest).length) {
        let u = await api('update', { id: rec.id, baseVersion: rec.version, changes: rest });
        if (!u.ok && u.code === 'INVALID' && u.fieldErrors) {   // legacy free-text values that the form would not accept
          Object.keys(u.fieldErrors).forEach((k) => { skipped.push(k); delete rest[k]; });
          u = Object.keys(rest).length ? await api('update', { id: rec.id, baseVersion: rec.version, changes: rest }) : { ok: true, record: rec };
        }
        if (u.ok) rec = u.record;
        else { openRecord(rec, 'err', 'The copy was created with the part, customer and qty, but the other details could not be saved: ' + (u.error || 'unknown error') + '. Fill them in here.'); return; }
      }
      const skipTxt = skipped.length ? ' Not copied (value not accepted, please re-enter): ' + skipped.map((k) => state.byKey[k].label).join(', ') + '.' : '';
      toast('Duplicated ' + name + '.');
      openRecord(rec, skipped.length ? 'warn' : 'ok', 'Duplicated from ' + name + ': all details copied. Enter the new SO# and change anything that differs.' + skipTxt);
    } finally { duplicating = false; }
  }
  const dupBtn = (r) => state.role === 'viewer' ? '' : el('button', { class: 'dupbtn', type: 'button', title: 'Duplicate: a new SO with all these details copied', 'aria-label': 'Duplicate ' + (norm(r.so_no) || norm(r.part_no)), text: '⧉',
    onclick: (e) => { e.stopPropagation(); duplicateSO(r.id); }, onkeydown: (e) => e.stopPropagation() });
  function collectNew() { const ch = {}; $('new-form').querySelectorAll('[data-key]').forEach((i) => { ch[i.dataset.key] = i.value.trim(); }); return ch; }
  function showFieldErrors(prefix, errs) {
    Object.entries(errs || {}).forEach(([k, m]) => {
      const i = $(prefix + k); if (!i) return; i.closest('details')?.setAttribute('open', ''); const w = i.closest('.field'); w.classList.add('invalid'); w.querySelector('.ferr')?.remove(); w.append(el('div', { class: 'ferr', text: m }));
    });
    document.querySelector('.field.invalid')?.scrollIntoView({ block: 'center' });
  }
  let creating = false;
  async function submitNew() {
    if (creating) return;
    const ch = collectNew(); const missing = {};
    state.intake.checkRequired.forEach((k) => { if (!ch[k]) missing[k] = state.byKey[k].label + ' is required.'; });
    if (Object.keys(missing).length) { banner('new-banner', 'err', 'Please fill in all required fields.'); showFieldErrors('nf-', missing); return; }
    const table = el('table', {}, el('tbody', {}, state.intake.keys.filter((k) => ch[k]).map((k) => el('tr', {}, el('td', { text: state.byKey[k].label }), el('td', { text: ch[k] })))));
    if (!(await confirmDialog('Open this SO?', table, 'Open SO'))) return;
    creating = true; $('new-submit').disabled = true; $('new-submit').textContent = 'Opening…'; banner('new-banner', '', '');
    const r = await api('createSO', { changes: ch });
    creating = false; $('new-submit').disabled = false; $('new-submit').textContent = 'Open part check';
    if (r.ok) { staleDash(); const chk = isCheck(r.record); toast(chk ? 'Part check opened.' : (norm(r.record.values.so_no) ? 'SO ' + norm(r.record.values.so_no) : 'SO') + ' opened.'); openRecord(r.record, 'ok', chk ? 'Part check opened. The material needed is on the left. Request the quote on the Material & quote tab, then click Request SO when it is in.' : 'SO opened and added to the sheet. Fill in the rest of the details as they arrive, then print it and upload the scan.'); return; }
    if (r.code === 'UNAUTHENTICATED') { banner('new-banner', 'err', r.error + ' Your form is still here — sign in again, then click Open part check.'); const h = el('span'); $('new-banner').append(' ', h); renderSignIn(h, (t) => { state.token = t; store('tok', t); banner('new-banner', 'ok', 'Signed in again. Click Open part check to continue.'); }); return; }
    if (r.code === 'INVALID') { banner('new-banner', 'err', r.error); showFieldErrors('nf-', r.fieldErrors); return; }
    banner('new-banner', 'err', (r.error || 'Could not open the SO.') + ' Nothing was created; your answers are still in the form.');
  }

  // ---------- one SO: workflow, facts, next actions
  const dv = (rec, k) => norm(rec.display[k]).trim();
  const has = (rec, k) => { const v = dv(rec, k); return v !== '' && v !== '-'; };
  const dateOf = (rec, k) => { const t = norm(rec.values[k]); return isIso(t) ? parseDate(t) : parseDate(rec.display[k]); };
  const yes = (v) => /^(y|yes|true)/i.test(norm(v).trim());
  const isCheck = (rec) => /ANALYSIS|ANR/.test(dv(rec, 'status').toUpperCase());
  function workflow(rec) {
    const quoteSkipped = dv(rec, 'req_mat_quote').toUpperCase() === 'NO';
    const lookupBad = rec.lookupChecks && Object.values(rec.lookupChecks).some((c) => c.state === 'issue');
    const closed = /CLOSE/.test(dv(rec, 'status')) || has(rec, 'so_close_date');
    const S = [];
    S.push({ label: 'Check', raw: isCheck(rec) ? 'todo' : 'done', date: null });
    S.push({ label: 'Order', raw: has(rec, 'so_no') && has(rec, 'due_date') ? 'done' : 'todo', date: dateOf(rec, 'so_req_date') });
    S.push({ label: 'Material', raw: lookupBad ? 'issue' : (rec.lookupChecks ? 'done' : (has(rec, 'steel_type') ? 'done' : 'todo')), date: null });
    S.push({ label: quoteSkipped ? 'Quote (n/a)' : 'Quote', raw: quoteSkipped ? 'skip' : (has(rec, 'quote_receive_date') || /^(y|stock)/i.test(dv(rec, 'quote_received')) ? 'done' : (has(rec, 'mat_quote_request_date') ? 'part' : 'todo')), date: dateOf(rec, 'quote_receive_date') || dateOf(rec, 'mat_quote_request_date') });
    S.push({ label: 'Approval', raw: quoteSkipped ? 'skip' : (has(rec, 'quote_approve_date') ? 'done' : 'todo'), date: dateOf(rec, 'quote_approve_date') });
    S.push({ label: 'PO', raw: has(rec, 'po_approve_date') ? 'done' : (has(rec, 'po_receive_date') || has(rec, 'po_no_1') ? 'part' : 'todo'), date: dateOf(rec, 'po_approve_date') || dateOf(rec, 'po_receive_date') });
    S.push({ label: 'Release', raw: has(rec, 'charllete_jay_release_date') ? 'done' : (has(rec, 'date_of_send') ? 'part' : 'todo'), date: dateOf(rec, 'charllete_jay_release_date') || dateOf(rec, 'date_of_send') });
    S.push({ label: 'Receiving', raw: has(rec, 'mat_receive_date_stockroom') ? 'done' : 'todo', date: dateOf(rec, 'mat_receive_date_stockroom') });
    S.push({ label: 'Closed', raw: closed ? 'done' : 'todo', date: dateOf(rec, 'so_close_date') });
    let currentSet = false;
    S.forEach((s) => {
      if (s.raw === 'done') s.state = 'done'; else if (s.raw === 'skip') s.state = 'skip';
      else if (s.raw === 'issue') { s.state = 'issue'; if (!currentSet) currentSet = true; }
      else if (!currentSet) { s.state = 'current'; currentSet = true; } else s.state = 'todo';
    });
    return S;
  }
  // One control for stage and tab: each item is a group of lifecycle stages; clicking shows (and edits) that group's fields.
  function renderStepper(rec) {
    const lc = lcOf(rec), groups = tabList();
    $('stepper').replaceChildren(...groups.map(([title, stages], i) => {
      const parts = stages.map((n) => lc.steps[n - 1]);
      let st = 'todo';
      if (!stages.length) st = 'extra';
      else if (parts.some((p) => p.state === 'issue')) st = 'issue';
      else if (parts.some((p) => p.state === 'current')) st = 'current';
      else if (parts.every((p) => p.state === 'skip')) st = 'skip';
      else if (parts.every((p) => p.state === 'done' || p.state === 'skip')) st = 'done';
      const dated = parts.map((p) => p.date).filter(Boolean).pop();
      const sub = !stages.length ? (lc.reasons.some((x) => x.text === 'Escalated') ? 'escalated' : 'owner') : st === 'current' || st === 'issue' ? 'now' : st === 'skip' ? 'not needed' : dated ? shortDate(parseDate(dated)) : st === 'done' ? 'done' : '';
      return el('li', { class: 'step st-' + st + (i === state.tab ? ' sel' : ''), role: 'tab', tabindex: 0, 'aria-selected': String(i === state.tab), title: stages.length ? 'Stage' + (stages.length > 1 ? 's ' + stages[0] + '–' + stages[stages.length - 1] : ' ' + stages[0]) + ': ' + stages.map((n) => lc.steps[n - 1].label).join(', ') : 'Follow-ups, owner and issues',
        onclick: () => selectTab(i), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectTab(i); } } },
        el('span', { class: 'sc', text: st === 'done' ? '✓' : st === 'skip' ? '–' : st === 'issue' ? '!' : !stages.length ? '⚑' : String(i + 1) }),
        el('b', {}, title, el('span', { class: 'tc', id: 'tc-' + i, hidden: true })), el('small', { text: sub }));
    }));
  }
  // ---------- lifecycle: the rules live in lifecycle.js (same file the server uses)
  const lcInput = (rec) => { const d = {}; state.fields.forEach((f) => { d[f.key] = norm(f.editable ? rec.values[f.key] : rec.display[f.key]).trim(); }); return d; };
  const lcOf = (rec) => SOLife.describe(lcInput(rec), today());
  async function quickUpdate(rec, changes, okMsg) {
    if (!(await leaveGuard())) return false;
    const r = await api('update', { id: rec.id, baseVersion: rec.version, changes });
    if (!r.ok) { toast(r.error || 'Could not save.', true); return false; }
    staleDash(); state.current = r.record; state.dirty = false; renderDetail(); updateDirty(); if (okMsg) toast(okMsg); return true;
  }
  async function addLog(rec, kind, text, ref) { return api('lgAdd', { id: rec.id, kind, text, ref: ref || '' }); }
  async function decideSO(rec, needed) {
    let note = '';
    if (!needed) {
      const ta = el('textarea', { rows: 3, 'aria-label': 'Why no SO is needed', placeholder: 'Why is no SO needed? (for example: covered by stock, customer cancelled)' });
      if (!(await confirmDialog('SO not required', el('div', {}, el('p', { text: 'The part will be marked Cancelled / Not Required, its status set to 4.CLOSE, and it leaves your action list.' }), ta), 'Mark not required'))) return;
      note = ta.value.trim(); if (!note) { toast('Enter the reason.', true); return; }
    }
    const ok = await quickUpdate(rec, needed ? { so_required: 'YES' } : { so_required: 'NO', so_required_note: note }, needed ? 'Marked: SO needed.' : 'Marked: not required.');
    if (ok) await addLog(rec, 'DECISION', needed ? 'SO required: yes' : 'SO not required: ' + note);   // still recorded in the database log
  }
  function renderNextCard(rec) {
    const lc = lcOf(rec), card = $('nextcard');
    const done = lc.status === 'Closed — Verified' || lc.status === 'Cancelled / Not Required', crit = lc.reasons.some((x) => x.level === 'crit');
    card.className = 'card nextcard ' + (done ? 'done' : crit ? 'bad' : lc.owner === 'me' ? 'mine' : 'wait');
    const item = (label, node) => (node === '' || node === null || node === undefined ? '' : el('div', { class: 'nitem' }, el('small', { text: label }), el('b', {}, node)));
    const who = lc.owner === 'me' ? 'Me' : lc.waitingOn;
    const acts = [];
    if (canEdit() && !done) {
      if (lc.status === 'Awaiting Decision') acts.push(el('button', { class: 'btn btn-primary', type: 'button', text: 'SO needed', onclick: () => decideSO(rec, true) }), el('button', { class: 'btn', type: 'button', text: 'Not required', onclick: () => decideSO(rec, false) }));
      if (isCheck(rec) && lc.stage >= 3) acts.push(el('button', { class: 'btn' + (lc.stage === 5 ? ' btn-primary' : ''), type: 'button', text: 'Request SO ›', onclick: () => requestSO(rec, lc.stage >= 5) }));
    }
    const pill = (t, cls) => el('span', { class: 'badge ' + cls, text: t });
    const chip = (label, text) => (text ? el('span', { class: 'nchip' }, el('small', { text: label + ' ' }), el('b', { text: text })) : '');
    card.replaceChildren(
      el('div', { class: 'nextline' },
        el('small', { class: 'nextlabel', text: done ? 'STATUS' : 'NEXT' }), el('b', { class: 'nexttxt', text: lc.next || (done ? lc.status : 'Nothing to do right now') }),
        chip(lc.owner === 'me' ? 'Who' : 'Waiting on', who), chip('by', lc.actionDate ? shortDate(parseDate(lc.actionDate)) : ''), chip('follow-up', lc.followup ? shortDate(parseDate(lc.followup)) + (lc.followupDue ? ' (due)' : '') : ''),
        lc.matStatus ? pill('Material: ' + lc.matStatus, lc.matStatus === 'Late' ? 'sc-bad' : lc.matStatus === 'At Risk' ? 'sc-warn' : lc.matStatus === 'Unknown' ? 'sc-muted' : 'sc-ok') : '',
        ...lc.reasons.map((x) => el('span', { class: 'badge ' + (x.level === 'crit' ? 'sc-bad' : x.level === 'warn' ? 'sc-warn' : 'sc-muted'), text: x.text }))),
      acts.length ? el('div', { class: 'checkact' }, acts) : '');
  }
  // ---------- follow-up log
  async function loadLog() {
    const rec = state.current; if (!rec || !rec.id) { state.log = []; renderLog(); return; }
    const r = await api('lgList', { id: rec.id });
    if (!state.current || state.current.id !== rec.id) return;
    state.log = r.ok ? r.log : []; renderLog(r.ok ? '' : (r.error || 'Could not load the log.'));
  }
  function renderLog(err) {
    if (!$('log-form')) return;   // the log box is not on the SO page at the moment
    const rec = state.current; if (!rec) return;
    const kind = el('select', { id: 'log-kind' }, [['FOLLOW-UP', 'Follow-up'], ['NOTE', 'Note'], ['DECISION', 'Decision'], ['ESCALATION', 'Escalation'], ['EVIDENCE', 'Evidence']].map(([v, l]) => el('option', { value: v, text: l })));
    const text = el('textarea', { id: 'log-text', rows: 2, placeholder: 'What happened? Who did you contact, what did they say?', 'aria-label': 'What happened' });
    const ref = el('input', { id: 'log-ref', type: 'text', placeholder: 'Link or reference to the email / document (optional)', 'aria-label': 'Link or reference (optional)' });
    const nxt = el('input', { id: 'log-next', type: 'date', 'aria-label': 'Next follow-up date' });
    const msg = el('span', { class: 'error', id: 'log-msg' });
    const go = el('button', { class: 'btn btn-primary', type: 'button', text: 'Add to log' });
    go.onclick = async () => {
      msg.textContent = ''; if (!text.value.trim()) { msg.textContent = 'Write what happened.'; return; }
      go.disabled = true; const r = await addLog(rec, kind.value, text.value.trim(), ref.value.trim()); go.disabled = false;
      if (!r.ok) { msg.textContent = (r.fieldErrors && Object.values(r.fieldErrors)[0]) || r.error || 'Could not save.'; return; }
      const ch = {}; if (kind.value === 'FOLLOW-UP' || kind.value === 'ESCALATION') ch.last_followup_date = today(); if (kind.value === 'ESCALATION') ch.escalated = 'YES'; if (nxt.value) ch.next_followup_date = nxt.value;
      // one message only: the date update's own success/error, the unsaved-edits warning, or plain "added"
      if (Object.keys(ch).length && !state.dirty) await quickUpdate(state.current, ch, 'Added to the log and updated the follow-up dates.');
      else if (Object.keys(ch).length) toast('Logged. Save your edits, then set the follow-up dates on the Workflow tab.');
      else toast('Added to the log.');
      loadLog();
    };
    $('log-form').replaceChildren(...(canEdit() ? [el('div', { class: 'logrow' }, kind, el('label', { class: 'lognext' }, 'Next follow-up ', nxt)), text, ref, el('div', { class: 'logrow' }, go, msg)] : [el('p', { class: 'muted', text: 'You have read-only access.' })]));
    const log = state.log || [];
    $('log-list').replaceChildren(...(err ? [el('p', { class: 'error', text: err })] : log.length ? log.map((e) => el('div', { class: 'logitem k-' + e.kind.toLowerCase() },
      el('div', { class: 'loghead' }, el('span', { class: 'badge ' + (e.kind === 'ESCALATION' ? 'sc-bad' : e.kind === 'DECISION' ? 'sc-warn' : 'sc-muted'), text: e.kind.toLowerCase() }), el('small', { class: 'muted', text: new Date(e.at).toLocaleString() + ' · ' + niceName(e.by_user) })),
      el('div', { text: e.text }), e.ref ? (/^https?:\/\//i.test(e.ref) ? el('a', { href: e.ref, target: '_blank', rel: 'noopener noreferrer', text: e.ref }) : el('small', { class: 'muted', text: 'Ref: ' + e.ref })) : '')) : [el('p', { class: 'muted', text: 'Nothing logged yet.' })]));
  }
  function nextActions(rec) {
    const out = []; const closed = /CLOSE/.test(dv(rec, 'status'));
    const add = (kind, title, text) => out.push({ kind, title, text });
    if (rec.lookupChecks) {
      const miss = Object.entries(rec.lookupChecks).filter(([, c]) => c.state === 'issue').map(([k]) => state.byKey[k].label);
      if (miss.length) add('warn', 'Steel data missing for this part', miss.join(', ') + ' not found in STEEL USAGE — material needs cannot be calculated. Ask an admin to update STEEL USAGE.');
    }
    if (rec.priceCheck && rec.priceCheck.state === 'issue') add('warn', 'Part price does not match the stockroom sheet', rec.priceCheck.reason + '. Worksheet ' + money(rec.priceCheck.appPrice) + ' vs stockroom ' + (rec.priceCheck.stockPrices.length ? rec.priceCheck.stockPrices.map(money).join(', ') : 'not listed') + '.');
    if (!closed && dv(rec, 'req_mat_quote').toUpperCase() === 'YES' && has(rec, 'mat_quote_request_date') && !has(rec, 'quote_receive_date') && !/^(y|stock)/i.test(dv(rec, 'quote_received'))) {
      const d = dateOf(rec, 'mat_quote_request_date'); const age = d ? -daysUntil(d) : null;
      if (age !== null && age >= 3) add('warn', 'Quote requested ' + age + ' days ago — no reply yet', 'Follow up with the supplier' + (has(rec, 'followups_required') ? ' (follow-ups planned: ' + dv(rec, 'followups_required') + ')' : '') + '.');
      else add('info', 'Waiting for the material quote', 'Requested ' + (d ? shortDate(d) : 'recently') + '.');
    } else if (!closed && has(rec, 'quote_receive_date') && !has(rec, 'quote_approve_date')) add('info', 'Quote received — approval pending', 'Quote received ' + shortDate(dateOf(rec, 'quote_receive_date')) + '. Approve it to move to the PO.');
    if (!closed && has(rec, 'po_due_date') && !has(rec, 'mat_receive_date_stockroom')) {
      const n = daysUntil(dateOf(rec, 'po_due_date'));
      if (n !== null && n < 0) add('bad', 'Material is ' + Math.abs(n) + ' day' + (Math.abs(n) === 1 ? '' : 's') + ' past the PO due date', 'PO due ' + shortDate(dateOf(rec, 'po_due_date')) + ', not yet received in the stockroom.');
    }
    if (!out.length) out.push({ kind: 'ok', title: closed ? 'This SO is closed' : 'On track — nothing needs attention right now', text: '' });
    return out;
  }
  function renderCallouts(rec) {
    const icon = { bad: '⛔', warn: '⚠️', info: 'ℹ️', ok: '✅' };
    const list = nextActions(rec).filter((a) => a.kind === 'bad' || a.kind === 'warn'); $('callouts').hidden = !list.length;
    $('callouts').replaceChildren(...list.map((a) => el('div', { class: 'callout ' + a.kind },
      el('span', { class: 'ci', text: icon[a.kind] }), el('div', {}, el('b', { text: a.title }), a.text ? el('span', { text: a.text }) : ''))));
  }
  // Release readiness: the go / no-go list an engineer walks through before releasing an SO to the floor.
  const numOf = (rec, k) => { const t = dv(rec, k).replace(/[$,\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? parseFloat(t) : null; };
  function readiness(rec) {
    const items = [], add = (label, st, detail) => items.push({ label, st, detail });
    const ft = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' ft';
    const matOk = has(rec, 'steel_type') && has(rec, 'router_bar_size') && has(rec, 'qty_per_bar');
    add('Material data', matOk ? 'ok' : 'bad', matOk ? [dv(rec, 'steel_type'), dv(rec, 'router_bar_size'), dv(rec, 'qty_per_bar') + ' per bar'].join(' · ') : 'Steel type, bar size or qty per bar not found in STEEL USAGE');
    const req = numOf(rec, 'req_ft'), avail = numOf(rec, 'avail_ft'), covered = has(rec, 'mat_receive_date_stockroom');
    if (covered) add('Material on hand', 'ok', 'Received in the stockroom ' + shortDate(dateOf(rec, 'mat_receive_date_stockroom')));
    else if (req === null) add('Material on hand', 'na', 'Required length unknown');
    else if (avail !== null && avail >= req) add('Material on hand', 'ok', ft(avail) + ' in stock for ' + ft(req) + ' needed');
    else add('Material on hand', has(rec, 'po_approve_date') ? 'warn' : 'bad', (avail === null ? 'No stock figure' : 'Short by ' + ft(req - avail)) + ' (need ' + ft(req) + ')' + (has(rec, 'po_approve_date') ? ': covered by the approved PO' : ': material has to be bought'));
    const quoteNeeded = dv(rec, 'req_mat_quote').toUpperCase() !== 'NO';
    if (!quoteNeeded) add('Material quote', 'na', 'Not required');
    else if (has(rec, 'quote_approve_date')) add('Material quote', 'ok', 'Approved ' + shortDate(dateOf(rec, 'quote_approve_date')));
    else if (has(rec, 'quote_receive_date') || /^(y|stock)/i.test(dv(rec, 'quote_received'))) add('Material quote', 'warn', 'Received, waiting for approval');
    else add('Material quote', 'bad', has(rec, 'mat_quote_request_date') ? 'Requested ' + shortDate(dateOf(rec, 'mat_quote_request_date')) + ', no reply' : 'Not requested yet');
    add('Purchase order', has(rec, 'po_approve_date') ? 'ok' : has(rec, 'po_receive_date') || has(rec, 'po_no_1') ? 'warn' : 'bad', has(rec, 'po_approve_date') ? 'Approved ' + shortDate(dateOf(rec, 'po_approve_date')) : has(rec, 'po_receive_date') || has(rec, 'po_no_1') ? 'PO received, not approved' : 'No PO yet');
    const rv = numOf(rec, 'router_vs_po');
    add('PO bar size matches router', rv === null ? 'na' : rv === 0 ? 'ok' : 'bad', rv === null ? 'No bar size entered from the PO' : rv === 0 ? dv(rec, 'po_mention_bar_size') : 'PO says ' + dv(rec, 'po_mention_bar_size') + ', router says ' + dv(rec, 'router_bar_size'));
    if (rec.priceCheck && rec.priceCheck.state === 'issue') add('Part price', 'warn', rec.priceCheck.reason);
    const prints = ['print_traveller', 'print_router', 'print_part_prints', 'print_req_po'].filter((k) => yes(dv(rec, k))).length;
    add('Traveller, router, prints, req./PO', prints === 4 ? 'ok' : prints ? 'warn' : 'bad', prints + ' of 4 printed');
    add('Verified', yes(dv(rec, 'verify_by_sakib')) ? 'ok' : 'bad', yes(dv(rec, 'verify_by_sakib')) ? 'Verified' : 'Not verified yet');
    const due = dateOf(rec, 'due_date'), pod = dateOf(rec, 'po_due_date');
    if (due && pod && !covered) { const gap = Math.round((pod - due) / 86400000); add('Material arrives before the SO is due', gap > 0 ? 'bad' : 'ok', gap > 0 ? 'PO due ' + gap + ' day' + (gap === 1 ? '' : 's') + ' after the SO due date' : 'PO due ' + Math.abs(gap) + ' day' + (Math.abs(gap) === 1 ? '' : 's') + ' before the SO is due'); }
    return items;
  }
  function readinessCard(rec) {
    const items = readiness(rec), bad = items.filter((i) => i.st === 'bad').length, warn = items.filter((i) => i.st === 'warn').length;
    const icon = { ok: '✓', warn: '!', bad: '✕', na: '–' };
    const closed = /CLOSE/.test(dv(rec, 'status')), released = has(rec, 'charllete_jay_release_date');
    const head = closed ? 'Closed' : released ? 'Released' : bad ? 'Not ready to release: ' + bad + ' open' : warn ? 'Almost ready: ' + warn + ' to confirm' : 'Ready to release';
    return el('div', { class: 'fcard ready ' + (closed || released ? 'done' : bad ? 'bad' : warn ? 'warn' : 'ok') }, el('h3', { text: 'Release readiness' }), el('div', { class: 'readyhead', text: head }),
      el('ul', { class: 'readylist' }, items.map((i) => el('li', { class: 'r-' + i.st }, el('span', { class: 'ri', text: icon[i.st] }), el('div', {}, el('b', { text: i.label }), el('small', { text: i.detail }))))));
  }
  // Purchasing check for a part that is not an SO yet: what is needed, is it in stock, is the quote in, then request the SO.
  function checkCard(rec) {
    const items = [], add = (label, st, detail) => items.push({ label, st, detail });
    const n0 = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 1 });
    const matOk = has(rec, 'steel_type') && has(rec, 'router_bar_size') && has(rec, 'qty_per_bar');
    add('Part & material data', matOk ? 'ok' : 'bad', matOk ? [dv(rec, 'steel_type'), dv(rec, 'router_bar_size'), dv(rec, 'qty_per_bar') + ' per bar'].join(' · ') : 'Not found in STEEL USAGE for this part number');
    const qty = norm(rec.values.so_qty).trim(), bars = numOf(rec, 'req_bar'), ftReq = numOf(rec, 'req_ft'), lbs = numOf(rec, 'req_lbs'), avail = numOf(rec, 'avail_ft');
    add('Possible quantity', qty ? 'ok' : 'bad', qty ? qty + ' pcs' + (bars !== null ? ' needs ' + Math.ceil(bars) + ' bar' + (Math.ceil(bars) === 1 ? '' : 's') + (ftReq !== null ? ' · ' + n0(ftReq) + ' ft' : '') + (lbs ? ' · ' + n0(lbs) + ' lbs' : '') : '') : 'Enter the possible SO quantity');
    const inStock = ftReq !== null && ftReq > 0 && avail !== null && avail >= ftReq;
    if (ftReq === null) add('Stock on hand', 'na', 'Required length unknown');
    else add('Stock on hand', inStock ? 'ok' : avail === null ? 'warn' : 'bad', inStock ? n0(avail) + ' ft in stock for ' + n0(ftReq) + ' ft needed: no purchase needed' : (avail === null ? 'No stock figure' : 'Short by ' + n0(ftReq - avail) + ' ft') + ' (need ' + n0(ftReq) + ' ft): material has to be bought');
    const quoteNo = dv(rec, 'req_mat_quote').toUpperCase() === 'NO', got = has(rec, 'quote_receive_date') || /^(y|stock)/i.test(dv(rec, 'quote_received'));
    if (inStock || quoteNo) add('Material quote', 'na', inStock ? 'Not needed, stock covers it' : 'Marked as not required');
    else if (got) add('Material quote', 'ok', 'Received' + (has(rec, 'quote_receive_date') ? ' ' + shortDate(dateOf(rec, 'quote_receive_date')) : ''));
    else if (has(rec, 'mat_quote_request_date')) { const d = dateOf(rec, 'mat_quote_request_date'), age = d ? -daysUntil(d) : null; add('Material quote', 'warn', 'Requested ' + (d ? shortDate(d) : '') + (age ? ' (' + age + ' day' + (age === 1 ? '' : 's') + ' ago)' : '') + ', waiting for the reply'); }
    else add('Material quote', 'bad', 'Not requested yet: use Send Email on the Material & quote tab');
    if (got && !inStock && has(rec, 'quote_price_piece') && dv(rec, 'quote_price_piece') !== '$ 0.00') {
      const d = parseMoney(rec.display.diff), tr = has(rec, 'traveller_mat_price_piece');
      add('Quote price per piece', !tr || d === null ? 'warn' : Math.abs(d) < 0.005 ? 'ok' : 'warn', dv(rec, 'quote_price_piece') + (tr ? ' vs traveller ' + dv(rec, 'traveller_mat_price_piece') + (d !== null ? ' (diff ' + dv(rec, 'diff') + ')' : '') : ' · traveller price not entered'));
    }
    const ready = matOk && !!qty && (inStock || quoteNo || got), open = items.filter((i) => i.st === 'bad' || i.st === 'warn').length, icon = { ok: '✓', warn: '!', bad: '✕', na: '–' };
    const ask = el('button', { class: 'btn ' + (ready ? 'btn-primary' : ''), type: 'button', text: 'Request SO ›', onclick: () => requestSO(rec, ready) });
    return el('div', { class: 'fcard ready ' + (ready ? 'ok' : 'warn') }, el('h3', { text: 'Part check' }), el('div', { class: 'readyhead', text: ready ? 'Ready to request the SO' : 'Not ready: ' + open + ' to resolve' }),
      el('ul', { class: 'readylist' }, items.map((i) => el('li', { class: 'r-' + i.st }, el('span', { class: 'ri', text: icon[i.st] }), el('div', {}, el('b', { text: i.label }), el('small', { text: i.detail }))))),
      canEdit() ? el('p', { class: 'muted small', text: 'This part is still a check (1. ANALYSIS). Request SO opens it as a real SO (3.OPEN) once you have the SO# and due date.' }) : '',
      canEdit() ? el('div', { class: 'checkact' }, ask, el('button', { class: 'btn', type: 'button', text: 'Quote details', onclick: () => selectTab(1) })) : '');
  }
  async function requestSO(rec, ready) {
    if (!(await leaveGuard())) return;
    if (!ready && !(await confirmDialog('Request the SO anyway?', el('p', { text: 'The part check is not complete yet (material data, quantity or quote). You can still request the SO now.' }), 'Request SO'))) return;
    const opt = (k) => [['', '— choose —']].concat(state.byKey[k].options.map((o) => [o, o]));
    const people = [['', '— choose a person —']].concat((state.intake.people || []).map((p) => [p, p])), me = (state.intake.people || []).find((p) => p.toLowerCase() === niceName(state.email).toLowerCase()) || '';
    const cur = (k) => norm(rec.values[k]).trim(), iso = (k) => (isIso(cur(k)) ? cur(k) : ''), pick = (k) => (people.find(([p]) => p.toLowerCase() === cur(k).toLowerCase()) || [''])[0];
    const f = { so_no: scInput('text', cur('so_no')), so_req_date: dateIn(iso('so_req_date') || today()), due_date: dateIn(iso('due_date')), so_type: scSelect(opt('so_type'), cur('so_type')), kanban_or_po: scSelect(opt('kanban_or_po'), cur('kanban_or_po')), champion: scSelect(people, pick('champion') || me), req_by: scSelect(people, pick('req_by') || me) };
    const body = el('div', { class: 'scform' }, el('p', { class: 'muted', text: 'Part ' + norm(rec.values.part_no) + ' · ' + norm(rec.values.customer) + ' · ' + norm(rec.values.so_qty) + ' pcs. Check the details below (filled from this record), then click Request SO: the status changes from 1. ANALYSIS to 3.OPEN and it becomes a real SO.' }),
      scField('SO#', f.so_no, 'so_no', true), scField('SO request date', f.so_req_date, 'so_req_date'), scField('Due date', f.due_date, 'due_date', true), scField('SO type', f.so_type, 'so_type', true),
      scField('Kanban or PO?', f.kanban_or_po, 'kanban_or_po', true), scField('Champion', f.champion, 'champion', true), scField('Req. by', f.req_by, 'req_by', true));
    const need = ['so_no', 'due_date', 'so_type', 'kanban_or_po', 'champion', 'req_by'];   // 3.OPEN needs an SO# (server rule)
    const collect = () => { const ch = { status: '3.OPEN', so_required: 'YES' }; Object.entries(f).forEach(([k, i]) => { if (i.value.trim() !== '') ch[k] = i.value.trim(); }); if (ch.so_no && !norm(rec.values.so_no_received_date)) ch.so_no_received_date = today(); return { id: rec.id, baseVersion: rec.version, changes: ch }; };
    for (;;) {
      if (!(await confirmDialog('Request the SO', body, 'Request SO'))) return;
      const c = collect(), miss = {}; need.forEach((k) => { if (!c.changes[k]) miss[k] = state.byKey[k].label + ' is required.'; });
      if (Object.keys(miss).length) { scShowErrors(body, miss); toast('Please fill in the required fields.', true); continue; }
      const r = await api('update', c);
      if (r.ok) { staleDash(); state.current = r.record; state.dirty = false; renderDetail(); updateDirty(); banner('detail-banner', 'ok', 'SO requested: status is now 3.OPEN. Continue with approvals, PO and release.'); toast('SO requested.'); return; }
      if (r.fieldErrors) { scShowErrors(body, r.fieldErrors); toast(r.error || 'Please fix the highlighted fields.', true); continue; }
      toast(r.error || 'Could not request the SO.', true); return;
    }
  }
  function coverageNode(rec) {
    const req = numOf(rec, 'req_ft'), avail = numOf(rec, 'avail_ft');
    if (req === null || req <= 0 || avail === null) return '';
    const pct = Math.max(0, Math.min(100, Math.round(100 * avail / req)));
    return el('div', { class: 'cover', title: 'Available stock against required length' }, el('div', { class: 'coverbar ' + (pct >= 100 ? 'ok' : pct >= 50 ? 'warn' : 'bad') }, el('i', { style: 'width:' + pct + '%' })),
      el('small', { text: pct >= 100 ? 'Stock covers this SO (' + pct + '%)' : 'Stock covers ' + pct + '% · short by ' + (req - avail).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' ft' }));
  }
  function afterFacts(rec) {
    const c = $('facts').querySelector('.fcard.ready'), box = $('summarybox');
    $('summary-sub').textContent = c ? '· ' + c.querySelector('.readyhead').textContent : '';
    if (state.sumFor !== rec.id) { state.sumFor = rec.id; box.open = false; }   // starts collapsed below the form; open it when needed
  }
  function renderFacts(rec) {
    const row = (label, value, tone, badge) => el('div', { class: 'frow' }, el('span', { text: label }), el('span', { class: tone ? 'tone-' + tone : '' }, value === '' || value === '-' ? '—' : value, badge || ''));
    const diffTone = (k) => { const n = parseMoney(rec.display[k]); return n === null ? 'none' : Math.abs(n) < 0.005 ? 'ok' : Math.abs(n) < 5 ? 'warn' : 'bad'; };
    const dateRow = (label, k, watch) => { const d = dateOf(rec, k); const n = daysUntil(d); return row(label, d ? shortDate(d) + (watch && n !== null ? (n < 0 ? ' · ' + Math.abs(n) + ' d late' : n === 0 ? ' · today' : ' · in ' + n + ' d') : '') : '', watch && n !== null && n < 0 ? 'bad' : d ? '' : 'none'); };
    $('facts').replaceChildren(
      isCheck(rec) ? checkCard(rec) : readinessCard(rec),
      el('div', { class: 'fcard' }, el('h3', { text: 'Material needed' }),
        row('Steel type', dv(rec, 'steel_type'), null, lookupBadge(rec, 'steel_type')), row('Bar type', dv(rec, 'bar_type')),
        row('Router bar size', dv(rec, 'router_bar_size'), null, lookupBadge(rec, 'router_bar_size')), row('Qty / bar', dv(rec, 'qty_per_bar'), null, lookupBadge(rec, 'qty_per_bar')),
        row('Required (ft)', dv(rec, 'req_ft')), row('Required (lbs)', dv(rec, 'req_lbs')), row('Required bars', dv(rec, 'req_bar')), row('Available (ft)', dv(rec, 'avail_ft')), coverageNode(rec)),
      el('div', { class: 'fcard' }, el('h3', { text: 'Pricing' }),
        row('Part price', dv(rec, 'part_price'), null, priceBadge(rec)), row('Traveller mat. price / pc', dv(rec, 'traveller_mat_price_piece')),
        row('Quote price / pc', dv(rec, 'quote_price_piece')), row('Diff (traveller vs quote)', dv(rec, 'diff'), diffTone('diff')),
        row('Total price in quote', dv(rec, 'total_price_quote')), row('Price on PO', dv(rec, 'price_on_po')), row('Quote vs PO', dv(rec, 'quote_vs_po_price'), diffTone('quote_vs_po_price'))),
      el('div', { class: 'fcard' }, el('h3', { text: 'Key dates' }),
        dateRow('Due', 'due_date', !/CLOSE/.test(dv(rec, 'status'))), dateRow('SO requested', 'so_req_date'), dateRow('Quote requested', 'mat_quote_request_date'), dateRow('Quote received', 'quote_receive_date'),
        dateRow('PO received', 'po_receive_date'), dateRow('PO due', 'po_due_date', !/CLOSE/.test(dv(rec, 'status')) && !has(rec, 'mat_receive_date_stockroom')), dateRow('Material received', 'mat_receive_date_stockroom'), dateRow('Closed', 'so_close_date')));
  }

  // ---------- one SO: page, tabs, editing
  function openRecord(rec, kind, msg) {
    state.autoCloseFrom = null;
    state.current = rec; state.dirty = false; state.scans = []; state.tab = tabForStage(lcOf(rec).stage);
    // a file picked on the previous SO must never be uploaded to this one
    $('scan-file').value = ''; $('scan-go').disabled = true; $('scan-msg').textContent = '';
    renderDetail(); show('view-detail'); banner('detail-banner', kind || '', msg || ''); updateDirty();
    renderScans(); loadScans();   // the follow-up log box was removed from the SO page
  }
  function canEdit() { return state.role !== 'viewer' && state.current && state.current.id; }
  function renderDetail() {
    const rec = state.current;
    $('detail-title').textContent = isCheck(rec) && !norm(rec.values.so_no) ? 'Part check' : 'SO# ' + (norm(rec.values.so_no) || '(none)');
    $('detail-sub').replaceChildren('Part ' + (norm(rec.values.part_no) || '(none)'), priceBadge(rec), ' · ' + (norm(rec.values.customer) || 'no customer') + (norm(rec.values.so_qty) ? ' · ' + norm(rec.values.so_qty) + ' pcs' : ''));
    const closed = /CLOSE/.test(dv(rec, 'status'));
    $('detail-meta').replaceChildren(statusPill(dv(rec, 'status')), dueNode(dateOf(rec, 'due_date'), closed), barNode(norm(rec.display.so_release_status_bar)), calcInfoBtn('so_release_status_bar', rec), barNode(norm(rec.display.mat_status_bar)), calcInfoBtn('mat_status_bar', rec), el('span', { class: 'badge sc-muted', title: 'Initial workflow: opening, material, release and arrival', text: 'Initial: ' + lcOf(rec).initial }), el('span', { class: 'badge ' + (lcOf(rec).final === 'Overdue' ? 'sc-bad' : lcOf(rec).final === 'Closed — Verified' ? 'sc-ok' : 'sc-muted'), title: 'Final lifecycle: until closure is verified', text: 'Final: ' + lcOf(rec).final }));
    $('detail-meta').children[2].title = 'SO release'; $('detail-meta').children[4].title = 'Material';
    $('btn-delete').hidden = !canEdit() || closed;
    $('btn-dup').hidden = !canEdit();
    renderStepper(rec); renderNextCard(rec); renderCallouts(rec); renderFacts(rec); afterFacts(rec);
    const form = $('detail-form'); form.replaceChildren();
    form.append(el('fieldset', { class: 'alwaysbar' }, el('legend', { text: 'Status & notes (every stage)' }), el('div', { class: 'grid' }, ALWAYS_KEYS.filter((k) => state.byKey[k]).map((k) => fieldNode(state.byKey[k], rec)))));
    const lcNow = lcOf(rec);
    tabList().forEach(([title, stages, keys, boxes], i) => {
      const csNote = lcNow.customerSupplied && stages.some((n) => [3, 4, 7, 8, 11].includes(n))
        ? el('div', { class: 'csnote', role: 'note' }, el('b', { text: 'Customer-supplied material. ' }), stages.includes(11) ? 'Nothing is bought, so there is no PO delivery to track. Record when the customer\'s material arrives if you want.' : 'Nothing to quote or buy: these fields are optional and are not counted as missing.')
        : '';
      form.append(el('div', { class: 'tabpanel', id: 'panel-' + i, role: 'tabpanel', hidden: i !== state.tab }, csNote,
        ...(boxes || []).map(([legend, ks]) => el('fieldset', { class: 'prebox' }, el('legend', { text: legend }), el('div', { class: 'grid' }, ks.map((k) => fieldNode(state.byKey[k], rec))))),
        el('fieldset', {}, el('legend', { text: title }), el('div', { class: 'grid' }, keys.map((k) => fieldNode(state.byKey[k], rec))))));
    });
    $('scan-upload').hidden = state.role === 'viewer';
    if (!canEdit() && !$('detail-banner').textContent) banner('detail-banner', 'warn', state.role === 'viewer' ? 'You have read-only access.' : 'This SO has no RECORD ID yet, so it cannot be edited.');
  }
  function selectTab(i) {
    state.tab = i; tabList().forEach((_, j) => { $('panel-' + j).hidden = j !== i; });
    [...$('stepper').children].forEach((t, j) => { t.classList.toggle('sel', j === i); t.setAttribute('aria-selected', String(j === i)); });
  }
  // ---------- how each calculated field is worked out (the ⓘ button next to "calculated")
  // [formula in words, input field keys]; the dialog also shows this SO's input values and the result.
  const CS_NA = ['verify_qty_per_bar', 'qty_requested', 'req_mat_quote', 'mat_quote_request_date', 'need_followup', 'followups_required', 'followup_email_dates',
    'quote_received', 'quote_receive_date', 'traveller_mat_price_piece', 'total_price_quote', 'update_mat_cost_traveller', 'update_mat_cost_date',
    'quote_approve_date', 'po_receive_date', 'po_no_1', 'po_mention_bar_size', 'price_on_po', 'po_approve_date'];   // same list as backend/Core.js
  const CALC_INFO = {
    so_release_status_bar: ['Filled fields ÷ all fields from PART # (G) to UPDATE DATE (BI), as a %. Calculated fields always count as filled (like Excel COUNTA). For customer-supplied material the quote and PO fields count as done.', [], ['part_no', 'update_date']],
    mat_status_bar: ['Filled fields ÷ all fields from PO DUE DATE (BK) to DIFF BTW UPDATED PO AND INVOICE (BU), as a %. Calculated fields always count as filled.', [], ['po_due_date', 'diff_updated_po_invoice']],
    part_price: ['Unit price of this part number in the stockroom sheet (matched by PART #). "-" when the part is not listed.', ['part_no']],
    steel_type: ['Looked up in STEEL USAGE by PART # (column B: steel type).', ['part_no']],
    router_bar_size: ['Looked up in STEEL USAGE by PART # (column D: router bar size).', ['part_no']],
    qty_per_bar: ['Looked up in STEEL USAGE by PART # (column C: parts per bar).', ['part_no']],
    req_bar: ['REQ. BAR = SO QTY ÷ QTY / BAR. "-" when QTY / BAR is missing or 0.', ['so_qty', 'qty_per_bar']],
    req_ft: ['REQ. FT = bar length in feet (the number before \' in ROUTER BAR SIZE) × REQ. BAR. 0 when the router size has no length.', ['router_bar_size', 'req_bar']],
    req_lbs: ['Weight to order. D = the first number in MATERIAL CODE (diameter or side, inches); length = REQ. FT × 12 inches.\n• RD (steel): π × (D ÷ 2)² × length × 0.283, rounded\n• RD-AL (aluminium): π × (D ÷ 2)² × length × 0.098, rounded\n• SQ: D² × length × 0.283, rounded\n• REC., FLAT, TUBING: shows the formula to work out by hand\n• other bar types: 0\n• customer-supplied material: "-" (nothing to buy)\n#VALUE! means MATERIAL CODE does not start with a number.', ['bar_type', 'material_code', 'req_ft']],
    avail_ft: ['Quantity on hand in the stockroom sheet for the MATERIAL CODE. "-" when the material is not listed.', ['material_code']],
    email_template: ['Not a number: the Send Email button opens an email asking the supplier for a material quote.', []],
    quote_price_piece: ['QUOTE PRICE / PIECE = TOTAL PRICE IN QUOTE ÷ SO QTY.', ['total_price_quote', 'so_qty']],
    diff: ['DIFF. = TRAVELLER MAT. PRICE / PIECE − QUOTE PRICE / PIECE. Positive means the traveller cost is higher than the quote.', ['traveller_mat_price_piece', 'quote_price_piece']],
    gap: ['GAP = APPR. DATE − SO REQ. DATE, in days. Blank until both dates are entered.', ['appr_date', 'so_req_date']],
    router_vs_po: ['ROUTER VS PO = PO MENTION BAR SIZE − bar length in feet from ROUTER BAR SIZE.', ['po_mention_bar_size', 'router_bar_size']],
    quote_vs_po_price: ['QUOTE VS PO PRICE = PRICE ON PO − TOTAL PRICE IN QUOTE.', ['price_on_po', 'total_price_quote']],
    diff_po_invoice: ['PRICE ON INVOICE − PRICE ON PO.', ['price_on_invoice', 'price_on_po']],
    diff_updated_po_invoice: ['UPDATED PO PRICE − PRICE ON INVOICE.', ['updated_po_price', 'price_on_invoice']]
  };
  function calcInfoBtn(key, rec) {
    if (!CALC_INFO[key]) return '';
    return el('button', { class: 'calcinfo', type: 'button', title: 'How this is calculated', 'aria-label': 'How ' + ((state.byKey[key] || {}).label || key) + ' is calculated', text: 'ⓘ',
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); showCalcInfo(key, rec); } });
  }
  function showCalcInfo(key, rec) {
    const f = state.byKey[key] || { label: key, col: '' }, [formula, inputs, range] = CALC_INFO[key];
    const shown = (k) => { const v = norm(rec.display[k] !== undefined && rec.display[k] !== null && rec.display[k] !== '' ? rec.display[k] : rec.values[k]).trim(); return v === '' ? '(blank)' : v; };
    const kids = [el('p', { class: 'calcformula', text: formula })];
    if (inputs.length) {
      kids.push(el('h4', { text: 'This SO' }));
      kids.push(el('div', {}, ...inputs.map((k) => el('div', { class: 'prow' }, el('span', { text: ((state.byKey[k] || {}).label || k) + ((state.byKey[k] || {}).col ? ' (' + state.byKey[k].col + ')' : '') }), el('strong', { text: shown(k) })))));
    }
    if (range) {   // the two % bars: count what is filled in the range
      const order = state.fields.map((x) => x.key), i = order.indexOf(range[0]), j = order.indexOf(range[1]);
      const cs = lcOf(rec).customerSupplied, flds = state.fields.slice(i, j + 1);
      const filled = flds.filter((x) => !x.editable || norm(rec.values[x.key]).trim() !== '' || (cs && CS_NA.includes(x.key)));
      const blanks = flds.filter((x) => !filled.includes(x)).map((x) => x.label);
      kids.push(el('h4', { text: 'This SO' }), el('div', { class: 'prow' }, el('span', { text: 'Filled' }), el('strong', { text: filled.length + ' of ' + flds.length + ' fields' })));
      if (blanks.length) kids.push(el('p', { class: 'muted small', text: 'Still blank: ' + blanks.join(', ') }));
    }
    kids.push(el('div', { class: 'prow calcresult' }, el('span', { text: 'Result' }), el('strong', { text: shown(key) })));
    $('dp-title').textContent = f.label + (f.col ? ' (' + f.col + ')' : '') + ': how it is calculated';
    $('dp-body').replaceChildren(...kids);
    openModal($('dlg-price'));
  }
  function fieldNode(f, rec) {
    const locked = rec.formulaLocked.includes(f.key);
    const editable = f.editable && !locked && canEdit();
    const val = rec.values[f.key];
    const id = 'fld-' + f.key;
    let input;
    if (f.editable && PEOPLE_KEYS.includes(f.key)) {
      const people = (state.intake && state.intake.people) || [], cur = norm(val).trim(), opts = ['', ...people]; if (cur && !people.some((p) => p.toLowerCase() === cur.toLowerCase())) opts.push(cur);
      input = el('select', { id }, opts.map((p) => el('option', { value: p, text: p === '' ? '— choose a person —' : people.includes(p) || p === '' ? p : p + ' (existing)' })));
      input.value = (people.find((p) => p.toLowerCase() === cur.toLowerCase())) || cur;
    } else if (f.type === 'enum') {
      const opts = ['', ...f.options]; if (norm(val) && !f.options.includes(norm(val))) opts.push(norm(val));
      input = el('select', { id }, opts.map((o) => el('option', { value: o, text: o === '' ? '—' : (f.options.includes(o) || o === '' ? o : o + ' (existing)') })));
      input.value = norm(val);
    } else if (f.type === 'date') {
      const legacy = norm(val) && !isIso(norm(val));
      input = el('input', { id, type: 'date', value: isIso(norm(val)) ? norm(val) : '' });
      if (legacy) input.dataset.legacy = norm(val);
    } else if (f.type === 'longtext') { input = el('textarea', { id }); input.value = norm(val); }
    else if (f.editable) { input = el('input', { id, type: 'text', value: norm(val) }); }
    else { input = el('input', { id, type: 'text', value: norm(rec.display[f.key]) }); }
    input.dataset.key = f.key; input.dataset.orig = f.editable ? norm(val) : '';
    if (f.editable && PEOPLE_KEYS.includes(f.key)) input.dataset.orig = input.value;
    if (!editable) input.disabled = true;
    const wrap = el('div', { class: 'field' + (f.required ? ' mandatory' : '') + (editable ? '' : ' ro') + (f.type === 'longtext' ? ' wide' : '') },
      el('label', { for: id }, f.label, f.required ? el('span', { class: 'req', title: 'Required', text: ' *' }) : '', el('span', { class: 'col', text: '(' + f.col + ')' }),
        !f.editable ? el('span', { class: 'tag', text: 'calculated' }, ' ', calcInfoBtn(f.key, rec)) : locked ? el('span', { class: 'tag', text: 'formula' }) : ''),
      input);
    if (input.dataset.legacy) wrap.append(el('div', { class: 'hint', text: 'Existing value "' + input.dataset.legacy + '" is kept unless you pick a date.' }));
    if (f.note) wrap.append(el('div', { class: 'hint', text: f.note }));
    if (f.key === 'part_price' && rec.priceCheck && rec.priceCheck.state !== 'none') {
      const c = rec.priceCheck;
      wrap.append(el('div', { class: 'pricehint ' + (c.state === 'ok' ? 'ok' : 'bad'), text: c.state === 'ok' ? '✓ Matches stockroom sheet (' + money(c.stockPrices[0]) + ')' : '! ' + c.reason + ' — stockroom: ' + (c.stockPrices.length ? c.stockPrices.map(money).join(', ') : 'not listed') }));
    }
    if (LOOKUP_KEYS.includes(f.key) && rec.lookupChecks && rec.lookupChecks[f.key]) {
      const c = rec.lookupChecks[f.key];
      wrap.append(el('div', { class: 'pricehint ' + (c.state === 'ok' ? 'ok' : c.state === 'na' ? 'na' : 'bad'), text: c.state === 'ok' ? '✓ Found in STEEL USAGE' : c.state === 'na' ? c.reason : '! ' + c.reason }));
    }
    if (BAR_KEYS.includes(f.key)) { input.hidden = true; wrap.append(barNode(norm(rec.display[f.key]))); }
    if (f.key === 'email_template') { input.hidden = true; wrap.append(el('button', { class: 'btn btn-sm', type: 'button', text: '✉ Send Email', title: 'Opens an email asking for a material quote', onclick: () => { window.location.href = quoteMailto(); } })); }
    if (editable) input.addEventListener('input', onEdit);
    return wrap;
  }
  function collectChanges() {
    const ch = {};
    $('detail-form').querySelectorAll('[data-key]').forEach((i) => {
      if (i.disabled) return;
      const v = i.value;
      if (i.dataset.legacy && v === '') return;
      if (v !== i.dataset.orig) ch[i.dataset.key] = v;
    });
    return ch;
  }
  // REQ. LBS follows BAR TYPE and MATERIAL CODE while typing (same rule as the backend; saved again on Save)
  function liveLbs() {
    const out = $('fld-req_lbs'), rec = state.current; if (!out || !rec) return;
    const val = (k) => { const i = $('fld-' + k); return i ? i.value : norm(rec.values[k]); };
    const bt = val('bar_type'), ft = parseFloat(norm(rec.display.req_ft).replace(/,/g, '')), code = val('material_code').trim(), sp = code.indexOf(' ');
    const dia = sp > 0 ? parseFloat(code.slice(0, sp)) : NaN, inches = isNaN(ft) ? NaN : ft * 12;
    let r;
    if (bt === 'RD' || bt === 'RD-AL') r = isNaN(dia) || isNaN(inches) ? '#VALUE!' : String(Math.round(Math.PI * Math.pow(dia / 2, 2) * inches * (bt === 'RD' ? 0.283 : 0.098)));
    else if (bt === 'SQ') r = isNaN(dia) || isNaN(inches) ? '#VALUE!' : String(Math.round(dia * dia * inches * 0.283));
    else if (bt === 'REC.' || bt === 'FLAT' || bt === 'TUBING') return;
    else r = '0';
    out.value = r;
  }
  // QUOTE PRICE / PIECE and DIFF follow the quote total and traveller price while typing (same rules as the backend)
  function liveQuote() {
    const rec = state.current, qp = $('fld-quote_price_piece'), df = $('fld-diff'); if (!rec || !qp || !df) return;
    const val = (k) => { const i = $('fld-' + k); return i ? i.value : norm(rec.values[k]); };
    const n = (v) => { const t = String(v).replace(/[$,\s]/g, ''); return t === '' ? 0 : /^-?\d+(\.\d+)?$/.test(t) ? parseFloat(t) : NaN; };
    const m = (x) => (x < 0 ? '-$ ' : '$ ') + Math.abs(x).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const total = n(val('total_price_quote')), q = n(val('so_qty')), tr = n(val('traveller_mat_price_piece'));
    const ok = !isNaN(total) && !isNaN(q) && q !== 0, per = ok ? total / q : null;
    qp.value = ok ? m(per) : '-'; df.value = !isNaN(tr) && per !== null ? m(tr - per) : '';
  }
  // GAP = days from SO REQ. DATE to APPR. DATE (blank until both are filled)
  function liveGap() {
    const gp = $('fld-gap'); if (!gp || !state.current) return;
    const val = (k) => { const i = $('fld-' + k); return i ? i.value : norm(state.current.values[k]); };
    const a = parseDate(val('appr_date')), b = parseDate(val('so_req_date'));
    gp.value = a && b ? String(Math.round((a - b) / 86400000)) : '';
  }
  // PO / invoice differences follow the typed prices (same rules as the backend)
  function livePrices() {
    const rec = state.current; if (!rec) return;
    const val = (k) => { const i = $('fld-' + k); return i ? i.value : norm(rec.values[k]); };
    const n = (v) => { const t = String(v).replace(/[$,\s]/g, ''); return t === '' ? 0 : /^-?\d+(\.\d+)?$/.test(t) ? parseFloat(t) : NaN; };
    const m = (x) => (x < 0 ? '-$ ' : '$ ') + Math.abs(x).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const put = (k, v) => { const i = $('fld-' + k); if (i) i.value = v; };
    const po = n(val('price_on_po')), quote = n(val('total_price_quote')), inv = n(val('price_on_invoice')), upd = n(val('updated_po_price'));
    put('quote_vs_po_price', isNaN(po) || isNaN(quote) ? '-' : m(po - quote));
    put('diff_po_invoice', isNaN(inv) || isNaN(po) ? '#VALUE!' : m(inv - po));
    put('diff_updated_po_invoice', isNaN(upd) || isNaN(inv) ? '#VALUE!' : m(upd - inv));
    const rt = norm(rec.display.router_bar_size), ap = rt.indexOf("'"), ft = ap > 0 ? parseFloat(rt.slice(0, ap)) : NaN, bar = n(val('po_mention_bar_size'));
    put('router_vs_po', isNaN(ft) || isNaN(bar) ? '-' : String(Math.round((bar - ft) * 10000) / 10000));
  }
  // mailto link asking for a material quote, filled from the form as it is now
  function quoteMailto() {
    const rec = state.current; if (!rec) return 'mailto:';
    const v = (k) => { const i = $('fld-' + k); return (i ? i.value : norm(rec.values[k])).trim(); };
    const d = (k) => norm(rec.display[k]).trim();
    const code = v('material_code') || d('steel_type'), qty = v('qty_requested'), part = v('part_no'), cust = v('customer');
    const ok = (x) => x && x !== '-' && !/^#/.test(x) && parseFloat(x) > 0;
    const lbs = d('req_lbs'), bars = ok(d('req_bar')) ? Math.ceil(parseFloat(d('req_bar'))) + ' bars' + (ok(d('req_ft')) ? ', ' + d('req_ft') + ' ft' : '') : '';
    const quantity = ok(lbs) ? lbs + ' lbs' + (bars ? ' (' + bars + ')' : '') : (qty || bars || '—');
    const lines = ['Hello,', '', 'Please send a quote for the following material:', '', 'Customer: ' + (cust || '—'), 'Part number: ' + (part || '—'),
      'Material: ' + code + (d('steel_type') && d('steel_type') !== code ? ' (' + d('steel_type') + ')' : ''),
      'Bar type: ' + (v('bar_type') || '—') + (d('router_bar_size') && d('router_bar_size') !== '-' ? ', ' + d('router_bar_size') : ''),
      'Quantity: ' + quantity,
      '', 'Please reply with the price and lead time.', '', 'Thank you.'];
    return 'mailto:?subject=' + encodeURIComponent('Material quote request - ' + (cust ? cust + ' - ' : '') + 'Part ' + (part || '—') + ' - ' + code) + '&body=' + encodeURIComponent(lines.join('\n'));
  }
  function onEdit(e) {
    // SO REQUIRED? = NO closes the record: show the status change before saving (the server applies the same rule)
    if (e.target.dataset.key === 'so_required' && e.target.value !== 'NO' && $('fld-status') && state.autoCloseFrom != null && $('fld-status').value === '4.CLOSE') {
      const st = $('fld-status'); st.value = state.autoCloseFrom; state.autoCloseFrom = null; st.dispatchEvent(new Event('change', { bubbles: true })); st.dispatchEvent(new Event('input', { bubbles: true }));
      toast('Status put back to ' + (st.value || 'blank') + '.');
    }
    if (e.target.dataset.key === 'so_required' && e.target.value === 'NO' && $('fld-status') && $('fld-status').value !== '4.CLOSE') {
      const st = $('fld-status'); state.autoCloseFrom = st.value; st.value = '4.CLOSE'; st.dispatchEvent(new Event('change', { bubbles: true })); st.dispatchEvent(new Event('input', { bubbles: true }));
      toast('Status set to 4.CLOSE because no SO is required.');
    }
    if (e.target.dataset.key === 'bar_type' || e.target.dataset.key === 'material_code') liveLbs();
    if (['total_price_quote', 'traveller_mat_price_piece', 'so_qty'].includes(e.target.dataset.key)) liveQuote();
    if (['appr_date', 'so_req_date'].includes(e.target.dataset.key)) liveGap();
    if (['price_on_po', 'total_price_quote', 'price_on_invoice', 'updated_po_price', 'po_mention_bar_size'].includes(e.target.dataset.key)) livePrices();
    const wrap = e.target.closest('.field');
    wrap.classList.toggle('changed', e.target.value !== e.target.dataset.orig && !(e.target.dataset.legacy && e.target.value === ''));
    wrap.classList.remove('invalid'); wrap.querySelector('.ferr')?.remove();
    updateDirty();
  }
  function updateSaveBar() { $('savebar').hidden = !(state.dirty || state.saving) || $('view-detail').hidden; }
  function updateDirty() {
    const n = Object.keys(collectChanges()).length; state.dirty = n > 0;
    $('btn-save').disabled = !state.dirty || state.saving; $('btn-discard').disabled = !state.dirty || state.saving;
    $('btn-save').textContent = state.saving ? 'Saving…' : 'Save changes' + (n ? ' (' + n + ')' : '');
    $('dirty-flag').textContent = n ? n + ' unsaved change' + (n === 1 ? '' : 's') : 'Saving…';
    tabList().forEach((_, i) => { const c = $('panel-' + i) ? $('panel-' + i).querySelectorAll('.field.changed').length : 0; const b = $('tc-' + i); if (b) { b.hidden = !c; b.textContent = String(c); } });
    $('savebar').hidden = !(state.dirty || state.saving);
  }
  async function save() {
    if (state.saving) return;
    const changes = collectChanges(); if (!Object.keys(changes).length) return;
    const rec = state.current;
    const table = el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Field' }), el('th', { text: 'Was' }), el('th', { text: 'Now' }))),
      el('tbody', {}, Object.entries(changes).map(([k, v]) => el('tr', {}, el('td', { text: state.byKey[k].label }), el('td', { text: norm(rec.values[k]) || '—' }), el('td', { text: v || '(cleared)' })))));
    if (!(await confirmDialog('Save changes to the sheet?', table, 'Save'))) return;
    state.saving = true; updateDirty(); banner('detail-banner', '', '');
    const r = await api('update', { id: rec.id, baseVersion: rec.version, changes });
    state.saving = false;
    if (r.ok) {
      staleDash(); state.current = r.record; const t = state.tab; renderDetail(); selectTab(t); updateDirty(); banner('detail-banner', 'ok', 'Saved ' + r.changed.length + ' field(s) to the sheet.'); toast('Saved to the sheet.'); return;
    }
    updateDirty();
    if (r.code === 'INVALID') { banner('detail-banner', 'err', (r.error && r.error !== 'Some values are invalid.' ? r.error : 'Some values are invalid.') + ' Nothing was saved.'); showFieldErrors('fld-', r.fieldErrors); }
    else if (r.code === 'CONFLICT') conflict(r);
    else if (r.code === 'UNAUTHENTICATED') reauth(r.error);
    else if (r.code === 'BUSY') banner('detail-banner', 'warn', r.error + ' Your edits are still here.');
    else banner('detail-banner', 'err', r.error + ' Your edits have NOT been saved and are still in the form.');
  }
  function conflict(r) {
    const cur = r.current; const mine = collectChanges();
    const theirs = state.fields.filter((f) => f.editable && norm(cur.values[f.key]) !== norm(state.current.values[f.key])).map((f) => f.label);
    const node = el('div', {}, 'Someone else changed this record after you opened it (' + (theirs.join(', ') || 'unknown fields') + '). Your changes were not saved. ',
      el('button', { class: 'btn', type: 'button', text: 'Load latest and re-apply my edits', onclick: () => {
        state.current = Object.assign({}, state.current, cur); const t = state.tab; renderDetail(); selectTab(t);
        Object.entries(mine).forEach(([k, v]) => { const inp = $('fld-' + k); if (inp && !inp.disabled) { inp.value = v; inp.dispatchEvent(new Event('input')); } });
        banner('detail-banner', 'warn', 'Latest version loaded. Review your edits, then save again.');
      } }));
    banner('detail-banner', 'err', '', node);
  }
  function reauth(msg) {
    const holder = el('span', {}); banner('detail-banner', 'err', '', el('div', {}, (msg || 'Session expired.') + ' Your edits are still here. Sign in again, then save: ', holder));
    renderSignIn(holder, (t) => { state.token = t; store('tok', t); banner('detail-banner', 'ok', 'Signed in again. Click Save to continue.'); });
  }
  async function discard() {
    if (await confirmDialog('Discard changes?', el('p', { text: 'Reset this record to the last saved values?' }), 'Discard', true)) { const t = state.tab; renderDetail(); selectTab(t); updateDirty(); banner('detail-banner', '', ''); }
  }

  // ---------- scans
  function renderScans() {
    const box = $('scan-list'); const list = state.scans;
    if (!list.length) { box.className = 'muted'; box.textContent = 'No scan uploaded yet.'; return; }
    box.className = '';
    box.replaceChildren(...list.map((s) => el('div', { class: 'scanitem' }, el('span', { class: 'scanname', text: s.name }),
      el('span', { class: 'muted small', text: ' · ' + norm(s.by) + (s.at ? ' · ' + fmtWhen(s.at) : '') }),
      el('button', { class: 'btn btn-sm', type: 'button', text: 'Download', onclick: () => downloadScan(s) }))));
  }
  async function loadScans() {
    const rec = state.current; if (!rec || !rec.id) return;
    const r = await api('listScans', { id: rec.id });
    if (r.ok && state.current && state.current.id === rec.id) { state.scans = r.scans; renderScans(); }
  }
  async function downloadScan(s) {
    const r = await api('downloadScan', { id: state.current.id, fileId: s.fileId });
    if (!r.ok) { toast(r.error || 'Could not download the scan.', true); return; }
    const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
    const a = el('a', { href: url, download: r.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const SCAN_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
  const scanMimeOf = (file) => SCAN_MIME[(file.name.split('.').pop() || '').toLowerCase()] || (Object.values(SCAN_MIME).includes(file.type) ? file.type : '');
  function readBase64(file) {
    return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result).split(',')[1] || ''); fr.onerror = () => reject(new Error('Could not read the file.')); fr.readAsDataURL(file); });
  }
  $('scan-file').addEventListener('change', () => {
    const f = $('scan-file').files[0]; const msg = $('scan-msg'); msg.textContent = ''; $('scan-go').disabled = true;
    if (!f) return;
    if (!scanMimeOf(f)) { msg.textContent = 'Only PDF, JPG or PNG files.'; return; }
    if (f.size > 7 * 1024 * 1024) { msg.textContent = 'File is larger than 7 MB.'; return; }
    $('scan-go').disabled = false;
  });
  $('scan-go').onclick = async () => {
    const f = $('scan-file').files[0]; if (!f || !state.current) return;
    const msg = $('scan-msg'); $('scan-go').disabled = true; msg.textContent = 'Uploading…';
    try {
      const data = await readBase64(f);
      const r = await api('uploadScan', { id: state.current.id, fileName: f.name, mime: scanMimeOf(f), data });
      if (!r.ok) { msg.textContent = r.error || 'Upload failed.'; $('scan-go').disabled = false; return; }
      state.scans = r.scans; renderScans(); $('scan-file').value = ''; msg.textContent = 'Uploaded.'; toast('Scan uploaded.');
    } catch (e) { msg.textContent = e.message; $('scan-go').disabled = false; }
  };

  // ---------- print
  function printSheet() {
    if (state.dirty) { toast('Save your changes first so the printout is up to date.', true); return; }
    const rec = state.current; const order = state.fields.map((f) => f.key); const box = $('print-sheet');
    const sections = tabList().map(([title, , keys]) => {
      const rows = keys.map((k) => state.byKey[k])
        .filter((f) => norm(rec.display[f.key]).trim() !== '' && norm(rec.display[f.key]).trim() !== '-')
        .map((f) => el('tr', {}, el('th', { text: f.label }), el('td', { text: norm(rec.display[f.key]) })));
      return rows.length ? el('div', { class: 'ps-sec' }, el('h3', { text: title }), el('table', {}, el('tbody', {}, rows))) : null;
    }).filter(Boolean);
    const checks = [];
    if (rec.priceCheck && rec.priceCheck.state !== 'none') checks.push('Stockroom price: ' + (rec.priceCheck.state === 'ok' ? 'matches' : 'ISSUE — ' + rec.priceCheck.reason));
    if (rec.lookupChecks) checks.push('Steel usage data: ' + (Object.values(rec.lookupChecks).every((c) => c.state === 'ok') ? 'complete' : 'MISSING — ' + Object.entries(rec.lookupChecks).filter(([, c]) => c.state !== 'ok').map(([k]) => state.byKey[k].label).join(', ')));
    box.replaceChildren(
      el('h1', { text: 'SHOP ORDER TRACKING DETAILS' }),
      el('div', { class: 'ps-head' }, el('div', {}, el('strong', { text: 'SO# ' + norm(rec.values.so_no) }), ' · Part ' + norm(rec.values.part_no) + ' · ' + norm(rec.values.customer)),
        el('div', { text: 'Status: ' + norm(rec.display.status) + '   ·   SO release ' + (norm(rec.display.so_release_status_bar) || '—') + '   ·   Material ' + (norm(rec.display.mat_status_bar) || '—') })),
      ...sections,
      checks.length ? el('div', { class: 'ps-sec' }, el('h3', { text: 'Checks' }), ...checks.map((c) => el('div', { text: c }))) : '',
      state.scans.length ? el('div', { class: 'ps-sec' }, el('h3', { text: 'Scanned documents' }), ...state.scans.map((s) => el('div', { text: s.name }))) : '',
      el('div', { class: 'ps-sign' }, el('span', { text: 'Prepared by: ______________________' }), el('span', { text: 'Approved by: ______________________' }), el('span', { text: 'Date: ______________' })),
      el('div', { class: 'ps-foot', text: 'Printed by ' + state.email + ' on ' + new Date().toLocaleString() })
    );
    window.print();
  }

  // ---------- uploads (editors and admins) (stockroom prices, STEEL USAGE data)
  const SHEETJS = { src: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', integrity: 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw' };
  const UP_MODES = {
    stock: {
      title: 'Upload stockroom price sheet', action: 'uploadStock',
      note: 'CSV or Excel (.xlsx). Prices in this file are compared with PART PRICE for each part number. Uploading replaces the previous stockroom prices for everyone.',
      cols: [['part', 'Part number column', /part|item|sku|p\/n|number/i], ['price', 'Price column', /price|cost|unit|amount/i]],
      build: (r, c) => { const part = String(r[c.part] ?? '').trim(); const price = priceNum(r[c.price]); return part && price !== null && price >= 0 ? { part, price } : null; },
      show: (x) => x.part + ' → ' + money(x.price)
    },
    items: {
      title: 'Replace STOCK list', action: 'uploadStockItems', danger: true,
      note: 'CSV or Excel (.xlsx) exported from the stock system (PartNumber, CustomerName, TotalQuantity, UnitPrice). This replaces the whole STOCK list that PART PRICE and AVAIL (FT) are looked up from.',
      cols: [['part', 'Part number column (PartNumber)', /part/i], ['customer', 'Customer column (CustomerName)', /customer/i], ['quantity', 'Quantity column (TotalQuantity)', /quantity|qty/i], ['price', 'Unit price column (UnitPrice)', /unit.?price|price/i]],
      build: (r, c) => { const part = String(r[c.part] ?? '').trim(); return part ? { part, customer: String(r[c.customer] ?? '').trim(), quantity: priceNum(r[c.quantity]), price: priceNum(r[c.price]) } : null; },
      show: (x) => x.part + ' | ' + (x.customer || '—') + ' | qty ' + (x.quantity ?? '—') + ' | ' + (x.price === null ? '—' : money(x.price))
    },
    steel: {
      title: 'Replace STEEL USAGE data', action: 'uploadSteelUsage', danger: true,
      note: 'CSV or Excel (.xlsx) with one row per part. This DELETES all existing STEEL USAGE data and replaces it with this file. Steel type, router bar size and qty/bar on every SO are looked up from it. A copy of the old data is kept so it can be restored.',
      cols: [['part', 'Part number column (PART NUMBER)', /part/i], ['steel', 'Steel type column (PS_COMP)', /comp|steel/i], ['qty', 'Qty / bar column (PS_QTY PER)', /qty|per/i], ['router', "Router bar size column (MAT'L TYPE)", /mat.?l|router|bar.?size/i]],
      build: (r, c) => { const t = (i) => String(r[i] ?? '').trim(); const part = t(c.part); return part ? { part, steel: t(c.steel), qty: t(c.qty), router: t(c.router) } : null; },
      show: (x) => x.part + ' | ' + (x.steel || '—') + ' | ' + (x.qty || '—') + ' | ' + (x.router || '—')
    }
  };
  const up = { mode: null, sheets: [], file: null, rows: [] };
  function loadSheetJs() {
    return new Promise((resolve, reject) => {
      if (window.XLSX) return resolve();
      const s = document.createElement('script');
      s.src = SHEETJS.src; s.integrity = SHEETJS.integrity; s.crossOrigin = 'anonymous';
      s.onload = resolve; s.onerror = () => reject(new Error('Could not load the Excel reader. Save the sheet as CSV and try again.'));
      document.head.append(s);
    });
  }
  function parseCsv(t) {
    const rows = []; let r = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; r.push(f); f = ''; rows.push(r); r = []; }
      else f += c;
    }
    if (f || r.length) { r.push(f); rows.push(r); }
    return rows;
  }
  async function readUploadFile(file) {
    if (file.size > 15 * 1024 * 1024) throw new Error('File is too large (15 MB limit).');
    if (/\.csv$/i.test(file.name)) return [{ name: 'CSV', rows: parseCsv((await file.text()).replace(/^﻿/, '')) }];
    await loadSheetJs();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    return wb.SheetNames.map((n) => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }) }));
  }
  const priceNum = (v) => { if (typeof v === 'number') return isFinite(v) ? v : null; const c = String(v ?? '').replace(/[$,\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(c) ? parseFloat(c) : null; };
  const colSel = (key) => $('upc-' + key);
  function currentSheet() { return up.sheets[+$('up-sheet').value] || { rows: [] }; }
  function fillColumnPickers() {
    const mode = UP_MODES[up.mode];
    const rows = currentSheet().rows;
    const hi = rows.findIndex((r) => r.filter((c) => String(c).trim() !== '').length >= 2);
    const head = hi >= 0 ? rows[hi] : [];
    const n = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
    const name = (i) => (String(head[i] ?? '').trim() || 'Column ' + (i + 1));
    const used = new Set();
    $('up-cols').replaceChildren(...mode.cols.map(([key, label, re]) => {
      const sel = el('select', { id: 'upc-' + key }, Array.from({ length: n }, (_, i) => el('option', { value: String(i), text: name(i) })));
      let guess = Array.from({ length: n }, (_, i) => i).find((i) => !used.has(i) && re.test(String(head[i] ?? '')));
      if (guess === undefined) guess = Array.from({ length: n }, (_, i) => i).find((i) => !used.has(i));
      if (guess !== undefined) { sel.value = String(guess); used.add(guess); }
      sel.addEventListener('change', updateUploadPreview);
      return el('label', {}, label, sel);
    }));
    up.headerRow = hi;
    updateUploadPreview();
  }
  function collectUploadRows() {
    const mode = UP_MODES[up.mode];
    const c = Object.fromEntries(mode.cols.map(([key]) => [key, +colSel(key).value]));
    const out = []; let skipped = 0;
    currentSheet().rows.slice(Math.max(0, up.headerRow + 1)).forEach((r) => {
      if (r.every((x) => String(x ?? '').trim() === '')) return;
      const x = mode.build(r, c); x ? out.push(x) : skipped++;
    });
    return { out, skipped };
  }
  function updateUploadPreview() {
    const mode = UP_MODES[up.mode]; const { out, skipped } = collectUploadRows();
    up.rows = out;
    $('up-preview').textContent = out.length
      ? out.length + ' valid rows' + (skipped ? ', ' + skipped + ' skipped' : '') + '.  First rows:\n' + out.slice(0, 3).map(mode.show).join('\n')
      : 'No valid rows with this column choice.' + (skipped ? ' (' + skipped + ' rows skipped)' : '');
    $('up-go').disabled = !out.length;
  }
  function openUpload(modeKey) {
    up.mode = modeKey; const mode = UP_MODES[modeKey];
    $('up-title').textContent = mode.title; $('up-note').textContent = mode.note;
    $('up-go').textContent = mode.danger ? 'Replace data' : 'Upload and compare'; $('up-go').className = 'btn ' + (mode.danger ? 'btn-danger' : 'btn-primary');
    $('upload-file').value = ''; $('upload-map').hidden = true; $('upload-msg').textContent = ''; $('up-go').disabled = true; up.rows = [];
    openModal($('dlg-upload'));
  }
  $('btn-upload-steel').onclick = () => openUpload('steel');
  // daily inventory: one ALL CUSTOMER INVENTORY file feeds both the STOCK list and the stockroom prices
  const inv = { rows: [], file: '' };
  const INV_COLS = { part: /^part/i, customer: /customer/i, quantity: /quantity|qty/i, price: /unit.?price|price/i };
  async function invRead(file) {
    const sheets = (await readUploadFile(file)).filter((s) => s.rows.length); let found = '';
    for (const s of sheets) {
      const hi = s.rows.findIndex((r) => r.filter((c) => String(c).trim() !== '').length >= 2); if (hi < 0) continue;
      const head = s.rows[hi].map((c) => String(c).trim()); found = head.filter(Boolean).join(', ');
      const c = {}; for (const [k, re] of Object.entries(INV_COLS)) c[k] = head.findIndex((x) => re.test(x));
      if (Object.values(c).some((i) => i < 0)) continue;
      const rows = []; let skipped = 0;
      s.rows.slice(hi + 1).forEach((r) => {
        if (r.every((x) => String(x ?? '').trim() === '')) return;
        const part = String(r[c.part] ?? '').trim(); if (!part) { skipped++; return; }
        rows.push({ part, customer: String(r[c.customer] ?? '').trim(), quantity: priceNum(r[c.quantity]), price: priceNum(r[c.price]) });
      });
      if (rows.length) return { rows, skipped };
    }
    throw new Error('Could not find the columns PartNumber, CustomerName, TotalQuantity and UnitPrice in this file.' + (found ? ' Columns found: ' + found + '.' : ''));
  }
  $('btn-upload').onclick = () => { $('inv-file').value = ''; $('inv-sum').hidden = true; $('inv-msg').textContent = ''; $('inv-go').disabled = true; inv.rows = []; openModal($('dlg-inv')); };
  $('inv-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; $('inv-msg').textContent = ''; $('inv-sum').hidden = true; $('inv-go').disabled = true; inv.rows = [];
    if (!f) return;
    $('inv-msg').textContent = 'Reading the file…';
    try {
      const { rows, skipped } = await invRead(f); inv.rows = rows; inv.file = f.name; $('inv-msg').textContent = '';
      const stocked = rows.filter((r) => r.quantity > 0), customers = new Set(rows.map((r) => r.customer).filter(Boolean)).size;
      const value = rows.reduce((t, r) => t + (r.quantity > 0 && r.price ? r.quantity * r.price : 0), 0);
      const stat = (v, l) => el('div', { class: 'invstat' }, el('b', { text: v }), el('small', { text: l }));
      $('inv-sum').replaceChildren(el('p', { class: 'invfile', text: f.name }), el('div', { class: 'invgrid' }, stat(rows.length.toLocaleString(), 'part lines'), stat(stocked.length.toLocaleString(), 'in stock now'),
        stat(String(customers), 'customers'), stat('$' + Math.round(value).toLocaleString(), 'stock value')), skipped ? el('p', { class: 'muted small', text: skipped + ' rows without a part number will be skipped.' }) : '');
      $('inv-sum').hidden = false; $('inv-go').disabled = false;
    } catch (err) { $('inv-msg').textContent = err.message || 'Could not read the file.'; }
  });
  $('dlg-inv').addEventListener('close', async () => {
    if ($('dlg-inv').returnValue !== 'ok' || !inv.rows.length) return;
    const n = inv.rows.length; toast('Uploading ' + n.toLocaleString() + ' parts…');
    const a = await api('uploadStockItems', { rows: inv.rows, fileName: inv.file });
    if (!a.ok) { toast(a.error || 'Upload failed.', true); return; }
    const b = await api('uploadStock', { rows: inv.rows.filter((r) => r.price !== null && r.price >= 0).map((r) => ({ part: r.part, price: r.price })), fileName: inv.file });
    if (!b.ok) { toast('STOCK list updated, but the prices failed: ' + (b.error || 'error') + '. Upload the file again.', true); await loadList(); return; }
    toast('Inventory updated: ' + a.count.toLocaleString() + ' parts' + (a.skipped ? ' (' + a.skipped + ' skipped)' : '') + '.'); inv.rows = [];
    await loadList();
  });
  $('upload-file').addEventListener('change', async (e) => {
    const file = e.target.files[0]; $('upload-msg').textContent = ''; $('upload-map').hidden = true; $('up-go').disabled = true;
    if (!file) return;
    try {
      up.sheets = (await readUploadFile(file)).filter((s) => s.rows.length); up.file = file.name;
      if (!up.sheets.length) throw new Error('The file looks empty.');
      $('up-sheet').replaceChildren(...up.sheets.map((s, i) => el('option', { value: String(i), text: s.name + ' (' + s.rows.length + ' rows)' })));
      $('upload-map').hidden = false; fillColumnPickers();
    } catch (err) { $('upload-msg').textContent = err.message || 'Could not read the file.'; }
  });
  $('up-sheet').addEventListener('change', fillColumnPickers);
  $('dlg-upload').addEventListener('close', async () => {
    if ($('dlg-upload').returnValue !== 'ok' || !up.rows.length) return;
    const mode = UP_MODES[up.mode]; const n = up.rows.length;
    if (mode.danger) {
      const body = el('div', {}, el('p', { text: 'This will delete ALL existing ' + (up.mode === 'items' ? 'STOCK list' : 'STEEL USAGE') + ' data and replace it with ' + n + ' rows from "' + up.file + '".' }),
        el('p', { text: up.mode === 'items' ? 'PART PRICE and AVAIL (FT) on every SO will change immediately.' : 'The old data is kept as a copy so it can be restored. Steel type, router bar size and qty/bar on every SO will change immediately.' }));
      if (!(await confirmDialog(up.mode === 'items' ? 'Replace STOCK list?' : 'Replace STEEL USAGE data?', body, 'Delete old data and replace', true))) return;
    }
    toast('Uploading ' + n + ' rows…');
    const r = await api(mode.action, { rows: up.rows, fileName: up.file });
    if (!r.ok) { toast(r.error || 'Upload failed.', true); return; }
    toast((up.mode === 'steel' ? 'STEEL USAGE replaced: ' : up.mode === 'items' ? 'STOCK list replaced: ' : 'Stockroom prices uploaded: ') + r.count + ' rows' + (r.skipped ? ' (' + r.skipped + ' skipped)' : '') + '.');
    await loadList();
  });

  // ---------- admin: users
  const ROLE_OPTIONS = ['viewer', 'editor', 'admin'];
  async function openUsers() {
    show('view-users'); banner('users-banner', '', ''); $('users-grid').tBodies[0].replaceChildren(el('tr', {}, el('td', { colspan: 7, class: 'muted', text: 'Loading users…' })));
    const r = await api('listUsers');
    if (!r.ok) { if (r.code === 'UNAUTHENTICATED') return showLogin(r.error); banner('users-banner', 'err', r.error); return; }
    state.users = r.users; state.bootstrap = r.bootstrap; renderUsers();
  }
  function usersApplied(r) { state.users = r.users; state.bootstrap = r.bootstrap; renderUsers(); }
  async function saveUsers(list, okMsg) {
    banner('users-banner', '', '');
    const r = await api('saveUsers', { users: list });
    if (!r.ok) { banner('users-banner', 'err', r.error); renderUsers(); return false; }
    usersApplied(r); toast(okMsg || 'Saved.'); return true;
  }
  function renderUsers() {
    const users = state.users || [];
    $('users-count').textContent = users.length + ' user' + (users.length === 1 ? '' : 's');
    $('users-grid').tHead.replaceChildren(el('tr', {}, ['EMAIL', 'NAME', 'EMPLOYEE ID', 'ROLE', 'ACTIVE', 'PASSWORD', ''].map((t) => el('th', { text: t }))));
    const me = state.email.toLowerCase();
    $('users-grid').tBodies[0].replaceChildren(...(users.length ? users.map((u) => {
      const sel = el('select', { 'aria-label': 'Role for ' + u.email }, ROLE_OPTIONS.map((r) => el('option', { value: r, text: r })));
      sel.value = u.role;
      sel.addEventListener('change', () => saveUsers([{ email: u.email, role: sel.value, active: u.active }], 'Role updated.'));
      const act = el('input', { type: 'checkbox', 'aria-label': 'Active: ' + u.email }); act.checked = u.active;
      act.addEventListener('change', () => saveUsers([{ email: u.email, role: u.role, active: act.checked }], act.checked ? 'User enabled.' : 'User disabled.'));
      return el('tr', { class: u.active ? '' : 'inactive' }, el('td', { text: u.email + (u.email === me ? '  (you)' : '') }), el('td', { text: norm(u.name) }), el('td', { text: norm(u.employeeId) }),
        el('td', {}, sel), el('td', {}, act),
        el('td', {}, el('button', { class: 'btn btn-sm', type: 'button', text: u.hasPassword ? 'Change' : 'Set password', title: u.hasPassword ? 'A password is set' : 'No password yet: this person cannot sign in', onclick: () => setUserPassword(u) }), u.hasPassword ? '' : el('small', { class: 'muted', text: '  not set' })),
        el('td', {}, el('button', { class: 'btn btn-ghost', type: 'button', text: 'Delete', onclick: async () => {
          if (!(await confirmDialog('Delete user?', el('p', { text: u.email + ' will no longer be able to sign in.' }), 'Delete', true))) return;
          const r = await api('deleteUser', { email: u.email });
          if (!r.ok) { banner('users-banner', 'err', r.error); return; }
          usersApplied(r); toast('User deleted.');
        } })));
    }) : [el('tr', {}, el('td', { colspan: 7, text: 'No users added yet. Add the first one above.' }))]));
    const b = state.bootstrap || [];
    $('users-bootstrap').textContent = b.length ? 'Also allowed by the backend settings (cannot be removed here): ' + b.map((x) => x.email + ' (' + x.role + ')').join(', ') + '.' : '';
  }
  function randomPassword() {
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = crypto.getRandomValues(new Uint8Array(12));
    return Array.from(b, (x) => chars[x % chars.length]).join('');
  }
  async function setUserPassword(u) {
    const pw = el('input', { type: 'text', value: randomPassword(), autocomplete: 'off', 'aria-label': 'New password' });
    const gen = el('button', { class: 'btn btn-sm', type: 'button', text: 'Generate', onclick: () => { pw.value = randomPassword(); } });
    const body = el('div', { class: 'pwform' }, el('p', { text: 'New password for ' + u.email + '. Give it to the person; they can change it themselves after signing in (Password button).' }), el('div', { class: 'findrow' }, pw, gen));
    if (!(await confirmDialog('Set password', body, 'Set password'))) return;
    const r = await api('setPassword', { email: u.email, password: pw.value });
    if (!r.ok) { banner('users-banner', 'err', r.error); return; }
    toast('Password set for ' + u.email + '.'); const ur = await api('listUsers'); if (ur.ok) usersApplied(ur);
  }
  $('user-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('ua-pw').value.trim(), email = $('ua-email').value;
    if (pw && pw.length < 8) { banner('users-banner', 'err', 'The password must be at least 8 characters.'); return; }
    const ok = await saveUsers([{ email, name: $('ua-name').value, employeeId: $('ua-eid').value, role: $('ua-role').value, active: true }], 'User saved.');
    if (!ok) return;
    if (pw) { const r = await api('setPassword', { email, password: pw }); if (!r.ok) banner('users-banner', 'err', r.error); else { toast('User saved with a password.'); const ur = await api('listUsers'); if (ur.ok) usersApplied(ur); } }
    $('user-add').reset(); $('ua-email').focus();
  });
  let importRows = [];
  $('ua-file').addEventListener('change', async () => {
    const f = $('ua-file').files[0]; const msg = $('ua-import-msg'); $('ua-import').disabled = true; importRows = []; msg.textContent = '';
    if (!f) return;
    try {
      const rows = parseCsv((await f.text()).replace(/^\uFEFF/, '')).filter((r) => r.some((c) => String(c).trim() !== ''));
      const head = rows[0].map((c) => String(c).trim().toLowerCase());
      const col = (re) => head.findIndex((h) => re.test(h));
      const ie = col(/mail/), inm = col(/name/), ii = col(/employee|emp.?id|^id$/), ir = col(/role/);
      if (ie < 0) throw new Error('No "email" column found in the first row.');
      importRows = rows.slice(1).map((r) => ({ email: r[ie], name: inm >= 0 ? r[inm] : undefined, employeeId: ii >= 0 ? r[ii] : undefined, role: ir >= 0 && String(r[ir]).trim() ? r[ir] : '' }));   // blank role / no active flag: existing users keep theirs, new users get viewer + active (server)
      msg.textContent = importRows.length + ' rows ready.'; $('ua-import').disabled = !importRows.length;
    } catch (err) { msg.textContent = err.message || 'Could not read the file.'; }
  });
  $('ua-import').onclick = async () => {
    if (!importRows.length) return;
    if (!(await confirmDialog('Import users?', el('p', { text: importRows.length + ' users will be added or updated. Roles in the file are applied; a blank role keeps an existing user\'s role, and nobody is re-enabled.' }), 'Import'))) return;
    const ok = await saveUsers(importRows.slice(0, 500), 'Imported ' + Math.min(importRows.length, 500) + ' users.');
    if (ok) { const over = importRows.length > 500; $('ua-file').value = ''; $('ua-import').disabled = true; importRows = []; $('ua-import-msg').textContent = over ? 'Only the first 500 were imported; import the rest separately.' : ''; }
  };

  // ---------- wiring
  // ---------- subcontractor tracking (coordinator view of the BPO lines the subcontractor team executes)
  const SC = { section: 'subcon', chip: 'all', stage: '', q: '', bpo: '', showClosed: false, data: null, view: [] };
  const scRole = () => state.role || (SC.data && SC.data.role) || null;
  const scCanWrite = () => !!scRole() && scRole() !== 'viewer';   // the server decides for real (editor or admin)
  const dshort = (s) => (isIso(s || '') ? shortDate(parseDate(s)) : '—');
  const qtyFmt = (n) => Number(n || 0).toLocaleString();
  async function openSubcon(section) {
    if (!(await leaveGuard())) return;
    state.dirty = false; SC.section = section === 'leads' ? 'leads' : section === 'price' ? 'price' : 'subcon';
    show('view-subcon'); $('btn-refresh').hidden = true; banner('sc-banner', '', '');
    if (SC.section === 'price') { renderSubcon(); return; }
    await loadSubcon();
  }
  async function loadSubcon() {
    const r = await api('scList', { today: today() });
    if (!r.ok) { if (r.code === 'UNAUTHENTICATED') return showLogin(r.error); banner('sc-banner', 'err', r.error); return; }
    SC.data = r; if ($('view-subcon').hidden && $('view-bpo').hidden) return; renderSubcon();
  }
  // stage groups: the stepper on the order page, the pipeline tiles and the tabs all use these
  const SC_GROUPS = [
    ['Decision', [1], 'Is it needed?'], ['Quotation', [2, 3, 4], 'Part sent, China quote, Rich approval'], ['SO request & number', [5, 6], 'Request and costing manager'],
    ['PO', [7, 8, 9], 'Prepare, verify, send to vendor'], ['Production', [10, 11], 'Acknowledgment and production'], ['Shipment & arrival', [12, 13], 'Ship and arrive at CAMCO'], ['Follow-up', [], 'Log, owner and issues']];
  const scGroupOf = (o) => { const g = SC_GROUPS.find((x) => x[1].includes(o.stageNo)); return g ? g[0] : ''; };
  const SC_SEC_STAGE = { quote: 'Quotation', approval: 'Quotation', so: 'SO request & number', po: 'PO', production: 'Production', delivery: 'Shipment & arrival' };
  function renderSubcon() {
    const D = SC.data, price = SC.section === 'price', leads = SC.section === 'leads' || price;
    navSync('view-subcon');
    $('sc-title').textContent = price ? 'Price Increase Tracking' : leads ? 'Lead Time Calculation' : 'Subcontractor';
    $('sc-sub').textContent = price ? 'Which price increases were sent to Skye, when they take effect, and which need a follow-up.' : leads ? 'Lead time of a part from its routing steps, the same as the LT worksheet.' : 'Every part sent to the subcontractor team, from quotation to confirmed arrival at CAMCO.';
    $('sc-actions').hidden = leads || !scCanWrite(); $('sc-orders').hidden = leads; $('sc-body').hidden = !leads;
    if (leads) { $('sc-body').replaceChildren(price ? priceSection() : ltCalc()); return; }
    navBadge('nb-subcon', scNeeds(D).length);
    const open = D.lines.filter((o) => o.open), pcs = open.reduce((t, o) => t + (o.remaining || 0), 0);
    $('sc-sub').textContent = D.board.length + (D.board.length === 1 ? ' BPO' : ' BPOs') + ' · ' + D.lines.length + ' part numbers · ' + open.length + ' open · ' + qtyFmt(pcs) + ' pcs still open';
    renderScBoard();
    if (!$('view-bpo').hidden) renderBpo();
  }
  const scOpen = () => SC.data.lines.filter((o) => o.open);
  function renderScKpis() {
    const D = SC.data, open = scOpen(), k = D.kpis, waiting = open.filter((o) => o.owner_role && o.owner_role !== 'me' && o.owner_role !== 'none');
    const pcs = open.reduce((t, o) => t + (o.remaining || 0), 0), plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    navBadge('nb-subcon', k.needsAction);
    $('sc-sub').textContent = open.length ? plural(open.length, 'open order') + ' · ' + qtyFmt(pcs) + ' pcs · ' + k.needsAction + ' need your action' : 'No open orders yet.';
    const fc = (tone, n, label, sub, go) => el('button', { class: 'fc ' + tone, type: 'button', onclick: go }, el('span', { class: 'fcn', text: String(n) }), el('span', { class: 'fcl', text: label }), el('small', { text: sub }));
    const go = (c) => () => { SC.chip = c; SC.stage = ''; SC.bpo = ''; renderScChips(); renderScPipeline(); applyScView(); $('sc-grid').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    const by = {}; waiting.forEach((o) => { const w = o.owner_role === 'costing' ? 'Costing manager' : o.owner_role === 'team' ? 'Team' : 'Others'; by[w] = (by[w] || 0) + 1; });
    const who = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([w, n]) => w + ' ' + n).join(' · ');
    const late = k.pastDue + k.forecastLate, over = open.filter((o) => o.section === 'overdue').length;
    $('sc-kpis').replaceChildren(fc(k.needsAction ? 'warn' : 'ok', k.needsAction, 'Needs my action', k.needsAction ? 'send, request or create next' : 'nothing waiting for you', go('mine')),
      fc('info', waiting.length, 'Waiting on others', who || 'nobody to chase', go('waiting')),
      fc(over ? 'bad' : 'ok', over, 'Overdue follow-ups', over ? 'chase today' : 'all follow-ups on time', go('overdue')),
      fc(late ? 'bad' : 'ok', late, 'Late or forecast late', late ? 'will miss the required date' : 'arrivals on schedule', go('all')));
  }
  function renderScPipeline() {
    const open = scOpen();
    $('sc-pipeline').replaceChildren(...SC_GROUPS.filter((g) => g[1].length).map(([title, stages, hint]) => {
      const here = open.filter((o) => scGroupOf(o) === title), late = here.filter((o) => o.pastDue > 0 || o.reasons.some((r) => r.code === 'followup-overdue')).length, mine = here.filter((o) => o.owner_role === 'me').length;
      return el('li', {}, el('button', { class: 'fstep' + (SC.stage === title ? ' on' : '') + (here.length ? '' : ' empty'), type: 'button', 'aria-pressed': String(SC.stage === title), title: here.length ? [mine ? mine + ' need you' : '', late ? late + ' overdue' : ''].filter(Boolean).join(' · ') || hint : hint,
        onclick: () => { SC.stage = SC.stage === title ? '' : title; SC.chip = 'all'; renderScChips(); renderScPipeline(); applyScView(); } },
        el('span', { class: 'fsn', text: String(here.length) }), el('b', { text: title }), mine ? el('i', { class: 'fdot warn' }) : '', late ? el('i', { class: 'fdot bad' }) : ''));
    }));
  }
  // what is arriving and how long things usually take
  function renderScInsights() {
    const D = SC.data, byId = (o) => o.open && o.expected, now = today();
    const arr = D.lines.filter(byId).sort((a, b) => String(a.expected).localeCompare(String(b.expected))).slice(0, 6);
    $('sc-arrivals').replaceChildren(el('div', { class: 'sechead' }, el('h3', { text: 'Arriving soon' }), el('span', { class: 'muted small', text: 'expected at CAMCO' })),
      arr.length ? el('div', { class: 'alist' }, ...arr.map((o) => { const n = SOSub.daysBetween(now, o.expected);
        return el('button', { class: 'arow', type: 'button', onclick: () => scEditLine(o) }, el('span', { class: 'mmain' }, el('b', { text: o.part_no + ' · ' + qtyFmt(o.qty) + ' pcs' }), el('small', { text: o.status })),
          el('span', { class: 'mnum' }, el('b', { text: dshort(o.expected) }), el('small', { class: n < 0 ? 'sc-bad-text' : '', text: n < 0 ? Math.abs(n) + ' d overdue' : n === 0 ? 'today' : 'in ' + n + ' d' }))); })) : el('p', { class: 'muted', text: 'No expected arrival dates yet. Add expected dates on the order page.' }));
    const wanted = ['rfq>quote_received', 'quote_received>quote_approved', 'so_requested>so_received', 'po_sent_approval>po_approved', 'po_to_vendor>ready_to_ship', 'ready_to_ship>received_camco', 'rfq>received_camco'];
    const labels = { 'rfq>quote_received': 'China quotation', 'quote_received>quote_approved': 'Quote approval', 'so_requested>so_received': 'SO number', 'po_sent_approval>po_approved': 'PO verification', 'po_to_vendor>ready_to_ship': 'Production', 'ready_to_ship>received_camco': 'Shipping to CAMCO', 'rfq>received_camco': 'Total, part sent to arrival' };
    const st = wanted.map((k) => D.leadStats.find((s) => s.from + '>' + s.to === k)).filter(Boolean);
    $('sc-timings').replaceChildren(el('div', { class: 'sechead' }, el('h3', { text: 'Typical timings' }), el('span', { class: 'muted small', text: 'calendar days, from finished orders' })),
      st.some((s) => s.n) ? el('div', { class: 'alist' }, ...st.map((s) => el('div', { class: 'arow static' + (s.to === 'received_camco' && s.from === 'rfq' ? ' total' : '') }, el('span', { class: 'mmain' }, el('b', { text: labels[s.from + '>' + s.to] }), el('small', { text: s.n ? s.n + ' order' + (s.n === 1 ? '' : 's') + (s.min !== s.max ? ' · ' + s.min + '–' + s.max + ' d' : '') : 'no data yet' })),
        el('span', { class: 'mnum' }, el('b', { text: s.avg === null ? '—' : s.avg + ' d' }), el('small', { text: s.avg === null ? '' : 'average' }))))) : el('p', { class: 'muted', text: 'Timings appear once orders have both dates for a step.' }));
  }
  const SC_CHIPS = [['all', 'All'], ['mine', 'Needs my action'], ['waiting', 'Waiting on others'], ['overdue', 'Overdue'], ['done', 'Arrived']];
  const scChipMatch = (o, c) => c === 'all' || (c === 'mine' && o.open && (o.section === 'immediate' || o.section === 'overdue')) || (c === 'waiting' && o.open && o.owner_role !== 'me' && o.owner_role !== 'none') ||
    (c === 'overdue' && o.section === 'overdue') || (c === 'done' && o.complete);
  function renderScChips() {
    const lines = SC.data.lines;
    $('sc-chips').replaceChildren(...SC_CHIPS.map(([c, label]) => el('button', { class: 'chip' + (SC.chip === c ? ' on' : ''), type: 'button', 'aria-pressed': String(SC.chip === c), onclick: () => { SC.chip = c; renderScChips(); applyScView(); } }, label, el('b', { text: String(lines.filter((o) => (c === 'done' || c === 'all' ? true : o.open) && scChipMatch(o, c) && (c !== 'all' || o.open || SC.showClosed)).length) }))));
  }
  function applyScView() {
    const q = $('sc-q').value.trim().toLowerCase();
    let rows = SC.data.lines.filter((o) => scChipMatch(o, SC.chip) && (SC.chip === 'done' || SC.showClosed || o.open) && (!SC.stage || (o.open && scGroupOf(o) === SC.stage)) && (!SC.bpo || o.bpo_no === SC.bpo)
      && (!q || [o.order_ref, o.so_no, o.po_no, o.part_no, o.ryd_part, o.bpo_no, o.batch, o.stage, o.status, o.team_member, o.note].some((v) => norm(v).toLowerCase().includes(q))));
    rows.sort((a, b) => (a.open === b.open ? 0 : a.open ? -1 : 1) || ({ crit: 0, warn: 1, ok: 2 }[a.attention] - { crit: 0, warn: 1, ok: 2 }[b.attention]) || String(a.followup || '9999').localeCompare(String(b.followup || '9999')));
    SC.view = rows;
    $('sc-grid').tHead.replaceChildren(el('tr', {}, ['', 'PART', 'STAGE', 'NEXT ACTION', 'REQUIRED / EXPECTED', ''].map((h) => el('th', { text: h }))));
    $('sc-grid').tBodies[0].replaceChildren(...(rows.length ? rows.map(scLineRow) : [el('tr', {}, el('td', { colspan: 6, class: 'muted', text: SC.data.lines.length ? 'No orders match your filter.' : 'No orders yet. Use "New order" or "Import BPO sheet".' }))]));
    const ls = $('sc-status'); ls.className = 'statusline'; ls.textContent = rows.length + ' of ' + SC.data.lines.length + ' orders';
    if (SC.stage || SC.bpo) ls.append(' · filtered by ' + [SC.stage ? 'stage ' + SC.stage : '', SC.bpo ? SC.bpo + (SC.q ? ' · ' + SC.q : '') : ''].filter(Boolean).join(' and ') + ' ', el('button', { class: 'btn btn-sm', type: 'button', text: 'Clear filter', onclick: () => { SC.stage = ''; SC.bpo = ''; $('sc-q').value = ''; renderScPipeline(); applyScView(); } }));
  }
  function scLineRow(o) {
    const who = o.open ? (o.owner_role === 'me' ? 'Me' + (o.followup ? ' · by ' + dshort(o.followup) : '') : o.waitingOn ? 'Waiting on ' + o.waitingOn + (o.followup ? ' · follow up ' + dshort(o.followup) + (o.followupDue ? ' (due)' : '') : '') : '') : '';
    return el('tr', { class: 'clickrow', tabindex: 0, onclick: () => scEditLine(o), onkeydown: (e) => { if (e.key === 'Enter') scEditLine(o); } },
      el('td', {}, el('span', { class: 'dot sc-dot-' + (o.open ? o.attention : 'ok'), title: o.attention === 'crit' ? 'Critical' : o.attention === 'warn' ? 'Needs attention' : 'On track' })),
      el('td', {}, el('div', { class: 'cell2' }, el('span', {}, el('b', { text: o.part_no }), o.revision ? el('small', { class: 'muted', text: ' rev ' + o.revision }) : '', ' ', scPrio(o.priority)),
        el('small', { text: [o.order_ref, qtyFmt(o.qty) + ' pcs', o.so_no ? 'SO ' + o.so_no : '', o.po_no ? 'PO ' + o.po_no : '', o.team_member].filter(Boolean).join(' · ') }))),
      el('td', {}, el('div', { class: 'cell2' }, el('span', { class: 'stagepill', text: o.stage }), el('small', { text: o.status }))),
      el('td', {}, el('div', { class: 'cell2' }, el('span', { text: o.open ? (o.next || '—') : (o.complete ? 'Arrived ' + dshort(o.ms.received_camco) : '—') }), el('small', { text: who }),
        o.open && o.reasons.length ? el('span', { class: 'nextwhy' }, o.reasons.slice(0, 2).map((r) => el('span', { class: 'badge ' + (r.level === 'crit' ? 'sc-bad' : 'sc-warn'), text: r.text }))) : '')),
      el('td', {}, el('div', { class: 'cell2' }, el('span', { text: dshort(o.required_date) }), el('small', { text: o.expected ? 'expected ' + dshort(o.expected) + (o.projected && !(o.exp && o.exp.exp_arrival) && !(o.ms && o.ms.eta_camco) ? ' (~' + dshort(o.projected) + ')' : '') : '' }))),
      el('td', { class: 'chev', text: '›' }));
  }
  const scBar = (pct, cls) => el('div', { class: 'scbar ' + (cls || ''), title: pct + '%' }, el('i', { style: 'width:' + pct + '%' }), el('span', { text: pct + '%' }));
  const scPrio = (p) => (p === 'NORMAL' ? '' : el('span', { class: 'badge ' + (p === 'LINE DOWN' ? 'sc-bad' : 'sc-warn'), text: p }));
  function scTable(head, body, emptyText) {
    return el('div', { class: 'tablewrap card' }, el('table', { class: 'datatable' }, el('thead', {}, el('tr', {}, head.map((t) => el('th', { text: t })))),
      el('tbody', {}, body.length ? body : [el('tr', {}, el('td', { colspan: head.length, class: 'muted', text: emptyText }))])));
  }
  const refOf = (o) => (o.so_no ? 'SO ' + o.so_no : 'No SO yet') + (o.po_no ? ' · PO ' + o.po_no : '');
  function scItem(o, sec) {
    const lm = o.lastMilestone;
    const lines = sec === 'completed' ? [['Arrived', dshort(o.ms.received_camco)], ['Elapsed', (o.spans[9].days === null ? '—' : o.spans[9].days + ' days total')]] : [
      ['Last done', lm ? lm.label + ' · ' + dshort(lm.date) : 'nothing yet'], ['Outstanding', o.outstanding || '—'], [o.owner_role === 'me' ? 'Who' : 'Waiting on', o.owner_role === 'me' ? 'Me' : (o.waitingOn || '—')],
      ['Action', o.next || '—'], ['Follow-up', o.followup ? dshort(o.followup) + (o.followupDue ? ' (due)' : '') : '—']];
    return el('button', { class: 'ditem ritem', type: 'button', onclick: () => scEditLine(o) },
      el('span', { class: 'dot sc-dot-' + o.attention, title: o.attention === 'crit' ? 'Critical' : o.attention === 'warn' ? 'Needs attention' : 'On track' }),
      el('span', { class: 'dmain' }, el('b', { text: o.part_no + (o.revision ? ' rev ' + o.revision : '') + ' · ' + qtyFmt(o.qty) + ' pcs' }), el('small', { text: refOf(o) + ' · ' + o.stage + ' · ' + o.status }),
        o.reasons.length ? el('span', { class: 'nextwhy' }, o.reasons.slice(0, 4).map((r) => el('span', { class: 'badge ' + (r.level === 'crit' ? 'sc-bad' : 'sc-warn'), text: r.text })), scPrio(o.priority)) : (o.priority !== 'NORMAL' ? el('span', { class: 'nextwhy' }, scPrio(o.priority)) : ''),
        sec !== 'completed' && o.impact ? el('small', { class: 'impact', text: 'If not resolved: ' + o.impact }) : ''),
      el('span', { class: 'rlines' }, lines.map(([k, v]) => el('span', {}, el('small', { text: k }), ' ', v))));
  }
  // CSV cell: quoted when needed; a leading = + - @ gets a ' so Excel never runs it as a formula
  const csvCell = (v) => { v = norm(v); if (/^[=+@-]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function scExportCsv(rows) {
    const ms = SC.data.milestones.map((m) => m.key);
    const cols = ['part_no', 'revision', 'description', 'so_required', 'sub_required', 'team_member', 'bpo_no', 'batch', 'po_no', 'so_no', 'ryd_part', 'qty', 'qty_shipped', 'qty_received', 'qty_hold', 'qty_rejected', 'qty_stocked', 'priority', 'owner', 'review_status', 'required_date', 'expected', 'stage', 'status', 'followup', 'progress', 'blocker_type', 'blocker', 'next_action', 'next_action_date', 'revised_date', 'delay_reason', 'last_update', 'note'];
    const esc = csvCell;
    const lines = [cols.concat(ms).join(',')].concat(rows.map((o) => cols.map((c) => esc(o[c])).concat(ms.map((k) => esc(o.ms && o.ms[k]))).join(',')));
    const a = el('a', { href: URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })), download: 'subcontractor-lines-' + today() + '.csv' });
    document.body.append(a); a.click(); a.remove();
  }
  // each batch row opens in place and lists its orders: click a line to open it
  // ---- the page: BPO batches, each listing its part numbers
  const rydOf = (o) => o.ryd_part || (/^RYD/i.test(norm(o.description)) ? norm(o.description) : '');   // some sheets keep the RYD number in Description
  function scBpoTable(lines) {
    const head = ['CAMCO PART #', 'RYD PART #', 'QTY', 'REQUESTED', 'SO / PO', 'STAGE', 'NEXT ACTION', 'REQUIRED', 'EXPECTED', 'STATUS'];
    const body = lines.map((o) => el('tr', { class: 'clickrow', tabindex: 0, onclick: () => scEditLine(o), onkeydown: (e) => { if (e.key === 'Enter') scEditLine(o); } },
      el('td', {}, el('div', { class: 'cell2' }, el('span', {}, el('span', { class: 'dot sc-dot-' + (o.open ? o.attention : 'ok') }), ' ', el('b', { text: o.part_no }), o.revision ? el('small', { class: 'muted', text: ' rev ' + o.revision }) : ''), o.description && !rydOf(o) ? el('small', { text: o.description }) : '')),
      el('td', {}, rydOf(o) ? el('b', { text: rydOf(o) }) : el('span', { class: 'muted', text: '—' })),
      el('td', {}, qtyFmt(o.qty), o.qty_hold > 0 ? el('br') : '', o.qty_hold > 0 ? el('small', { class: 'sc-bad-text', text: qtyFmt(o.qty_hold) + ' on hold' }) : ''),
      el('td', {}, (o.ms || {}).rfq ? el('span', { text: recDate(o.ms.rfq) }) : el('span', { class: 'nr', text: 'Not Recorded' })),
      el('td', {}, el('div', { class: 'cell2' }, el('span', { text: o.so_no ? 'SO ' + o.so_no : '—' }), el('small', { text: o.po_no ? 'PO ' + o.po_no : '' }))),
      el('td', {}, el('div', { class: 'cell2' }, el('span', { class: 'stagepill', text: o.stage }), el('small', { text: o.status }))),
      el('td', {}, el('div', { class: 'cell2' }, el('span', { text: o.open ? (o.next || '—') : (o.complete ? 'Arrived ' + dshort(o.ms.received_camco) : '—') }),
        el('small', { text: o.open ? (o.owner_role === 'me' ? 'Me' : o.waitingOn ? 'Waiting on ' + o.waitingOn : '') + (o.followup ? ' · follow up ' + dshort(o.followup) : '') : '' }))),
      el('td', { text: dshort(o.required_date) }), el('td', { text: dshort(o.expected) }),
      el('td', {}, o.open ? (o.reasons.length ? o.reasons.slice(0, 2).map((r) => el('span', { class: 'badge ' + (r.level === 'crit' ? 'sc-bad' : 'sc-warn'), text: r.text })) : el('span', { class: 'badge sc-ok', text: 'On track' })) : el('span', { class: 'badge sc-muted', text: o.complete ? 'Arrived' : o.notRequired ? 'Not required' : 'Closed' }))));
    return el('div', { class: 'tablewrap' }, el('table', { class: 'datatable mini' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', { text: h })))), el('tbody', {}, body)));
  }
  // ---------- BPO board: one draggable card per BPO, the tracker table and the BPO page
  const BF = { chip: 'active', q: '', vendor: '', since: '', sort: 'days', dir: -1, stages: null, drag: null };
  const BOARD_CHIPS = [
    ['active', 'All Active BPOs', (b) => b.stage !== 'closed'],
    ['quote', 'Awaiting Quotation', (b) => ['request', 'quoteReq'].includes(b.stage)],
    ['review', 'Under Review', (b) => ['quoteRcv', 'review'].includes(b.stage)],
    ['order', 'Order Placed', (b) => b.stage === 'order'],
    ['production', 'Production', (b) => b.stage === 'production'],
    ['ready', 'Ready for Shipment', (b) => b.stage === 'ready'],
    ['transit', 'In Transit', (b) => b.stage === 'transit'],
    ['arrived', 'Arrived', (b) => b.stage === 'arrived'],
    ['closed', 'Completed', (b) => b.stage === 'closed'],
    ['overdue', 'Overdue', (b) => b.overdue && b.stage !== 'closed'],
    ['stale', 'No Recent Update', (b) => b.stale]
  ];
  const boardLabel = (k) => { const s = ((SC.data && SC.data.boardStages) || []).find((x) => x.key === k); return s ? s.label : k === 'AUTO' ? 'Automatic' : k; };
  const boardIdx = (k) => ((SC.data && SC.data.boardStages) || []).findIndex((x) => x.key === k);
  const recDate = (s) => (isIso(s || '') ? shortDate(parseDate(s)) : 'Not Recorded');
  const dayWord = (n) => n + (n === 1 ? ' day' : ' days');
  const linesOfBpo = (b) => SC.data.lines.filter((o) => o.bpo_no === b.bpo_no && o.batch === b.batch && !o.notRequired);
  const cardByKey = (k) => (SC.data && SC.data.board ? SC.data.board.find((b) => b.key === k) : null);
  const partLabel = (o) => o.part_no + (rydOf(o) ? ' / ' + rydOf(o) : '');
  const partsText = (ls, max) => ls.slice(0, max).map(partLabel).join(', ') + (ls.length > max ? ' +' + (ls.length - max) + ' more' : '');
  const bpoName = (b) => (b.bpo_no || 'No BPO') + (b.batch ? ' · ' + b.batch : '');
  const COLOR_TEXT = { green: 'On track', yellow: 'Needs attention', red: 'Overdue / urgent', grey: 'Completed' };

  function boardFilter() {
    const D = SC.data, all = D.board || [], q = BF.q.toLowerCase(), by = {};
    D.lines.forEach((o) => { (by[o.bpo_no + '|' + o.batch] = by[o.bpo_no + '|' + o.batch] || []).push(o); });
    const hay = (b) => [b.bpo_no, b.batch, b.vendors.join(' '), b.team.join(' ')].concat((by[b.key] || []).map((o) => [o.part_no, o.ryd_part, o.description, o.order_ref, o.po_no, o.so_no].join(' '))).join(' ').toLowerCase();
    const test = (BOARD_CHIPS.find((c) => c[0] === BF.chip) || BOARD_CHIPS[0])[2];
    const base = all.filter((b) => (!q || hay(b).includes(q)) && (!BF.vendor || b.vendors.includes(BF.vendor)) && (!BF.since || (b.requestDate && b.requestDate >= BF.since)));
    return { all, base, shown: base.filter((b) => test(b) && (!BF.stages || BF.stages.includes(b.stage))), by };
  }
  function renderScBoard() {
    const D = SC.data, { all, base, shown } = boardFilter();
    // overview for management: every number is a shortcut to the BPOs behind it
    const n = (f) => all.filter(f).length, st = (...keys) => (b) => keys.includes(b.stage);
    const go = (chip, stages) => () => { BF.chip = chip; BF.stages = stages || null; renderScBoard(); $('sc-track').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
    const tile = (label, count, tone, fn) => el('button', { class: 'bk ' + (tone || ''), type: 'button', onclick: fn }, el('span', { class: 'bkn', text: String(count) }), el('span', { class: 'bkl', text: label }));
    $('sc-kpis').replaceChildren(
      tile('Active BPOs', n((b) => b.stage !== 'closed'), '', go('active')), tile('Awaiting quotation', n(st('request', 'quoteReq')), '', go('active', ['request', 'quoteReq'])),
      tile('Quotation received', n(st('quoteRcv')), '', go('active', ['quoteRcv'])), tile('Under approval', n(st('review')), '', go('active', ['review'])),
      tile('Orders placed', n(st('order')), '', go('active', ['order'])), tile('In production', n(st('production')), '', go('active', ['production'])),
      tile('Ready for shipment', n(st('ready')), '', go('active', ['ready'])), tile('In transit', n(st('transit')), '', go('active', ['transit'])),
      tile('Arrived at CAMCO', n(st('arrived')), '', go('active', ['arrived'])), tile('Completed', n(st('closed')), '', go('closed')),
      tile('Overdue', n((b) => b.overdue && b.stage !== 'closed'), n((b) => b.overdue && b.stage !== 'closed') ? 'bad' : '', go('overdue')), tile('No recent update', n((b) => b.stale), n((b) => b.stale) ? 'warn' : '', go('stale')));
    navBadge('nb-subcon', scNeeds(D).length);
    $('sc-chips').replaceChildren(...BOARD_CHIPS.map(([c, label, f]) => el('button', { class: 'chip' + (BF.chip === c && !BF.stages ? ' on' : ''), type: 'button', 'aria-pressed': String(BF.chip === c && !BF.stages), onclick: () => { BF.chip = c; BF.stages = null; renderScBoard(); } }, label, el('b', { text: String(base.filter(f).length) }))));
    const vs = [...new Set(all.flatMap((b) => b.vendors))].sort(), sel = $('sc-vendor');
    sel.replaceChildren(el('option', { value: '', text: 'All subcontractors' }), ...vs.map((v) => el('option', { value: v, text: v }))); sel.value = vs.includes(BF.vendor) ? BF.vendor : (BF.vendor = '');
    renderTracker(shown);
    const ls = $('sc-status'); ls.className = 'statusline';
    ls.textContent = shown.length + ' of ' + all.length + ' BPOs · click a BPO to open it';
    if (BF.stages || BF.chip !== 'active' || BF.q || BF.vendor || BF.since) ls.append(' · ', el('button', { class: 'btn btn-sm', type: 'button', text: 'Clear filters', onclick: () => { Object.assign(BF, { chip: 'active', q: '', vendor: '', since: '', stages: null }); $('sc-q').value = ''; $('sc-since').value = ''; renderScBoard(); } }));
    if (!D.boardSaved) ls.append(' ', el('span', { class: 'badge sc-warn', text: 'Board moves are not saved yet: run supabase/subcon5.sql' }));
  }
  // moving a card: saved as history; the date it happened and a note are recorded with it
  async function boardMove(b, to) {
    if (!scCanWrite()) { toast('Your access (' + (state.role || 'unknown') + ') is read-only here.', true); return; }
    const D = SC.data, stages = D.boardStages;
    const sel = scSelect(stages.map((s) => [s.key, s.label]).concat(b.manual ? [['AUTO', 'Follow the dates again (automatic)']] : []), to || b.stage);
    const date = dateIn(today()), note = el('textarea', { rows: 3, 'aria-label': 'What happened (optional)', placeholder: 'What happened? (optional)' }), apply = el('input', { type: 'checkbox' }), tail = el('span');
    const aw = el('label', { class: 'inline' }, apply, tail);
    const sync = () => {
      const def = stages.find((s) => s.key === sel.value), m = def && def.ms ? D.milestones.find((x) => x.key === def.ms) : null;
      aw.hidden = !m || sel.value === b.stage; if (m) tail.textContent = ' Also record “' + m.label + '” with this date on the parts that have none'; apply.checked = !!m && boardIdx(sel.value) > boardIdx(b.stage);
    };
    sel.addEventListener('change', sync); sync();
    const body = el('div', { class: 'scform' }, el('p', {}, el('b', { text: bpoName(b) }), ' is in ', el('b', { text: boardLabel(b.stage) }), b.manual ? ' (set by hand)' : ' (from its dates)', '.'),
      scField('Move to', sel, 'to'), scField('Date it happened', date, 'date', false, 'Used for “days in stage”. Today by default.'), aw, scField('Note', note, 'text'));
    const r = await scDialog('Move BPO', body, () => ({ bpo_no: b.bpo_no, batch: b.batch, to: sel.value, date: date.value, note: note.value, apply: apply.checked && !aw.hidden }), 'scMoveBpo', 'Move');
    if (!r) return;
    toast(r.unchanged ? 'It is already in that stage.' : 'Moved to ' + boardLabel(r.to) + '.' + (r.applied ? ' ' + r.applied + '.' : ''));
    await loadSubcon(); if (!$('view-bpo').hidden) loadBpoLog();
  }

  // tracker table: when it was requested, where it is, what is next
  const TRACK = [['BPO', 'bpo'], ['Part number', 'part'], ['Request sent', 'request'], ['Days since request', 'days'], ['Current stage', 'stage'], ['In stage', 'instage'], ['Latest update', 'update'], ['Next action', 'next'], ['Expected completion', 'expected']];
  function trackVal(b, k, by) {
    return { bpo: b.bpo_no + ' ' + b.batch, part: ((by[b.key] || [])[0] || {}).part_no || '', request: b.requestDate, days: b.daysSinceRequest, stage: boardIdx(b.stage), instage: b.daysInStage, update: b.latestUpdate, next: b.next, expected: b.expected }[k];
  }
  function sortedTrack(rows) {
    const by = {}; SC.data.lines.forEach((o) => { (by[o.bpo_no + '|' + o.batch] = by[o.bpo_no + '|' + o.batch] || []).push(o); });
    return rows.slice().sort((a, b) => {
      const x = trackVal(a, BF.sort, by), y = trackVal(b, BF.sort, by), nx = x === null || x === undefined || x === '', ny = y === null || y === undefined || y === '';
      if (nx || ny) return nx === ny ? 0 : nx ? 1 : -1;   // “Not Recorded” always last
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * BF.dir;
    });
  }
  function renderTracker(rows) {
    const by = {}; SC.data.lines.forEach((o) => { (by[o.bpo_no + '|' + o.batch] = by[o.bpo_no + '|' + o.batch] || []).push(o); });
    SC.view = sortedTrack(rows);
    $('sc-track').tHead.replaceChildren(el('tr', {}, TRACK.map(([h, k]) => el('th', { class: 'sortable', 'aria-sort': BF.sort === k ? (BF.dir > 0 ? 'ascending' : 'descending') : 'none', tabindex: 0, text: h + (BF.sort === k ? (BF.dir > 0 ? ' ▲' : ' ▼') : ''),
      onclick: () => { if (BF.sort === k) BF.dir = -BF.dir; else { BF.sort = k; BF.dir = k === 'days' || k === 'instage' ? -1 : 1; } renderTracker(rows); }, onkeydown: (e) => { if (e.key === 'Enter') e.target.click(); } }))));
    const nr = (v, f) => (v === null || v === undefined || v === '' ? el('span', { class: 'nr', text: 'Not Recorded' }) : el('span', { text: f ? f(v) : String(v) }));
    $('sc-track').tBodies[0].replaceChildren(...(SC.view.length ? SC.view.map((b) => {
      const ls = (by[b.key] || []).filter((o) => !o.notRequired);
      return el('tr', { class: 'clickrow', tabindex: 0, onclick: () => openBpo(b), onkeydown: (e) => { if (e.key === 'Enter') openBpo(b); } },
        el('td', {}, el('div', { class: 'cell2' }, el('span', {}, el('i', { class: 'bdot ' + b.color }), ' ', el('b', { text: b.bpo_no || 'No BPO' })), el('small', { text: [b.batch ? 'Batch ' + b.batch : '', b.vendors.join(', ')].filter(Boolean).join(' · ') }))),
        el('td', { class: 'partscell' }, partsText(ls, 3) || '—'), el('td', {}, nr(b.requestDate, recDate)),
        el('td', {}, b.daysSinceRequest === null ? nr(null) : el('div', { class: 'cell2' }, el('b', { text: dayWord(b.daysSinceRequest) }), el('small', { text: b.workdaysSinceRequest + ' working' }))),
        el('td', {}, el('div', { class: 'cell2' }, el('span', { class: 'stagepill', text: boardLabel(b.stage) }), b.summary ? el('small', { text: b.summary }) : '', b.flags.length ? el('small', { class: b.color === 'red' ? 'sc-bad-text' : '', text: b.flags[0] }) : '')),
        el('td', {}, b.daysInStage === null ? nr(null) : el('div', { class: 'cell2' }, el('span', { text: dayWord(b.daysInStage) }), el('small', { text: b.workdaysInStage + ' working' }))),
        el('td', {}, nr(b.latestUpdate, recDate)), el('td', {}, b.stage === 'closed' ? '—' : b.next ? el('div', { class: 'cell2' }, el('span', { text: b.next }), el('small', { text: [b.nextWho ? (b.nextWho === 'Me' ? 'Me' : 'Waiting on ' + b.nextWho) : '', b.nextBy ? 'by ' + dshort(b.nextBy) : ''].filter(Boolean).join(' · ') })) : nr(null)),
        el('td', {}, nr(b.expected, recDate)));
    }) : [el('tr', {}, el('td', { colspan: TRACK.length, class: 'muted', text: SC.data.board.length ? 'No BPOs match your filters.' : 'No BPOs yet. Use "New order" or "Import Excel".' }))]));
  }
  function scTrackerCsv() {
    const esc = csvCell;
    const rows = [['BPO', 'Batch', 'Part numbers', 'Subcontractor', 'Request sent', 'Days since request', 'Working days since request', 'Current stage', 'Days in stage', 'Latest update', 'Next action', 'Expected completion', 'Status']]
      .concat((SC.view || []).map((b) => [b.bpo_no, b.batch, linesOfBpo(b).map(partLabel).join('; '), b.vendors.join('; '), b.requestDate || 'Not Recorded', b.daysSinceRequest === null ? '' : b.daysSinceRequest, b.workdaysSinceRequest === null ? '' : b.workdaysSinceRequest, boardLabel(b.stage), b.daysInStage === null ? '' : b.daysInStage, b.latestUpdate || 'Not Recorded', b.next, b.expected || 'Not Recorded', COLOR_TEXT[b.color]]));
    const a = el('a', { href: URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })), download: 'bpo-tracker-' + today() + '.csv' });
    document.body.append(a); a.click(); a.remove();
  }

  // ---------- one BPO: request to current status, complete history
  const BP = { key: null, log: null };
  const BPO_TIMELINE = [['BPO information sent / quotation requested', 'rfq', 'Request to the subcontractor team'], ['China quotation received', 'quote_received', 'Price received'], ['Quotation submitted to Rich', 'quote_to_rich', 'With Rich for review'],
    ['Quotation approved', 'quote_approved', 'Approved'], ['Subcontractor SO requested', 'so_requested', 'SO requested'], ['SO number received', 'so_received', 'SO number from costing manager'], ['Order placed (PO to vendor)', 'po_to_vendor', 'Order placed'],
    ['Vendor acknowledged the order', 'ack', 'Subcontractor confirmation'], ['Production started', 'production_start', 'In progress'], ['Production completed', 'ready_to_ship', 'Ready to ship'], ['Shipment dispatched', 'vendor_ship', 'In transit'],
    ['Material received at CAMCO', 'received_camco', 'Arrived at CAMCO'], ['Moved to stock', 'to_stock', 'Completed']];
  async function openBpo(b) {
    if (!(await leaveGuard())) return;
    BP.key = b.key; BP.log = null; banner('bpo-banner', '', ''); show('view-bpo'); renderBpo(); loadBpoLog();
  }
  async function loadBpoLog() {
    const b = cardByKey(BP.key); if (!b) return;
    const r = await api('scBpoLog', { bpo_no: b.bpo_no, batch: b.batch });
    if (BP.key !== b.key) return;
    if (!r.ok) { banner('bpo-banner', 'err', r.error); return; }
    BP.log = r; renderBpo();
  }
  // Excel copy of the parts table on a BPO page
  async function scBpoExcel(b, ls) {
    try { await loadSheetJs(); } catch (e) { toast(e.message, true); return; }
    const head = ['CAMCO PART #', 'REV', 'RYD PART #', 'DESCRIPTION', 'QTY', 'QTY ON HOLD', 'REQUESTED', 'SO #', 'PO #', 'STAGE', 'STATUS', 'NEXT ACTION', 'WHO / WAITING ON', 'FOLLOW-UP', 'REQUIRED', 'EXPECTED', 'ISSUES'];
    const d = (v) => (v && isIso(String(v)) ? localMidnight(String(v)) : v || '');
    const rows = ls.map((o) => [o.part_no || '', o.revision || '', rydOf(o) || '', o.description || '', Number(o.qty) || 0, Number(o.qty_hold) || 0, d((o.ms || {}).rfq), o.so_no || '', o.po_no || '', o.stage || '', o.status || '',
      o.open ? (o.next || '') : (o.complete ? 'Arrived' : ''), o.open ? (o.owner_role === 'me' ? 'Me' : o.waitingOn || '') : '', o.open ? d(o.followup) : '', d(o.required_date), d(o.expected),
      o.open ? (o.reasons || []).map((r) => r.text).join('; ') : (o.complete ? 'Arrived' : '')]);
    const aoa = [head].concat(rows), ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    [6, 13, 14, 15].forEach((j) => { for (let r = 1; r < aoa.length; r++) { const c = ws[XLSX.utils.encode_cell({ r, c: j })]; if (c && c.t === 'd') c.z = 'yyyy-mm-dd'; } });
    ws['!cols'] = [14, 6, 18, 28, 9, 11, 12, 9, 10, 18, 26, 56, 22, 12, 12, 12, 40].map((w) => ({ wch: w })); ws['!freeze'] = { xSplit: 1, ySplit: 1 };
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Parts');
    XLSX.writeFile(wb, bpoName(b).replace(/[^A-Za-z0-9._-]+/g, '-') + '-' + today() + '.xlsx', { cellDates: true });
    toast('Exported ' + rows.length + ' parts to Excel.');
  }
  function renderBpo() {
    const b = cardByKey(BP.key);
    if (!b) { openSubcon('subcon'); return; }
    const ls = linesOfBpo(b), D = SC.data, canWrite = scCanWrite(), n = ls.length;
    $('bpo-title').textContent = bpoName(b); $('crumb').textContent = 'Subcontractor › ' + bpoName(b);
    $('bpo-sub').textContent = b.requestDate ? 'Requested ' + recDate(b.requestDate) + ' · ' + dayWord(b.daysSinceRequest) + ' ago (' + b.workdaysSinceRequest + ' working days) · now in ' + boardLabel(b.stage) + (b.daysInStage !== null ? ' for ' + dayWord(b.daysInStage) : '')
      : 'Request date Not Recorded · now in ' + boardLabel(b.stage);
    if (b.summary) $('bpo-sub').textContent += ' · ' + b.summary;
    const act = [el('button', { class: 'btn', type: 'button', text: '⬇ Export Excel', title: 'Download the parts table below as an Excel file', onclick: () => scBpoExcel(b, ls) })];
    if (canWrite) {
      act.push(el('button', { class: 'btn btn-primary', type: 'button', text: 'Move stage…', onclick: () => boardMove(b, null) }));
      act.push(el('button', { class: 'btn', type: 'button', text: '＋ Add part', onclick: () => scEditLine({ bpo_no: b.bpo_no, batch: b.batch }) }));
      if (b.open) act.push(el('button', { class: 'btn', type: 'button', text: 'Update all parts', onclick: async () => { await scBatchDialog({ bpo_no: b.bpo_no, batch: b.batch, open: b.open }); } }));
    }
    if (scRole() === 'admin') act.push(el('button', { class: 'btn btn-danger', type: 'button', text: '🗑 Delete BPO', onclick: () => bpoDelete(b, ls) }));
    $('bpo-actions').replaceChildren(...act);
    const kv = (rows) => el('dl', { class: 'bkv' }, rows.flatMap(([k, v, cls]) => [el('dt', { text: k }), el('dd', { class: cls || '' }, v)]));
    const nr = (v, f) => (v === null || v === undefined || v === '' ? el('span', { class: 'nr', text: 'Not Recorded' }) : (f ? f(v) : String(v)));
    // A. basic information
    const secA = el('section', { class: 'card bsec' }, el('h3', { text: 'A. Basic information' }),
      kv([['BPO number', b.bpo_no || 'No BPO'], ['Batch', nr(b.batch)], ['Parts / quantity', n + (n === 1 ? ' part number' : ' part numbers') + ' · ' + qtyFmt(b.qty) + ' pcs'], ['Subcontractor / vendor', nr(b.vendors.join(', '))],
        ['Responsible person', nr(b.team.join(', '))], ['Initial request date', nr(b.requestDate, recDate)], ['Required at CAMCO', nr(b.required, recDate)]]));
    const secParts = el('section', { class: 'card bsec bwide' }, el('h3', { text: 'Part numbers in this BPO (' + n + ')' }), scBpoTable(ls));
    // B. timeline: only dates that were recorded
    const dates = (key) => ls.map((o) => (o.ms || {})[key]).filter(Boolean).sort();
    const tl = BPO_TIMELINE.map(([label, key, remark]) => {
      const ds = dates(key), uniq = [...new Set(ds)];
      const when = !ds.length ? 'Not Recorded' : uniq.length === 1 ? recDate(uniq[0]) : recDate(uniq[0]) + ' – ' + recDate(uniq[uniq.length - 1]);
      const part = ds.length && ds.length < n ? ' · ' + ds.length + ' of ' + n + ' parts' : '';
      return el('tr', {}, el('td', { text: label }), el('td', {}, ds.length ? el('b', { text: when }) : el('span', { class: 'nr', text: when })), el('td', { class: ds.length ? '' : 'muted', text: ds.length ? remark + part : '—' }));
    });
    const moves = BP.log ? BP.log.events.filter((e) => e.kind === 'MOVE') : null;
    const secB = el('section', { class: 'card bsec' }, el('h3', { text: 'B. Complete timeline' }),
      el('div', { class: 'tablewrap' }, el('table', { class: 'datatable mini' }, el('thead', {}, el('tr', {}, ['Activity', 'Date', 'Status / remarks'].map((h) => el('th', { text: h })))), el('tbody', {}, tl))),
      el('h4', { text: 'Board movement history' }),
      moves === null ? el('p', { class: 'muted', text: 'Loading…' }) : moves.length ? el('div', { class: 'tablewrap' }, el('table', { class: 'datatable mini' }, el('thead', {}, el('tr', {}, ['Date', 'Move', 'By', 'Note'].map((h) => el('th', { text: h })))),
        el('tbody', {}, moves.map((e) => el('tr', {}, el('td', {}, el('div', { class: 'cell2' }, el('b', { text: recDate(e.event_date || String(e.at).slice(0, 10)) }), el('small', { text: 'saved ' + new Date(e.at).toLocaleString() }))),
          el('td', { text: (e.from_stage ? boardLabel(e.from_stage) : '—') + ' → ' + boardLabel(e.to_stage) }), el('td', { text: e.by_user }), el('td', {}, e.text || '', e.applied ? el('small', { class: 'muted', text: (e.text ? ' · ' : '') + e.applied }) : '')))))) : el('p', { class: 'muted', text: 'No moves recorded yet. The stage follows the dates.' }));
    // C. current status
    const expKey = { production: ['exp_prod', 'Production completion'], ready: ['exp_ship', 'Shipment'], transit: ['exp_arrival', 'Arrival at CAMCO'], order: ['exp_prod', 'Production completion'] }[b.stage];
    const expDates = expKey ? ls.map((o) => (o.exp || {})[expKey[0]]).filter(Boolean).sort() : [];
    const nextMs = expKey ? [expKey[1], expDates.length ? expDates[expDates.length - 1] : null] : b.stage === 'closed' ? null : ['Next follow-up', b.nextBy];
    const secC = el('section', { class: 'card bsec' }, el('h3', { text: 'C. Current status' }),
      kv([['Current stage', el('span', {}, el('span', { class: 'stagepill', text: boardLabel(b.stage) }), b.manual ? el('small', { class: 'muted', text: '  set by hand' + (b.derived !== b.stage ? ' · dates say ' + boardLabel(b.derived) : '') }) : '')],
        ['Status', el('span', {}, el('i', { class: 'bdot ' + b.color }), ' ' + COLOR_TEXT[b.color])],
        ['Time in this stage', b.daysInStage === null ? nr(null) : dayWord(b.daysInStage) + ' calendar · ' + b.workdaysInStage + ' working' + (b.since ? ' (since ' + recDate(b.since) + ')' : '')],
        ['Since the request', b.daysSinceRequest === null ? nr(null) : dayWord(b.daysSinceRequest) + ' calendar · ' + b.workdaysSinceRequest + ' working'],
        ['Latest update', b.latestUpdate ? recDate(b.latestUpdate) + (b.daysSinceUpdate !== null ? ' (' + dayWord(b.daysSinceUpdate) + ' ago)' : '') : nr(null), b.stale ? 'sc-bad-text' : ''],
        ['Current issue', nr(b.flags.concat(b.issue && !b.flags.includes(b.issue) ? [b.issue] : []).join(' · '))], ['Next required action', b.stage === 'closed' ? '—' : nr(b.next)],
        ['Action with', b.stage === 'closed' ? '—' : nr(b.nextWho === 'Me' ? 'Me' : b.nextWho)], ['Expected next milestone', nextMs ? (nextMs[1] ? nextMs[0] + ' · ' + recDate(nextMs[1]) : nextMs[0] + ' · Not Recorded') : '—'],
        ['Expected at CAMCO', nr(b.expected, recDate)], ['Quantity', 'ordered ' + qtyFmt(b.qty) + ' · shipped ' + qtyFmt(b.shipped) + ' · received ' + qtyFmt(b.received)]]));
    // D. communication history
    const secD = el('section', { class: 'card bsec' }, el('h3', { text: 'D. Communication history' }), bpoLogForm(b, canWrite), bpoLogList());
    $('bpo-body').replaceChildren(secParts, el('div', { class: 'bgrid' }, el('div', {}, secC, secA), el('div', {}, secB, secD)));
  }
  function bpoLogForm(b, canWrite) {
    if (!canWrite) return '';
    const kind = scSelect([['NOTE', 'Note'], ['FOLLOW-UP', 'Follow-up']], 'FOLLOW-UP'), date = dateIn(today()), text = el('textarea', { rows: 2, 'aria-label': 'What was asked or answered', placeholder: 'What was asked or answered? Email, call, message…' });
    const btn = el('button', { class: 'btn btn-primary btn-sm', type: 'button', text: 'Add' });
    btn.onclick = async () => {
      if (!text.value.trim()) { toast('Write the update first.', true); return; }
      btn.disabled = true; const r = await api('scBpoNote', { bpo_no: b.bpo_no, batch: b.batch, kind: kind.value, date: date.value, note: text.value }); btn.disabled = false;
      if (!r.ok) { toast(r.error || 'Could not save.', true); return; }
      text.value = ''; toast('Saved.'); await loadSubcon(); loadBpoLog();
    };
    return el('div', { class: 'logform' }, el('div', { class: 'logrow' }, kind, date, btn), text);
  }
  function bpoLogList() {
    if (!BP.log) return el('p', { class: 'muted', text: 'Loading…' });
    const items = [];
    BP.log.events.filter((e) => e.kind !== 'MOVE').forEach((e) => items.push({ when: e.event_date || String(e.at).slice(0, 10), at: e.at, kind: e.kind, text: e.text, by: e.by_user, part: '' }));
    BP.log.events.filter((e) => e.kind === 'MOVE').forEach((e) => items.push({ when: e.event_date || String(e.at).slice(0, 10), at: e.at, kind: 'MOVE', text: 'Moved ' + (e.from_stage ? boardLabel(e.from_stage) + ' → ' : 'to ') + boardLabel(e.to_stage) + (e.text ? '. ' + e.text : '') + (e.applied ? ' (' + e.applied + ')' : ''), by: e.by_user, part: '' }));
    BP.log.updates.forEach((u) => items.push({ when: String(u.at).slice(0, 10), at: u.at, kind: u.kind, text: u.text, by: u.by_user, part: u.part_no }));
    items.sort((a, c) => String(c.at).localeCompare(String(a.at)));
    if (!items.length) return el('p', { class: 'muted', text: 'Nothing recorded yet. Add each follow-up and reply here so the whole story stays in one place.' });
    return el('ul', { class: 'loglist' }, items.slice(0, 200).map((i) => el('li', {}, el('div', { class: 'loghead' }, el('span', { class: 'badge sc-muted', text: i.kind }), ' ', el('b', { text: recDate(i.when) }), el('small', { class: 'muted', text: ' ' + [i.by, i.part ? 'part ' + i.part : ''].filter(Boolean).join(' · ') })), el('div', { text: i.text }))));
  }
  async function bpoDelete(b, ls) {
    const body = el('div', {}, el('p', {}, 'Delete ', el('b', { text: bpoName(b) }), ' with its ', el('b', { text: ls.length + (ls.length === 1 ? ' part number' : ' part numbers') }), ', their dates and update logs, and the board history? This cannot be undone.'), el('p', { class: 'muted small', text: 'Parts: ' + partsText(ls, 8) }));
    if (!(await confirmDialog('Delete this BPO?', body, 'Delete permanently', true))) return;
    const r = await api('scDeleteBpo', { bpo_no: b.bpo_no, batch: b.batch, confirm: 'DELETE' });
    if (!r.ok) { toast(r.error || 'Could not delete.', true); return; }
    toast('Deleted ' + bpoName(b) + ' (' + r.count + ' parts).'); await openSubcon('subcon');
  }
  function scBatchLines(lines) {
    const head = ['', 'PART', 'SO / PO', 'STAGE', 'NEXT ACTION', 'REQUIRED', 'EXPECTED', 'STATUS'];
    const body = lines.map((o) => el('tr', { class: 'clickrow', tabindex: 0, onclick: () => scEditLine(o), onkeydown: (e) => { if (e.key === 'Enter') scEditLine(o); } },
      el('td', {}, el('span', { class: 'dot sc-dot-' + (o.open ? o.attention : 'ok') })),
      el('td', {}, el('b', { text: o.part_no }), o.revision ? el('small', { class: 'muted', text: ' rev ' + o.revision }) : '', el('br'), el('small', { class: 'muted', text: qtyFmt(o.qty) + ' pcs' })),
      el('td', { class: 'small', text: [o.so_no ? 'SO ' + o.so_no : '', o.po_no ? 'PO ' + o.po_no : ''].filter(Boolean).join(' · ') || '—' }),
      el('td', {}, el('span', { class: 'stagepill', text: o.stage }), el('br'), el('small', { class: 'muted', text: o.status })),
      el('td', { class: 'small', text: o.open ? (o.next || '—') : (o.complete ? 'Arrived ' + dshort(o.ms.received_camco) : '—') }),
      el('td', { text: dshort(o.required_date) }), el('td', { text: dshort(o.expected) }),
      el('td', {}, o.open ? (o.reasons.length ? o.reasons.slice(0, 2).map((r) => el('span', { class: 'badge ' + (r.level === 'crit' ? 'sc-bad' : 'sc-warn'), text: r.text })) : el('span', { class: 'badge sc-ok', text: 'On track' })) : el('span', { class: 'badge sc-muted', text: o.complete ? 'Arrived' : 'Closed' }))));
    return el('div', { class: 'tablewrap' }, el('table', { class: 'datatable mini' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', { text: h })))), el('tbody', {}, body.length ? body : [el('tr', {}, el('td', { colspan: head.length, class: 'muted', text: 'No orders in this batch.' }))])));
  }
  function scBatchesView() {
    const head = ['', 'BPO', 'BATCH', 'LINES', 'OPEN', 'QTY (PCS)', 'PCS OPEN', 'PROGRESS', 'WHERE THEY ARE', 'REQUIRED', 'EXPECTED', 'ATTENTION', ''];
    SC.openBatches = SC.openBatches || new Set();
    const rows = SC.data.batches.flatMap((b) => {
      const key = b.bpo_no + '|' + b.batch, lines = SC.data.lines.filter((o) => o.bpo_no === b.bpo_no && o.batch === b.batch), isOpen = SC.openBatches.has(key);
      const detail = el('tr', { class: 'batchdetail', hidden: !isOpen }, el('td', { colspan: head.length }, scBatchLines(lines)));
      const caret = el('span', { class: 'caret', text: isOpen ? '▾' : '▸' });
      const toggle = () => { const open = !SC.openBatches.has(key); if (open) SC.openBatches.add(key); else SC.openBatches.delete(key); detail.hidden = !open; caret.textContent = open ? '▾' : '▸'; main.setAttribute('aria-expanded', String(open)); };
      const main = el('tr', { class: 'clickrow batchrow', tabindex: 0, 'aria-expanded': String(isOpen), title: 'Click to list the orders in this batch', onclick: toggle, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } } },
        el('td', { class: 'chev' }, caret),
        el('td', {}, el('b', { text: b.bpo_no || '—' })), el('td', { text: b.batch || '—' }), el('td', { text: String(b.lines) }), el('td', { text: String(b.open) }), el('td', { text: qtyFmt(b.qty) }), el('td', { text: qtyFmt(b.remaining) }),
        el('td', {}, scBar(b.progress, b.crit ? 'bad' : b.warn ? 'warn' : '')),
        el('td', { class: 'small' }, Object.entries(b.stages).sort((x, y) => y[1] - x[1]).map(([st, n]) => n + ' × ' + st).join(', ') || 'All closed'),
        el('td', { text: dshort(b.required) }), el('td', { text: dshort(b.expected) }),
        el('td', {}, b.crit ? el('span', { class: 'badge sc-bad', text: b.crit + ' critical' }) : '', ' ', b.warn ? el('span', { class: 'badge sc-warn', text: b.warn + ' watch' }) : '', !b.crit && !b.warn && b.open ? el('span', { class: 'badge sc-ok', text: 'On track' }) : ''),
        el('td', {}, scCanWrite() && b.open ? el('button', { class: 'btn btn-sm', type: 'button', text: 'Update batch', onclick: (e) => { e.stopPropagation(); scBatchDialog(b); } }) : ''));
      return [main, detail];
    });
    return el('div', {}, el('p', { class: 'muted pad', text: 'Click a batch to see its orders. "Update batch" applies one date, note or blocker to every open order in the batch and logs it on each.' }), scTable(head, rows, 'No batches yet.'));
  }

  // ---- dialogs: one form body, re-shown with field errors until it saves or is cancelled
  function scField(label, input, key, req, hint) { return el('label', { class: 'scfield' }, el('span', { class: 'sclabel', text: label + (req ? ' *' : '') }), input, hint ? el('small', { class: 'scorig', text: hint }) : '', el('small', { class: 'fielderr', 'data-err': key })); }
  const scInput = (type, val, extra) => el('input', Object.assign({ type, value: val == null ? '' : String(val), autocomplete: 'off' }, extra || {}));
  function scSelect(options, val) { const s = el('select', {}, options.map(([v, l]) => el('option', { value: v, text: l }))); s.value = val == null ? '' : val; return s; }
  function scShowErrors(body, errors) { body.querySelectorAll('[data-err]').forEach((n) => { n.textContent = (errors && errors[n.getAttribute('data-err')]) || ''; }); }
  async function scDialog(title, body, collect, action, okLabel) {
    for (;;) {
      if (!(await confirmDialog(title, body, okLabel || 'Save'))) return false;
      const r = await api(action, collect());
      if (r.ok) return r;
      if (r.fieldErrors) { scShowErrors(body, r.fieldErrors); toast(r.error || 'Please fix the highlighted fields.', true); continue; }
      toast(r.error || 'Could not save.', true); return false;
    }
  }
  const dateIn = (v) => scInput('date', v);
  async function scBatchDialog(b) {
    const D = SC.data;
    const ms = scSelect([['', '— no milestone —']].concat(D.milestones.map((m) => [m.key, m.label])), ''), msDate = dateIn(today());
    const f = { revised: dateIn(''), reason: scInput('text', ''), btype: scSelect(D.blockers.map((x) => [x, x || '— no blocker —']), ''), blocker: scInput('text', ''), note: el('textarea', { rows: 3 }),
      clear: el('input', { type: 'checkbox' }), over: el('input', { type: 'checkbox' }) };
    const body = el('div', { class: 'scform' }, el('p', { text: 'Applies to the ' + b.open + ' open line' + (b.open === 1 ? '' : 's') + ' in ' + b.bpo_no + ' · ' + b.batch + '. Each line gets a log entry.' }),
      scField('Milestone reached / estimated', ms, 'ms_any'), scField('Date', msDate, 'ms_date'),
      el('label', { class: 'inline' }, f.over, ' Overwrite dates that are already filled'),
      scField('Revised completion date', f.revised, 'revised_date'), scField('Reason for delay', f.reason, 'delay_reason'),
      scField('Blocker type', f.btype, 'blocker_type'), scField('Blocker', f.blocker, 'blocker'), el('label', { class: 'inline' }, f.clear, ' Clear the blockers on these lines'),
      scField('Note (what the team said)', f.note, 'note'));
    const r = await scDialog('Update batch', body, () => ({ bulk: { bpo_no: b.bpo_no, batch: b.batch, ms: ms.value ? { [ms.value]: msDate.value } : {}, overwrite: f.over.checked, revised_date: f.revised.value, delay_reason: f.reason.value, blocker_type: f.btype.value, blocker: f.blocker.value, clear_blocker: f.clear.checked, note: f.note.value } }), 'scBulk', 'Apply to batch');
    if (r) { toast('Updated ' + r.count + ' lines.'); loadSubcon(); }
  }
  async function scDeleteLine(o) {
    if (!(await confirmDialog('Delete line', el('p', { text: 'Delete the order for part ' + o.part_no + (o.po_no ? ' (PO ' + o.po_no + ')' : '') + '? Its update log is deleted too and this cannot be undone.' }), 'Delete', true))) return false;
    const r = await api('scDeleteLine', { id: o.id }); if (!r.ok) { toast(r.error, true); return false; } toast('Deleted the order for ' + o.part_no + '.'); return true;
  }
  // ---------- one subcontractor order: the same page layout as an SO (stage bar = tabs, slim next-action line, follow-up log)
  const SCD = { o: null, tab: 0, f: null, mf: null, ef: null, log: [], fromBpo: null };
  // Back from a part goes where the part was opened from: its BPO page, or the Subcontractor board
  function scBack() { const b = SCD.fromBpo && cardByKey(SCD.fromBpo); if (b) { BP.key = b.key; BP.log = null; banner('bpo-banner', '', ''); show('view-bpo'); renderBpo(); loadBpoLog(); } else openSubcon('subcon'); }
  async function scEditLine(o, focusLog) {
    if (!(await leaveGuard())) return;
    o = o || {};
    if ($('view-scdetail').hidden) SCD.fromBpo = !$('view-bpo').hidden && BP.key ? BP.key : null;   // reopening after a save keeps the origin
    const D = SC.data, ro = !scCanWrite(), isNew = !o.id, orig = o.origDates || {};
    const ynp = [['PENDING', 'Pending'], ['YES', 'Yes'], ['NO', 'No']];
    const f = {
      so_required: scSelect(ynp, o.so_required || 'PENDING'), sub_required: scSelect(ynp, o.sub_required || 'PENDING'), decision_note: scInput('text', o.decision_note, { placeholder: 'Reason, especially when the answer is No' }),
      order_ref: scInput('text', o.order_ref, { placeholder: 'Assigned automatically' }), part_no: scInput('text', o.part_no), revision: scInput('text', o.revision), description: scInput('text', o.description), qty: scInput('number', o.qty, { min: 0, step: 'any' }),
      priority: scSelect(D.priorities.map((p) => [p, p]), o.priority || 'NORMAL'), required_date: dateIn(o.required_date), customer_due_date: dateIn(o.customer_due_date),
      team_member: scInput('text', o.team_member, { placeholder: 'Person on the subcontractor team' }), vendor: scInput('text', o.vendor, { placeholder: 'Vendor / subcontractor making the part' }), owner: scInput('text', o.owner, { placeholder: 'Who must act next' }), comm_ref: scInput('text', o.comm_ref, { placeholder: 'Email subject or link' }),
      so_no: scInput('text', o.so_no), po_no: scInput('text', o.po_no), bpo_no: scInput('text', o.bpo_no, { placeholder: 'e.g. BPO-003' }), batch: scInput('text', o.batch), ryd_part: scInput('text', o.ryd_part), sent_date: dateIn(o.sent_date),
      review_status: scSelect([...new Set(['', ...D.reviewStatuses, o.review_status || ''])].map((x) => [x, x ? x.charAt(0) + x.slice(1).toLowerCase() : '— not submitted —']), o.review_status || ''),
      qty_shipped: scInput('number', o.qty_shipped, { min: 0, step: 'any' }), qty_received: scInput('number', o.qty_received, { min: 0, step: 'any' }), qty_hold: scInput('number', o.qty_hold, { min: 0, step: 'any' }),
      qty_rejected: scInput('number', o.qty_rejected, { min: 0, step: 'any' }), qty_stocked: scInput('number', o.qty_stocked, { min: 0, step: 'any' }),
      blocker_type: scSelect(D.blockers.map((x) => [x, x || '— none —']), o.blocker_type || ''), blocker: scInput('text', o.blocker), next_action: scInput('text', o.next_action), next_action_date: dateIn(o.next_action_date),
      revised_date: dateIn(o.revised_date), delay_reason: scInput('text', o.delay_reason), last_update: dateIn(o.last_update || (isNew ? today() : '')),
      escalated: el('input', { type: 'checkbox' }), closed: el('input', { type: 'checkbox' }), note: el('textarea', { rows: 2 })
    };
    f.escalated.checked = !!o.escalated; f.closed.checked = !!o.closed; f.note.value = o.note || '';
    f.part_no.classList.add('mandatory-in');
    const mf = {}; D.milestones.forEach((m) => { mf[m.key] = dateIn(o.ms && o.ms[m.key]); });
    const ef = {}; D.expected.forEach((e) => { ef[e.key] = dateIn(o.exp && o.exp[e.key]); });
    Object.assign(SCD, { o, f, mf, ef, ro, tab: Math.max(0, SC_GROUPS.findIndex((g) => g[1].includes(o.stageNo))), log: [] });
    // a changed date keeps its first value visible
    const dateField = (label, input, key, origKey) => scField(label, input, key, false, orig[origKey] && o.id ? 'Originally ' + dshort(orig[origKey]) : '');
    const msFields = (group) => D.milestones.filter((m) => m.group === group).map((m) => dateField(m.label + (m.estimate ? ' (est.)' : ''), mf[m.key], 'ms_' + m.key, m.key));
    const expField = (k) => { const e = D.expected.find((x) => x.key === k); return dateField(e.label, ef[k], 'exp_' + k, k); };
    const spans = o.id ? el('div', { class: 'scwide scsec' }, el('h4', { text: 'Elapsed calendar days' }), el('div', { class: 'scspans' }, o.spans.map((s) => el('div', { class: 'scspan' }, el('small', { text: s.label }), el('b', { text: s.days === null ? '—' : s.days + ' d' }))))) : '';
    const panels = [
      [scField('SO required?', f.so_required, 'so_required'), scField('Subcontracting required?', f.sub_required, 'sub_required'), scField('Reason / note', f.decision_note, 'decision_note'),
        scField('Order ref', f.order_ref, 'order_ref'), scField('CAMCO part #', f.part_no, 'part_no', true), scField('RYD part #', f.ryd_part, 'ryd_part'), scField('Revision', f.revision, 'revision'), scField('Description', f.description, 'description'), scField('Qty required', f.qty, 'qty'),
        scField('Priority', f.priority, 'priority'), scField('Required at CAMCO', f.required_date, 'required_date'), scField('Customer due / line-down date', f.customer_due_date, 'customer_due_date'),
        scField('Subcontractor team member', f.team_member, 'team_member'), scField('Vendor / subcontractor', f.vendor, 'vendor'), scField('Responsible person (next action)', f.owner, 'owner'), scField('Communication reference', f.comm_ref, 'comm_ref'),
        scField('BPO #', f.bpo_no, 'bpo_no'), scField('Batch', f.batch, 'batch')],
      [...msFields('Quotation'), scField('Review status (Rich / team)', f.review_status, 'review_status')],
      [...msFields('Subcontractor SO'), scField('SO #', f.so_no, 'so_no')],
      [...msFields('Purchase order'), scField('PO #', f.po_no, 'po_no')],
      [...msFields('Vendor & production'), expField('exp_prod')],
      [...msFields('Shipment & delivery'), expField('exp_ship'), expField('exp_arrival'), scField('Shipped (pcs)', f.qty_shipped, 'qty_shipped'), scField('Received at CAMCO (pcs)', f.qty_received, 'qty_received'),
        scField('On quality hold (pcs)', f.qty_hold, 'qty_hold'), scField('Rejected / scrapped (pcs)', f.qty_rejected, 'qty_rejected'), scField('Moved to stock (pcs)', f.qty_stocked, 'qty_stocked')],
      [scField('Blocker type', f.blocker_type, 'blocker_type'), scField('Outstanding issue', f.blocker, 'blocker'), scField('Next action', f.next_action, 'next_action'), scField('Next follow-up date', f.next_action_date, 'next_action_date'),
        scField('Revised completion date', f.revised_date, 'revised_date'), scField('Reason for delay', f.delay_reason, 'delay_reason'), scField('Last update from team', f.last_update, 'last_update'), scField('Current note', f.note, 'note'),
        el('label', { class: 'inline' }, f.escalated, ' Escalated'), el('div', { class: 'scfield' }, el('label', { class: 'inline' }, f.closed, ' Arrival confirmed: close this order'), el('small', { class: 'fielderr', 'data-err': 'closed' }))]
    ];
    $('scd-form').replaceChildren(...panels.map((kids, i) => el('div', { class: 'tabpanel', role: 'tabpanel', hidden: i !== SCD.tab }, el('fieldset', {}, el('legend', { text: SC_GROUPS[i][0] }), el('div', { class: 'scgrid' }, ...kids), i === panels.length - 1 ? spans : ''))));
    if (ro) $('scd-form').querySelectorAll('input,select,textarea').forEach((n) => { n.disabled = true; });
    $('scd-form').querySelectorAll('input,select,textarea').forEach((n) => { if (!ro) { n.addEventListener('input', scTouch); n.addEventListener('change', scTouch); } });
    $('scd-delete').hidden = ro || isNew; $('scd-savebar').hidden = true; state.dirty = false; banner('scd-banner', '', '');
    scRender(); renderScLog(); loadScLog();
    show('view-scdetail');
    if (focusLog) setTimeout(() => { $('scd-logbox').scrollIntoView({ block: 'center' }); const t = $('scd-logtext'); if (t) t.focus(); }, 150);
  }
  function scTouch() { state.dirty = true; $('scd-savebar').hidden = false; scRender(); }
  function scCollect() {
    const { o, f, mf, ef } = SCD;
    // updated_at: the version this form was loaded from; the server refuses the save if the line changed since
    return { line: Object.assign({ id: o.id, updated_at: o.updated_at || '' }, Object.fromEntries(Object.keys(f).filter((k) => !['escalated', 'closed'].includes(k)).map((k) => [k, f[k].value])), { escalated: f.escalated.checked, closed: f.closed.checked,
      ms: Object.fromEntries(Object.keys(mf).map((k) => [k, mf[k].value])), exp: Object.fromEntries(Object.keys(ef).map((k) => [k, ef[k].value])) }) };
  }
  // the same rules as the server (subcon.js), run on what is typed so the stage bar and next action stay current
  function scLive() {
    const l = scCollect().line, n = (x) => Number(x) || 0;
    ['qty', 'qty_shipped', 'qty_received', 'qty_hold', 'qty_rejected', 'qty_stocked'].forEach((k) => { l[k] = n(l[k]); });
    ['required_date', 'next_action_date', 'revised_date', 'last_update'].forEach((k) => { if (!l[k]) l[k] = null; });
    l.orig = SCD.o.origDates || {};
    return SOSub.describe(l, today());
  }
  function scRender() {
    const d = scLive(), o = SCD.o;
    $('scd-title').textContent = o.id ? d.part_no + (d.revision ? ' rev ' + d.revision : '') : 'New subcontractor order';
    $('scd-sub').textContent = [d.order_ref, d.so_no ? 'SO ' + d.so_no : 'No SO yet', d.po_no ? 'PO ' + d.po_no : '', d.qty ? qtyFmt(d.qty) + ' pcs' : '', d.team_member || ''].filter(Boolean).join(' · ');
    $('scd-meta').replaceChildren(el('span', { class: 'badge sc-muted', text: d.stage }), scPrio(d.priority) || '', el('span', { class: 'badge ' + (d.attention === 'crit' ? 'sc-bad' : d.attention === 'warn' ? 'sc-warn' : 'sc-ok'), text: d.complete ? 'Arrived' : d.attention === 'crit' ? 'Critical' : d.attention === 'warn' ? 'Needs attention' : 'On track' }),
      d.required_date ? el('span', { class: 'badge sc-muted', text: 'Required ' + dshort(d.required_date) }) : '');
    // stage bar = tabs
    const crit = d.reasons.some((r) => r.level === 'crit');
    $('scd-stepper').replaceChildren(...SC_GROUPS.map(([title, stages], i) => {
      let st = 'todo';
      if (!stages.length) st = 'extra'; else if (d.complete || stages.every((n) => n < d.stageNo)) st = 'done'; else if (stages.includes(d.stageNo)) st = crit ? 'issue' : 'current';
      const keys = SCD.o.id || true ? SC.data.milestones.filter((m) => !m.estimate && stages.length && ((i === 1 && m.group === 'Quotation') || (i === 2 && m.group === 'Subcontractor SO') || (i === 3 && m.group === 'Purchase order') || (i === 4 && m.group === 'Vendor & production') || (i === 5 && m.group === 'Shipment & delivery'))).map((m) => d.ms[m.key]).filter(Boolean).sort() : [];
      const sub = !stages.length ? (d.escalated ? 'escalated' : 'log & owner') : st === 'current' || st === 'issue' ? 'now' : keys.length ? dshort(keys[keys.length - 1]) : st === 'done' ? 'done' : '';
      return el('li', { class: 'step st-' + st + (i === SCD.tab ? ' sel' : ''), role: 'tab', tabindex: 0, 'aria-selected': String(i === SCD.tab), title: stages.length ? 'Stages ' + stages.map((n) => SOSub.STAGES[n - 1][1]).join(', ') : 'Follow-ups, owner and issues',
        onclick: () => scSelectTab(i), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scSelectTab(i); } } },
        el('span', { class: 'sc', text: st === 'done' ? '✓' : st === 'issue' ? '!' : !stages.length ? '⚑' : String(i + 1) }), el('b', { text: title }), el('small', { text: sub }));
    }));
    // next action: one slim line
    const done = d.complete || d.notRequired, who = d.owner_role === 'me' ? 'Me' : d.waitingOn, nx = $('scd-next');
    nx.className = 'card nextcard ' + (done ? 'done' : crit ? 'bad' : d.owner_role === 'me' ? 'mine' : 'wait');
    const chip = (label, text) => (text ? el('span', { class: 'nchip' }, el('small', { text: label + ' ' }), el('b', { text })) : '');
    nx.replaceChildren(el('div', { class: 'nextline' }, el('small', { class: 'nextlabel', text: done ? 'STATUS' : 'NEXT' }), el('b', { class: 'nexttxt', text: d.next || (done ? d.status : d.status || 'Nothing to do right now') }),
      chip(d.owner_role === 'me' ? 'Who' : 'Waiting on', who), chip('follow-up', d.followup && d.open ? dshort(d.followup) + (d.followupDue ? ' (due)' : '') : ''),
      d.lastMilestone ? el('span', { class: 'nchip' }, el('small', { text: 'last done ' }), el('b', { text: d.lastMilestone.label + ' · ' + dshort(d.lastMilestone.date) })) : '',
      ...d.reasons.map((r) => el('span', { class: 'badge ' + (r.level === 'crit' ? 'sc-bad' : 'sc-warn'), text: r.text }))),
      d.open && d.impact ? el('small', { class: 'impact muted', text: 'If not resolved: ' + d.impact }) : '',
      !SCD.ro && SCD.o.id ? el('div', { class: 'checkact' }, el('button', { class: 'btn btn-sm', type: 'button', text: 'Log a follow-up', onclick: () => { $('scd-logbox').scrollIntoView({ block: 'center' }); const t = $('scd-logtext'); if (t) t.focus(); } })) : '');
  }
  function scSelectTab(i) {
    SCD.tab = i; [...$('scd-form').children].forEach((p, j) => { p.hidden = j !== i; });
    [...$('scd-stepper').children].forEach((t, j) => { t.classList.toggle('sel', j === i); t.setAttribute('aria-selected', String(j === i)); });
  }
  async function scSave() {
    const btn = $('scd-save'); btn.disabled = true; btn.textContent = 'Saving…'; banner('scd-banner', '', '');
    scShowErrors($('scd-form'), {});
    const r = await api('scSaveLine', scCollect());
    btn.disabled = false; btn.textContent = 'Save order';
    if (r.ok) {
      state.dirty = false; toast('Saved.'); await loadSubcon();
      const nl = SC.data.lines.find((l) => l.id === (r.id || SCD.o.id)); if (nl) scEditLine(nl); else openSubcon('subcon');
      return;
    }
    if (r.code === 'UNAUTHENTICATED') return showLogin(r.error);
    if (r.fieldErrors) {
      scShowErrors($('scd-form'), r.fieldErrors); banner('scd-banner', 'err', r.error || 'Please fix the highlighted fields.');
      const bad = [...$('scd-form').querySelectorAll('[data-err]')].find((n) => n.textContent); if (bad) { scSelectTab([...$('scd-form').children].indexOf(bad.closest('.tabpanel'))); bad.scrollIntoView({ block: 'center' }); }
      return;
    }
    banner('scd-banner', 'err', (r.error || 'Could not save.') + ' Your edits are still here.');
  }
  async function loadScLog() {
    const o = SCD.o; if (!o || !o.id) { SCD.log = []; renderScLog(); return; }
    const r = await api('scUpdates', { id: o.id }); if (SCD.o !== o) return;
    SCD.log = r.ok ? r.updates : []; renderScLog(r.ok ? '' : r.error);
  }
  function renderScLog(err) {
    const o = SCD.o; if (!o) return;
    const kind = el('select', { id: 'scd-logkind' }, SC.data.updateKinds.filter((k) => k !== 'CHANGE').map((k) => el('option', { value: k, text: k.charAt(0) + k.slice(1).toLowerCase() })));
    const text = el('textarea', { id: 'scd-logtext', rows: 2, 'aria-label': 'Update text', placeholder: 'What you asked / what the team or vendor replied' });
    const msg = el('span', { class: 'error' }), go = el('button', { class: 'btn btn-primary', type: 'button', text: 'Add to log' });
    go.onclick = async () => {
      msg.textContent = ''; if (!text.value.trim()) { msg.textContent = 'Write what happened.'; return; }
      go.disabled = true; const r = await api('scAddUpdate', { id: o.id, kind: kind.value, text: text.value }); go.disabled = false;
      if (!r.ok) { msg.textContent = (r.fieldErrors && Object.values(r.fieldErrors)[0]) || r.error || 'Could not save.'; return; }
      toast('Added to the log. Last update set to today.'); await loadSubcon(); const nl = SC.data.lines.find((l) => l.id === o.id);
      if (nl && !state.dirty) scEditLine(nl); else { SCD.o.last_update = today(); loadScLog(); }
    };
    $('scd-logform').replaceChildren(...(o.id && !SCD.ro ? [el('div', { class: 'logrow' }, kind), text, el('div', { class: 'logrow' }, go, msg)] : [el('p', { class: 'muted', text: SCD.ro ? 'You have read-only access.' : 'Save the order first, then log follow-ups here.' })]));
    $('scd-loglist').replaceChildren(...(err ? [el('p', { class: 'error', text: err })] : SCD.log.length ? SCD.log.map((u) => el('div', { class: 'logitem' }, el('div', { class: 'loghead' }, el('span', { class: 'badge ' + (u.kind === 'ESCALATION' ? 'sc-bad' : u.kind === 'CHANGE' ? 'sc-warn' : 'sc-muted'), text: u.kind.toLowerCase() }),
      el('small', { class: 'muted', text: fmtWhen(u.at) + ' · ' + niceName(u.by_user || '') })), el('div', { text: u.text }))) : [el('p', { class: 'muted', text: o.id ? 'Nothing logged yet.' : '' })]));
  }

  // ---- import from the BPO Tracking worksheet (File > Download > CSV; the sheet itself is never touched)
  const BPO_COLS = {
    'BPO NUMBER': 'bpo_no', 'BATCH NUMBER': 'batch', 'PO NUMBER': 'po_no', 'QTY': 'qty', 'SO NUMBER': 'so_no', 'CM_PART NUMBER': 'part_no', 'RYD_PART NUMBER': 'ryd_part', 'NOTES': 'note',
    'PO DUE DATE AT CAMCO': 'required_date', 'RFQ REQUEST DATE TO OLA': 'rfq', 'PO DETAILS RECEIVED FROM OLA DATE': 'po_received', 'PO CREATION DATE': 'po_created', 'PO SENT TO OLA FOR APPROVAL': 'po_sent_approval',
    'PO APPROVED BY OLA': 'po_approved', 'PO SUBMISSION DATE TO VENDOR': 'po_to_vendor', 'ACKNOWLEDGMENT RECEIVED DATE': 'ack', '30% DOWN PAYMENT TO VENDOR': 'down_payment', 'PRODUCTION START DATE': 'production_start',
    'READY-TO-SHIP BY VENDOR': 'ready_to_ship', 'VENDOR SHIP DATE': 'vendor_ship', 'FREIGHT FORWARDER PICKUP DATE': 'forwarder_pickup', 'SHIP DEPARTURE DATE FROM CHINA PORT': 'port_departure',
    'ESTIMATED ARRIVAL DATE AT NEW YORK PORT': 'eta_port', 'ACTUAL ARRIVAL DATE AT NEW YORK PORT': 'arrived_port', 'ESTIMATED ARRIVAL DATE AT CAMCO': 'eta_camco', 'ACTUAL RECEIPT DATE AT CAMCO': 'received_camco',
    'PARTS MOVED TO INSPECTION DATE': 'to_inspection', 'PARTS MOVED TO STOCK DATE': 'to_stock'
  };
  const fmtD = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const toIsoDate = (s) => { const d = parseDate(s); return d ? fmtD(d) : ''; };
  function bpoRows(text) {
    const all = parseCsv(text.replace(/^﻿/, ''));
    const hi = all.findIndex((r) => r.some((c) => String(c).trim().toUpperCase() === 'PO NUMBER'));
    if (hi < 0) return { error: 'This does not look like the BPO Tracking sheet: no "PO NUMBER" column found.' };
    const cols = all[hi].map((h) => BPO_COLS[String(h).replace(/\s+/g, ' ').trim().toUpperCase()] || '');
    const msKeys = new Set(SC.data.milestones.map((m) => m.key));
    const rows = [];
    all.slice(hi + 1).forEach((r) => {
      const o = { ms: {} };
      cols.forEach((k, i) => { const v = String(r[i] == null ? '' : r[i]).trim(); if (!k || !v) return; if (msKeys.has(k)) o.ms[k] = toIsoDate(v); else if (k === 'required_date') o.required_date = toIsoDate(v); else o[k] = v; });
      if (!o.po_no) return;
      const note = norm(o.note); o.note = /^completed$/i.test(note) ? '' : note;
      if (o.ms.rfq) o.sent_date = o.ms.rfq;
      const q = Number(String(o.qty || '').replace(/,/g, '')); o.qty = q;
      if (o.ms.vendor_ship) o.qty_shipped = q;
      if (o.ms.received_camco) o.qty_received = q;
      if (o.ms.to_stock) o.qty_stocked = q;
      const hold = /(\d[\d,]*)\s*PCS?\b.*HOLD/i.exec(note); if (hold) { o.qty_hold = Number(hold[1].replace(/,/g, '')); o.qty_stocked = 0; }
      if (o.ms.to_stock && o.ms.received_camco && !o.qty_hold) o.closed = /^completed$/i.test(note);
      o.last_update = today();
      rows.push(o);
    });
    return { rows };
  }
  $('sc-import').onclick = () => { $('sc-import-file').value = ''; $('sc-import-file').click(); };
  // ---- Excel: template import (new orders added, existing ones updated) and export in the same format
  const isoOfSerial = (n) => new Date(Date.UTC(1899, 11, 30) + Math.floor(n + 1e-6) * 86400000).toISOString().slice(0, 10);   // a time of day (06:00) never moves the date
  function templateRows(sheetRows) {
    const norm2 = SOSub.normHeader, wanted = new Map(SOSub.TEMPLATE_COLUMNS.map((c) => [norm2(c.h), c]));
    const hi = sheetRows.findIndex((r) => r.filter((x) => wanted.has(norm2(x))).length >= 3);
    if (hi < 0) return null;
    const cols = sheetRows[hi].map((h) => wanted.get(norm2(h)) || null), rows = [];
    sheetRows.slice(hi + 1).forEach((r, i) => {
      const o = { __row: hi + i + 2 }; let any = false;
      cols.forEach((c, j) => {
        if (!c) return; let v = r[j]; if (v === undefined || v === null || String(v).trim() === '') return;
        if (c.kind === 'date') { v = typeof v === 'number' ? (v > 20000 && v < 80000 ? isoOfSerial(v) : '') : (toIsoDate(String(v).trim()) || String(v).trim()); }
        else if (typeof v === 'string') v = v.trim();
        o[c.h] = v; any = true;
      });
      if (any) rows.push(o);
    });
    return rows;
  }
  async function scImportFile(file) {
    let rows = null, bpo = null;
    if (/\.csv$/i.test(file.name)) { const text = await file.text(); if (/PO NUMBER/i.test(text.slice(0, 4000)) && /RFQ REQUEST DATE/i.test(text)) bpo = bpoRows(text); else rows = templateRows(parseCsv(text.replace(/^﻿/, ''))); }
    else {
      const sheets = (await readUploadFile(file)).filter((s) => s.rows.length), pick = sheets.find((s) => /^orders$/i.test(s.name)) || sheets.find((s) => templateRows(s.rows)) || sheets[0];
      rows = pick ? templateRows(pick.rows) : null;
    }
    if (bpo) return scImportBpo(file, bpo);
    if (!rows) { toast('This does not look like the Subcontractor template: no "Part #" / "Qty" columns found. Use the Excel template button.', true); return; }
    if (!rows.length) { toast('The sheet has no orders in it.', true); return; }
    if (rows.length > 500) { toast('Up to 500 orders per upload. This sheet has ' + rows.length + '.', true); return; }
    toast('Checking ' + rows.length + ' rows…');
    const pre = await api('scImportTemplate', { rows, dryRun: true });
    if (!pre.ok) { if (pre.code === 'UNAUTHENTICATED') return showLogin(pre.error); toast(pre.error || 'Could not check the file.', true); return; }
    const total = pre.added + pre.updated;
    const stat = (n, l) => el('div', { class: 'invstat' }, el('b', { text: String(n) }), el('small', { text: l }));
    const body = el('div', {}, el('p', { class: 'invfile', text: file.name }), el('div', { class: 'invgrid' }, stat(pre.added, 'new orders'), stat(pre.updated, 'updated'), stat(pre.unchanged, 'no change'), stat(pre.problemCount, 'with problems')),
      pre.preview.length ? el('div', { class: 'tablewrap' }, el('table', { class: 'datatable' }, el('thead', {}, el('tr', {}, ['ROW', 'ORDER REF', 'PART', 'WILL'].map((h) => el('th', { text: h })))), el('tbody', {}, pre.preview.map((p) => el('tr', {}, el('td', { text: p.row.replace('Row ', '') }), el('td', { text: p.ref || 'assigned on import' }), el('td', { text: p.part }), el('td', { text: p.action })))))) : '',
      pre.problemCount ? el('div', { class: 'invprob' }, el('b', { text: pre.problemCount + ' row' + (pre.problemCount === 1 ? '' : 's') + ' will be skipped:' }), ...pre.problems.map((p) => el('div', { class: 'small', text: p })), pre.problemCount > pre.problems.length ? el('div', { class: 'small muted', text: '…and ' + (pre.problemCount - pre.problems.length) + ' more.' }) : '') : '',
      el('p', { class: 'muted small', text: 'Only filled cells are imported; a blank cell never erases existing data. Changed dates keep their original and are logged.' }));
    if (!total) { await confirmDialog('Nothing to import', body, 'Close'); return; }
    if (!(await confirmDialog('Import Excel sheet', body, 'Import ' + total + ' order' + (total === 1 ? '' : 's')))) return;
    toast('Importing…');
    const r = await api('scImportTemplate', { rows, skipProblems: true });
    if (!r.ok) { toast(r.error || 'Import failed.', true); return; }
    toast(r.added + ' added, ' + r.updated + ' updated' + (r.problemCount ? ', ' + r.problemCount + ' skipped.' : '.'), !!r.problemCount);
    if (r.problemCount) banner('sc-banner', 'err', 'Skipped: ' + r.problems.join(' | '));
    loadSubcon();
  }
  async function scImportBpo(file, parsed) {
    if (parsed.error) { toast(parsed.error, true); return; }
    if (!parsed.rows.length) { toast('No PO rows found in that file.', true); return; }
    const body = el('div', {}, el('p', { text: parsed.rows.length + ' PO lines found in ' + file.name + ' (BPO Tracking format).' }), el('p', { class: 'muted', text: 'New POs are added; POs already tracked are updated from the file.' }));
    if (!(await confirmDialog('Import BPO Tracking', body, 'Import ' + parsed.rows.length + ' lines'))) return;
    toast('Importing…');
    const r = await api('scImport', { rows: parsed.rows });
    if (!r.ok) { toast(r.error || 'Import failed.', true); return; }
    toast(r.added + ' added, ' + r.updated + ' updated' + (r.problemCount ? ', ' + r.problemCount + ' skipped (see the banner).' : '.'), !!r.problemCount);
    if (r.problemCount) banner('sc-banner', 'err', 'Skipped: ' + r.problems.join(' | '));
    loadSubcon();
  }
  $('sc-import-file').addEventListener('change', async () => {
    const file = $('sc-import-file').files[0]; if (!file) return;
    try { await scImportFile(file); } catch (e) { toast(e.message || 'Could not read the file.', true); }
  });
  async function scExportExcel() {
    try { await loadSheetJs(); } catch (e) { toast(e.message, true); return; }
    const cols = SOSub.TEMPLATE_COLUMNS, lines = SC.data.lines.slice().sort((a, b) => String(a.order_ref).localeCompare(String(b.order_ref)));
    const val = (o, c) => { const v = c.ms ? (o.ms || {})[c.ms] : c.exp ? (o.exp || {})[c.exp] : c.kind === 'yn' ? (o[c.k] ? 'YES' : '') : o[c.k];
      if (v === undefined || v === null || v === '') return ''; if (c.kind === 'date' && isIso(String(v))) return localMidnight(String(v)); if (c.kind === 'num') return Number(v); return v; };
    const aoa = [cols.map((c) => c.h)].concat(lines.map((o) => cols.map((c) => val(o, c))));
    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    cols.forEach((c, j) => { if (c.kind === 'date') for (let r = 1; r < aoa.length; r++) { const cell = ws[XLSX.utils.encode_cell({ r, c: j })]; if (cell && cell.t === 'd') cell.z = 'yyyy-mm-dd'; } });
    ws['!cols'] = cols.map((c) => ({ wch: c.kind === 'date' ? 13 : c.kind === 'text' ? 22 : 12 })); ws['!freeze'] = { xSplit: 2, ySplit: 1 };
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Orders');
    XLSX.writeFile(wb, 'subcontractor-orders-' + today() + '.xlsx', { cellDates: true });
    toast('Exported ' + lines.length + ' orders. Edit it and use Import Excel to load changes.');
  }
  $('sc-export').onclick = scExportExcel;

  // ---- lead time calculator (same as the LT worksheet): type a part number, see its routing steps, stock and the overall lead time
  function ltCalc() {
    const inp = el('input', { type: 'text', class: 'ltinput', placeholder: 'Part number, e.g. 1042968', autocomplete: 'off', 'aria-label': 'Part number' });
    const go = el('button', { class: 'btn btn-primary', type: 'button', text: 'Calculate' }), out = el('div', { class: 'ltout' });
    const tile = (label, value, cls) => el('div', { class: 'lttile' + (cls ? ' ' + cls : '') }, el('small', { text: label }), el('b', { text: value }));
    async function run() {
      const p = inp.value.trim();
      if (!p) { out.replaceChildren(el('p', { class: 'muted', text: 'Enter a part number.' })); return; }
      go.disabled = true; out.replaceChildren(el('p', { class: 'muted', text: 'Looking up…' }));
      const r = await api('ltLookup', { part_no: p });
      go.disabled = false;
      if (!r.ok) { if (r.code === 'UNAUTHENTICATED') return showLogin(r.error); out.replaceChildren(el('p', { class: 'error', text: r.error || 'Could not calculate.' })); return; }
      const stock = r.stock === null || r.stock === undefined ? 'Not in stock list' : fmtN(r.stock, 0);
      if (!r.found) { out.replaceChildren(el('div', { class: 'lttiles' }, tile('STOCK', stock)), el('p', { class: 'calcnote', text: 'No routing is on file for part ' + r.part + '. Check the part number.' })); return; }
      const missing = r.steps.filter((x) => x.days === null).length;
      out.replaceChildren(
        el('div', { class: 'lttiles' }, tile('PART', r.part), tile('STOCK', stock), tile('OVERALL LEAD TIME', r.total + ' days', 'ltbig')),
        el('div', { class: 'tablewrap card' }, el('table', { class: 'datatable' },
          el('thead', {}, el('tr', {}, ['OP', 'WORKCENTER', 'DESCRIPTION', 'LEAD TIME'].map((t) => el('th', { text: t })))),
          el('tbody', {}, r.steps.map((x) => el('tr', {}, el('td', { text: x.op }), el('td', { text: x.workcenter }), el('td', { text: x.description }), el('td', { class: x.days === null ? 'muted' : '' }, x.days === null ? '—' : String(x.days)))))),
        ),
        missing ? el('p', { class: 'muted small', text: missing + (missing === 1 ? ' step has' : ' steps have') + ' no lead time on file for its work center and counts as 0.' }) : '');
    }
    go.onclick = run; inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    return el('section', { class: 'card calc' }, el('h3', { text: 'Lead time for a part' }), el('p', { class: 'muted', text: 'Adds up the days of every routing step of the part, the same as the LT worksheet.' }),
      el('div', { class: 'ltform' }, inp, go), out);
  }
  // ---- Price Increase Tracking (everyone reads; admins add, edit and delete): price updates sent to Skye, with status, days remaining and alerts.
  // The server only returns these rows to admins (puList); the rules live in priceupdates.js.
  const PU = { rows: null, q: '', status: '', sort: 'priority', dir: 1, open: null, err: '', adding: false };
  const PU_REPLY = { none: 'No reply yet', confirmed: 'Confirmed by Skye', disputed: 'Skye questioned the price', declined: 'Not accepted by Skye' };
  const puDate = (s) => { const d = s ? parseDate(s) : null; return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };
  const puPct = (p) => (p === null ? '' : (p > 0 ? '+' : '') + p.toFixed(1) + '%');
  function puView() {
    const t = today();
    return (PU.rows || []).map((r) => { const d = SOPrice.describe(r, t); return Object.assign({ r }, d, { pri: SOPrice.STATUSES.indexOf(d.status) }); });
  }
  function puSortVal(x, k) {
    const n = (v) => (v === null || v === undefined ? null : Number(v));
    return { part: x.r.part_no, prev: n(x.r.prev_price), next: n(x.r.new_price), pct: x.pct, sent: x.r.sent_date, eff: x.r.effective_date, status: x.pri, days: x.days, alert: x.alert ? 0 : 1,
      priority: x.pri * 100000 + (x.days === null ? 99999 : Math.max(0, Math.min(99998, x.days + 5000))) }[k];
  }
  function priceSection() {
    const box = el('section', { class: 'card pricesec', id: 'price-section' });
    async function load() {
      box.replaceChildren(el('p', { class: 'muted', text: 'Loading…' }));
      const r = await api('puList', {});
      if (!r.ok) { if (r.code === 'UNAUTHENTICATED') return showLogin(r.error); PU.err = r.error || 'Could not load price updates.'; PU.rows = null; } else { PU.rows = r.rows; PU.err = ''; }
      draw();
    }
    function draw() {
      const head = el('div', { class: 'puhead' }, el('div', {},
        el('p', { class: 'muted', text: 'Price updates sent to Skye Ingraham, built from the CAMCO mailbox. A sent email is not treated as accepted until Skye confirms.' + (isAdmin() ? '' : ' Read-only: an admin adds and updates these.') })),
        el('div', { class: 'puactions' }, isAdmin() ? el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '＋ Add price update', onclick: () => { PU.adding = !PU.adding; draw(); } }) : '', el('button', { class: 'btn btn-sm', type: 'button', text: 'Refresh', onclick: load })));
      if (PU.err) { box.replaceChildren(head, el('p', { class: 'error', text: PU.err })); return; }
      const all = puView(), S = SOPrice.summarize(PU.rows, today());
      const tile = (n, label, cls, status) => el('button', { class: 'bk ' + (cls || '') + (PU.status === status && status ? ' on' : ''), type: 'button', title: status ? 'Show only: ' + status : '', onclick: () => { PU.status = PU.status === status ? '' : status || ''; draw(); } },
        el('span', { class: 'bkn', text: String(n) }), el('span', { class: 'bkl', text: label }));
      const kpis = el('div', { class: 'bkpis pukpis' }, tile(S.total, 'Price updates sent', '', ''), tile(S.awaiting, 'Awaiting confirmation', S.awaiting ? 'warn' : '', 'Pending Confirmation'),
        tile(S.soon7, 'Effective in next 7 days', S.soon7 ? 'warn' : '', 'Effective Soon'), tile(S.overdue, 'Overdue', S.overdue ? 'bad' : '', 'Overdue'), tile(S.attention, 'Need your attention', S.attention ? 'bad' : '', 'Needs Attention'));
      const q = PU.q.toLowerCase();
      const rows = all.filter((x) => (!PU.status || x.status === PU.status) && (!q || [x.r.part_no, x.status, x.r.source_subject, x.r.sent_date, x.r.effective_date, puDate(x.r.sent_date), puDate(x.r.effective_date), x.alert].join(' ').toLowerCase().includes(q)));
      rows.sort((a, b) => {
        const x = puSortVal(a, PU.sort), y = puSortVal(b, PU.sort), nx = x === null || x === undefined || x === '', ny = y === null || y === undefined || y === '';
        if (nx || ny) return nx === ny ? 0 : nx ? 1 : -1;
        return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * PU.dir;
      });
      const chips = el('div', { class: 'chips' }, ['', ...SOPrice.STATUSES].map((s) => {
        const n = s ? all.filter((x) => x.status === s).length : all.length;
        return el('button', { class: 'chip' + (PU.status === s ? ' on' : ''), type: 'button', onclick: () => { PU.status = s; draw(); } }, s || 'All', el('b', { text: String(n) }));
      }));
      const search = el('input', { type: 'search', placeholder: 'Search part number, date, status…', 'aria-label': 'Search price updates', value: PU.q });
      search.addEventListener('input', () => {
        PU.q = search.value.trim(); clearTimeout(draw.t);
        draw.t = setTimeout(() => { draw(); const s2 = box.querySelector('input[type=search]'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } }, 200);
      });
      const COLS = [['Part Number', 'part'], ['Previous Price', 'prev'], ['New Price', 'next'], ['Increase %', 'pct'], ['Date Sent to Skye', 'sent'], ['Effective Date', 'eff'], ['Status', 'status'], ['Days Remaining', 'days'], ['Alert', 'alert']];
      const thead = el('tr', {}, COLS.map(([h, k]) => el('th', { class: 'sortable', tabindex: 0, 'aria-sort': PU.sort === k ? (PU.dir > 0 ? 'ascending' : 'descending') : 'none', text: h + (PU.sort === k ? (PU.dir > 0 ? ' ▲' : ' ▼') : ''),
        onclick: () => { if (PU.sort === k) PU.dir = -PU.dir; else { PU.sort = k; PU.dir = 1; } draw(); }, onkeydown: (e) => { if (e.key === 'Enter') e.target.click(); } })));
      const missing = (txt) => el('span', { class: 'nr', text: txt || 'Missing' });
      const body = [];
      rows.forEach((x) => {
        const r = x.r, isOpen = PU.open === r.id;
        const daysTxt = x.days === null ? missing() : x.days < 0 ? el('span', { class: 'sc-bad-text', text: Math.abs(x.days) + ' days overdue' }) : el('span', { text: x.days === 0 ? 'Today' : x.days + (x.days === 1 ? ' day' : ' days') });
        body.push(el('tr', { class: 'clickrow pu-' + x.tone, tabindex: 0, 'aria-expanded': isOpen ? 'true' : 'false', onclick: () => { PU.open = isOpen ? null : r.id; draw(); }, onkeydown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); } },
          el('td', {}, el('b', { text: r.part_no }), r.sent_by && r.sent_by !== 'Sakib Ahamed' ? el('small', { class: 'pusub', text: 'sent by ' + r.sent_by }) : ''),
          el('td', {}, r.prev_price === null ? missing() : money(r.prev_price)),
          el('td', {}, r.new_price === null ? missing() : money(r.new_price), r.orig_new_price ? el('small', { class: 'pusub', text: 'revised from ' + money(r.orig_new_price) }) : ''),
          el('td', {}, x.pct === null ? missing('—') : puPct(x.pct)),
          el('td', {}, r.sent_date ? puDate(r.sent_date) : missing(), r.revised_date ? el('small', { class: 'pusub', text: 'revised ' + puDate(r.revised_date) }) : ''),
          el('td', {}, r.effective_date ? puDate(r.effective_date) : missing()),
          el('td', {}, el('span', { class: 'badge sc-' + x.tone, text: x.status })),
          el('td', {}, daysTxt),
          el('td', { class: 'pualert' }, x.alert ? el('span', { text: x.alert }) : el('span', { class: 'muted', text: x.status === 'Confirmed' ? 'None' : 'Waiting' }))));
        if (isOpen) body.push(puDetail(r, COLS.length));
      });
      const table = el('div', { class: 'tablewrap' }, el('table', { class: 'datatable publ' }, el('thead', {}, thead), el('tbody', {}, body.length ? body : el('tr', {}, el('td', { colspan: COLS.length, class: 'muted', text: 'No price updates match.' })))));
      box.replaceChildren(head, ...(PU.adding && isAdmin() ? [puForm(null)] : []), kpis, el('div', { class: 'listtools pubar' }, chips, search), table,
        el('p', { class: 'muted small', text: 'Effective Soon = within ' + SOPrice.SOON_DAYS + ' days. Days Remaining counts from today to the effective date. Click a row for the email trail.' }));
    }
    // one form for adding a price update and for editing one (r = existing row)
    function puForm(r) {
      const f = {}, msg = el('span', { class: 'error small', role: 'alert' });
      const field = (key, label, type, val, ph) => { f[key] = el('input', { type, value: val === null || val === undefined ? '' : val, placeholder: ph || '', step: type === 'number' ? '0.01' : null, min: type === 'number' ? '0' : null, 'aria-label': label, autocomplete: 'off' }); return el('label', {}, label, f[key]); };
      const sel = el('select', { 'aria-label': 'Skye reply' }, Object.entries(PU_REPLY).map(([k, v]) => el('option', { value: k, text: v, selected: ((r && r.reply) || 'none') === k })));
      const notes = el('textarea', { rows: 2, 'aria-label': 'Notes', placeholder: 'Anything to remember (what Skye said, which email, who to ask)' }); notes.value = (r && r.notes) || '';
      const v = (k) => (r ? r[k] : '');
      const grid = el('div', { class: 'puformgrid' },
        field('part_no', 'Part number', 'text', v('part_no'), 'e.g. 114-019-767'), field('prev_price', 'Previous price ($)', 'number', v('prev_price')), field('new_price', 'New price ($)', 'number', v('new_price')),
        field('sent_date', 'Date sent to Skye', 'date', v('sent_date')), field('effective_date', 'Effective date', 'date', v('effective_date')), field('sent_by', 'Sent by', 'text', r ? v('sent_by') : 'Sakib Ahamed'),
        field('source_subject', 'Email subject (to trace it)', 'text', v('source_subject'), 'e.g. Price Update Request – 114-019-767'), el('label', {}, 'Skye reply', sel));
      const save = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: r ? 'Save changes' : 'Add price update', onclick: async () => {
        msg.textContent = ''; save.disabled = true;
        const body = { reply: sel.value, notes: notes.value };
        ['part_no', 'prev_price', 'new_price', 'sent_date', 'effective_date', 'sent_by', 'source_subject'].forEach((k) => { body[k] = f[k].value.trim(); });
        if (r) { body.id = r.id; if (sel.value !== r.reply && sel.value !== 'none') body.reply_date = today(); } else if (sel.value !== 'none') body.reply_date = today();
        const res = await api(r ? 'puSet' : 'puAdd', body);
        save.disabled = false;
        if (!res.ok) { msg.textContent = (res.fieldErrors && Object.values(res.fieldErrors)[0]) || res.error || 'Could not save.'; return; }
        toast(r ? 'Saved.' : 'Price update added.'); if (!r) PU.adding = false; load();
      } });
      const cancel = r ? null : el('button', { class: 'btn btn-sm', type: 'button', text: 'Cancel', onclick: () => { PU.adding = false; draw(); } });
      return el('div', { class: r ? 'puform edit' : 'puform' }, el('b', { text: r ? 'Edit details' : 'Add a price update' }), grid, el('label', {}, 'Notes', notes), el('div', { class: 'pusetrow' }, save, cancel || '', msg));
    }
    function puDetail(r, span) {
      const sel = el('select', { 'aria-label': 'Skye reply status' }, Object.entries(PU_REPLY).map(([k, v]) => el('option', { value: k, text: v, selected: (r.reply || 'none') === k })));
      const impl = el('select', { 'aria-label': 'Implemented' }, [['', 'Unknown'], ['true', 'Yes, new price in use'], ['false', 'No']].map(([k, v]) => el('option', { value: k, text: v, selected: String(r.implemented === null || r.implemented === undefined ? '' : r.implemented) === k })));
      const eff = el('input', { type: 'date', value: r.effective_date || '', 'aria-label': 'Effective date' });
      const save = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: 'Save status', onclick: async () => {
        save.disabled = true;
        const res = await api('puSet', { id: r.id, reply: sel.value, reply_date: sel.value !== 'none' && sel.value !== r.reply ? today() : (r.reply_date || null), effective_date: eff.value || null, implemented: impl.value === '' ? null : impl.value === 'true' });
        save.disabled = false;
        if (!res.ok) { toast(res.error || 'Could not save.', true); return; }
        toast('Saved.'); load();
      } });
      return el('tr', { class: 'pudetail' }, el('td', { colspan: span },
        el('div', { class: 'pugrid' },
          el('div', {}, el('h4', { text: 'Source email' }), el('p', {}, el('b', { text: r.source_subject || 'Missing' })), el('p', { class: 'muted small', text: (r.source_date ? 'Dated ' + puDate(r.source_date) + ' · ' : '') + 'Outlook, ' + (r.sent_by || 'sender unknown') }),
            el('h4', { text: 'Notes' }), el('p', { text: r.notes || '—' })),
          el('div', {}, el('h4', { text: 'Email trail' }), el('ol', { class: 'putrail' }, (r.history || []).map((h) => el('li', {}, el('b', { text: puDate(h.date) + (h.time ? ' · ' + h.time : '') + ' · ' + h.who }), h.subject ? el('small', { class: 'pusub', text: h.subject }) : '', el('span', { text: h.text }))))),
          isAdmin() ? el('div', { class: 'pucontrols' }, el('h4', { text: 'Update status' }), el('label', {}, 'Skye reply', sel), el('label', {}, 'New price in use?', impl), el('label', {}, 'Effective date', eff), save) : ''),
        isAdmin() ? puForm(r) : '',
        !isAdmin() ? '' : el('div', { class: 'pusetrow' }, el('button', { class: 'btn btn-sm', type: 'button', text: 'Delete this row', onclick: async () => {
          if (!confirm('Delete the price update for ' + r.part_no + '? This cannot be undone.')) return;
          const res = await api('puDelete', { id: r.id });
          if (!res.ok) { toast(res.error || 'Could not delete.', true); return; }
          toast('Deleted.'); PU.open = null; load();
        } }))));
    }
    if (PU.rows) draw(); else load();
    return box;
  }
  $('sc-new').onclick = () => { if (!scCanWrite()) { toast('Your access (' + (state.role || 'unknown') + ') is read-only here.', true); return; } scEditLine(null); };
  $('sc-q').addEventListener('input', () => { clearTimeout(renderScBoard.t); renderScBoard.t = setTimeout(() => { BF.q = $('sc-q').value.trim(); renderScBoard(); }, 150); });
  $('sc-vendor').addEventListener('change', (e) => { BF.vendor = e.target.value; renderScBoard(); });
  $('sc-since').addEventListener('change', (e) => { BF.since = e.target.value; renderScBoard(); });
  $('sc-csv').onclick = scTrackerCsv;
  $('scd-back').onclick = async () => { if (await leaveGuard()) { state.dirty = false; scBack(); } };
  $('scd-save').onclick = scSave;
  $('scd-discard').onclick = () => { state.dirty = false; scEditLine(SCD.o.id ? SC.data.lines.find((l) => l.id === SCD.o.id) || SCD.o : null); };
  $('scd-delete').onclick = async () => { if (await scDeleteLine(SCD.o)) { state.dirty = false; scBack(); } };
  $('nav-dash').onclick = openDash;
  $('nav-toggle').onclick = () => setNavCollapsed(!document.body.classList.contains('nav-collapsed'));
  $('nav-burger').onclick = () => document.body.classList.toggle('nav-open');
  try { if (localStorage.getItem('navCollapsed') === '1') setNavCollapsed(true); } catch (e) { /* private mode */ }
  $('dash2-copy').onclick = async () => { if (!state.dashAll) return; try { await navigator.clipboard.writeText(reportText()); toast('Report copied.'); } catch (e) { toast('Could not copy. Select the text from the page instead.', true); } };
  $('dash2-new').onclick = openNewForm;
  $('dash2-find').addEventListener('submit', (e) => { e.preventDefault(); findSO($('dash2-find-input').value, $('dash2-status')); });
  $('nav-inhouse').onclick = async () => { if (!state.token || !state.role) return; if (!(await leaveGuard())) return; state.chip = 'all'; state.stage = ''; state.mat = ''; goHome(); };
  $('nav-subcon').onclick = () => openSubcon('subcon');
  $('nav-lead').onclick = () => openSubcon('leads');
  $('nav-price').onclick = () => openSubcon('price');
  // SO Tracker: a self-contained HTML report uploaded by the planner's PC. It runs in a sandboxed frame without
  // allow-same-origin, so it cannot read this page, the session token or storage.
  async function openSoTracker() {
    if (!state.token || !state.role || !isAdmin()) return;
    if (!(await leaveGuard())) return;
    show('view-sotracker');
    const box = $('st-body'), sub = $('st-sub');
    box.replaceChildren(el('div', { class: 'card muted', text: 'Loading the SO Tracker…' }));
    const r = await api('stGet');
    if ($('view-sotracker').hidden) return;
    if (!r.ok) { sub.textContent = 'Daily SO recommendations from the planner’s SO Tracker.'; box.replaceChildren(el('div', { class: 'card', text: r.error || 'Could not load the SO Tracker.' })); return; }
    const when = r.run_at || (r.uploaded_at ? new Date(r.uploaded_at).toLocaleString() : '');
    sub.textContent = (when ? 'Updated ' + when + ' by the planner’s SO Tracker' : 'From the planner’s SO Tracker') + ' · refreshes daily at 7:00 AM';
    const frame = el('iframe', { title: 'SO Tracker', class: 'stframe', sandbox: 'allow-scripts allow-downloads allow-modals allow-popups allow-top-navigation-to-custom-protocols', referrerpolicy: 'no-referrer' });
    frame.srcdoc = r.html || '';
    box.replaceChildren(frame);
  }
  // ---------- Rich's Tracker: a copy of Rich's Subcontract Tracker (subcontract-china.com), made with the
  // "Copy from Rich's tracker" bookmark (frontend/rich-export.js). That script runs on Rich's page while you are signed
  // in there, opens this app and posts the snapshot here; we save it with this window's own sign-in (rtUpload).
  const RICH_SITE = 'https://subcontract-china.com';
  const RICH_ORIGINS = CFG.DEV_MODE ? [RICH_SITE, location.origin] : [RICH_SITE];
  const RT = { data: null, tab: 'pos', q: '', closed: false, allPinc: false, pending: null, lastCopy: '' };
  const RT_TABS = [['pos', 'PO tracking'], ['containers', 'Containers'], ['parts', 'Parts & kanban'], ['pinc', 'Price increases']];
  const RT_CLOSED = /^(COMPLETED POS|CANCELED ORDERS|CANCELLED ORDERS|DELETED POS AND SOS)$/i;
  const rtDash = (v) => (v === null || v === undefined || v === '' ? '—' : String(v));
  const rtMoney = (v) => (v === null || v === undefined || v === '' || isNaN(+v) ? '—' : '$' + (+v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const rtDay = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' }) : rtDash(s); };
  const rtPast = (s) => /^\d{4}-\d\d-\d\d$/.test(String(s || '')) && s < today();
  const rtWhen = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };

  window.addEventListener('message', (ev) => {
    if (!RICH_ORIGINS.includes(ev.origin) || !ev.data || ev.data.type !== 'rich-import' || !ev.data.snapshot) return;
    const snap = ev.data.snapshot, key = String(snap.copiedAt || '');
    if (key && (key === RT.lastCopy || (RT.pending && RT.pending.key === key))) return;   // the bookmark repeats the message until we answer
    RT.pending = { snap, key, source: ev.source, origin: ev.origin };
    richImport();
  });
  async function richImport() {
    const p = RT.pending; if (!p) return;
    const answer = (ok, error) => { try { p.source && p.source.postMessage({ type: 'rich-import-result', ok, error: error || '' }, p.origin); } catch (e) { /* Rich's tab was closed */ } };
    if (!state.token || !state.role) { $('login-msg').textContent = 'Sign in to save the copy of Rich’s tracker.'; return; }   // start() calls us again after sign-in
    RT.pending = null; RT.lastCopy = p.key;
    if (!isAdmin()) { answer(false, 'only an admin can copy it'); toast('Only an admin can copy Rich’s tracker.', true); return; }
    toast('Saving the copy of Rich’s tracker…');
    const r = await api('rtUpload', { snapshot: p.snap });
    answer(!!r.ok, r.error);
    if (!r.ok) { toast(r.error || 'Could not save the copy of Rich’s tracker.', true); return; }
    toast('Copied from Rich’s tracker: ' + r.counts.pos + ' POs, ' + r.counts.containers + ' containers, ' + r.counts.parts + ' parts.');
    RT.data = null; openRich();
  }

  async function openRich() {
    if (!state.token || !state.role || !isAdmin()) return;
    if (!(await leaveGuard())) return;
    show('view-rich');
    if (!RT.data) {
      $('rt-body').replaceChildren(el('div', { class: 'card muted', text: 'Loading the copy of Rich’s tracker…' }));
      const r = await api('rtGet');
      if ($('view-rich').hidden) return;
      if (!r.ok) { if (r.code === 'UNAUTHENTICATED') return showLogin(r.error); $('rt-body').replaceChildren(el('div', { class: 'card', text: r.error || 'Could not load the copy of Rich’s tracker.' })); return; }
      RT.data = r;
    }
    renderRich();
  }
  function richHowTo(canCopy) {
    const src = location.origin + '/rich-export.js';
    const href = 'javascript:(function(){var s=document.createElement(\'script\');s.src=\'' + src + '?\'+Date.now();document.body.appendChild(s);})()';
    const bm = el('a', { class: 'btn btn-primary rt-bm', href, title: 'Drag this to your bookmarks bar', text: '⭳ Copy from Rich’s tracker' });
    bm.onclick = (e) => { e.preventDefault(); toast('Drag the button to your bookmarks bar, then click the bookmark on Rich’s tracker.'); };
    return el('details', { class: 'card rt-howto', open: !RT.data || RT.data.empty ? '' : null },
      el('summary', { text: canCopy ? 'How to refresh this copy' : 'Where this data comes from' }),
      canCopy ? el('ol', {},
        el('li', {}, 'Drag this button to your browser’s bookmarks bar (once): ', bm),
        el('li', {}, 'Open ', el('a', { href: RICH_SITE, target: '_blank', rel: 'noopener', text: 'Rich’s Subcontract Tracker' }), ' and sign in with your CAMCO email code.'),
        el('li', {}, 'When the home screen has loaded, click the bookmark. It opens this app and saves a copy under your sign-in. Nothing is changed on Rich’s site.'))
        : el('p', { class: 'muted', text: 'An editor copies Rich’s Subcontract Tracker (subcontract-china.com) into the app. Ask one to refresh it if the data looks old.' }));
  }
  function renderRich() {
    const r = RT.data, box = $('rt-body'), sub = $('rt-sub');
    if (r.empty || !r.snap) {
      sub.textContent = 'A copy of Rich’s Subcontract Tracker (subcontract-china.com).';
      box.replaceChildren(el('div', { class: 'card', text: 'Nothing has been copied from Rich’s tracker yet.' }), richHowTo(r.canCopy));
      return;
    }
    const s = r.snap, c = r.counts || {};
    const age = r.uploadedAt ? Math.floor((Date.now() - new Date(r.uploadedAt)) / 864e5) : null;
    sub.textContent = 'Copied ' + rtWhen(r.uploadedAt) + ' by ' + niceName(r.uploadedBy || '') + (s.dataAt ? ' · Rich’s data from ' + rtWhen(s.dataAt) : '') + (s.rev ? ' · tracker ' + s.rev : '');
    const kpis = el('div', { class: 'kpis' },
      richKpi(age !== null && age >= 2 ? 'warn' : 'info', age === null ? '—' : age === 0 ? 'Today' : age + ' d', 'Copy age', age !== null && age >= 2 ? 'Copy again from Rich’s tracker' : 'Copied ' + rtWhen(r.uploadedAt)),
      richKpi('info', c.openPos, 'Open POs', (c.pos || 0) + ' in the workbook', 'pos'),
      richKpi('info', c.onTheWay, 'Containers on the way', (c.containers || 0) + ' containers', 'containers'),
      richKpi('info', c.activeParts, 'Active parts', (c.parts || 0) + ' on the parts list', 'parts'),
      richKpi(c.noAnswer ? 'warn' : 'ok', c.noAnswer, 'Price increases, no answer yet', 'Leo’s workbook', 'pinc'));
    const tabs = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Rich’s tracker data' }, RT_TABS.map(([k, label]) =>
      el('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(RT.tab === k), text: label, onclick: () => { RT.tab = k; renderRich(); } })));
    const search = el('input', { type: 'search', class: 'rt-q', placeholder: 'Search part, PO, SO, vendor, container…', value: RT.q, 'aria-label': 'Search' });
    search.oninput = () => { RT.q = search.value; const t = $('rt-table'); if (t) t.replaceWith(richTable(s)); };
    const chk = (prop, label) => el('label', { class: 'rt-chk' }, (() => { const cb = el('input', { type: 'checkbox' }); cb.checked = RT[prop]; cb.onchange = () => { RT[prop] = cb.checked; const t = $('rt-table'); if (t) t.replaceWith(richTable(s)); }; return cb; })(), ' ' + label);
    const tools = el('div', { class: 'rt-tools' }, search, RT.tab === 'pos' ? chk('closed', 'Show completed, canceled and deleted') : RT.tab === 'pinc' ? chk('allPinc', 'Include parts not on the subcontract parts list') : '');
    box.replaceChildren(kpis, tabs, tools, richTable(s), richHowTo(r.canCopy));
  }
  function richKpi(tone, v, label, sub, tab) {
    const k = el(tab ? 'button' : 'div', { class: 'kpi ' + tone + (tab ? ' kpi-go' : ''), type: tab ? 'button' : null }, el('div', { class: 'kv', text: rtDash(v) }), el('div', { class: 'kl', text: label }), el('div', { class: 'muted small', text: sub || '' }));
    if (tab) k.onclick = () => { RT.tab = tab; renderRich(); };
    return k;
  }
  const rtMatch = (vals) => { const q = RT.q.trim().toLowerCase(); return !q || vals.some((v) => String(v === null || v === undefined ? '' : v).toLowerCase().includes(q)); };
  function rtTable(head, rows, empty) {
    return el('div', { class: 'tablewrap card rt-wrap', id: 'rt-table' }, rows.length
      ? el('table', { class: 'datatable rt-table' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', { text: h })))), el('tbody', {}, rows))
      : el('p', { class: 'muted', text: empty }));
  }
  const td = (v, cls) => el('td', { class: cls || '', text: rtDash(v) });
  const tdDay = (v, warnIfPast) => el('td', { class: 'nowrap' + (warnIfPast && rtPast(v) ? ' sc-bad-text' : ''), text: rtDay(v) });
  function richTable(s) {
    if (RT.tab === 'pos') {
      let list = s.pos.filter((p) => (RT.closed || !RT_CLOSED.test(p.section)) && rtMatch([p.part, p.cpn, p.po, p.so, p.vendor, p.cont, p.cust, p.section, p.initiator]));
      const rows = []; let sec = null;
      list.forEach((p) => {
        if (p.section !== sec) { sec = p.section; rows.push(el('tr', { class: 'rt-sec' }, el('td', { colspan: 12, text: sec + ' (' + list.filter((x) => x.section === sec).length + ')' }))); }
        const open = !RT_CLOSED.test(p.section) && !p.delivered && !p.stockRecv;
        rows.push(el('tr', {}, td(p.po, 'nowrap strong'), td(p.part), td(p.cpn), td(p.cust), td(p.vendor), td(p.so), td(p.qty, 'num'),
          td(p.cont), tdDay(p.confShip || p.shipPo, open && !p.shipped), tdDay(p.expDel, open), tdDay(p.delivered), tdDay(p.stockRecv)));
      });
      return rtTable(['PO #', 'Part', 'Customer part', 'Cust.', 'Vendor', 'SO #', 'Qty', 'Container', 'Ship (per PO)', 'Expected at CAMCO', 'Delivered', 'Stockroom received'], rows, 'No POs match.');
    }
    if (RT.tab === 'containers') {
      const list = s.containers.filter((c) => rtMatch([c.id, c.vendor, c.bpo, c.ship, ...c.pos.map((p) => p.po + ' ' + p.part + ' ' + p.so)]))
        .sort((a, b) => (a.stage === 9) - (b.stage === 9) || String(a.eta || '9999').localeCompare(String(b.eta || '9999')));   // no ETA last
      const rows = list.map((c) => {
        const stage = c.stage ? s.stages[c.stage - 1] : '—';
        const dots = el('span', { class: 'rt-dots', title: s.stages.map((n, i) => n + ': ' + rtDay(c.dates[i])).join('\n') }, s.stages.map((n, i) => el('i', { class: c.stage && i < c.stage ? 'on' : '' })));
        return el('tr', {}, td(c.id, 'nowrap strong'), td(c.vendor), el('td', {}, dots, ' ', el('span', { class: 'badge ' + (c.stage === 9 ? 'sc-ok' : c.late ? 'sc-bad' : 'sc-muted'), text: (c.stage || '—') + '/9 ' + stage })),
          tdDay(c.eta, c.stage !== 9), td((c.pcs || 0).toLocaleString(), 'num'), td(c.pos.map((p) => p.po + (p.part ? ' (' + p.part + ')' : '')).join(', '), 'rt-pos'), td(rtMoney(c.sell), 'num'));
      });
      return rtTable(['Container', 'Vendor', 'Stage (hover for dates)', 'Delivery / ETA', 'Pieces', 'POs inside (part)', 'Sell value'], rows, 'No containers match.');
    }
    if (RT.tab === 'parts') {
      const list = s.parts.filter((p) => rtMatch([p.part, p.cpn, p.cust, p.vendor, p.coord, p.status, p.kanban && p.kanban.stage]))
        .sort((a, b) => (/^active$/i.test(b.status) - /^active$/i.test(a.status)) || (b.usage - a.usage));
      const rows = list.map((p) => {
        const k = p.kanban, lots = k && k.lots && k.lots.length ? k.lots.map((l) => (l.lot || 'lot') + ': ' + (l.qty || '?') + ' pcs, ETA ' + rtDay(l.eta)).join('\n') : '';
        return el('tr', {}, td(p.part, 'nowrap strong'), td(p.cpn), td(p.cust), td(p.rev), el('td', {}, el('span', { class: 'badge ' + (/^active$/i.test(p.status) ? 'sc-ok' : 'sc-muted'), text: rtDash(p.status) })),
          td(p.vendor), td(p.coord), td(p.usage ? p.usage.toLocaleString() : '—', 'num'), td(rtMoney(p.sell), 'num'), td(rtMoney(p.ddp), 'num'),
          el('td', { class: 'num' + (p.margin !== null && p.margin < 30 ? ' sc-bad-text' : ''), text: p.margin === null ? '—' : p.margin + '%' }),
          el('td', { title: lots }, k ? el('div', {}, el('div', { text: rtDash(k.stage) }), el('div', { class: 'muted small', text: [k.status, k.lots && k.lots.length ? k.lots.length + ' lot(s)' : ''].filter(Boolean).join(' · ') })) : '—'));
      });
      return rtTable(['Part', 'Customer part', 'Cust.', 'Rev', 'Status', 'Vendor', 'Coordinator', 'Usage / yr', 'Sell', 'DDP', 'Margin', 'Kanban stage'], rows, 'No parts match.');
    }
    const list = s.pinc.filter((r) => (RT.allPinc || r.part) && rtMatch([r.cpn, r.part, r.vendor, r.cust, r.status, r.source]))
      .sort((a, b) => (b.latest - a.latest) || String(b.asked).localeCompare(String(a.asked)));
    const tone = (st) => /^accept/i.test(st) ? 'sc-ok' : /^den/i.test(st) ? 'sc-bad' : /^(unknown|no status)$/i.test(st) ? 'sc-warn' : 'sc-muted';
    const rows = list.map((r) => el('tr', { class: r.latest ? '' : 'rt-old' }, td(r.cpn, 'nowrap strong'), td(r.part), td(r.cust), td(r.vendor), tdDay(r.asked), td(rtMoney(r.current), 'num'), td(rtMoney(r.requested), 'num'),
      td(r.pct === null ? '—' : r.pct + '%', 'num'), el('td', {}, el('span', { class: 'badge ' + tone(r.status), text: /^(unknown|no status)$/i.test(r.status) ? 'No answer yet' : r.status })), tdDay(r.decided), td(r.source), td(r.latest ? 'Latest' : 'Earlier', 'muted small')));
    return rtTable(['Customer part', 'Part', 'Cust.', 'Vendor', 'Asked', 'Current', 'Requested', '%', 'Status', 'Decided', 'Source', ''], rows, 'No price increase requests match.');
  }
  $('nav-rich').onclick = openRich;
  $('rt-reload').onclick = () => { RT.data = null; openRich(); };
  // ---------- SO Review (admins only): release documents checked against the app by the review PC (agent/so-review-agent.js)
  const SR = { data: null, filter: 'all', folder: 'need', q: '', open: new Set() };
  const SR_TONE = { PASS: 'sc-ok', FAIL: 'sc-bad', 'MISSING DOCUMENT': 'sc-warn', 'PENDING REVIEW': 'sc-muted' };
  const SR_REL = { RELEASED: ['Released', 'sc-ok'], POSSIBLE: ['Possible release', 'sc-warn'], 'NOT FOUND': ['Not released', 'sc-muted'], ERROR: ['Email unavailable', 'sc-bad'] };
  const srVal = (v) => (v === null || v === undefined || v === '' ? '—' : String(v));
  const srMoney = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v || '').replace(/[$,\s]/g, '')); return isNaN(n) ? srVal(v) : '$' + n.toFixed(2); };
  const srWhen = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
  async function openSoReview() {
    if (!state.token || state.role !== 'admin') return;
    if (!(await leaveGuard())) return;
    show('view-soreview');
    $('sr-body').replaceChildren(el('div', { class: 'card muted', text: 'Loading the SO reviews…' }));
    await loadSoReview();
  }
  async function loadSoReview() {
    const r = await api('srList');
    if ($('view-soreview').hidden) return;
    if (!r.ok) { if (r.code === 'UNAUTHENTICATED') return showLogin(r.error); $('sr-body').replaceChildren(el('div', { class: 'card', text: r.error || 'Could not load the SO reviews.' })); return; }
    SR.data = r; renderSoReview();
  }
  function srCounts(items) {
    const need = items.filter((x) => x.folder_state === 'NEED TO RELEASE');
    const by = (k) => need.filter((x) => x.result === k).length;
    return { total: need.length, pass: by('PASS'), fail: by('FAIL'), missing: by('MISSING DOCUMENT'), pending: by('PENDING REVIEW'),
      possible: need.filter((x) => x.release_status === 'POSSIBLE').length, attention: items.filter((x) => x.needs_attention).length, released: items.filter((x) => x.folder_state === 'RELEASED').length };
  }
  function srMatch(x) {
    if (SR.folder === 'need' && x.folder_state !== 'NEED TO RELEASE') return false;
    if (SR.folder === 'released' && x.folder_state !== 'RELEASED') return false;
    const f = SR.filter;
    if (f === 'possible' && x.release_status !== 'POSSIBLE') return false;
    if (f === 'attention' && !x.needs_attention) return false;
    if (['PASS', 'FAIL', 'MISSING DOCUMENT', 'PENDING REVIEW'].includes(f) && x.result !== f) return false;
    const q = SR.q.trim().toLowerCase();
    if (q) { const s = x.review && x.review.summary || {}; if (![x.so_no, s.part_no, s.customer, s.description, x.customer_folder].some((v) => String(v || '').toLowerCase().includes(q))) return false; }
    return true;
  }
  function renderSoReview() {
    const d = SR.data, items = d.items || [], c = srCounts(items), ag = d.agent || null;
    navBadge('nb-soreview', c.fail + c.missing + c.attention, c.attention ? 'bad' : 'warn');
    const last = ag && ag.at ? 'Last review ' + srWhen(ag.at) + (ag.durationSec ? ' (' + ag.durationSec + ' s)' : '') + (ag.agent ? ' on ' + String(ag.agent).split('@').pop().trim() : '') : 'The review PC has not reported yet';
    const queued = (d.requests || []).filter((q) => q.status === 'QUEUED' || q.status === 'RUNNING');
    $('sr-sub').textContent = last + ' · runs every 30 minutes on the review PC' + (queued.length ? ' · ' + queued.length + ' request' + (queued.length === 1 ? '' : 's') + ' waiting for the review PC' : '');
    const kids = [];
    // agent / source errors, always visible
    const errs = (ag && ag.errors || []).concat(ag && ag.error ? [ag.error] : []);
    if (errs.length) kids.push(el('div', { class: 'card srerr' }, el('b', { text: 'Problems in the last review' }), el('ul', {}, ...errs.slice(0, 12).map((e) => el('li', { text: e })))));
    if (ag && ag.dryRun) kids.push(el('div', { class: 'card srnote', text: 'The last review was a dry run: folders were not moved.' }));
    // summary tiles
    const tile = (n, label, tone, f) => el('button', { class: 'kpi ' + tone + (SR.filter === f ? ' on' : ''), type: 'button', onclick: () => { SR.filter = SR.filter === f ? 'all' : f; SR.folder = f === 'attention' ? 'all' : 'need'; renderSoReview(); } },
      el('span', { class: 'kpil', text: label }), el('span', { class: 'kpin', text: String(n) }));
    kids.push(el('section', { class: 'dbkpis srkpis' }, tile(c.total, 'SOs reviewed (in NEED TO RELEASE)', 'info', 'all'), tile(c.pass, 'Passed', 'ok', 'PASS'), tile(c.fail, 'Failed', c.fail ? 'bad' : 'ok', 'FAIL'),
      tile(c.missing, 'Missing documents', c.missing ? 'warn' : 'ok', 'MISSING DOCUMENT'), tile(c.pending, 'Pending review', 'info', 'PENDING REVIEW'), tile(c.possible, 'Possible release (confirm)', c.possible ? 'warn' : 'ok', 'possible'),
      tile(c.attention, 'Released with problems', c.attention ? 'bad' : 'ok', 'attention')));
    // filters
    const fchip = (k, label) => el('button', { class: 'chip' + (SR.folder === k ? ' on' : ''), type: 'button', onclick: () => { SR.folder = k; renderSoReview(); } }, label);
    const q = el('input', { type: 'search', placeholder: 'Search SO#, part, customer…', value: SR.q, 'aria-label': 'Search SO reviews' });
    q.addEventListener('input', () => { SR.q = q.value; clearTimeout(SR.t); SR.t = setTimeout(() => { renderSoReview(); const n = $('sr-body').querySelector('input[type=search]'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); });
    kids.push(el('div', { class: 'listhead' }, el('div', { class: 'chips' }, fchip('need', 'In NEED TO RELEASE'), fchip('released', 'Released'), fchip('all', 'All')), el('div', { class: 'listtools' }, q)));
    const list = items.filter(srMatch).sort((a, b) => ({ FAIL: 0, 'MISSING DOCUMENT': 1, 'PENDING REVIEW': 2, PASS: 3 }[a.result] - { FAIL: 0, 'MISSING DOCUMENT': 1, 'PENDING REVIEW': 2, PASS: 3 }[b.result]) || String(b.so_no).localeCompare(String(a.so_no)));
    kids.push(list.length ? el('div', { class: 'tablewrap card' }, el('table', { class: 'datatable srtable' },
      el('thead', {}, el('tr', {}, ['SO #', 'Part', 'Description', 'Customer', 'Qty', 'Part price', 'Material', 'Mat. cost', 'Due', 'Docs', 'Data check', 'Release', 'Reviewed', 'Result'].map((h) => el('th', { text: h })))),
      el('tbody', {}, ...list.flatMap(srRow)))) : el('p', { class: 'muted', text: items.length ? 'No SOs match.' : 'No reviews yet. Click Run review now; the review PC picks it up within a few minutes.' }));
    // folder moves
    const mv = d.moves || [];
    kids.push(el('details', { class: 'card srmoves' }, el('summary', {}, el('b', { text: 'Folder moves' }), ' ', el('span', { class: 'muted small', text: mv.length + ' recorded' })),
      mv.length ? el('div', { class: 'tablewrap' }, el('table', { class: 'datatable' }, el('thead', {}, el('tr', {}, ['When', 'SO #', 'Moved to', 'By', 'Reason'].map((h) => el('th', { text: h })))),
        el('tbody', {}, ...mv.map((m) => el('tr', {}, el('td', { text: srWhen(m.moved_at) }), el('td', { text: m.so_no }), el('td', { text: m.to_path }), el('td', { text: m.moved_by }), el('td', { text: m.reason })))))) : el('p', { class: 'muted', text: 'No folders moved yet.' })));
    $('sr-body').replaceChildren(...kids);
  }
  function srRow(x) {
    const r = x.review || {}, s = r.summary || {}, dis = r.discrepancies || [], open = SR.open.has(x.so_no);
    const rel = SR_REL[x.release_status] || [x.release_status, 'sc-muted'];
    const tr = el('tr', { class: 'srrow' + (open ? ' open' : '') + (x.needs_attention ? ' attn' : ''), tabindex: 0, title: 'Show every check for SO ' + x.so_no,
      onclick: () => { if (selecting()) return; if (SR.open.has(x.so_no)) SR.open.delete(x.so_no); else SR.open.add(x.so_no); renderSoReview(); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } } },
      el('td', {}, el('b', { text: x.so_no }), el('small', { class: 'muted', text: ' ' + (x.customer_folder || '') })), el('td', { text: srVal(s.part_no) }), el('td', { class: 'srdesc', text: srVal(s.description) }), el('td', { text: srVal(s.customer) }),
      el('td', { class: 'num', text: srVal(s.qty) }), el('td', { class: 'num', text: srMoney(s.part_price) }), el('td', { text: srVal(s.material) }), el('td', { class: 'num', text: srMoney(s.material_cost) }), el('td', { text: s.due_date ? dshort(s.due_date) : '—' }),
      el('td', {}, el('span', { class: 'badge ' + (r.docs_found >= r.docs_required ? 'sc-ok' : 'sc-warn'), text: (r.docs_found ?? '—') + '/' + (r.docs_required ?? 5) })),
      el('td', {}, dis.length ? el('span', { class: 'badge sc-bad', text: dis.length + ' mismatch' + (dis.length === 1 ? '' : 'es') }) : r.checks ? el('span', { class: 'badge sc-ok', text: 'All match' }) : el('span', { class: 'muted', text: '—' })),
      el('td', {}, el('span', { class: 'badge ' + rel[1], text: x.folder_state === 'RELEASED' ? 'Released · moved' : rel[0] }), x.needs_attention ? el('span', { class: 'badge sc-bad', text: 'Needs attention' }) : ''),
      el('td', { text: srWhen(x.reviewed_at) }),
      el('td', {}, el('span', { class: 'badge ' + (SR_TONE[x.result] || 'sc-muted'), text: x.result })));
    return open ? [tr, el('tr', { class: 'srdetail' }, el('td', { colspan: 14 }, srDetail(x)))] : [tr];
  }
  function srDetail(x) {
    const r = x.review || {}, rel = r.release || {}, out = [];
    // discrepancies first
    const dis = r.discrepancies || [];
    out.push(el('h4', { text: dis.length ? 'Discrepancies (' + dis.length + ')' : 'No discrepancies' }));
    if (dis.length) out.push(el('table', { class: 'datatable srchecks' }, el('thead', {}, el('tr', {}, ['Field', 'Severity', 'App value', 'Document value', 'Correction needed'].map((h) => el('th', { text: h })))),
      el('tbody', {}, ...dis.map((c) => el('tr', {}, el('td', {}, el('b', { text: c.field })), el('td', { text: c.severity }), el('td', { text: srVal(c.app) }), el('td', { text: (c.docs || []).map((dd) => dd.doc + ': ' + srVal(dd.value)).join(' · ') || '—' }), el('td', { text: c.problem + (c.fix ? '. ' + c.fix : '') }))))));
    if ((r.missing || []).length) out.push(el('p', {}, el('b', { text: 'Missing or unreadable documents: ' }), r.missing.join(', ')));
    // documents
    out.push(el('h4', { text: 'Required documents (' + srVal(r.docs_found) + '/' + srVal(r.docs_required) + ')' }));
    out.push(el('ul', { class: 'srdocs' }, ...(r.documents || []).map((dd) => el('li', { class: dd.present && dd.readable ? 'ok' : dd.required ? 'bad' : 'na' },
      el('b', { text: dd.label }), ' · ', dd.present ? dd.file : (dd.required ? 'missing' : 'not needed'), dd.present && !dd.readable ? ' (unreadable)' : '', (dd.notes || []).length ? el('small', { class: 'muted', text: ' ' + dd.notes.join('; ') }) : ''))));
    // every check
    out.push(el('details', {}, el('summary', { text: 'All ' + (r.checks || []).length + ' checks' }), el('table', { class: 'datatable srchecks' },
      el('thead', {}, el('tr', {}, ['Field', 'App', 'Documents', 'Result'].map((h) => el('th', { text: h })))),
      el('tbody', {}, ...(r.checks || []).map((c) => el('tr', {}, el('td', { text: c.field }), el('td', { text: srVal(c.app) }), el('td', { text: (c.docs || []).map((dd) => dd.doc + ': ' + srVal(dd.value)).join(' · ') || '—' }),
        el('td', {}, el('span', { class: 'badge ' + (c.ok === true ? 'sc-ok' : c.ok === false ? 'sc-bad' : 'sc-muted'), text: c.ok === true ? 'Match' : c.ok === false ? 'Mismatch' : 'Not checked' }), c.problem && c.ok !== true ? el('small', { class: 'muted', text: ' ' + c.problem }) : '')))))));
    // release evidence
    out.push(el('h4', { text: 'Release confirmation' }));
    out.push(el('div', { class: 'srrel' }, el('p', {}, el('span', { class: 'badge ' + (SR_REL[x.release_status] || ['', 'sc-muted'])[1], text: (SR_REL[x.release_status] || [x.release_status])[0] }),
      rel.subject ? ' ' + rel.subject : '', rel.sender ? ' · from ' + rel.sender : '', rel.date ? ' · ' + srWhen(rel.date) : ''),
      rel.evidence ? el('blockquote', { text: rel.evidence }) : '', rel.ref ? el('small', { class: 'muted', text: 'Email reference: ' + String(rel.ref).slice(0, 60) + '…' }) : ''));
    if (x.folder_state === 'NEED TO RELEASE' && x.release_status !== 'RELEASED') out.push(el('button', { class: 'btn' + (x.release_status === 'POSSIBLE' ? ' btn-primary' : ''), type: 'button', text: 'Confirm release and move the folder', onclick: (e) => { e.stopPropagation(); srConfirm(x); } }));
    if ((r.errors || []).length) out.push(el('p', { class: 'tone-bad', text: 'Errors: ' + r.errors.join('; ') }));
    out.push(el('p', { class: 'muted small', text: 'Folder: ' + srVal(x.folder_path) }));
    const hist = el('div', { class: 'srhist' }, el('button', { class: 'btn btn-sm', type: 'button', text: 'Show review history', onclick: async (e) => { e.stopPropagation(); const h = await api('srHistory', { so_no: x.so_no });
      hist.replaceChildren(h.ok ? el('table', { class: 'datatable' }, el('thead', {}, el('tr', {}, ['Reviewed', 'Result', 'Docs', 'Mismatches', 'Release'].map((t) => el('th', { text: t })))),
        el('tbody', {}, ...h.history.map((v) => el('tr', {}, el('td', { text: srWhen(v.reviewed_at) }), el('td', { text: v.result }), el('td', { text: v.docs_found + '/' + v.docs_required }), el('td', { text: String((v.discrepancies || []).length) }), el('td', { text: (v.release && v.release.status) || '—' }))))) : el('p', { class: 'tone-bad', text: h.error || 'Could not load the history.' })); } }));
    out.push(hist);
    return el('div', { class: 'srdetailbox', onclick: (e) => e.stopPropagation() }, ...out);
  }
  async function srConfirm(x) {
    const note = el('textarea', { rows: 2, placeholder: 'How do you know it is released? (optional, kept with the move)', 'aria-label': 'Release note' });
    const body = el('div', {}, el('p', { text: 'SO ' + x.so_no + ' will be marked released and its folder moved from NEED TO RELEASE to the customer\'s RELEASED folder on the next run of the review PC. Files are not changed.' }),
      x.result !== 'PASS' ? el('p', { class: 'tone-bad', text: 'Its documents did not pass the review (' + x.result + '): it will stay flagged for attention.' }) : '', note);
    if (!(await confirmDialog('Confirm release of SO ' + x.so_no + '?', body, 'Confirm release', false))) return;
    const r = await api('srConfirm', { so_no: x.so_no, note: note.value.trim() });
    toast(r.ok ? (r.message || 'Confirmed: the folder moves on the next run of the review PC.') : (r.error || 'Could not confirm.'), !r.ok);
    if (r.ok) loadSoReview();
  }
  // ---------- Ask Claude: a personal, read-only connector link for claude.ai (backend/Mcp.js)
  const ASK = { url: '' };
  async function openAsk() {
    if (!state.token || !state.role) return;
    if (!(await leaveGuard())) return;
    show('view-ask');
    $('ask-body').replaceChildren(el('div', { class: 'card muted', text: 'Loading…' }));
    const r = await api('mcpLinkStatus');
    if ($('view-ask').hidden) return;
    if (!r.ok) { if (r.code === 'UNAUTHENTICATED') return showLogin(r.error); $('ask-body').replaceChildren(el('div', { class: 'card', text: r.error || 'Could not load.' })); return; }
    renderAsk(r);
  }
  function renderAsk(st) {
    const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
    const linkBox = ASK.url ? el('div', { class: 'asklink' },
      el('label', { for: 'ask-url', text: 'Your personal connector link (shown only now: copy it into claude.ai)' }),
      el('div', { class: 'askrow' }, el('input', { id: 'ask-url', type: 'text', readonly: true, value: ASK.url, onclick: (e) => e.target.select() }),
        el('button', { class: 'btn btn-primary', type: 'button', text: 'Copy', onclick: async () => { try { await navigator.clipboard.writeText(ASK.url); toast('Link copied.'); } catch (e) { $('ask-url').select(); toast('Press Ctrl+C to copy.', true); } } })),
      el('p', { class: 'small tone-bad', text: 'Treat it like a password: anyone with this link can read the app data you can see. Do not share it.' })) : '';
    const status = st.active
      ? el('p', {}, el('span', { class: 'badge sc-ok', text: 'Connected link active' }), ' created ' + when(st.created_at) + ' · last used ' + when(st.last_used_at))
      : el('p', {}, el('span', { class: 'badge sc-muted', text: 'No link yet' }));
    const create = el('button', { class: 'btn' + (st.active ? '' : ' btn-primary'), type: 'button', text: st.active ? 'Create a new link (replaces the old one)' : 'Create my connector link', onclick: async () => {
      if (st.active && !(await confirmDialog('Replace your connector link?', el('p', { text: 'Your current link stops working right away. You will paste the new link into claude.ai (edit the connector, or remove it and add it again).' }), 'Create new link', false))) return;
      const r = await api('mcpLinkCreate'); if (!r.ok) { toast(r.error || 'Could not create the link.', true); return; }
      ASK.url = r.url; renderAsk({ active: true, created_at: new Date().toISOString(), last_used_at: null });
    } });
    const revoke = st.active ? el('button', { class: 'btn btn-danger', type: 'button', text: 'Turn off my link', onclick: async () => {
      if (!(await confirmDialog('Turn off your connector link?', el('p', { text: 'Claude will no longer be able to read the app for you until you create a new link.' }), 'Turn off', true))) return;
      const r = await api('mcpLinkRevoke'); if (!r.ok) { toast(r.error || 'Could not turn it off.', true); return; }
      ASK.url = ''; renderAsk({ active: false }); toast('Link turned off.');
    } }) : '';
    const step = (n, title, ...body) => el('li', {}, el('b', { text: title }), ...body);
    const examples = ['Which RFS SOs have waited more than 48 hours?', 'What is missing on SO 25845?', 'Summarize the open IR shop orders by stage.', 'What is still to arrive on BPO-003, and is anything late?', 'Which SOs are due in the next 14 days and not released?'].concat(state.role === 'admin' ? ['Which SOs failed the SO Review, and what needs correcting?'] : []);
    // Team / Enterprise plans: an Owner adds the connector address once; everyone connects by signing in with their app account
    const serverUrl = (/^https?:/.test(CFG.API_URL || '') ? CFG.API_URL : location.origin + (CFG.API_URL || '/api').replace(/\/api$/, '')).replace(/\/$/, '') + '/mcp';
    const copyBtn = (text) => el('button', { class: 'btn btn-sm', type: 'button', text: 'Copy', onclick: async () => { try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch (e) { toast('Select the address and press Ctrl+C.', true); } } });
    $('ask-body').replaceChildren(
      el('section', { class: 'card askcard' }, el('h3', { text: 'Company Claude plan (Team or Enterprise)' }),
        el('p', { class: 'muted small', text: 'On a company plan only an Owner can add connectors. The Owner does step 1 once; then everyone does step 2.' }),
        el('ol', { class: 'asksteps' },
          step(1, 'Owner, once: in claude.ai open Organization settings → Connectors → Add custom connector. Name it "CAMCO SO Tracking", paste this address and click Add (leave the advanced/OAuth fields empty):',
            el('div', { class: 'askrow' }, el('input', { type: 'text', readonly: true, value: serverUrl, 'aria-label': 'Connector address', onclick: (e) => e.target.select() }), copyBtn(serverUrl))),
          step(2, 'Everyone: in claude.ai open Settings → Connectors, find "CAMCO SO Tracking" and click Connect. Sign in with your SO-app email and password and click Allow.'),
          step(3, 'In a new chat, pick Claude Sonnet 5.5 in the model menu and make sure "CAMCO SO Tracking" is on in the tools (+) menu.'),
          step(4, 'Ask in plain words. Claude can only read: make changes here in the app.')),
        el('a', { class: 'btn btn-primary', href: 'https://claude.ai/new', target: '_blank', rel: 'noopener', text: 'Open claude.ai ↗' })),
      el('details', { class: 'card askcard' }, el('summary', {}, el('b', { text: 'Personal Claude plan (Free, Pro or Max): use a personal link instead' })),
        status, linkBox, el('div', { class: 'askrow' }, create, revoke),
        el('ol', { class: 'asksteps' },
          step(1, 'Create your link above and copy it.'),
          step(2, 'In claude.ai open Settings → Connectors → Add custom connector.'),
          step(3, 'Name it "CAMCO SO Tracking", paste the link as the URL and click Add. Leave the OAuth fields empty.'),
          step(4, 'In a new chat, pick Claude Sonnet 5.5 and turn on "CAMCO SO Tracking" in the tools (+) menu.'))),
      el('section', { class: 'card askcard' }, el('h3', { text: 'Try asking' }), el('ul', { class: 'askex' }, ...examples.map((q) => el('li', { text: q }))),
        el('p', { class: 'muted small', text: 'Claude sees what your account can see in this app' + (state.role === 'admin' ? ', including SO Review results' : '') + '. Questions use your own Claude plan; each lookup is logged in the app.' })));
  }
  $('nav-ask').onclick = openAsk;

  $('nav-soreview').onclick = openSoReview;
  $('sr-reload').onclick = loadSoReview;
  $('sr-run').onclick = async () => {
    const r = await api('srRun');
    toast(r.ok ? (r.queued ? 'Review requested: the review PC starts it within a few minutes.' : r.message) : (r.error || 'Could not request a review.'), !r.ok);
    if (r.ok) loadSoReview();
  };

  $('nav-sotracker').onclick = openSoTracker;
  $('st-reload').onclick = openSoTracker;

  window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
  $('btn-home').onclick = (e) => { e.preventDefault(); openDash(); };
  $('home-new').onclick = openNewForm;
  $('admin-new').onclick = openNewForm;
  $('admin-users').onclick = openUsers;
  $('users-back').onclick = () => goHome();
  $('home-find').addEventListener('submit', (e) => { e.preventDefault(); findSO($('home-find-input').value, $('home-msg')); });
  $('admin-find').addEventListener('submit', (e) => { e.preventDefault(); findSO($('admin-find-input').value, $('list-status')); });
  $('new-back').onclick = async () => { if (!(await leaveGuard())) return; goHome(); };
  $('new-submit').onclick = submitNew;
  // Enter in a field opens it (Ctrl+Enter in the notes box); no need to reach for the mouse
  $('new-form').addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing) return; const t = e.target;
    if (t.tagName === 'TEXTAREA' ? (e.ctrlKey || e.metaKey) : (t.tagName === 'INPUT' || t.tagName === 'SELECT')) { e.preventDefault(); submitNew(); } });
  $('new-form').addEventListener('submit', (e) => { e.preventDefault(); submitNew(); });
  // Ctrl+S saves the open SO
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's' || $('view-detail').hidden) return;
    e.preventDefault(); if (e.repeat || $('dlg').open || $('btn-save').disabled) return; $('btn-save').click(); });
  $('q').addEventListener('input', () => { clearTimeout(applyView.t); applyView.t = setTimeout(applyView, 150); });
  $('sort').addEventListener('change', (e) => { state.sort = e.target.value; applyView(); });
  const simplePref = true; // every user opens the same simple view; the toggle is per visit, never remembered
  setSimple(simplePref);
  $('btn-view').onclick = () => { setSimple(!state.simple); if (state.dash) applyView(); };
  $('incl-closed').addEventListener('change', () => { if (!$('incl-closed').checked && state.chip === '4.CLOSE') state.chip = 'all'; loadDashboard(); });
  $('pg-prev').onclick = () => { state.page--; renderTable(); };
  $('pg-next').onclick = () => { state.page++; renderTable(); };
  $('pg-size').onchange = (e) => { state.pageSize = +e.target.value; state.page = 0; renderTable(); };
  $('btn-refresh').onclick = async () => {
    if (!$('view-admin').hidden) return loadDashboard(true);
    if (!$('view-dash').hidden) return loadDash(true);
    if (!$('view-detail').hidden && state.current) {
      if (!(await leaveGuard())) return;
      const r = await api('get', { id: state.current.id });
      if (r.ok) { openRecord(r.record); toast('Reloaded from the sheet.'); } else toast(r.error || 'Could not reload.', true);
    }
  };
  $('btn-back').onclick = async () => { if (!(await leaveGuard())) return; goHome(); };
  $('btn-save').onclick = save;
  $('btn-discard').onclick = discard;
  $('btn-print').onclick = printSheet;
  $('btn-dup').onclick = () => { const r = state.current; if (r) duplicateSO(r.id); };
  $('btn-delete').onclick = () => { const r = state.current; if (r) deleteSO(r.id, norm(r.values.so_no) || norm(r.values.part_no)); };
  $('btn-signout').onclick = async () => { if (!(await leaveGuard())) return; signOut(); };
  $('btn-pw').onclick = async () => {
    const mk = (ph, ac) => el('input', { type: 'password', placeholder: ph, autocomplete: ac, 'aria-label': ph });
    const cur = mk('Current password', 'current-password'), n1 = mk('New password (min 8)', 'new-password'), n2 = mk('Repeat new password', 'new-password');
    const body = el('div', { class: 'pwform' }, cur, n1, n2);
    if (!(await confirmDialog('Change my password', body, 'Change password'))) return;
    if (n1.value !== n2.value) { toast('The two new passwords do not match.', true); return; }
    const r = await api('changePassword', { current: cur.value, next: n1.value });
    if (!r.ok) { toast(r.error || 'Could not change the password.', true); return; }
    toast('Password changed.');
  };

  (async function init() {
    show('view-loading');
    const t = store('tok');
    if (t) { state.token = t; await start(); } else await showLogin('');
  })();
})();
