/**
 * Claude connector (MCP server, read-only) for the Shop Order Tracking app.
 * People add their personal connector link in claude.ai (Settings > Connectors > Add custom connector) and ask about
 * shop orders there with their own Claude plan. This module is the protocol + the tools; the network layer
 * (supabase/api-main.ts) checks the personal link, works out the person's role and supplies the data.
 *
 * Transport: MCP "Streamable HTTP", stateless, JSON responses (no SSE stream needed): one JSON-RPC message per POST.
 * Every tool only reads; nothing in the app can be changed through the connector.
 *
 * ctx = { role, email, today (YYYY-MM-DD), now (ms), fields: Core.FIELDS,
 *         data: { orders(): Promise<dashboard rows incl. closed>, order(soNo): Promise<record|null>,
 *                 subcon(): Promise<{lines, board}>, review(): Promise<{items}> (admins only) } }
 */
var SOMcp = (function () {
  var VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
  var SERVER = { name: 'camco-so-tracking', title: 'CAMCO Shop Order Tracking', version: '1.0.0' };
  var INSTRUCTIONS = [
    'Read-only access to CAMCO\'s Shop Order Tracking app: in-house shop orders (SOs) for Raymond, IR (Ingersoll Rand) and other customers,',
    'subcontractor (BPO) orders and, for admins, the SO Review release-document checks.',
    'Statuses: 1. ANALYSIS (part check), 2.RFS (requested from the costing manager, waiting for the SO#), 1.ANR (approved, not released), 3.OPEN, 5.HOLD, 4.CLOSE.',
    'Always cite SO numbers and part numbers in answers. Dates are YYYY-MM-DD. If a tool returns nothing, say so; never guess values.',
    'Nothing can be changed through these tools: tell the person to make changes in the app (https://so.amanasystem.com).'
  ].join(' ');
  var STATUSES = ['1. ANALYSIS', '2.RFS', '1.ANR', '3.OPEN', '5.HOLD', '4.CLOSE'];

  function str(v) { return v === null || v === undefined ? '' : String(v).trim(); }
  function up(v) { return str(v).toUpperCase(); }
  function segOf(c) { var u = up(c); return /^IR\b|^INGERSOLL/.test(u) ? 'IR' : /RAYMOND/.test(u) ? 'RAYMOND' : u; }
  function hours(since, now) { var t = Date.parse(since || ''); return isNaN(t) ? null : Math.max(0, Math.round((now - t) / 360000) / 10); }
  function labelOf(fields, key) { for (var i = 0; i < fields.length; i++) if (fields[i].key === key) return fields[i].label; return key; }
  function clamp(n, d, max) { n = parseInt(n, 10); return isNaN(n) || n < 1 ? d : Math.min(n, max); }

  // ---------- tools
  function tools(role) {
    var ro = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
    var list = [
      { name: 'find_shop_orders', title: 'Find shop orders',
        description: 'Search in-house shop orders (SOs). Filter by free text (SO#, part#, customer, steel), status, customer, stage, hours waiting in the current status, overdue, or closed. Returns one compact row per SO: status, stage, next action and who it waits on, due date, hours in status, completion % and the count of missing fields.',
        inputSchema: { type: 'object', additionalProperties: false, properties: {
          text: { type: 'string', description: 'SO#, part number, customer or steel text to look for' },
          status: { type: 'string', enum: STATUSES, description: 'Only this status' },
          customer: { type: 'string', description: 'Customer, e.g. RAYMOND, IR, TOYOTA' },
          stage: { type: 'string', description: 'Lifecycle stage name contains this text, e.g. "PO", "Quote", "Release"' },
          waiting_in_status_over_hours: { type: 'number', description: 'Only SOs that have been in their current status longer than this many hours' },
          overdue_only: { type: 'boolean', description: 'Only open SOs past their due date' },
          include_closed: { type: 'boolean', description: 'Also search closed SOs (default false)' },
          limit: { type: 'integer', description: 'Max rows (default 50, max 200)' } } },
        annotations: ro },
      { name: 'get_shop_order', title: 'Get one shop order',
        description: 'Every recorded detail of one shop order (all filled-in fields with their labels, calculated values, lifecycle stage, next action, reasons it needs attention, and the list of fields still missing). Give the SO number; or a part number to get its SOs.',
        inputSchema: { type: 'object', additionalProperties: false, properties: {
          so_no: { type: 'string', description: 'SO number, e.g. 25808' }, part_no: { type: 'string', description: 'Part number (returns every SO for that part)' } } },
        annotations: ro },
      { name: 'shop_order_summary', title: 'Shop order summary',
        description: 'Counts for open in-house SOs: by status and stage, waiting over 24 h / 48 h in Analysis, ANR and RFS, overdue, due within 14 days, material late or at risk, and what needs action. Optionally for one customer.',
        inputSchema: { type: 'object', additionalProperties: false, properties: { customer: { type: 'string', description: 'RAYMOND, IR or another customer' } } },
        annotations: ro },
      { name: 'find_subcontract_orders', title: 'Find subcontract orders',
        description: 'Search subcontractor (BPO) order lines: BPO, batch, part, SO#, PO#, vendor, quantity still to arrive, stage, next step, expected arrival, required date and late flags.',
        inputSchema: { type: 'object', additionalProperties: false, properties: {
          text: { type: 'string', description: 'Part, SO#, PO#, vendor or order ref' }, bpo_no: { type: 'string', description: 'e.g. BPO-003' },
          open_only: { type: 'boolean', description: 'Only lines not yet complete (default true)' }, limit: { type: 'integer', description: 'Max rows (default 50, max 200)' } } },
        annotations: ro }
    ];
    if (role === 'admin') list.push({ name: 'so_review_results', title: 'SO Review results',
      description: 'Admins only. Release-document review of SO folders in NEED TO RELEASE: PASS / FAIL / MISSING DOCUMENT, each discrepancy (field, app value, document value, correction), missing documents, and the release-email status.',
      inputSchema: { type: 'object', additionalProperties: false, properties: {
        so_no: { type: 'string' }, result: { type: 'string', enum: ['PASS', 'FAIL', 'MISSING DOCUMENT', 'PENDING REVIEW'] },
        release_status: { type: 'string', enum: ['RELEASED', 'POSSIBLE', 'NOT FOUND', 'ERROR'] }, limit: { type: 'integer', description: 'Max rows (default 50, max 300)' } } },
      annotations: ro });
    return list;
  }

  function orderRow(r, ctx) {
    var lc = r.lc || {};
    return { so_no: str(r.so_no) || '(part check)', part_no: str(r.part_no), customer: str(r.customer), qty: r.qty, status: str(r.status), stage: r.stage || '',
      status_detail: lc.status || '', next_action: lc.next || '', action_by: lc.owner === 'me' ? 'CAMCO team' : (lc.waitingOn || ''), do_by: lc.actionDate || '',
      due: str(r.due), days_to_due: lc.daysToDue, hours_in_status: hours(r.statusSince, ctx.now), so_release_pct: r.soBar, material_pct: r.matBar,
      material_status: lc.matStatus || '', issues: (lc.reasons || []).map(function (x) { return x.text; }), missing_fields: (r.missing || []).length };
  }
  var OPEN = function (r) { return !/CLOSE/.test(up(r.status)) && !(r.lc && (r.lc.status === 'Closed — Verified' || r.lc.status === 'Cancelled / Not Required')); };

  async function findShopOrders(a, ctx) {
    var rows = await ctx.data.orders(), q = up(a.text), now = ctx.now;
    var out = rows.filter(function (r) {
      if (!a.include_closed && !OPEN(r)) return false;
      if (a.status && str(r.status) !== a.status) return false;
      if (a.customer && segOf(r.customer) !== segOf(a.customer)) return false;
      if (a.stage && up(r.stage).indexOf(up(a.stage)) < 0) return false;
      if (a.overdue_only && !(r.lc && r.lc.daysToDue !== null && r.lc.daysToDue < 0 && OPEN(r))) return false;
      if (a.waiting_in_status_over_hours !== undefined) { var h = hours(r.statusSince, now); if (h === null || h <= Number(a.waiting_in_status_over_hours)) return false; }
      if (q && [r.so_no, r.part_no, r.customer, r.steelType].map(up).join(' | ').indexOf(q) < 0) return false;
      return true;
    });
    var lim = clamp(a.limit, 50, 200);
    return { as_of: new Date(now).toISOString(), total_matching: out.length, shown: Math.min(lim, out.length), rows: out.slice(0, lim).map(function (r) { return orderRow(r, ctx); }) };
  }

  async function getShopOrder(a, ctx) {
    var recs = [];
    if (str(a.so_no)) { var one = await ctx.data.order(str(a.so_no)); if (one) recs.push(one); }
    else if (str(a.part_no)) {
      var rows = (await ctx.data.orders()).filter(function (r) { return up(r.part_no) === up(a.part_no); });
      for (var i = 0; i < rows.length && i < 20; i++) { var rec = rows[i].so_no ? await ctx.data.order(str(rows[i].so_no)) : null; if (rec) recs.push(rec); else recs.push({ dashboardOnly: rows[i] }); }
    } else return { error: 'Give so_no or part_no.' };
    if (!recs.length) return { found: false, message: 'No shop order found for ' + (a.so_no || a.part_no) + '.' };
    var dash = await ctx.data.orders();
    return { found: true, orders: recs.map(function (rec) {
      if (rec.dashboardOnly) return orderRow(rec.dashboardOnly, ctx);
      var v = rec.values || {}, d = rec.display || {}, fieldsOut = {};
      ctx.fields.forEach(function (f) { var val = f.calc ? d[f.key] : v[f.key]; var s = str(val); if (s && s !== '-' && !/^#/.test(s)) fieldsOut[f.label] = val; });
      var row = dash.filter(function (r) { return r.id === rec.id; })[0];
      return { so_no: str(v.so_no), part_no: str(v.part_no), customer: str(v.customer), fields: fieldsOut,
        lifecycle: row ? orderRow(row, ctx) : null, missing_fields: row ? (row.missing || []).map(function (k) { return labelOf(ctx.fields, k); }) : [] };
    }) };
  }

  async function summary(a, ctx) {
    var rows = (await ctx.data.orders()).filter(OPEN), now = ctx.now;
    if (a.customer) rows = rows.filter(function (r) { return segOf(r.customer) === segOf(a.customer); });
    var by = function (fn) { var m = {}; rows.forEach(function (r) { var k = fn(r) || '(none)'; m[k] = (m[k] || 0) + 1; }); return m; };
    var waiting = {};
    ['1. ANALYSIS', '1.ANR', '2.RFS'].forEach(function (st) {
      var hs = rows.filter(function (r) { return str(r.status) === st; }).map(function (r) { return hours(r.statusSince, now); }).filter(function (h) { return h !== null; });
      waiting[st] = { open: rows.filter(function (r) { return str(r.status) === st; }).length, over_24h: hs.filter(function (h) { return h > 24; }).length, over_48h: hs.filter(function (h) { return h > 48; }).length, longest_hours: hs.length ? Math.max.apply(null, hs) : null };
    });
    var lc = function (r) { return r.lc || {}; };
    return { as_of: new Date(now).toISOString(), customer: a.customer || 'all', open_sos: rows.length,
      pieces: rows.reduce(function (t, r) { return t + (parseFloat(str(r.qty).replace(/,/g, '')) || 0); }, 0),
      by_status: by(function (r) { return str(r.status); }), by_stage: by(function (r) { return r.stage; }), by_customer: by(function (r) { return segOf(r.customer); }),
      waiting_in_status: waiting,
      overdue: rows.filter(function (r) { return lc(r).daysToDue !== null && lc(r).daysToDue !== undefined && lc(r).daysToDue < 0; }).length,
      due_within_14_days: rows.filter(function (r) { var d = lc(r).daysToDue; return d !== null && d !== undefined && d >= 0 && d <= 14; }).length,
      material_late: rows.filter(function (r) { return lc(r).matStatus === 'Late'; }).length, material_at_risk: rows.filter(function (r) { return lc(r).matStatus === 'At Risk'; }).length,
      action_by_camco_team: rows.filter(function (r) { return lc(r).owner === 'me'; }).length,
      waiting_on_others: by(function (r) { return lc(r).owner !== 'me' && lc(r).owner !== 'none' ? lc(r).waitingOn : ''; }) };
  }

  async function findSubcon(a, ctx) {
    var d = await ctx.data.subcon(), q = up(a.text), openOnly = a.open_only !== false;
    var out = (d.lines || []).filter(function (l) {
      if (openOnly && !l.open) return false;
      if (a.bpo_no && up(l.bpo_no) !== up(a.bpo_no)) return false;
      if (q && [l.order_ref, l.bpo_no, l.part_no, l.so_no, l.po_no, l.vendor].map(up).join(' | ').indexOf(q) < 0) return false;
      return true;
    });
    var lim = clamp(a.limit, 50, 200);
    return { as_of: new Date(ctx.now).toISOString(), total_matching: out.length, shown: Math.min(lim, out.length), lines: out.slice(0, lim).map(function (l) {
      return { order_ref: l.order_ref, bpo_no: l.bpo_no, batch: l.batch, part_no: l.part_no, so_no: l.so_no, po_no: l.po_no, vendor: l.vendor, qty: l.qty, still_to_arrive: l.remaining,
        stage: l.stage, status: l.status, next_step: l.next, waiting_on: l.owner_role === 'me' ? 'CAMCO team' : l.waitingOn, expected_arrival: l.expected, required_date: l.required_date,
        past_due: !!l.pastDue, forecast_late: !!l.forecastLate, last_milestone: l.lastMilestone ? l.lastMilestone.label + ' ' + l.lastMilestone.date : '', issues: (l.reasons || []).map(function (x) { return x.text || x; }) };
    }) };
  }

  async function review(a, ctx) {
    if (ctx.role !== 'admin') return { error: 'SO Review is for administrators only.' };
    var d = await ctx.data.review(), items = d.items || [];
    if (a.so_no) items = items.filter(function (x) { return up(x.so_no) === up(a.so_no); });
    if (a.result) items = items.filter(function (x) { return x.result === a.result; });
    if (a.release_status) items = items.filter(function (x) { return x.release_status === a.release_status; });
    var lim = clamp(a.limit, 50, 300);
    return { total_matching: items.length, shown: Math.min(lim, items.length), items: items.slice(0, lim).map(function (x) {
      var r = x.review || {};
      return { so_no: x.so_no, customer_folder: x.customer_folder, folder_state: x.folder_state, result: x.result, release_status: x.release_status, needs_attention: x.needs_attention, reviewed_at: x.reviewed_at,
        documents: (r.docs_found !== undefined ? r.docs_found + '/' + r.docs_required : ''), missing_documents: r.missing || [],
        discrepancies: (r.discrepancies || []).map(function (c) { return { field: c.field, app: c.app, documents: (c.docs || []).map(function (dd) { return dd.doc + ': ' + dd.value; }).join('; '), correction: c.fix || c.problem }; }),
        release_email: r.release ? { subject: r.release.subject, from: r.release.sender, date: r.release.date, evidence: r.release.evidence } : null, errors: r.errors || [] };
    }) };
  }

  var RUN = { find_shop_orders: findShopOrders, get_shop_order: getShopOrder, shop_order_summary: summary, find_subcontract_orders: findSubcon, so_review_results: review };

  // ---------- JSON-RPC
  function ok(id, result) { return { jsonrpc: '2.0', id: id, result: result }; }
  function err(id, code, message) { return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code: code, message: message } }; }

  /** One JSON-RPC message in, one response out (null for notifications, which get HTTP 202). */
  async function handle(msg, ctx) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return err(msg && msg.id, -32600, 'Invalid request');
    var isNote = msg.id === undefined || msg.id === null;
    if (isNote) return null;   // notifications/initialized, notifications/cancelled ...
    var p = msg.params || {};
    switch (msg.method) {
      case 'initialize': {
        var v = VERSIONS.indexOf(p.protocolVersion) >= 0 ? p.protocolVersion : VERSIONS[0];
        return ok(msg.id, { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS });
      }
      case 'ping': return ok(msg.id, {});
      case 'tools/list': return ok(msg.id, { tools: tools(ctx.role) });
      case 'tools/call': {
        var fn = RUN[p.name], allowed = tools(ctx.role).some(function (t) { return t.name === p.name; });
        if (!fn || !allowed) return err(msg.id, -32602, 'Unknown tool: ' + p.name);
        try {
          var res = await fn(p.arguments || {}, ctx);
          return ok(msg.id, { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res, isError: !!(res && res.error) });
        } catch (e) {
          return ok(msg.id, { content: [{ type: 'text', text: 'The app could not answer: ' + (e && e.message ? e.message : String(e)) }], isError: true });
        }
      }
      case 'resources/list': return ok(msg.id, { resources: [] });
      case 'prompts/list': return ok(msg.id, { prompts: [] });
      default: return err(msg.id, -32601, 'Method not found: ' + msg.method);
    }
  }

  return { handle: handle, tools: tools, VERSIONS: VERSIONS, SERVER: SERVER };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SOMcp;
