// Fixes from the December 2026 audit
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../backend/Core.js');
const Calc = require('../backend/Calc.js');
const L = require('../backend/Lifecycle.js');
const O = require('../backend/OAuth.js');

const T = '2026-12-11';
const ctx = (steel) => ({ stockByPart: () => null, steelByPart: (k) => (steel || {})[k] || null });

test('numbers written with a leading dot (.75) are numbers', () => {
  const qty = Core.FIELDS.find((f) => f.key === 'so_qty');
  assert.equal(Core.validateValue(qty, '.5').ok, true);
  const steel = { P1: { steelType: '1018 CF', routerBarSize: '.75 RD', qtyPerBar: '10', barLen: '12' } };
  const a = Calc.calcOne('req_lbs', { part_no: 'P1', so_qty: '100', material_code: '.75 RD 1018 CF', bar_type: 'RD' }, ctx(steel)).display;
  const b = Calc.calcOne('req_lbs', { part_no: 'P1', so_qty: '100', material_code: '0.75 RD 1018 CF', bar_type: 'RD' }, ctx(steel)).display;
  assert.equal(a, b, '.75 and 0.75 give the same pounds');
  assert.notEqual(a, '#VALUE!');
});

test('SO QTY must be more than 0', () => {
  const qty = Core.FIELDS.find((f) => f.key === 'so_qty');
  assert.equal(Core.validateValue(qty, '-5').ok, false);
  assert.equal(Core.validateValue(qty, '0').ok, false);
  assert.equal(Core.validateValue(qty, '1,200').ok, true);
});

test('SO REQUIRED? back from NO reopens a record it had closed', () => {
  const plan = (v, ch) => Core.planUpdate({ version: 'v', values: v, formulaLocked: [] }, 'v', ch);
  const st = (p) => (p.writes.find((w) => w.key === 'status') || {}).value;
  assert.equal(st(plan({ status: '4.CLOSE', so_required: 'NO', so_no: '' }, { so_required: 'YES' })), '1. ANALYSIS');
  assert.equal(st(plan({ status: '4.CLOSE', so_required: 'NO', so_no: '25990' }, { so_required: 'YES' })), '3.OPEN');
  assert.equal(st(plan({ status: '4.CLOSE', so_required: 'NO', so_no: '' }, { so_required: 'YES', status: '2.RFS' })), '2.RFS', 'an explicit status wins');
  assert.equal(st(plan({ status: '4.CLOSE', so_required: 'NO', so_close_date: '2026-12-01' }, { so_required: 'YES' })), undefined, 'a real close (close date) stays closed');
});

test('material that already arrived late is information, not an open risk', () => {
  const r = L.describe({ status: '3.OPEN', so_no: '25990', part_no: 'P', customer: 'C', so_qty: '10', due_date: '2027-03-01', steel_type: 'x', router_bar_size: 'x', qty_per_bar: '1',
    po_no_1: 'PO1', po_approve_date: '2026-11-01', ack_status: 'RECEIVED', mat_required_date: '2026-11-20', mat_receive_date_stockroom: '2026-11-21' }, T);
  assert.equal(r.matStatus, 'Received Late');
  assert.ok(!r.reasons.some((x) => x.level === 'crit' && /Material is late/.test(x.text)));
  assert.ok(r.reasons.some((x) => /arrived after it was needed/.test(x.text)));
});

test('an SO in 2.RFS counts as requested even without the request date', () => {
  const r = L.describe({ status: '2.RFS', part_no: 'P', customer: 'C', so_qty: '10', due_date: '2027-03-01' }, T);
  assert.ok(r.stage >= 6, 'past "request the SO": ' + r.next);
});

test('a refresh token works once, even when two refreshes race', async () => {
  const tokens = new Map();
  const store = {
    saveToken: async (h, rec) => { tokens.set(h, { ...rec }); }, getToken: async (h) => tokens.get(h) || null,
    revokeToken: async (h) => { const t = tokens.get(h); if (!t || t.revoked_at) return false; t.revoked_at = new Date().toISOString(); return true; }
  };
  const h = await (async (s) => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); })('rt1');
  tokens.set(h, { kind: 'refresh', client_id: 'c', email: 'a@b.c', expires_at: new Date(Date.now() + 1e7).toISOString(), revoked_at: null });
  const cfg = { now: () => Date.now(), accessTtlSec: 60, refreshTtlSec: 600 };
  const [a, b] = await Promise.all([O.token({ grant_type: 'refresh_token', refresh_token: 'rt1' }, store, cfg), O.token({ grant_type: 'refresh_token', refresh_token: 'rt1' }, store, cfg)]);
  const okN = [a, b].filter((x) => x.status === 200 || (x.body && x.body.access_token) || x.access_token).length;
  assert.equal(okN, 1, JSON.stringify([a, b]).slice(0, 300));
});
