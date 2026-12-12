/**
 * OAuth 2.1 sign-in for the Claude connector (MCP authorization, authorization-code + PKCE, dynamic client registration).
 * A claude.ai Team/Enterprise Owner adds the connector once; each person clicks Connect, signs in with their SO-app
 * account on the CAMCO page (frontend/oauth.html) and claude.ai receives tokens tied to that person (and role).
 *
 * Pure logic; storage is injected so the same code runs in the Edge Function (Postgres) and the mock server (memory):
 *   store = { saveClient(c), getClient(id), saveCode(hash, rec), takeCode(hash) -> rec|null (one use only),
 *             saveToken(hash, rec), getToken(hash) -> rec|null, revokeToken(hash) }
 *   cfg   = { issuer, authorizeUrl, tokenUrl, registerUrl, resource (the MCP URL), resourceMetadataUrl, now() }
 * Only SHA-256 hashes of codes and tokens are stored.
 */
var SOOAuth = (function () {
  var CODE_TTL = 10 * 60e3, ACCESS_TTL = 8 * 3600e3, REFRESH_TTL = 60 * 86400e3;
  var SCOPE = 'read';
  // where an authorization code may be sent: claude.ai / claude.com connector callbacks, and localhost for testing tools
  var REDIRECTS = [/^https:\/\/claude\.ai\/api\/mcp\/auth_callback$/, /^https:\/\/claude\.com\/api\/mcp\/auth_callback$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/[^\s]*$/];
  var validRedirect = function (u) { return typeof u === 'string' && u.length < 500 && REDIRECTS.some(function (re) { return re.test(u); }); };

  var cryptoApi = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto : require('crypto').webcrypto;
  function randomHex(n) { var b = new Uint8Array(n); cryptoApi.getRandomValues(b); return Array.from(b).map(function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
  async function sha256(s) { return new Uint8Array(await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
  async function hashHex(s) { return Array.from(await sha256(s)).map(function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
  async function pkceS256(verifier) {
    var b = await sha256(verifier), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    var b64 = typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function oauthError(status, error, description) { return { status: status, body: { error: error, error_description: description } }; }

  // ---- discovery documents
  function authorizationServerMetadata(cfg) {
    return { issuer: cfg.issuer, authorization_endpoint: cfg.authorizeUrl, token_endpoint: cfg.tokenUrl, registration_endpoint: cfg.registerUrl,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE], service_documentation: 'https://so.amanasystem.com' };
  }
  function protectedResourceMetadata(cfg) {
    return { resource: cfg.resource, authorization_servers: [cfg.issuer], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'CAMCO Shop Order Tracking' };
  }
  function challengeHeader(cfg) { return 'Bearer resource_metadata="' + cfg.resourceMetadataUrl + '", scope="' + SCOPE + '"'; }

  // ---- dynamic client registration (RFC 7591): public clients only, claude.ai callbacks only
  async function register(body, store) {
    body = body || {};
    var uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    if (!uris.length || !uris.every(validRedirect)) return oauthError(400, 'invalid_redirect_uri', 'Only claude.ai connector callbacks are allowed.');
    var client = { client_id: 'cso_' + randomHex(16), client_name: String(body.client_name || 'Claude').slice(0, 100), redirect_uris: uris, created_at: new Date().toISOString() };
    await store.saveClient(client);
    return { status: 201, body: { client_id: client.client_id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: client.client_name, redirect_uris: uris,
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: SCOPE } };
  }

  /** The sign-in page asks what is being authorized (shown to the person) before they approve. */
  async function describe(p, store) {
    var c = await store.getClient(String(p.client_id || ''));
    if (!c) return { ok: false, error: 'This connection request is not recognised (unknown client). Start again from claude.ai.' };
    if (c.redirect_uris.indexOf(p.redirect_uri) < 0) return { ok: false, error: 'This connection request has an unexpected return address. Start again from claude.ai.' };
    if (p.response_type !== 'code' || !p.code_challenge || p.code_challenge_method !== 'S256') return { ok: false, error: 'This connection request is incomplete. Start again from claude.ai.' };
    return { ok: true, client_name: c.client_name };
  }

  /** The signed-in person approved: issue a one-time code and return the URL to send the browser back to. */
  async function approve(p, email, store, cfg) {
    var d = await describe(p, store); if (!d.ok) return d;
    if (p.resource && p.resource !== cfg.resource) return { ok: false, error: 'This connection request is for a different server.' };
    var code = randomHex(32);
    await store.saveCode(await hashHex(code), { client_id: p.client_id, email: email, redirect_uri: p.redirect_uri, code_challenge: p.code_challenge, resource: cfg.resource, scope: SCOPE, expires_at: new Date(cfg.now() + CODE_TTL).toISOString() });
    var sep = p.redirect_uri.indexOf('?') >= 0 ? '&' : '?';
    return { ok: true, redirect: p.redirect_uri + sep + 'code=' + encodeURIComponent(code) + (p.state ? '&state=' + encodeURIComponent(p.state) : '') + '&iss=' + encodeURIComponent(cfg.issuer) };
  }
  function denyRedirect(p) {
    var sep = String(p.redirect_uri).indexOf('?') >= 0 ? '&' : '?';
    return String(p.redirect_uri) + sep + 'error=access_denied' + (p.state ? '&state=' + encodeURIComponent(p.state) : '');
  }

  async function issue(rec, store, cfg) {
    var access = randomHex(32), refresh = randomHex(32), now = cfg.now();
    await store.saveToken(await hashHex(access), { kind: 'access', email: rec.email, client_id: rec.client_id, resource: cfg.resource, scope: SCOPE, expires_at: new Date(now + ACCESS_TTL).toISOString() });
    await store.saveToken(await hashHex(refresh), { kind: 'refresh', email: rec.email, client_id: rec.client_id, resource: cfg.resource, scope: SCOPE, expires_at: new Date(now + REFRESH_TTL).toISOString() });
    return { status: 200, body: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: SCOPE } };
  }

  /** Token endpoint: authorization_code (with PKCE) or refresh_token (rotated: an old refresh token works once). */
  async function token(p, store, cfg) {
    p = p || {};
    if (p.grant_type === 'authorization_code') {
      if (!p.code || !p.code_verifier || !p.client_id) return oauthError(400, 'invalid_request', 'code, code_verifier and client_id are required.');
      var rec = await store.takeCode(await hashHex(String(p.code)));
      if (!rec || Date.parse(rec.expires_at) < cfg.now()) return oauthError(400, 'invalid_grant', 'The code is invalid, used or expired.');
      if (rec.client_id !== p.client_id || (p.redirect_uri && rec.redirect_uri !== p.redirect_uri)) return oauthError(400, 'invalid_grant', 'The code was issued to another client.');
      if ((await pkceS256(String(p.code_verifier))) !== rec.code_challenge) return oauthError(400, 'invalid_grant', 'PKCE verification failed.');
      if (p.resource && p.resource !== cfg.resource) return oauthError(400, 'invalid_target', 'Unknown resource.');
      return issue(rec, store, cfg);
    }
    if (p.grant_type === 'refresh_token') {
      if (!p.refresh_token) return oauthError(400, 'invalid_request', 'refresh_token is required.');
      var h = await hashHex(String(p.refresh_token)), t = await store.getToken(h);
      if (!t || t.kind !== 'refresh' || t.revoked_at || Date.parse(t.expires_at) < cfg.now()) return oauthError(400, 'invalid_grant', 'The refresh token is invalid or expired.');
      if (p.client_id && p.client_id !== t.client_id) return oauthError(400, 'invalid_grant', 'The refresh token was issued to another client.');
      if ((await store.revokeToken(h)) === false) return oauthError(400, 'invalid_grant', 'The refresh token was already used.');   // two refreshes at once: only one wins
      return issue(t, store, cfg);
    }
    return oauthError(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }

  /** The MCP endpoint: the person behind a bearer token, or null. */
  async function verifyAccess(authHeader, store, cfg) {
    var m = String(authHeader || '').match(/^Bearer\s+([0-9a-f]{64})$/i);
    if (!m) return null;
    var t = await store.getToken(await hashHex(m[1].toLowerCase()));
    if (!t || t.kind !== 'access' || t.revoked_at || Date.parse(t.expires_at) < cfg.now() || t.resource !== cfg.resource) return null;
    return t.email;
  }

  return { authorizationServerMetadata: authorizationServerMetadata, protectedResourceMetadata: protectedResourceMetadata, challengeHeader: challengeHeader,
    register: register, describe: describe, approve: approve, denyRedirect: denyRedirect, token: token, verifyAccess: verifyAccess, validRedirect: validRedirect,
    pkceS256: pkceS256, hashHex: hashHex, SCOPE: SCOPE };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SOOAuth;
