import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { MIN_FILL_MS, MAX_FILL_MS, spamReason } from '../lib/subscribe-core.mjs';

const pages = ['', 'kuts', 'nis2', 'kuberturvalisuse-seadus', 'kuberturbe-teekaart', 'kuberturvalisuse-seadus/perearstikeskus'];
const opened = Date.UTC(2026, 0, 1);

function load(page, stale = false, { skew = 0, header, delay = 0, bothUncertain = false, fault } = {}) {
  const html = readFileSync(new URL('../dist/' + page + '/index.html', import.meta.url), 'utf8');
  assert.match(html, /<button [^>]*aria-describedby="form-status"[^>]*type="submit"/);
  assert.match(html, /id="form-status" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(html, /name="consent" required/);
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).filter(s => s.includes('teekaartTiming'));
  const button = {
    disabled: true, textContent: 'Saada päring',
    setAttribute(k,v) { this[k] = v; }, removeAttribute(k) { delete this[k]; }
  };
  const events = [], requests = [], timers = [], status = {};
  const values = { company: 'Test', consent: 'on', email: 'test@example.invalid' };
  let submit, edit, checkMail, now = opened;
  const emailLink = { hidden: false };
  const form = {
    querySelector: () => button,
    addEventListener(type, fn) { if (type === 'submit') submit = fn; if (type === 'input') edit = fn; },
    reset() { events.push('reset'); }
  };
  const sandbox = {
    Date: class extends Date { static now() { return now; } },
    setTimeout(fn, delay) { timers.push({ at: now + delay, fn }); },
    FormData: class { get(key) { return values[key] || ''; } },
    window: { location: {}, teekaartGetAttribution: () => ({ utm_campaign: "test_campaign" }), performance: { now: () => now - opened }, turnstile: { reset() { events.push('turnstile'); } }, teekaartTrack(e) { events.push(e); } },
    document: {
      querySelector: s => ({ '#lead-form': form, '#form-status': status,
        '#form-email-option a': { addEventListener(_, fn) { checkMail = fn; } } })[s],
      getElementById: s => s === 'form-email-option' ? emailLink : null
    },
    fetch: async (url, opts) => {
      requests.push({ url, data: JSON.parse(opts.body), now });
      if (fault && requests.length === 1) {
        if (fault === "lost") throw new Error("offline");
        const status = fault === "broken" ? 200 : fault;
        return { status, ok: status === 200, json: async () => {
          if (fault === "broken") throw new Error("json");
          return { message: "test" };
        } };
      }
      if (stale && requests.length === 1) {
        now += 270; // the new timestamp must be the response time
        return { status: 400, json: async () => ({ code: 'form_stale' }) };
      }
      const checkedAt = now - skew;
      now += delay;
      const stamp = requests.length <= (bothUncertain ? 2 : 1) && header !== undefined ? header : String(checkedAt);
      const headers = new Headers(stamp === null ? {} : { 'x-form-time': stamp });
      if (checkedAt - requests.at(-1).data.form_ts > MAX_FILL_MS) {
        return { status: 400, headers, json: async () => ({ code: 'form_stale' }) };
      }
      return { status: 200, ok: true, headers, json: async () => ({ ok: true }) };
    }
  };
  for (const script of scripts) runInNewContext(script, sandbox);
  return {
    button, status, events, requests, timers, emailLink,
    mail: () => sandbox.window.location.href,
    contact: () => checkMail({ preventDefault() {} }),
    edit(key, value) { values[key] = value; edit(); },
    press: () => submit({ preventDefault() {} }),
    advance(ms) {
      now += ms;
      while (timers.length && timers[0].at <= now) timers.shift().fn();
    }
  };
}

for (const page of pages) {
  for (const scenario of ['early', 'expired', 'server stale', 'clock']) {
    test('/' + page + ' ' + scenario + ': wait, keep answers, then require another press', async () => {
      const server = scenario === 'server stale';
      const elapsed = scenario === 'clock' ? -60000 : server ? MAX_FILL_MS : scenario === 'expired' ? MAX_FILL_MS + 1 : 500;
      const delay = scenario === 'early' ? MIN_FILL_MS - elapsed : MIN_FILL_MS;
      const actualStart = scenario === 'early' ? opened : opened + elapsed + (server ? 270 : 0);
      const tab = load(page, server);
      tab.advance(elapsed);
      await tab.press();
      assert.match(tab.status.textContent, /Päring on saatmata.*Vastused on alles/);
      assert.match(tab.status.textContent, scenario === 'clock' ? /kellaaeg/ : scenario === 'early' ? /äsja/ : /liiga kaua/);
      assert.equal(tab.button['aria-disabled'], 'true');
      tab.advance(delay - 1);
      await tab.press();
      assert.equal(tab.timers.length, 1);
      tab.advance(1);
      assert.equal(tab.button['aria-disabled'], undefined);
      assert.match(tab.status.textContent, /vajutage uuesti/);
      assert.equal(tab.requests.length, server ? 1 : 0);
      assert.deepEqual(tab.events, server ? ['lead_form_submit_attempt', 'turnstile'] : scenario === 'early' ? [] : ['turnstile']);
      await tab.press();
      assert.equal(tab.requests.length, server ? 2 : 1);
      const { url, data, now } = tab.requests.at(-1);
      const tag = page.endsWith('/perearstikeskus') ? 'perearstikeskuse-kuberturvalisus' : page;
      assert.equal(url, tag && process.env.PUBLIC_TEEKAART_SOURCE_PAGE === '1' ? '/api/kyber/' + tag : '/api/subscribe');
      assert.equal(data.company_name, 'Test');
      assert.equal(data.form_ts, actualStart);
      assert.equal(spamReason(data, now), null);
      assert.equal(tab.events.filter(e => e === 'lead_form_submit').length, 1);
      assert.equal(tab.events.filter(e => e === 'reset').length, 1);
    });
  }
}

for (const page of pages) {
  test('/' + page + ' waits from receipt after clock skew, without backdating or auto-submit', async () => {
    for (const [age, skew] of [[3000, 500], [6000, 4000], [6000, 360000], [6000, -MAX_FILL_MS]]) {
      const tab = load(page, false, { skew, delay: 280 });
      tab.advance(age);
      await tab.press();
      assert.equal(tab.requests.length, 1);
      const checkedAt = opened + age - skew;
      assert.ok(spamReason(tab.requests[0].data, checkedAt));
      assert.match(tab.status.textContent, /Vastused on alles/);
      tab.advance(MIN_FILL_MS - 1);
      await tab.press();
      assert.equal(tab.requests.length, 1);
      assert.deepEqual(tab.events, ['lead_form_submit_attempt', 'turnstile']);
      tab.advance(1);
      assert.match(tab.status.textContent, /vajutage uuesti/);
      assert.equal(tab.requests.length, 1);
      await Promise.all([tab.press(), tab.press()]);
      assert.equal(tab.requests.length, 2);
      const retry = tab.requests[1];
      assert.deepEqual(retry.data, { ...tab.requests[0].data, form_ts: checkedAt });
      assert.equal(spamReason(retry.data, retry.now - skew), null);
      assert.equal(tab.events.filter(e => e === 'lead_form_submit').length, 1);
      assert.equal(tab.events.filter(e => e === 'reset').length, 1);
    }
  });

  test('/' + page + ' email case cannot unlock an unconfirmed inquiry', async () => {
    const tab = load(page, false, { header: null });
    tab.edit('email', 'Test@Example.invalid');
    tab.advance(6000);
    await tab.press();
    assert.equal(tab.requests[0].data.email, 'Test@Example.invalid');
    tab.edit('email', 'test@example.invalid');
    assert.equal(tab.button.disabled, true);
    assert.equal(tab.emailLink.hidden, false);
    await tab.press();
    assert.equal(tab.requests.length, 1);
    assert.deepEqual(tab.events, ['lead_form_submit_attempt', 'turnstile']);
    tab.edit('email', 'other@Example.invalid');
    assert.equal(tab.button.disabled, false);
    await tab.press();
    assert.equal(tab.requests.length, 2);
    assert.equal(tab.requests[1].data.email, 'other@Example.invalid');
    assert.equal(tab.events.filter(e => e === 'lead_form_submit').length, 1);
  });

  test('/' + page + ' holds uncertain submissions until the inquiry changes', async () => {
    for (const header of [null, 'invalid', '123', String(opened + 2 * MAX_FILL_MS)]) {
      const tab = load(page, false, { header });
      tab.advance(6000);
      await tab.press();
      assert.equal(tab.emailLink.hidden, false);
      assert.match(tab.status.textContent, /Saatmist ei saanud kinnitada/);
      assert.match(tab.status.textContent, /muutke vastust ja vajutage uuesti saatmisnuppu/);
      tab.advance(6000);
      tab.edit('company', '  Test  ');
      tab.edit('consent', '');
      tab.edit('consent', 'on');
      await tab.press();
      assert.equal(tab.button.disabled, true);
      tab.edit('email', 'other@example.invalid');
      assert.equal(tab.button.disabled, false);
      tab.edit('email', 'test@example.invalid');
      assert.equal(tab.button.disabled, true);
      await tab.press();
      assert.equal(tab.requests.length, 1);
      assert.deepEqual(tab.events, ['lead_form_submit_attempt', 'turnstile']);
      tab.edit('email', 'new@example.invalid');
      await tab.press();
      assert.equal(tab.requests.length, 2);
      assert.equal(tab.requests[1].data.email, 'new@example.invalid');
      assert.equal(tab.events.filter(e => e === 'lead_form_submit').length, 1);
      assert.equal(tab.events.filter(e => e === 'reset').length, 1);
    }
  });
}

test('a later answer does not unlock an earlier uncertain inquiry in the same document', async () => {
  for (const page of pages) {
    for (const bothUncertain of [false, true]) {
      const tab = load(page, false, { header: null, bothUncertain });
      tab.advance(6000);
      await tab.press();
      assert.equal(tab.button.disabled, true);
      tab.edit('email', 'second@example.invalid');
      await tab.press();
      assert.equal(tab.requests.length, 2);
      assert.equal(tab.events.includes('lead_form_submit'), !bothUncertain);
      tab.advance(6000);
      tab.edit('email', 'TEST@EXAMPLE.INVALID');
      assert.equal(tab.button.disabled, true, page + ': A must stay locked after B');
      await tab.press();
      assert.equal(tab.requests.length, 2);
      if (bothUncertain) {
        tab.edit('email', 'second@example.invalid');
        await tab.press();
        assert.equal(tab.requests.length, 2);
      }
      tab.edit('email', 'third@example.invalid');
      await tab.press();
      assert.equal(tab.requests.length, 3);
      assert.equal(tab.events.filter(e => e === 'lead_form_submit').length, bothUncertain ? 1 : 2);
    }
  }
});

for (const page of pages) {
  test('/' + page + ' lost receipt: no duplicate, manual email retains the original request', async () => {
    for (const fault of ['lost', 'broken', 502]) {
      const t = load(page, false, { fault });
      const clinic = page.endsWith('perearstikeskus');
      const detail = !page ? 'problem' : clinic ? 'lists' : 'activity';
      const original = !page ? 'TEST_QUESTION' : clinic ? '3' : 'Tootmine';
      const pageTag = clinic ? 'perearstikeskuse-kuberturvalisus' : page;
      t.edit(detail, original);
      t.advance(6000);
      await t.press();
      assert.equal(t.mail(), undefined);
      assert.equal(t.events.filter(e => e === 'turnstile').length, 1);
      assert.equal(t.emailLink.hidden, false);
      assert.equal(t.button.disabled, true);
      assert.match(t.status.textContent, /Saatmist ei saanud kinnitada.*info@02signal\.ai/);
      t.edit('email', 'TEST@example.invalid');
      await t.press();
      assert.equal(t.requests.length, 1);
      assert.ok(!t.events.includes('lead_form_submit') && !t.events.includes('reset'));
      t.edit('consent', '');
      t.contact();
      assert.equal(t.mail(), undefined);
      t.edit('consent', 'on');
      t.contact();
      const body = new URL(t.mail()).searchParams.get("body");
      const context = page ? ['Leht: ' + pageTag, 'Kampaania: test_campaign'] : ['UTM campaign: test_campaign'];
      for (const line of ['Palun kontrollige', clinic ? 'Nimistuid: 3' : original, 'TEST@example.invalid', ...context]) {
        assert.ok(body.includes(line), line);
      }
      t.edit(detail, clinic ? '4' : 'Muu');
      await t.press();
      assert.equal(t.requests.length, 2);
      assert.equal(t.events.filter(e => e === 'lead_form_submit').length, 1);
    }
  });

  test('/' + page + ' keeps the same static contact with or without scripts and after a rate limit', async () => {
    const html = readFileSync(new URL('../dist/' + page + '/index.html', import.meta.url), 'utf8');
    const note = html.match(/<\/form>\s*<p class="form-note" id="form-email-option">([^]*?)<\/p>/)?.[1];
    assert.match(note, /Kui saatmisnupp ei tööta või kinnitust ei tule, kirjutage <a href="mailto:info@02signal\.ai\?subject=[^"&]+"[^>]+>info@02signal\.ai<\/a>\./);
    assert.equal(html.match(/id="form-email-option"/g).length, 1);
    const t = load(page, false, { fault: 429 });
    assert.equal(t.emailLink.hidden, false);
    t.advance(6000);
    await t.press();
    assert.equal(t.emailLink.hidden, false);
    assert.equal(t.mail(), undefined);
    assert.equal(t.requests.length, 1);
    assert.equal(t.button.disabled, false);
  });

  test('/' + page + ' pre-capture rejection still offers an email draft', async () => {
    for (const fault of [400, 503]) {
      const t = load(page, false, { fault });
      t.advance(6000);
      await t.press();
      assert.equal(t.button.disabled, false);
      assert.equal(t.requests.length, 1);
      assert.match(t.mail(), /^mailto:info@02signal\.ai/);
      assert.match(t.status.textContent, /Päring jäi saatmata.*info@02signal\.ai/);
      assert.equal(t.emailLink.hidden, false);
      assert.ok(!t.events.includes('lead_form_submit') && !t.events.includes('reset'));
    }
  });
}
