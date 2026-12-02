/* Claude connector sign-in page (OAuth 2.1 authorization endpoint UI). claude.ai opens it with the standard OAuth query
   parameters; the person signs in with their SO-app account and approves; the server (oauthApprove) issues a one-time code
   and the page sends the browser back to claude.ai. The password goes only to this app's own login, as on the main page. */
(function () {
  'use strict';
  var API = (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '/api';
  var q = new URLSearchParams(location.search);
  var request = {};
  ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'].forEach(function (k) { if (q.has(k)) request[k] = q.get(k); });
  var $ = function (id) { return document.getElementById(id); };
  function call(action, body) {
    return fetch(API, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(Object.assign({ action: action }, body || {})) })
      .then(function (r) { return r.json(); }).catch(function () { return { ok: false, error: 'Cannot reach the app. Check your connection and try again.' }; });
  }
  function fail(msg) { $('err').textContent = msg; }
  // the address must be a plain https/localhost URL the server already accepted for this client
  function go(url) { if (/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(url)) location.replace(url); else fail('Unexpected return address.'); }

  call('oauthDescribe', { request: request }).then(function (d) {
    if (!d.ok) { $('who').textContent = 'This link cannot be used.'; fail(d.error || 'Start the connection again from claude.ai.'); return; }
    $('who').textContent = (d.client_name || 'Claude') + ' is asking to read CAMCO Shop Order Tracking data as you.';
    $('what').hidden = false; $('login').hidden = false; $('email').focus();
  });
  $('deny').onclick = function () {
    call('oauthApprove', { request: request, deny: true, idToken: '' }).then(function (r) { if (r.redirect) go(r.redirect); else { $('who').textContent = 'Cancelled. You can close this window.'; $('login').hidden = true; } });
  };
  $('login').onsubmit = function (e) {
    e.preventDefault(); fail(''); $('go').disabled = true; $('go').textContent = 'Signing in…';
    call('login', { email: $('email').value.trim(), password: $('password').value }).then(function (s) {
      if (!s.ok) { $('go').disabled = false; $('go').textContent = 'Sign in and allow'; fail(s.error || 'Sign-in failed.'); return; }
      $('password').value = '';
      return call('oauthApprove', { request: request, idToken: s.token }).then(function (r) {
        call('logout', { idToken: s.token });   // the app session was only needed for this approval
        if (!r.ok) { $('go').disabled = false; $('go').textContent = 'Sign in and allow'; fail(r.error || 'Could not connect.'); return; }
        $('who').innerHTML = ''; $('who').append(document.createTextNode('Connected. Returning to Claude…')); $('who').className = 'ok';
        $('login').hidden = true; $('what').hidden = true; go(r.redirect);
      });
    });
  };
})();
