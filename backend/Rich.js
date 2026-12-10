/**
 * Rich's Subcontract Tracker (subcontract-china.com) snapshot: checked and trimmed before it is stored.
 * The snapshot is made in the browser by frontend/rich-export.js while someone is signed in to Rich's tracker,
 * handed to the app window and uploaded with rtUpload. Only the listed fields are kept, every text is capped,
 * so the stored copy can never carry anything else.
 */
var Rich = (function () {
  'use strict';
  var MAX = { pos: 3000, containers: 500, parts: 3000, pinc: 5000, conPos: 300, lots: 100, text: 300 };
  var PO_KEYS = ['section', 'part', 'rev', 'cust', 'cpn', 'po', 'cont', 'oc', 'vendor', 'initiator', 'shipPo', 'expDel', 'so', 'qty', 'amount', 'ddp', 'method',
    'submitted', 'confirmed', 'confShip', 'estShip', 'shipped', 'departed', 'etaPort', 'atPort', 'delivered', 'stockRecv', 'qtyRecv', 'allRecv'];
  var STAGES = ['Started production', 'Loading container', 'At China port', 'Loaded on ship', 'Sailing', 'At U.S. port', 'Being unloaded', 'In transit to CAMCO', 'Delivered'];
  // sections of Isiaq's ORDER STATUS tab that are finished: hidden by default on the PO tab
  var CLOSED_SECTIONS = /^(COMPLETED POS|CANCELED ORDERS|CANCELLED ORDERS|DELETED POS AND SOS)$/i;

  function t(v, n) { return String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n || MAX.text); }
  function num(v) { var n = typeof v === 'number' ? v : parseFloat(String(v === undefined || v === null ? '' : v).replace(/[$,\s]/g, '')); return isFinite(n) ? n : null; }
  function d(v) { var s = t(v, 40); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : s.slice(0, 40); }
  function arr(v, max) { return Array.isArray(v) ? v.slice(0, max) : []; }
  function pick(o, keys) { var r = {}; keys.forEach(function (k) { r[k] = t(o && o[k]); }); return r; }

  /** -> {ok, snap, counts} or {ok:false, error} */
  function clean(s) {
    if (!s || typeof s !== 'object' || s.v !== 1) return { ok: false, error: 'This is not a snapshot from Rich\'s tracker. Use the "Copy from Rich\'s tracker" bookmark.' };
    var pos = arr(s.pos, MAX.pos).filter(function (p) { return p && t(p.po); }).map(function (p) { return pick(p, PO_KEYS); });
    var containers = arr(s.containers, MAX.containers).filter(function (c) { return c && t(c.id); }).map(function (c) {
      var st = num(c.stage);
      return { id: t(c.id, 60), vendor: t(c.vendor, 80), stage: st !== null && st >= 1 && st <= 9 ? Math.round(st) : null, dates: arr(c.dates, 9).map(d), eta: d(c.eta),
        pcs: num(c.pcs) || 0, sell: num(c.sell) || 0, late: c.late === true, ship: t(c.ship, 120), forwarder: t(c.forwarder, 120), bpo: t(c.bpo, 120),
        pos: arr(c.pos, MAX.conPos).map(function (p) { return { po: t(p && p.po, 30), part: t(p && p.part, 60), so: t(p && p.so, 30), qty: num(p && p.qty) || 0, section: t(p && p.section, 120) }; }) };
    });
    var parts = arr(s.parts, MAX.parts).filter(function (p) { return p && (t(p.part) || t(p.cpn)); }).map(function (p) {
      var k = p.kanban && typeof p.kanban === 'object' ? { stage: t(p.kanban.stage, 120), status: t(p.kanban.status, 120), start: d(p.kanban.start), vendor: t(p.kanban.vendor, 80), rfq: d(p.kanban.rfq),
        lots: arr(p.kanban.lots, MAX.lots).map(function (l) { return { lot: t(l && l.lot, 40), etd: d(l && l.etd), eta: d(l && l.eta), qty: num(l && l.qty) }; }) } : null;
      return { part: t(p.part, 60), cpn: t(p.cpn, 60), cust: t(p.cust, 40), rev: t(p.rev, 20), status: t(p.status, 40), coord: t(p.coord, 60), vendor: t(p.vendor, 80),
        usage: num(p.usage) || 0, sell: num(p.sell), ddp: num(p.ddp), margin: num(p.margin), complexity: t(p.complexity, 30), kanban: k };
    });
    var pinc = arr(s.pinc, MAX.pinc).filter(function (r) { return r && t(r.cpn); }).map(function (r) {
      return { cpn: t(r.cpn, 60), part: t(r.part, 60), vendor: t(r.vendor, 80), cust: t(r.cust, 40), latest: r.latest === true, asked: d(r.asked), current: num(r.current), requested: num(r.requested),
        pct: num(r.pct), status: t(r.status, 40) || 'No status', decided: d(r.decided), source: t(r.source, 60) };
    });
    if (!pos.length && !containers.length && !parts.length) return { ok: false, error: 'The snapshot is empty. Wait until Rich\'s tracker has finished loading, then copy again.' };
    var snap = { v: 1, copiedAt: t(s.copiedAt, 40), dataAt: t(s.dataAt, 40), workbookBy: t(s.workbookBy, 60), rev: t(s.rev, 20), priceSource: t(s.priceSource, 200),
      stages: STAGES, pos: pos, containers: containers, parts: parts, pinc: pinc };
    return { ok: true, snap: snap, counts: counts(snap) };
  }

  function isOpenPo(p) { return !CLOSED_SECTIONS.test(String(p.section || '').trim()); }
  function counts(s) {
    return {
      openPos: s.pos.filter(isOpenPo).length, pos: s.pos.length,
      containers: s.containers.length, onTheWay: s.containers.filter(function (c) { return c.stage && c.stage < 9; }).length,
      activeParts: s.parts.filter(function (p) { return /^active$/i.test(p.status); }).length, parts: s.parts.length,
      // like Rich's tile: only parts on the subcontract parts list, latest request still unanswered
      noAnswer: s.pinc.filter(function (r) { return r.latest && r.part && /^(unknown|no status)$/i.test(r.status); }).length
    };
  }

  return { clean: clean, counts: counts, isOpenPo: isOpenPo, STAGES: STAGES, CLOSED_SECTIONS: CLOSED_SECTIONS };
})();
if (typeof module !== 'undefined') module.exports = Rich;
