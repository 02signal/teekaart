import { test, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleSubscribe } from '../lib/subscribe-core.mjs';

const pages = ['kuts', 'nis2', 'kuberturvalisuse-seadus', 'kuberturbe-teekaart', 'perearstikeskuse-kuberturvalisus'];
const ingress = 'https://receiver.example.invalid/capture';
const envKeys = ['AMOS_TOPIC_CAPTURE_URL', 'TURNSTILE_SECRET_KEY', 'TEEKAART_SOURCE_PAGE'];
const saved = { ...process.env };
let sent, responseStatus;
beforeEach(t => {
  sent = [];
  responseStatus = 202;
  for (const key of envKeys) delete process.env[key];
  process.env.AMOS_TOPIC_CAPTURE_URL = ingress;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    sent.push({ url, opts });
    return { ok: responseStatus === 202, status: responseStatus };
  });
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
});
afterEach(() => {
  for (const key of envKeys) {
    if (key in saved) process.env[key] = saved[key];
    else delete process.env[key];
  }
});

const form = () => ({
  kind: 'b2b_inquiry', topic: 'projekt', source_site: 'funnel_teekaart',
  email: 'test@example.invalid', form_ts: Date.now() - 10_000, company_name: 'Test',
  request_summary: 'Test · Leht: nis2 · Kampaania: kuts',
  source_page: 'kuts', sourcePage: 'nis2', form_name: 'kuts'
});

async function post(adapter, page, body) {
  const endpoint = page ? 'kyber/' + page : 'subscribe';
  const url = '/api/' + endpoint + '?source_page=nis2';
  const headers = { 'x-source-page': 'kuts', referer: 'https://example.invalid/kuts/' };
  if (adapter === 'Pages') {
    const { onRequestPost } = await import('../functions/api/' + endpoint + '.js');
    const request = new Request('https://example.invalid' + url, { method: 'POST', headers, body: JSON.stringify(body) });
    return (await onRequestPost({ request, env: process.env, params: { page: 'nis2' } })).status;
  }
  const { default: handler } = await import('../api/' + endpoint + '.js');
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json() {} };
  await handler({ method: 'POST', url, query: { source_page: 'nis2' }, headers, body }, res);
  return res.code;
}

for (const adapter of ['Vercel', 'Pages']) {
  test(adapter + ': only the fixed route names an inquiry, and only after server opt-in', async () => {
    const body = form();
    for (const setting of [undefined, 'true', '1']) {
      if (setting === undefined) delete process.env.TEEKAART_SOURCE_PAGE;
      else process.env.TEEKAART_SOURCE_PAGE = setting;
      for (const page of [null, ...pages]) {
        assert.equal(await post(adapter, page, body), 200);
        assert.equal(sent.length, 1);
        const { url, opts } = sent.pop();
        assert.equal(url, ingress);
        assert.equal(opts.method, 'POST');
        const { captured_at, ...wire } = JSON.parse(opts.body);
        assert.ok(Number.isFinite(Date.parse(captured_at)));
        assert.deepEqual(wire, {
          kind: 'b2b_inquiry', interest_topic: 'projekt', source_site: 'funnel_teekaart',
          email: body.email, company_name: body.company_name, request_summary: body.request_summary,
          ...(setting === '1' && page ? { source_page: page } : {})
        });
      }
    }
  });

  test(adapter + ': project only, spam, Turnstile, bounded summary and no retry', async () => {
    process.env.TEEKAART_SOURCE_PAGE = '1';
    const submit = extra => post(adapter, 'kuts', { ...form(), ...extra });
    for (const extra of [{kind:'erasure'}, {kind:'topic_subscribe'}, {topic:'other'}, {source_site:'other'}]) {
      assert.equal(await submit(extra), 400);
    }
    assert.equal(await submit({ website: 'bot' }), 200);
    assert.equal(await submit({ form_ts: Date.now() }), 200);
    assert.equal(await submit({ form_ts: Date.now() - 25 * 3600_000 }), 400);
    if (adapter === 'Pages') assert.equal(await submit({ request_summary: 'x'.repeat(40000) }), 400);
    process.env.TURNSTILE_SECRET_KEY = 'test';
    assert.equal(await submit({}), 400);
    assert.equal(sent.length, 0);
    delete process.env.TURNSTILE_SECRET_KEY;
    for (const status of [429, 422]) {
      responseStatus = status;
      assert.equal(await submit({ request_summary: 'x'.repeat(700) }), status === 429 ? 429 : 502);
      assert.equal(sent.length, 1);
      const wire = JSON.parse(sent.pop().opts.body);
      assert.equal(wire.source_page, 'kuts');
      assert.equal(wire.request_summary.length, 600);
    }
  });
}

test('unknown endpoint identifiers fail closed', async () => {
  const reply = await handleSubscribe({ method: 'POST', body: form(), env: process.env, sourcePage: 'unknown' });
  assert.equal(reply.status, 400);
  assert.equal(sent.length, 0);
});
