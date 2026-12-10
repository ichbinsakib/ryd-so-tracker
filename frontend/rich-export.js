/* Copy from Rich's Subcontract Tracker (subcontract-china.com) into so.amanasystem.com.
 * Loaded by the "Copy from Rich's tracker" bookmark while you are signed in to Rich's tracker. It reads the data
 * his page already shows you (PO tracking workbook, containers, parts list + kanban, Leo's price increases),
 * makes a compact snapshot and hands it to the Rich's Tracker page of so.amanasystem.com, which saves it with your
 * own app sign-in. Nothing is changed on Rich's site and nothing is sent anywhere else. */
(function () {
  'use strict';
  var APP = 'https://so.amanasystem.com';
  if (window.__richExportApp) APP = window.__richExportApp;   // the local test copy sets this
  var W = window;
  function say(msg, bad) {
    var d = document.getElementById('__richexp') || document.body.appendChild(Object.assign(document.createElement('div'), { id: '__richexp' }));
    d.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:420px;padding:14px 16px;border-radius:8px;font:14px/1.4 Arial,sans-serif;box-shadow:0 4px 20px rgba(0,0,0,.3);color:#fff;background:' + (bad ? '#b00020' : '#1f4fd1');
    d.textContent = msg;
  }
  if (!/subcontract-china\.com$/i.test(location.hostname) && !W.__richExportTest) { say('Open Rich\'s Subcontract Tracker (subcontract-china.com), sign in, then click the bookmark again.', true); return; }
  if (!W.WBKSHEET || !W.MAIN || !W.KANBAN) { say('Rich\'s tracker has not finished loading. Wait for the home screen, then click the bookmark again.', true); return; }

  var T = function (v) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim(); };
  var K = function (v) { return T(v).toUpperCase(); };
  var MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  // "25 APR 27", "04/25/27", "2027-04-25", ISO time -> "2027-04-25"; anything else stays as text
  function day(v) {
    var s = T(v); if (!s) return '';
    var m = s.match(/^(\d{4})-(\d\d)-(\d\d)/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/^(\d{1,2})\s+([A-Z]{3})[A-Z]*\s+(\d{2,4})$/i);
    if (m && MON[m[2].toUpperCase()]) { var y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return y + '-' + ('0' + MON[m[2].toUpperCase()]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) { var yy = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return yy + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2); }
    return s;
  }
  function isoDay(v) { if (!v) return ''; var d = new Date(v); return isNaN(d) ? day(v) : d.toISOString().slice(0, 10); }

  // ---- 1. PO tracking: Isiaq's ORDER STATUS tab, one row per PO, grouped by section
  var S = W.WBKSHEET, heads = S.heads.map(K);
  function col(re) { for (var i = 0; i < heads.length; i++) if (re.test(heads[i])) return i; return -1; }
  var C = {
    part: col(/^CAMCO PART NUMBER$/), rev: col(/^REV/), cust: col(/^CUSTOMER$/), cpn: col(/^CUSTOMER PART/), po: col(/^PO #$/), cont: col(/^CONTAINER #$/),
    oc: col(/^OPEN\/CLOSED$/), vendor: col(/^VENDOR$/), initiator: col(/^INITIATOR$/), shipPo: col(/^DATE ORDER IS EXPECTED TO SHIP PER PO$/),
    expDel: col(/^EXPECTED DELIVERY DATE TO CAMCO$/), so: col(/^SO #$/), qty: col(/^ORIGINAL PO QTY$/), amount: col(/^TOTAL AMOUNT ON PO$/),
    ddp: col(/^VENDOR DDP COST\/PIECE$/), method: col(/^SHIPMENT METHOD$/), submitted: col(/^DATE PO WAS SUBMITTED TO VENDOR$/), confirmed: col(/^ORDER CONFIRMATION DATE$/),
    confShip: col(/^CONFIRMED DATE ORDER IS EXPECTED TO SHIP/), estShip: col(/^ESTIMATED SHIPMENT DATE$/), shipped: col(/^DATE ORDER WAS ACTUALLY SHIPPED TO VENDOR'S SEA PORT$/),
    departed: col(/^DATE OF DEPARTURE FROM CHINESE PORT$/), etaPort: col(/^EXPECTED ARRIVAL DATE TO U\.S\. PORT$/), atPort: col(/^ACTUAL ARRIVAL DATE TO U\.S\. PORT$/),
    delivered: col(/^DATE ORDER WAS DELIVERED$/), stockRecv: col(/^STOCKROOM RECEIVED DATE$/), qtyRecv: col(/^TOTAL QUANTITY RECEIVED$/), allRecv: col(/^ALL ORDERED PARTS RECEIVED$/)
  };
  var DATE_KEYS = ['shipPo', 'expDel', 'submitted', 'confirmed', 'confShip', 'estShip', 'shipped', 'departed', 'etaPort', 'atPort', 'delivered', 'stockRecv'];
  var pos = [], section = '';
  S.rows.forEach(function (r) {
    if (T(r[1])) { section = T(r[1]); return; }   // [sheet row, section title (header rows only), cells]
    var c = r[2]; if (!Array.isArray(c)) return;
    var po = T(c[C.po]); if (!po || !/\d/.test(po)) return;
    var o = { section: section };
    Object.keys(C).forEach(function (k) { if (C[k] >= 0) o[k] = DATE_KEYS.indexOf(k) >= 0 ? day(c[C[k]]) : T(c[C[k]]); });
    pos.push(o);
  });

  // ---- 2. Containers: Rich's CONTAINER SHIPMENTS model, 9 stages from production to CAMCO
  var STAGES = ['Started production', 'Loading container', 'At China port', 'Loaded on ship', 'Sailing', 'At U.S. port', 'Being unloaded', 'In transit to CAMCO', 'Delivered'];
  var containers = [];
  try {
    (typeof W.cnData === 'function' ? W.cnData() : []).forEach(function (c) {
      var P = (c.P || []).map(function (p) { return { po: T(p.po), part: T(p.num), so: T(p.so), qty: p.qty || 0, section: T(p.sec) }; });
      containers.push({
        id: T(c.id || c.cont), vendor: T(c.v), stage: typeof c.cur === 'number' ? c.cur + 1 : null,
        dates: (c.d || []).map(isoDay), eta: isoDay(c.e && (c.e[8] || c.e['8'])) || isoDay(c.wbe8), pcs: c.pcs || P.reduce(function (a, p) { return a + (+p.qty || 0); }, 0),
        sell: Math.round(c.sell || 0), late: !!c.late, ship: T(c.ship), forwarder: T(c.fwd), bpo: T(Array.isArray(c.bpo) ? c.bpo.join(', ') : c.bpo), pos: P
      });
    });
  } catch (e) { containers = []; }

  // ---- 3. Parts list (main list) joined with the kanban board
  var G = { N: 'New buy (first-time part)', R: 'Repeat buy', 1: 'Stage 1: Part approval & setup', 2: 'Stage 2: Redrawn drawing', 3: 'Stage 3: Sourcing & vendor', 4: 'Stage 4: Sample validation (FAI)', 5: 'Stage 5: Production order', 6: 'Stage 6: Production monitoring & payment', C: 'Completed' };
  var KST = { PA: 'Part approval & initial setup', RD: 'Redrawn drawing preparation', SV: 'Sample validation (FAI)', PM: 'Production monitoring & payment control' };
  // same matching as Rich's tracker: the first number in the CAMCO part number (kanban "CM_0138" = part 138),
  // then the customer part number ("RYD_1065521" = 1065521)
  var pnKey = function (v) { var m = /(\d+)/.exec(T(v)); return m ? String(parseInt(m[1], 10)) : ''; };
  var cpnKey = function (v) { return K(v).replace(/^[A-Z]+_/, ''); };
  var kan = {}, kanC = {};
  W.KANBAN.forEach(function (r) {
    var lots = (r[9] || []).map(function (l) { return { lot: T(l[0]), etd: day(l[1]), eta: day(l[2]), qty: l[3] }; });
    kan[pnKey(r[2])] = kanC[cpnKey(r[1])] = { stage: G[r[3]] || T(r[3]), status: KST[r[4]] || T(r[4]), start: day(r[5]), vendor: T(r[7]), rfq: day(r[8]), lots: lots };
  });
  var parts = W.MAIN.map(function (r) {
    var sell = +r[9] || null, ddp = +r[10] || null;
    var k = (pnKey(r[1]) && kan[pnKey(r[1])]) || kanC[cpnKey(r[2])] || null;
    return { part: T(r[1]), cpn: T(r[2]), cust: T(r[3]), rev: T(r[4]), status: T(r[5]), coord: T(r[6]), vendor: T(r[7]), usage: +r[8] || 0, sell: sell, ddp: ddp,
      margin: sell && ddp ? Math.round((sell - ddp) / sell * 1000) / 10 : null, complexity: T(r[12]), kanban: k };
  });

  // ---- 4. Leo's price increases (newest request per part first)
  var pinc = [], PI = W.SUBPINC && W.SUBPINC.parts ? W.SUBPINC.parts : {};
  var byCpn = {}; parts.forEach(function (p) { byCpn[K(p.cpn)] = p; });
  Object.keys(PI).forEach(function (cpn) {
    (PI[cpn].h || []).forEach(function (h, i) {
      var p = byCpn[K(cpn)];
      pinc.push({ cpn: T(cpn), part: p ? p.part : '', vendor: p ? p.vendor : '', cust: T(h[11]) || (p ? p.cust : ''), latest: i === 0, asked: day(h[0]), current: +h[1] || null, requested: +h[2] || null,
        pct: +h[3] || null, status: T(h[4]) || 'No status', decided: day(h[5]), source: T(h[6]) });
    });
  });

  var snap = {
    v: 1, copiedAt: new Date().toISOString(), dataAt: T(S.at) || T(W.__SUPA && W.__SUPA.at), workbookBy: T(S.by), rev: T((document.title.match(/V\d+/) || [''])[0]),
    priceSource: T(W.SUBPINC && W.SUBPINC.file), stages: STAGES, pos: pos, containers: containers, parts: parts, pinc: pinc
  };
  W.__richSnapshot = snap;
  if (W.__richExportTest) return;

  // hand over to the app window (opened by this bookmark), which saves it with its own sign-in
  say('Copying ' + pos.length + ' POs, ' + containers.length + ' containers, ' + parts.length + ' parts and ' + pinc.length + ' price requests to so.amanasystem.com…');
  var win = W.open(APP + '/#rich-import', 'so-rich-import');
  if (!win) { say('Your browser blocked the new window. Allow pop-ups for subcontract-china.com and click the bookmark again.', true); return; }
  var tries = 0, done = false;
  function onMsg(ev) {
    if (ev.origin !== APP || !ev.data || ev.data.type !== 'rich-import-result') return;
    done = true; W.removeEventListener('message', onMsg);
    say(ev.data.ok ? 'Copied to so.amanasystem.com. You can close this message.' : 'so.amanasystem.com could not save it: ' + (ev.data.error || 'unknown error'), !ev.data.ok);
  }
  W.addEventListener('message', onMsg);
  (function ping() {
    if (done) return;
    if (++tries > 120) { say('so.amanasystem.com did not answer. Make sure you are signed in there, then click the bookmark again.', true); return; }
    try { win.postMessage({ type: 'rich-import', snapshot: snap }, APP); } catch (e) { /* window still loading */ }
    setTimeout(ping, 1000);
  })();
})();
