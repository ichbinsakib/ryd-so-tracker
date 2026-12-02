// Claude connector (MCP): protocol handshake, tool list per role, read-only tools on sample data.
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../backend/Core.js');
const Service = require('../backend/Service.js');
const Mcp = require('../backend/Mcp.js');
const { FakeSheet, makeRow } = require('./fakeSheet.js');

const sheet = new FakeSheet([
  makeRow(3, 'a', { status: '2.RFS', part_no: 'P1', so_no: '25001', customer: 'RAYMOND', so_qty: 100, due_date: '2026-11-01' }),
  makeRow(4, 'b', { status: '3.OPEN', part_no: 'P2', so_no: '25002', customer: 'IR', so_qty: 50, due_date: '2027-03-01' }),
  makeRow(5, 'c', { status: '4.CLOSE', part_no: 'P3', so_no: '25003', customer: 'RAYMOND', so_qty: 10, so_close_date: '2026-10-01' })
]);
const now = Date.parse('2026-12-02T12:00:00Z');
const since = { 'a': '2026-11-29T12:00:00Z', 'b': '2026-12-02T06:00:00Z' };   // 72 h and 6 h in status
const ctx = (role) => ({
  role, email: 'x@camco.com', now, fields: Core.FIELDS,
  data: {
    orders: async () => Service.handle(sheet, { idToken: 'tok-admin', action: 'dashboard', includeClosed: true, today: '2026-12-02' }).rows.map((r) => Object.assign({}, r, { statusSince: since[r.id] || null })),
    order: async (so) => { const r = Service.handle(sheet, { idToken: 'tok-admin', action: 'findSO', so_no: so }); return r.ok ? r.records[0] : null; },
    subcon: async () => ({ lines: [{ order_ref: 'SUB-1', bpo_no: 'BPO-001', part_no: 'CHN-1', so_no: '', po_no: '130001', vendor: 'V', qty: 10, remaining: 10, open: true, stage: 'Quotation', reasons: [] }] }),
    review: async () => ({ items: [{ so_no: '25001', result: 'FAIL', release_status: 'NOT FOUND', review: { docs_found: 5, docs_required: 5, discrepancies: [{ field: 'Due date', app: '2026-11-01', docs: [{ doc: 'Traveler', value: '2026-11-15' }], fix: 'Correct the due date' }] } }] })
  }
});
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });
const call = async (name, args, role = 'editor') => {
  const r = await Mcp.handle(rpc('tools/call', { name, arguments: args }), ctx(role));
  return { raw: r, data: r.result && r.result.structuredContent };
};

test('handshake: initialize, notifications, ping, unknown method', async () => {
  const i = await Mcp.handle(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-ai' } }), ctx('viewer'));
  assert.equal(i.result.protocolVersion, '2025-06-18');
  assert.ok(i.result.capabilities.tools); assert.equal(i.result.serverInfo.name, 'camco-so-tracking'); assert.ok(i.result.instructions.includes('Read-only'));
  assert.equal((await Mcp.handle(rpc('initialize', { protocolVersion: '1999-01-01' }), ctx('viewer'))).result.protocolVersion, Mcp.VERSIONS[0]);
  assert.equal(await Mcp.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx('viewer')), null);
  assert.deepEqual((await Mcp.handle(rpc('ping'), ctx('viewer'))).result, {});
  assert.equal((await Mcp.handle(rpc('nope'), ctx('viewer'))).error.code, -32601);
});

test('tools are read-only; SO Review only for admins', async () => {
  const names = (role) => Mcp.tools(role).map((t) => t.name);
  assert.ok(!names('editor').includes('so_review_results') && !names('viewer').includes('so_review_results'));
  assert.ok(names('admin').includes('so_review_results'));
  Mcp.tools('admin').forEach((t) => assert.equal(t.annotations.readOnlyHint, true, t.name));
  const denied = await Mcp.handle(rpc('tools/call', { name: 'so_review_results', arguments: {} }), ctx('editor'));
  assert.equal(denied.error.code, -32602, 'a non-admin cannot call it even by name');
});

test('find_shop_orders: open only by default, filters by status, customer, hours in status, overdue', async () => {
  assert.deepEqual((await call('find_shop_orders', {})).data.rows.map((r) => r.so_no).sort(), ['25001', '25002']);
  assert.equal((await call('find_shop_orders', { include_closed: true })).data.total_matching, 3);
  assert.deepEqual((await call('find_shop_orders', { status: '2.RFS' })).data.rows.map((r) => r.so_no), ['25001']);
  assert.deepEqual((await call('find_shop_orders', { customer: 'Ingersoll Rand' })).data.rows.map((r) => r.so_no), ['25002']);
  const w = (await call('find_shop_orders', { waiting_in_status_over_hours: 48 })).data;
  assert.deepEqual(w.rows.map((r) => r.so_no), ['25001']); assert.equal(w.rows[0].hours_in_status, 72);
  assert.deepEqual((await call('find_shop_orders', { overdue_only: true })).data.rows.map((r) => r.so_no), ['25001']);
  assert.deepEqual((await call('find_shop_orders', { text: 'p2' })).data.rows.map((r) => r.so_no), ['25002']);
});

test('get_shop_order: labelled fields, lifecycle and missing fields; not found is reported', async () => {
  const d = (await call('get_shop_order', { so_no: '25001' })).data;
  assert.equal(d.found, true); const o = d.orders[0];
  assert.equal(o.fields['PART #'], 'P1'); assert.equal(o.lifecycle.status, '2.RFS'); assert.ok(o.missing_fields.length > 0 && o.missing_fields.includes('PO #'));
  assert.equal((await call('get_shop_order', { so_no: '99999' })).data.found, false);
  assert.equal((await call('get_shop_order', { part_no: 'P2' })).data.orders[0].so_no, '25002');
});

test('summary, subcontract and admin SO Review', async () => {
  const s = (await call('shop_order_summary', {})).data;
  assert.equal(s.open_sos, 2); assert.equal(s.waiting_in_status['2.RFS'].over_48h, 1); assert.equal(s.overdue, 1);
  assert.equal((await call('shop_order_summary', { customer: 'IR' })).data.open_sos, 1);
  assert.equal((await call('find_subcontract_orders', { bpo_no: 'bpo-001' })).data.lines[0].order_ref, 'SUB-1');
  const r = (await call('so_review_results', { result: 'FAIL' }, 'admin')).data;
  assert.equal(r.items[0].discrepancies[0].field, 'Due date');
});
