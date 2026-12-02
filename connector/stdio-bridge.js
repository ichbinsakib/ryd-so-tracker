#!/usr/bin/env node
/**
 * Local bridge for the Claude desktop app: lets the desktop app use the CAMCO Shop Order Tracking connector without a
 * claude.ai Owner adding it. The desktop app starts this program (a "local MCP server", stdio) and it forwards every
 * JSON-RPC message to the connector over HTTPS using the person's personal link from the app's Ask Claude page.
 *
 * claude_desktop_config.json:
 *   { "mcpServers": { "camco-so-tracking": { "command": "node", "args": ["<path>\\stdio-bridge.js"],
 *       "env": { "CAMCO_MCP_URL": "https://.../functions/v1/api/mcp/<your personal link secret>" } } } }
 * No dependencies; Node 18+. Nothing is written to stdout except protocol messages (logs go to stderr).
 */
'use strict';
const url = process.env.CAMCO_MCP_URL || process.argv[2];
const log = (...a) => process.stderr.write('[camco-bridge] ' + a.join(' ') + '\n');
if (!url || !/^https?:\/\/.+\/mcp\/[0-9a-f]{64}\/?$/.test(url)) { log('Set CAMCO_MCP_URL to your personal connector link (Ask Claude page in the app).'); process.exit(2); }

const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
let pending = 0, ended = false;
async function forward(line) {
  let msg;
  try { msg = JSON.parse(line); } catch (_e) { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
  const isRequest = msg && msg.id !== undefined && msg.id !== null;
  pending++;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(msg) });
    if (r.status === 202 || !isRequest) return;   // notifications: nothing to send back
    const text = await r.text();
    let out; try { out = JSON.parse(text); } catch (_e) { out = null; }
    if (out && out.jsonrpc) { if (out.id === null || out.id === undefined) out.id = msg.id; send(out); }
    else send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Connector error (HTTP ' + r.status + ')' } });
  } catch (e) {
    log('network error:', e.message);
    if (isRequest) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Cannot reach the Shop Order Tracking app: ' + e.message } });
  } finally { pending--; }   // the program ends by itself once stdin closes and requests finish
}
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk; let i;
  while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) forward(line); }
});
process.stdin.on('end', () => { ended = true; });
log('ready');
