import assert from 'node:assert/strict';
import test from 'node:test';
import {proxy} from './edge-proxy.mjs';

const env = {PUBLIC_ORIGIN: 'https://public.example.com', UPSTREAM_ORIGIN: 'https://origin.example.com'};

test('pins origin and prefix, preserves cookie and CSRF, never follows or caches', async () => {
  const request = new Request(`${env.PUBLIC_ORIGIN}/daily?date=2026-01-01`, {
    method: 'POST', body: 'synthetic', headers: {cookie: 'session=fake', 'x-sportos-csrf': 'fake', 'x-forwarded-host': 'attacker.example'},
  });
  const response = await proxy(request, env, async (outgoing, options) => {
    assert.equal(outgoing.url, `${env.UPSTREAM_ORIGIN}/sportos-api/daily?date=2026-01-01`);
    assert.equal(outgoing.headers.get('cookie'), 'session=fake');
    assert.equal(outgoing.headers.get('x-sportos-csrf'), 'fake');
    assert.equal(outgoing.headers.has('x-forwarded-host'), false);
    assert.equal(await outgoing.text(), 'synthetic');
    assert.equal(options.redirect, 'manual');
    return new Response(null, {status: 302, headers: {location: 'https://example.com', 'set-cookie': 'session=fake; Secure'}});
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), 'https://example.com');
  assert.equal(response.headers.get('set-cookie'), 'session=fake; Secure');
  assert.match(response.headers.get('cache-control'), /no-store/);
});

test('rejects foreign authorities and returns generic origin failures', async () => {
  assert.equal((await proxy(new Request('https://foreign.example.com/health'), env, () => assert.fail())).status, 421);
  const response = await proxy(new Request(`${env.PUBLIC_ORIGIN}/health`), env, () => {throw new Error('secret');});
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /secret/);
});
