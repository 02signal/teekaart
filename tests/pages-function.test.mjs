import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost, onRequestOptions, onRequest } from '../functions/api/subscribe.js';
import vercelHandler from '../api/subscribe.js';

const URL_ = 'https://teekaart.example/api/subscribe';
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const realFetch = globalThis.fetch;
const realLog = console.log;
const realErr = console.error;
const realEnv = { ...process.env };
const ENV_KEYS = ['AMOS_TOPIC_CAPTURE_URL', 'AMOS_CAPTURE_TOKEN', 'AMOS_ERASURE_URL', 'TURNSTILE_SECRET_KEY'];
let calls;

beforeEach(() => {
  calls = [];
  for (const k of ENV_KEYS) delete process.env[k];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; };
  console.log = () => {};
  console.error = () => {};
  process.env.AMOS_TOPIC_CAPTURE_URL = 'https://ingress.example/capture';
  process.env.AMOS_CAPTURE_TOKEN = 'tok-test';
});
afterEach(() => {
  globalThis.fetch = realFetch; console.log = realLog; console.error = realErr;
  for (const k of ENV_KEYS) { if (k in realEnv) process.env[k] = realEnv[k]; else delete process.env[k]; }
});

const env = () => ({ AMOS_TOPIC_CAPTURE_URL: 'https://ingress.example/capture', AMOS_CAPTURE_TOKEN: 'tok-test' });
const base = () => ({
  kind: 'b2b_inquiry', email: 'a@example.com', topic: 'projekt',
  source_site: 'funnel_teekaart', website: '', form_ts: Date.now() - 10_000,
});
const post = (text, e = env()) =>
  onRequestPost({ request: new Request(URL_, { method: 'POST', body: text }), env: e });
const postJson = (obj, e) => post(JSON.stringify(obj), e);
const result = async (resp) => [resp.status, await resp.json()];

async function viaVercel(body, method = 'POST') {
  const res = { setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await vercelHandler({ method, body }, res);
  return [res.code, res.body];
}

test('valid request is forwarded with url, bearer token and body; JSON headers set', async () => {
  const resp = await postJson({ ...base(), company_name: 'Test OÜ' });
  assert.equal(resp.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(resp.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await result(resp), [200, { ok: true }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://ingress.example/capture');
  assert.equal(calls[0].init.headers.authorization, 'Bearer tok-test');
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.interest_topic, 'projekt');
  assert.equal(sent.company_name, 'Test OÜ');
  assert.equal(sent.source_site, 'funnel_teekaart');
});

test('spam traps: silent 200, not forwarded', async () => {
  const noTs = base(); delete noTs.form_ts;
  for (const b of [{ ...base(), website: 'x' }, noTs, { ...base(), form_ts: Date.now() - 500 }]) {
    assert.deepEqual(await result(await postJson(b)), [200, { ok: true }]);
  }
  assert.equal(calls.length, 0);
});

test('capture URL missing: 503; not forwarded', async () => {
  assert.equal((await postJson(base(), {})).status, 503);
  assert.equal(calls.length, 0);
});

test('methods: GET/PUT/DELETE/OPTIONS give 405', async () => {
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const r = await onRequest({ request: new Request(URL_, { method }), env: env() });
    assert.deepEqual(await result(r), [405, { message: 'Method not allowed' }]);
  }
  assert.deepEqual(await result(await onRequestOptions()), [405, { message: 'Method not allowed' }]);
});

test('body over 32768 bytes and invalid JSON: 400', async () => {
  const big = JSON.stringify({ ...base(), request_summary: 'x'.repeat(40000) });
  assert.deepEqual(await result(await post(big)), [400, { message: 'Vigane päring.' }]);
  assert.deepEqual(await result(await post('{not json')), [400, { message: 'Vigane päring.' }]);
  assert.deepEqual(await result(await post('')), [400, { message: 'Vigane päring.' }]);
  assert.equal(calls.length, 0);
});

test('upstream 429 passes through; 500 and network error give 502', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 429 });
  const [status, json] = await result(await postJson(base()));
  assert.equal(status, 429);
  assert.equal(json.ok, false);
  globalThis.fetch = async () => ({ ok: false, status: 500 });
  assert.equal((await postJson(base())).status, 502);
  globalThis.fetch = async () => { throw new Error('boom'); };
  assert.equal((await postJson(base())).status, 502);
});

test('Turnstile: secret + no token -> 400 in both adapters; siteverify never called', async () => {
  process.env.TURNSTILE_SECRET_KEY = 'test-secret';
  const p = await result(await postJson(base(), { ...env(), TURNSTILE_SECRET_KEY: 'test-secret' }));
  const v = await viaVercel(base());
  assert.equal(p[0], 400);
  assert.match(p[1].message, /Robotikontroll ei laadinud/);
  assert.deepEqual(p, v);
  assert.equal(calls.length, 0);
});

test('Turnstile: siteverify failure or outage fails open (forwarded) in both adapters', async () => {
  process.env.TURNSTILE_SECRET_KEY = 'test-secret';
  const withToken = { ...base(), cf_turnstile_response: 'tok' };
  const e = { ...env(), TURNSTILE_SECRET_KEY: 'test-secret' };
  const modes = {
    'success:false': async (url) => (url === SITEVERIFY
      ? { ok: true, json: async () => ({ success: false, 'error-codes': ['invalid-input-response'] }) }
      : { ok: true, status: 200 }),
    'network down': async (url) => { if (url === SITEVERIFY) throw new Error('down'); return { ok: true, status: 200 }; },
  };
  for (const [name, f] of Object.entries(modes)) {
    globalThis.fetch = async (url, init) => { calls.push({ url, init }); return f(url); };
    calls.length = 0;
    const p = await result(await postJson(withToken, e));
    assert.deepEqual(p, [200, { ok: true }], name);
    assert.equal(calls.length, 2, name); // siteverify + ingress
    calls.length = 0;
    assert.deepEqual(await viaVercel(withToken), p, name);
  }
});

test('Turnstile: client IP header is forwarded to siteverify (cf-connecting-ip)', async () => {
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return url === SITEVERIFY ? { ok: true, json: async () => ({ success: true }) } : { ok: true, status: 200 }; };
  const req = new Request(URL_, { method: 'POST', body: JSON.stringify({ ...base(), cf_turnstile_response: 't' }), headers: { 'cf-connecting-ip': '203.0.113.7' } });
  const r = await onRequestPost({ request: req, env: { ...env(), TURNSTILE_SECRET_KEY: 's' } });
  assert.equal(r.status, 200);
  assert.equal(new URLSearchParams(calls[0].init.body).get('remoteip'), '203.0.113.7');
});

test('Vercel adapter and Pages Function agree on the same input', async () => {
  const cases = [
    base(),
    { ...base(), website: 'bot' },
    { ...base(), email: 'nope' },
    { ...base(), topic: 'muu' },
    { ...base(), form_ts: Date.now() - 25 * 3600_000 },
    { ...base(), kind: 'erasure', form_ts: undefined },
    { ...base(), kind: 'topic_subscribe', field: 'x', outcomes: ['a', 'A', 'b'] },
  ];
  for (const c of cases) {
    assert.deepEqual(await result(await postJson(c)), await viaVercel(c), JSON.stringify(c));
  }
  const saved = process.env.AMOS_TOPIC_CAPTURE_URL;
  delete process.env.AMOS_TOPIC_CAPTURE_URL;
  assert.deepEqual(await result(await postJson(base(), {})), await viaVercel(base()));
  process.env.AMOS_TOPIC_CAPTURE_URL = saved;
  globalThis.fetch = async () => ({ ok: false, status: 429 });
  assert.deepEqual(await result(await postJson(base())), await viaVercel(base()));
  const g = await onRequest({ request: new Request(URL_, { method: 'GET' }), env: env() });
  assert.deepEqual(await result(g), await viaVercel(null, 'GET'));
  assert.deepEqual(await result(await post('{bad')), await viaVercel('{bad'));
});

for (const adapter of ['Pages', 'Vercel']) {
  test(adapter + ' samples the clock before validation for all POST replies, including silent drops', async t => {
    const epoch = Date.UTC(2026, 0, 1);
    let time;
    t.mock.method(Date, 'now', () => time);
    globalThis.fetch = async (_, opts) => {
      calls.push(JSON.parse(opts.body));
      time += 1400;
      return { ok: true, status: 202 };
    };
    const headers = { 'x-form-time': '123' };
    const send = async payload => {
      time = epoch;
      const body = JSON.stringify({ ...base(), form_ts: epoch - 3000, checkedAt: 123, ...payload });
      if (adapter === 'Pages') return onRequestPost({
        request: new Request(URL_, { method: 'POST', headers, body }), env: env()
      });
      const res = {
        headers: new Headers(), setHeader(k, v) { this.headers.set(k, v); },
        status(code) { this.code = code; return this; }, json(value) { this.value = value; }
      };
      await vercelHandler({ method: 'POST', headers, body }, res);
      return new Response(JSON.stringify(res.value), { headers: res.headers, status: res.code });
    };
    let accepted;
    for (const patch of [{}, { website: 'bot' }, { form_ts: undefined }, { form_ts: epoch - 2999 }, { form_ts: epoch + 360000 }]) {
      const response = await send(patch);
      assert.equal(response.headers.get('x-form-time'), String(epoch));
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const reply = [response.status, Object.fromEntries(response.headers), await response.text()];
      accepted ??= reply;
      assert.deepEqual(reply, accepted);
    }
    assert.equal(calls.length, 1);
    for (const key of ['form_ts', 'checkedAt', 'x-form-time']) assert.ok(!(key in calls[0]));
    const rejected = await send({ email: '' });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.headers.get('x-form-time'), String(epoch));
  });
}
