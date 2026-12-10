const test = require('node:test');
const assert = require('node:assert/strict');
const Rich = require('../backend/Rich.js');

const snap = (o) => Object.assign({
  v: 1, copiedAt: '2026-12-10T19:40:00.000Z', dataAt: '2026-12-10T14:27:37-05:00', rev: 'V798',
  pos: [
    { section: 'POs IN PRODUCTION', po: '132930', part: '19493', so: '25801S', vendor: 'SUGU', qty: '1056', expDel: '2027-06-24', extra: 'dropped' },
    { section: 'COMPLETED POs', po: '121721', part: '1351', vendor: 'SUGU' },
    { section: 'POs ON ROUTE', po: '' }
  ],
  containers: [{ id: 'CN-SUGU-004', vendor: 'SUGU', stage: 9, dates: ['2026-07-21'], pcs: 160, pos: [{ po: '123790', part: '1351', qty: 160 }] }, { id: 'CN-SUGU-008', stage: 4, pos: [] }, { id: 'X', stage: 42, pos: [] }],
  parts: [{ part: '18377', cpn: '1035093/001', status: 'Active', usage: 622, sell: 3.85, ddp: 1.515, kanban: { stage: 'Stage 5', lots: [{ lot: 'L1', qty: 100 }] } }, { part: '22266', status: 'In-Active' }],
  pinc: [{ cpn: '34139', part: '18377', latest: true, status: 'Unknown', current: 66.4, requested: 75.36 }, { cpn: '34139', latest: false, status: 'Accept' }, { cpn: '34138', latest: true, status: 'Accept' }, { cpn: '99999', latest: true, status: 'Unknown' }]
}, o || {});

test('a snapshot is trimmed to the known fields and counted', () => {
  const r = Rich.clean(snap());
  assert.equal(r.ok, true);
  assert.equal(r.snap.pos.length, 2, 'rows without a PO number are dropped');
  assert.equal(r.snap.pos[0].extra, undefined, 'unknown fields are dropped');
  assert.equal(r.snap.containers[2].stage, null, 'stage outside 1..9 is cleared');
  assert.deepEqual(r.counts, { openPos: 1, pos: 2, containers: 3, onTheWay: 1, activeParts: 1, parts: 2, noAnswer: 1 });
  assert.equal(r.snap.parts[0].kanban.lots[0].qty, 100);
});

test('anything that is not a snapshot, or an empty one, is refused', () => {
  assert.equal(Rich.clean(null).ok, false);
  assert.equal(Rich.clean({ v: 2 }).ok, false);
  assert.equal(Rich.clean(snap({ pos: [], containers: [], parts: [] })).ok, false);
});

test('texts are capped and control characters removed', () => {
  const r = Rich.clean(snap({ pos: [{ po: '1', section: 'A\u0000B', part: 'x'.repeat(5000) }] }));
  assert.equal(r.snap.pos[0].section, 'A B');
  assert.equal(r.snap.pos[0].part.length, 300);
});

test('completed, canceled and deleted sections are not open POs', () => {
  ['COMPLETED POs', 'CANCELED ORDERS', 'DELETED POs AND SOs'].forEach((s) => assert.equal(Rich.isOpenPo({ section: s }), false, s));
  assert.equal(Rich.isOpenPo({ section: 'PUT TO STOCK (LAST 7 DAYS)' }), true);
});
