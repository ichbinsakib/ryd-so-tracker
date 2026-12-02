// OAuth sign-in for the Claude connector: registration, approval, PKCE, one-time codes, refresh rotation, expiry.
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../backend/OAuth.js');

function memStore() {
  const clients = new Map(), codes = new Map(), tokens = new Map();
  return {
    saveClient: async (c) => { clients.set(c.client_id, c); }, getClient: async (id) => clients.get(id) || null,
    saveCode: async (h, r) => { codes.set(h, Object.assign({ used: false }, r)); },
    takeCode: async (h) => { const r = codes.get(h); if (!r || r.used) return null; r.used = true; return r; },
    saveToken: async (h, r) => { tokens.set(h, r); }, getToken: async (h) => tokens.get(h) || null,
    revokeToken: async (h) => { const t = tokens.get(h); if (t) t.revoked_at = new Date().toISOString(); }
  };
}
let clock = Date.parse('2026-12-02T12:00:00Z');
const cfg = { issuer: 'https://so.example.com', authorizeUrl: 'https://so.example.com/oauth.html', tokenUrl: 'https://api.example.com/oauth/token', registerUrl: 'https://api.example.com/oauth/register',
  resource: 'https://api.example.com/mcp', resourceMetadataUrl: 'https://api.example.com/.well-known/oauth-protected-resource', now: () => clock };
const CB = 'https://claude.ai/api/mcp/auth_callback';

async function flow(store) {
  const reg = await O.register({ client_name: 'Claude', redirect_uris: [CB] }, store);
  const verifier = 'v'.repeat(50), challenge = await O.pkceS256(verifier);
  const p = { client_id: reg.body.client_id, redirect_uri: CB, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'st1', resource: cfg.resource };
  const a = await O.approve(p, 'kamrul@camco.com', store, cfg);
  const code = new URL(a.redirect).searchParams.get('code');
  return { reg, verifier, p, a, code };
}

test('discovery documents point at each other', () => {
  const as = O.authorizationServerMetadata(cfg), pr = O.protectedResourceMetadata(cfg);
  assert.equal(as.issuer, cfg.issuer); assert.deepEqual(pr.authorization_servers, [cfg.issuer]); assert.equal(pr.resource, cfg.resource);
  assert.deepEqual(as.code_challenge_methods_supported, ['S256']); assert.ok(O.challengeHeader(cfg).includes(cfg.resourceMetadataUrl));
});

test('registration: only claude.ai / claude.com callbacks (and localhost for testing)', async () => {
  const s = memStore();
  assert.equal((await O.register({ redirect_uris: [CB] }, s)).status, 201);
  assert.equal((await O.register({ redirect_uris: ['https://claude.com/api/mcp/auth_callback'] }, s)).status, 201);
  assert.equal((await O.register({ redirect_uris: ['http://localhost:6274/oauth/callback'] }, s)).status, 201);
  assert.equal((await O.register({ redirect_uris: ['https://evil.example/cb'] }, s)).status, 400);
  assert.equal((await O.register({}, s)).status, 400);
});

test('full flow: approve, exchange with PKCE, use the access token; the code works once', async () => {
  const s = memStore(), f = await flow(s);
  assert.ok(f.a.ok && f.a.redirect.startsWith(CB + '?code=')); assert.equal(new URL(f.a.redirect).searchParams.get('state'), 'st1');
  const t = await O.token({ grant_type: 'authorization_code', code: f.code, code_verifier: f.verifier, client_id: f.reg.body.client_id, redirect_uri: CB }, s, cfg);
  assert.equal(t.status, 200); assert.equal(t.body.token_type, 'Bearer');
  assert.equal(await O.verifyAccess('Bearer ' + t.body.access_token, s, cfg), 'kamrul@camco.com');
  const again = await O.token({ grant_type: 'authorization_code', code: f.code, code_verifier: f.verifier, client_id: f.reg.body.client_id }, s, cfg);
  assert.equal(again.body.error, 'invalid_grant', 'a code cannot be used twice');
});

test('wrong PKCE verifier, wrong client, unknown client or bad return address are refused', async () => {
  const s = memStore(), f = await flow(s);
  assert.equal((await O.token({ grant_type: 'authorization_code', code: f.code, code_verifier: 'x'.repeat(50), client_id: f.reg.body.client_id }, s, cfg)).body.error, 'invalid_grant');
  const f2 = await flow(s);
  assert.equal((await O.token({ grant_type: 'authorization_code', code: f2.code, code_verifier: f2.verifier, client_id: 'cso_other' }, s, cfg)).body.error, 'invalid_grant');
  assert.equal((await O.describe(Object.assign({}, f.p, { client_id: 'nope' }), s)).ok, false);
  assert.equal((await O.describe(Object.assign({}, f.p, { redirect_uri: 'https://claude.ai/other' }), s)).ok, false);
  assert.equal((await O.describe(Object.assign({}, f.p, { code_challenge_method: 'plain' }), s)).ok, false);
});

test('refresh token rotates (old one works once); tokens expire; other resources are refused', async () => {
  const s = memStore(), f = await flow(s);
  const t = (await O.token({ grant_type: 'authorization_code', code: f.code, code_verifier: f.verifier, client_id: f.reg.body.client_id }, s, cfg)).body;
  const r1 = await O.token({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: f.reg.body.client_id }, s, cfg);
  assert.equal(r1.status, 200); assert.notEqual(r1.body.access_token, t.access_token);
  assert.equal((await O.token({ grant_type: 'refresh_token', refresh_token: t.refresh_token }, s, cfg)).body.error, 'invalid_grant', 'rotated');
  assert.equal(await O.verifyAccess('Bearer ' + r1.body.access_token, s, Object.assign({}, cfg, { resource: 'https://other/mcp' })), null);
  clock += 9 * 3600e3;   // access tokens last 8 hours
  assert.equal(await O.verifyAccess('Bearer ' + r1.body.access_token, s, cfg), null);
  assert.equal((await O.token({ grant_type: 'refresh_token', refresh_token: r1.body.refresh_token }, s, cfg)).status, 200, 'refresh still works after the access token expired');
  assert.equal(await O.verifyAccess('Bearer nonsense', s, cfg), null);
});

test('deny sends access_denied back to claude.ai', () => {
  const u = new URL(O.denyRedirect({ redirect_uri: CB, state: 'abc' }));
  assert.equal(u.searchParams.get('error'), 'access_denied'); assert.equal(u.searchParams.get('state'), 'abc');
});
