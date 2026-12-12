const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../backend/Core.js');
const Calc = require('../backend/Calc.js');
const L = require('../backend/Lifecycle.js');

const T = '2026-12-09';
const ctx = (steel) => ({ stockByPart: () => null, steelByPart: (k) => steel[k] || null });
const docs = { print_traveller: 'YES', print_router: 'YES', print_part_prints: 'YES', print_req_po: 'YES', verify_by_sakib: 'YES' };
// the real case: STEEL USAGE says CUSTOMER SUPPLIED, router bar size "x", no qty/bar
const cs = { status: '2.RFS', part_no: '111-001-222/001*OP20', customer: 'RAYMOND', so_qty: '10', due_date: '2026-12-31', steel_type: 'CUSTOMER SUPPLIED', material_code: 'CUSTOMER SUPPLIED', router_bar_size: 'x', qty_per_bar: '-', req_ft: '0', avail_ft: '-', bar_type: 'RD' };

test('customer-supplied material is recognised from steel type, material code or supplier', () => {
  assert.ok(Core.isCustomerSupplied({ steel_type: 'CUSTOMER SUPPLIED' }));
  assert.ok(Core.isCustomerSupplied({ material_code: 'customer furnished' }));
  assert.ok(Core.isCustomerSupplied({ supplier: 'Customer-provided' }));
  assert.ok(!Core.isCustomerSupplied({ steel_type: '4140', material_code: '1.5 RD', supplier: 'RAYMOND' }));
});

test('customer-supplied: no quote, PO or steel data needed; goes straight to the SO request', () => {
  const r = L.describe(cs, T);
  assert.equal(r.customerSupplied, true);
  assert.equal(r.stage, 6, 'skips quote request and analysis; 2.RFS means the SO was requested: ' + r.next);
  ['quoteReq', 'quoteAnalysis', 'po', 'ack', 'material'].forEach((k) => assert.equal(r.steps.find((s) => s.key === k).state, 'skip', k));
  assert.ok(r.reasons.some((x) => /Customer-supplied/.test(x.text)));
  // with an SO number and documents: release, then monitoring — never waits for a PO or material
  assert.equal(L.describe({ ...cs, so_no: '25990', ...docs }, T).status, 'Ready for Release');
  assert.equal(L.describe({ ...cs, so_no: '25990', ...docs, charllete_jay_release_date: '2026-12-08' }, T).status, 'Monitoring Until Due Date');
});

test('customer-supplied: a PO recorded anyway is still followed', () => {
  const r = L.describe({ ...cs, so_no: '25990', po_no_1: '123', ...docs, charllete_jay_release_date: '2026-12-08' }, T);
  assert.equal(r.stage, 11);
});

test('bought material still needs the quote (unchanged)', () => {
  const r = L.describe({ ...cs, steel_type: '4140', material_code: '1.5 RD', router_bar_size: "12' BAR", qty_per_bar: '24', so_required: 'YES', status: '1. ANALYSIS' }, T);
  assert.equal(r.next, 'Request the material quote');
});

test('calc: no #VALUE! pounds and quote/PO fields count as done in the SO release %', () => {
  const steel = { '111-001-222/001*OP20': { steelType: 'CUSTOMER SUPPLIED', qtyPerBar: '', routerBarSize: 'x' } };
  const row = { part_no: '111-001-222/001*OP20', so_qty: 10, bar_type: 'RD', material_code: 'CUSTOMER SUPPLIED' };
  assert.equal(Calc.calcOne('req_lbs', row, ctx(steel)).display, '-');
  const withCs = Calc.calcOne('so_release_status_bar', row, ctx(steel)).display;
  const bought = Calc.calcOne('so_release_status_bar', { ...row, material_code: '1.5 RD' }, ctx({ '111-001-222/001*OP20': { steelType: '4140', qtyPerBar: '10', routerBarSize: "12'" } })).display;
  assert.ok(parseInt(withCs, 10) > parseInt(bought, 10), withCs + ' should be above ' + bought);
});

test('lookup checks: missing router size / qty per bar is "not needed", not an issue', () => {
  const rec = { values: { part_no: 'P', material_code: 'CUSTOMER SUPPLIED' }, display: { steel_type: 'CUSTOMER SUPPLIED', router_bar_size: 'x', qty_per_bar: '' } };
  const c = Core.lookupChecks(rec);
  assert.equal(c.steel_type.state, 'ok');
  assert.equal(c.router_bar_size.state, 'na');
  assert.equal(c.qty_per_bar.state, 'na');
});

test('customer-supplied: a stray PO receive date alone does not bring the PO stage back', () => {
  const r = L.describe({ ...cs, so_no: '25990', po_receive_date: '2026-09-11' }, T);
  assert.equal(r.steps.find((s) => s.key === 'po').state, 'skip');
});
