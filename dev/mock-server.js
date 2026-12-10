// LOCAL DEVELOPMENT ONLY. Serves ./frontend and an /api endpoint backed by an in-memory fake sheet
// with SYNTHETIC data, using the exact same Service/Core code as the real Apps Script backend.
// It is not connected to Google Sheets and must never be deployed.
const http = require('http');
const fs = require('fs');
const path = require('path');
const Service = require('../backend/Service.js');
const { FakeSheet, makeRow } = require('../tests/fakeSheet.js');

const statuses = ['1. ANALYSIS', '3.OPEN', '4.CLOSE', '5.HOLD', '1.ANR', '2.RFS'];
const customers = ['ACME', 'GLOBEX', 'INITECH', 'UMBRELLA'];
const champs = ['ALPHA', 'BRAVO', 'CHARLIE'];
const iso = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const rows = [];
for (let i = 0; i < 180; i++) {
  rows.push(makeRow(3 + i, 'id-' + (i + 1), {
    status: statuses[i % 6], champion: champs[i % 3], customer: customers[i % 4],
    part_no: i % 17 === 0 ? '00' + (1000 + i) : '10' + (10000 + i * 7), so_qty: 50 + i * 3,
    due_date: iso((i * 5) % 45 - 15), mat_quote_request_date: i % 4 === 1 ? iso(-5) : '', quote_receive_date: i % 4 === 2 ? iso(-2) : '', quote_received: i % 4 === 2 ? 'yes' : '', mat_receive_date_stockroom: i % 6 === 0 ? iso(-1) : '',
    so_no: i % 25 === 0 ? '' : 25000 + i, so_type: ['STANDARD', 'REPAIR', 'ROUGH'][i % 3], kanban_or_po: i % 2 ? 'PO' : 'KANBAN',
    notes: i % 5 === 0 ? 'Stock-' + i + ' weeks' : '', req_mat_quote: i % 2 ? 'YES' : 'NO', po_receive_date: i % 13 === 0 ? 'req.form' : '2026-09-' + String(1 + (i % 28)).padStart(2, '0'),
    part_price: ' $ ' + ((i % 9) + 1.5).toFixed(2) + ' ', so_release_status_bar: ((i * 7) % 101) + '%', mat_status_bar: [0, 18, 45, 73, 100][i % 5] + '%', steel_type: i % 6 === 0 ? '-' : '.625 OD x .120 WA A513 TP5 RD TUBING', router_bar_size: i % 6 === 0 ? '-' : "12' BAR", qty_per_bar: i % 6 === 0 ? '-' : (i % 4 === 1 ? '0' : String(20 + i)), total_price_quote: i % 7 === 0 ? 398 : ''
  }, i % 7 === 0 ? { total_price_quote: '=275*7.53' } : {}));
}
for (let n = 183; n <= 195; n++) rows.push(makeRow(n, '', {}));   // pre-formatted free rows, like the real sheet
const sheet = new FakeSheet(rows);
// a fake status clock (the database keeps status_since): row n entered its status (n * 7) % 72 hours ago
const readCols = sheet.readColumns.bind(sheet);
sheet.readColumns = (idx, disp) => readCols(idx, disp).map((r) => Object.assign(r, { since: new Date(Date.now() - ((r.rowNumber * 7) % 72) * 3600000).toISOString() }));
const root = path.join(__dirname, '..', 'frontend');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

// Synthetic subcontractor orders so the Subcontractor screens can be tried without Supabase.
const Sub = require('../backend/Subcon.js');
const scLines = [
  { id: 's1', part_no: 'CHN-100', revision: 'B', qty: 200, priority: 'NORMAL', sub_required: 'YES', so_required: 'YES', required_date: iso(60), ms: {}, exp: {} },
  { id: 's2', part_no: 'CHN-210', qty: 500, priority: 'HIGH', sub_required: 'YES', so_required: 'YES', required_date: iso(50), team_member: 'Li Wei', ms: { rfq: iso(-9) }, exp: {}, last_update: iso(-5) },
  { id: 's3', part_no: 'CHN-300', qty: 80, priority: 'NORMAL', sub_required: 'YES', so_required: 'YES', team_member: 'Li Wei', ms: { rfq: iso(-20), quote_received: iso(-12), quote_to_rich: iso(-10) }, exp: {}, review_status: 'IN REVIEW', required_date: iso(70) },
  { id: 's4', part_no: 'CHN-410', qty: 300, so_no: 'S5001', po_no: 'PO-77', priority: 'NORMAL', sub_required: 'YES', so_required: 'YES', required_date: iso(30), ms: { rfq: iso(-60), quote_received: iso(-52), quote_to_rich: iso(-50), quote_approved: iso(-46), so_requested: iso(-45), so_costing: iso(-44), so_received: iso(-40), po_prep_start: iso(-39), po_created: iso(-37), po_sent_approval: iso(-36), po_approved: iso(-35), po_to_vendor: iso(-34), ack: iso(-32), production_start: iso(-28) }, exp: { exp_prod: iso(-3), exp_arrival: iso(32) }, orig: { exp_prod: iso(-10) }, last_update: iso(-2) },
  { id: 's5', part_no: 'CHN-520', qty: 120, so_no: 'S5002', po_no: 'PO-78', priority: 'NORMAL', sub_required: 'YES', so_required: 'YES', ms: { rfq: iso(-90), quote_received: iso(-80), quote_approved: iso(-75), so_requested: iso(-74), so_received: iso(-70), po_created: iso(-66), po_approved: iso(-64), po_to_vendor: iso(-63), production_start: iso(-55), ready_to_ship: iso(-20), vendor_ship: iso(-15), received_camco: iso(-3) }, exp: {} }
].map((l) => Object.assign({ bpo_no: '', batch: '', so_no: '', po_no: '', ryd_part: '', description: '', owner: '', team_member: '', comm_ref: '', decision_note: '', review_status: '', blocker_type: '', blocker: '', next_action: '', delay_reason: '', note: '', escalated: false, closed: false, qty_shipped: 0, qty_received: 0, qty_hold: 0, qty_rejected: 0, qty_stocked: 0, sent_date: null, customer_due_date: null, next_action_date: null, revised_date: null, last_update: null, orig: {}, exp: {} }, l));
['BPO-001', 'BPO-001', 'BPO-002', 'BPO-003', 'BPO-003'].forEach((b, i) => { Object.assign(scLines[i], { bpo_no: b, batch: 'A', vendor: i < 3 ? 'Ningbo Precision' : 'Shenzhen Metal', ryd_part: 'RYD-' + (900 + i), description: i % 2 ? 'Bracket, machined' : '' }); });
// Price Increase Tracking stub: the real rows from the work mailbox (dev/price-updates-seed.json); admin only like the real API.
const puRows = require('./price-updates-seed.json').map((r, i) => Object.assign({ id: '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0') }, r));
function puMock(rq) {
  if (rq.action === 'puList') return ['tok-admin', 'tok-editor', 'tok-viewer'].includes(rq.idToken) ? { ok: true, rows: puRows } : { ok: false, code: 'FORBIDDEN', error: 'You are not allowed to use this app.' };
  if (rq.idToken !== 'tok-admin') return { ok: false, code: 'FORBIDDEN', error: String(rq.action).startsWith('pu') ? 'Only an admin can change Price Increase Tracking.' : 'Only an admin can use SO Review.' };
  // SO Review: reviews built from the made-up test documents (agent/test/fixtures.js), no PDFs or network needed
  if (rq.action === 'srList') return srMock();
  if (rq.action === 'srHistory') { const it = srMock().items.find((x) => x.so_no === rq.so_no); return { ok: true, history: it && it.review ? [Object.assign({ reviewed_at: it.reviewed_at }, it.review)] : [] }; }
  if (rq.action === 'srRun' || rq.action === 'srConfirm') return { ok: true, queued: true };
  if (rq.action === 'puAdd') { if (!rq.part_no) return { ok: false, code: 'INVALID', error: 'Please fix the highlighted fields.', fieldErrors: { part_no: 'Enter the part number.' } }; const row = { id: '00000000-0000-4000-8000-' + String(puRows.length + 100).padStart(12, '0'), orig_new_price: null, revised_date: null, reply_date: null, implemented: null, source_date: null, history: [] }; ['part_no', 'sent_by', 'sent_date', 'effective_date', 'reply', 'reply_date', 'source_subject', 'notes'].forEach((k) => { row[k] = rq[k] === '' || rq[k] === undefined ? (k === 'reply' ? 'none' : null) : rq[k]; }); ['prev_price', 'new_price'].forEach((k) => { row[k] = rq[k] === '' || rq[k] === undefined ? null : Number(rq[k]); }); puRows.push(row); return { ok: true, id: row.id }; }
  if (rq.action === 'puDelete') { const i = puRows.findIndex((x) => x.id === rq.id); if (i >= 0) puRows.splice(i, 1); return { ok: true }; }
  if (rq.action === 'puSet') { const r = puRows.find((x) => x.id === rq.id); if (!r) return { ok: false, code: 'BAD_REQUEST', error: 'Missing record.' }; ['part_no', 'sent_by', 'sent_date', 'effective_date', 'reply', 'reply_date', 'source_subject', 'notes', 'implemented'].forEach((k) => { if (rq[k] !== undefined) r[k] = rq[k] === '' ? null : rq[k]; }); ['prev_price', 'new_price'].forEach((k) => { if (rq[k] !== undefined) r[k] = rq[k] === '' ? null : Number(rq[k]); }); return { ok: true }; }
  return { ok: false, code: 'BAD_REQUEST', error: 'Unknown action.' };
}
// Rich's Tracker: snapshots kept in memory, checked by the same backend/Rich.js as production
const Rich = require('../backend/Rich.js');
let richSnap = null;
function rtMock(rq) {
  if (rq.idToken !== 'tok-admin') return { ok: false, code: 'FORBIDDEN', error: 'Only an admin can see or copy Rich\'s tracker.' };
  if (rq.action === 'rtUpload') { const c = Rich.clean(rq.snapshot); if (!c.ok) return { ok: false, code: 'INVALID', error: c.error }; richSnap = { snap: c.snap, counts: c.counts, dataAt: c.snap.dataAt, uploadedBy: 'admin@example.com', uploadedAt: new Date().toISOString() }; return { ok: true, counts: c.counts }; }
  if (!richSnap) return { ok: true, empty: true, canCopy: true };
  return Object.assign({ ok: true, canCopy: true }, richSnap);
}
// SO Tracker stub: a tiny self-contained page (scripts allowed in the sandbox; same-origin access is not).
function stMock(rq) {
  if (rq.action === 'stUpload') return { ok: false, code: 'FORBIDDEN', error: 'This account may not upload the SO Tracker.' };
  if (rq.idToken !== 'tok-admin') return { ok: false, code: 'FORBIDDEN', error: 'Only an admin can see the SO Tracker.' };
  if (rq.summary === true) return { ok: true, run_at: '11/11/2026 7:00 AM', uploaded_at: new Date().toISOString(), counts: { 'OPEN SO': 12, 'URGENT REVIEW REQUIRED': 13, 'MONITOR': 52, 'DO NOT OPEN SO': 247 }, parts: 324 };
  const html = '<!doctype html><html><head><meta charset="utf-8"><title>SO Tracker</title><style>body{font:14px system-ui;margin:16px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style></head><body>'
    + '<h2>SO Tracker (mock)</h2><p id="t"></p><table><tr><th>Part</th><th>Decision</th><th>Qty</th></tr><tr><td>1017785</td><td>OPEN SO</td><td>1190</td></tr><tr><td>1313323</td><td>URGENT REVIEW REQUIRED</td><td>216</td></tr></table>'
    + '<script>var c;try{c=document.cookie;}catch(e){c="blocked";}var p;try{p=String(parent.document.title);}catch(e){p="blocked";}document.getElementById("t").textContent="Script ran. Parent access: "+p+". Cookies: "+c+".";</' + 'script></body></html>';
  return { ok: true, run_at: '11/11/2026 7:00 AM', uploaded_at: new Date().toISOString(), counts: { 'OPEN SO': 1, 'URGENT REVIEW REQUIRED': 1 }, parts: 2, html };
}
const scEvents = [];
function scMock(rq) {
  const today = rq.today || iso(0);
  if (rq.action === 'scList') return Object.assign({ ok: true, today, role: 'admin', milestones: Sub.MILESTONES, expected: Sub.EXPECTED, stages: Sub.STAGES, sectionDefs: Sub.SECTIONS, decisions: Sub.DECISIONS, reviewStatuses: Sub.REVIEW_STATUSES, priorities: Sub.PRIORITIES, blockers: Sub.BLOCKERS, updateKinds: Sub.UPDATE_KINDS, cfg: Sub.CFG, boardStages: Sub.BOARD, boardSaved: true }, Sub.build(scLines, today, undefined, scEvents));
  if (rq.action === 'scUpdates') return { ok: true, updates: [] };
  if (rq.action === 'scBpoLog') return { ok: true, updates: [], events: scEvents.filter((e) => e.bpo_no === rq.bpo_no && e.batch === rq.batch).slice().reverse() };
  if (rq.action === 'scMoveBpo') {
    const card = Sub.boardOf(Sub.build(scLines, today, undefined, scEvents).lines, scEvents, today).find((c) => c.bpo_no === rq.bpo_no && c.batch === rq.batch);
    const def = Sub.BOARD.find((s) => s.key === rq.to); let applied = '';
    if (rq.apply && def && def.ms) scLines.filter((l) => l.bpo_no === rq.bpo_no && l.batch === rq.batch).forEach((l) => { if (!l.ms[def.ms]) l.ms[def.ms] = rq.date || today; });
    scEvents.push({ id: 'e' + scEvents.length, bpo_no: rq.bpo_no, batch: rq.batch, at: new Date().toISOString(), event_date: rq.date || today, by_user: 'mock', kind: 'MOVE', from_stage: card.stage, to_stage: rq.to, text: rq.note || '', applied });
    return { ok: true, from: card.stage, to: rq.to, applied };
  }
  if (rq.action === 'scBpoNote') { scEvents.push({ id: 'e' + scEvents.length, bpo_no: rq.bpo_no, batch: rq.batch, at: new Date().toISOString(), event_date: rq.date || today, by_user: 'mock', kind: rq.kind, from_stage: '', to_stage: '', text: rq.note, applied: '' }); return { ok: true }; }
  if (rq.action === 'scSaveLine') { const c = Sub.cleanLine(rq.line || {}); if (!c.ok) return { ok: false, code: 'INVALID', error: 'Please fix the highlighted fields.', fieldErrors: c.errors }; const i = scLines.findIndex((l) => l.id === rq.line.id); if (i >= 0) Object.assign(scLines[i], c.value); else scLines.push(Object.assign({ id: 's' + (scLines.length + 1), orig: {} }, c.value)); return { ok: true }; }
  if (rq.action === 'scImportTemplate') {
    const problems = [], plan = [], seen = new Set();
    (rq.rows || []).forEach((row, i) => {
      const inc = Sub.fromTemplateRow(row); if (!inc.part_no && !inc.order_ref && !inc.po_no && !Object.keys(inc.ms).length) return;
      const ref = String(inc.order_ref || '').trim().toUpperCase(); const ex = ref ? scLines.find((l) => String(l.order_ref || '').toUpperCase() === ref) : undefined;
      const key = ex ? ex.id : (ref || 'new' + i); if (seen.has(key)) { problems.push('Row ' + (row.__row || i + 2) + ': appears twice.'); return; } seen.add(key);
      const c = Sub.cleanLine(Sub.mergeLine(ex || null, inc)); if (!c.ok) { problems.push('Row ' + (row.__row || i + 2) + ' (' + (ref || inc.part_no || '?') + '): ' + Object.values(c.errors).join(' ')); return; }
      plan.push({ ex, value: c.value, row: 'Row ' + (row.__row || i + 2) });
    });
    const adds = plan.filter((p) => !p.ex), upds = plan.filter((p) => p.ex);
    const preview = plan.slice(0, 8).map((p) => ({ row: p.row, ref: p.value.order_ref || (p.ex && p.ex.order_ref) || '', part: p.value.part_no, action: p.ex ? 'update' : 'new' }));
    if (rq.dryRun) return { ok: true, dryRun: true, added: adds.length, updated: upds.length, unchanged: 0, problems, problemCount: problems.length, preview };
    adds.forEach((p) => scLines.push(Object.assign({ id: 's' + (scLines.length + 1), orig: {}, order_ref: p.value.order_ref || 'SUB-' + String(scLines.length + 1).padStart(4, '0') }, p.value)));
    upds.forEach((p) => Object.assign(p.ex, p.value));
    return { ok: true, added: adds.length, updated: upds.length, unchanged: 0, problems, problemCount: problems.length };
  }
  return { ok: false, code: 'BAD_REQUEST', error: 'Not available in the mock.' };
}

// Claude connector stub: same protocol module as production, on the synthetic sheet (any role from the link: /mcp/<64 hex>)
const mockLinks = new Map();   // token -> role
// Claude connector sign-in stub: the production OAuth module with in-memory storage (issuer = this mock server)
const OAuthMod = require('../backend/OAuth.js');
const mockBase = 'http://127.0.0.1:' + (Number(process.env.PORT) || 5173);
const oauthCfg = { issuer: mockBase, authorizeUrl: mockBase + '/oauth.html', tokenUrl: mockBase + '/oauth/token', registerUrl: mockBase + '/oauth/register',
  resource: mockBase + '/mcp', resourceMetadataUrl: mockBase + '/.well-known/oauth-protected-resource', now: () => Date.now() };
const oauthMem = { clients: new Map(), codes: new Map(), tokens: new Map() };
const oauthStore = {
  saveClient: async (c) => { oauthMem.clients.set(c.client_id, c); }, getClient: async (id) => oauthMem.clients.get(id) || null,
  saveCode: async (h, r) => { oauthMem.codes.set(h, Object.assign({ used: false }, r)); },
  takeCode: async (h) => { const r = oauthMem.codes.get(h); if (!r || r.used) return null; r.used = true; return r; },
  saveToken: async (h, r) => { oauthMem.tokens.set(h, r); }, getToken: async (h) => oauthMem.tokens.get(h) || null,
  revokeToken: async (h) => { const t = oauthMem.tokens.get(h); if (t) t.revoked_at = new Date().toISOString(); }
};
const mockRoleOf = (email) => (/^admin/.test(email) ? 'admin' : /^viewer/.test(email) ? 'viewer' : 'editor');
function sendJson(res, status, obj, extra) { res.writeHead(status, Object.assign({ 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, extra || {})); res.end(JSON.stringify(obj)); }
function oauthMock(req, res, url) {
  if (url.startsWith('/.well-known/oauth-protected-resource')) return sendJson(res, 200, OAuthMod.protectedResourceMetadata(oauthCfg));
  if (url.startsWith('/.well-known/oauth-authorization-server') || url.startsWith('/.well-known/openid-configuration')) return sendJson(res, 200, OAuthMod.authorizationServerMetadata(oauthCfg));
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', async () => {
    const p = (req.headers['content-type'] || '').includes('json') ? JSON.parse(body || '{}') : Object.fromEntries(new URLSearchParams(body));
    const r = url.startsWith('/oauth/register') ? await OAuthMod.register(p, oauthStore) : await OAuthMod.token(p, oauthStore, oauthCfg);
    sendJson(res, r.status, r.body);
  });
}
function mcpMock(req, res, token, signedInRole) {
  if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); return res.end(); }
  const role = signedInRole || mockLinks.get(token);
  if (!role) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'This connector link is not valid any more.' } })); }
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', async () => {
    const Mcp = require('../backend/Mcp.js'), Core = require('../backend/Core.js');
    const today = new Date().toISOString().slice(0, 10), tok = role === 'admin' ? 'tok-admin' : 'tok-editor';
    const ctx = { role, email: role + '@example.com', today, now: Date.now(), fields: Core.FIELDS, data: {
      orders: async () => Service.handle(sheet, { idToken: 'tok-admin', action: 'dashboard', includeClosed: true, today, fresh: true }).rows,
      order: async (so) => { const r = Service.handle(sheet, { idToken: tok, action: 'findSO', so_no: so }); return r.ok ? r.records[0] : null; },
      subcon: async () => Sub.build(scLines, today, undefined, scEvents),
      review: async () => srMock() } };
    let out; try { out = await Mcp.handle(JSON.parse(body), ctx); } catch (e) { out = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
    if (out === null) { res.writeHead(202); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
  });
}

http.createServer((req, res) => {
  const mcp = req.url.match(/^\/mcp\/([0-9a-f]{64})\/?$/);
  if (mcp) return mcpMock(req, res, mcp[1]);
  if (/^\/\.well-known\//.test(req.url) || /^\/oauth\/(register|token)/.test(req.url)) return oauthMock(req, res, req.url);
  if (/^\/mcp\/?$/.test(req.url)) {   // signed-in connector: Authorization: Bearer <access token>
    OAuthMod.verifyAccess(req.headers.authorization, oauthStore, oauthCfg).then((email) => {
      if (!email) return sendJson(res, 401, { error: 'invalid_token' }, { 'WWW-Authenticate': OAuthMod.challengeHeader(oauthCfg) });
      mcpMock(req, res, null, mockRoleOf(email));
    });
    return;
  }
  if (req.method === 'POST' && req.url === '/api') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      let out;
      try {
        const rq = JSON.parse(body);
        // connector sign-in page: mock login (any password; email starting admin/viewer picks the role) and the OAuth approval
        if (rq.action === 'login') { const em = String(rq.email || '').toLowerCase(); sendJson(res, 200, em ? { ok: true, token: 'tok-' + mockRoleOf(em), email: em } : { ok: false, error: 'Enter your email and password.' }); return; }
        if (rq.action === 'logout') { sendJson(res, 200, { ok: true }); return; }
        if (rq.action === 'oauthDescribe') { OAuthMod.describe(rq.request || {}, oauthStore).then((d) => sendJson(res, 200, d)); return; }
        if (rq.action === 'oauthApprove') {
          const p = rq.request || {};
          if (rq.deny === true) { OAuthMod.describe(p, oauthStore).then((d) => sendJson(res, 200, d.ok ? { ok: true, redirect: OAuthMod.denyRedirect(p) } : d)); return; }
          const role = rq.idToken === 'tok-admin' ? 'admin' : rq.idToken === 'tok-viewer' ? 'viewer' : rq.idToken === 'tok-editor' ? 'editor' : null;
          if (!role) { sendJson(res, 200, { ok: false, code: 'UNAUTHENTICATED', error: 'Please sign in.' }); return; }
          OAuthMod.approve(p, role + '@example.com', oauthStore, oauthCfg).then((r) => sendJson(res, 200, r.ok ? r : { ok: false, error: r.error })); return;
        }
        if (String(rq.action || '').startsWith('mcpLink')) {   // Ask Claude page: links point at this mock server
          const role = rq.idToken === 'tok-admin' ? 'admin' : rq.idToken === 'tok-viewer' ? 'viewer' : 'editor';
          if (rq.action === 'mcpLinkCreate') { const t = require('crypto').randomBytes(32).toString('hex'); mockLinks.set(t, role); out = { ok: true, url: 'http://127.0.0.1:' + (Number(process.env.PORT) || 5173) + '/mcp/' + t }; }
          else if (rq.action === 'mcpLinkRevoke') { mockLinks.clear(); out = { ok: true, active: false }; }
          else out = { ok: true, active: mockLinks.size > 0, created_at: null, last_used_at: null };
          res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(out));
        }
        out = rq.action === 'rtGet' || rq.action === 'rtUpload' ? rtMock(rq) : rq.action === 'stGet' || rq.action === 'stUpload' ? stMock(rq) : (String(rq.action || '').startsWith('pu') || String(rq.action || '').startsWith('sr')) ? puMock(rq) : String(rq.action || '').startsWith('sc') ? scMock(rq) : Service.handle(sheet, rq);
      } catch (e) { out = { ok: false, code: 'BAD_REQUEST', error: 'Bad JSON' }; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
    });
    return;
  }
  const f = path.join(root, req.url === '/' ? 'index.html' : path.normalize(req.url.split('?')[0]).replace(/^(\.\.[\\/])+/, ''));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(Number(process.env.PORT) || 5173, '127.0.0.1', () => console.log('DEV MOCK (synthetic data) on http://127.0.0.1:' + (Number(process.env.PORT) || 5173)));

// ---- SO Review mock data
function srMock() {
  const D = require('../agent/so-docs.js'), F = require('../agent/test/fixtures.js');
  const cases = [['90001', {}], ['90002', { cost: '1.95' }], ['90003', { steel: '1 RD 1018 CF', grade: '1018' }], ['90004', {}, ['router']], ['90005', { due: '01/15/2027' }], ['90007', {}]];
  const now = new Date().toISOString();
  const items = cases.map(([so, chg, drop]) => {
    const v = Object.assign({}, F.BASE, { so }, chg);
    const files = [['router', F.router], ['traveler', F.traveler], ['materialPo', F.materialPo], ['supplier', F.supplier], ['print', () => '']].filter(([k]) => !(drop || []).includes(k)).map(([k, fn]) => ({ name: so + ' ' + k + '.pdf', kind: k, text: fn(v), readable: true }));
    const r = D.reviewSo(so, files, F.record(Object.assign({}, F.BASE, { so })));
    r.release = so === '90007' ? { status: 'POSSIBLE', subject: 'Re: RELEASE SO#' + so, sender: 'Charlotte Hamblin', date: now, evidence: 'yes', ref: 'mock' } : { status: 'NOT FOUND', evidence: 'Release requested; no reply from Charlotte or Jay yet' };
    return { so_no: so, customer_folder: 'RAYMOND', folder_path: '//server/SO RELEASE STATUS/RAYMOND/NEED TO RELEASE/' + so, folder_state: 'NEED TO RELEASE', result: r.result, release_status: r.release.status, needs_attention: false, reviewed_at: now, review: r };
  });
  return { ok: true, items, moves: [{ moved_at: now, so_no: '90006', to_path: '//server/SO RELEASE STATUS/RAYMOND/RELEASED/90006', moved_by: 'agent', reason: 'Release email from Charlotte Hamblin: Released.' }], requests: [], agent: { at: now, durationSec: 42, agent: 'so-review-agent 1.0 @ MOCK-PC', errors: [] } };
}
