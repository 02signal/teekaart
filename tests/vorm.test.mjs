import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Form pages: phone is optional with one fixed label; a form left open over 24 h
// shows the server text, keeps the typed data and gets a fresh timestamp.
const read = (page) => readFileSync(new URL(`../src/pages/${page}.astro`, import.meta.url), 'utf8');
const FORM_PAGES = ["index", "kuberturbe-teekaart", "../components/KyberEelkontroll", "kuberturvalisuse-seadus/perearstikeskus"];
const PHONE_PAGES = ["index", "kuberturbe-teekaart", "kuberturvalisuse-seadus/perearstikeskus"];

test('phone field: optional, one fixed label, no nudging text', () => {
  for (const page of PHONE_PAGES) {
    const src = read(page);
    assert.ok(src.includes('<label for="phone">Telefon, ainult kui soovite kõnet</label>'), page);
    const input = src.match(/<input id="phone"[^>]*>/)[0];
    assert.doesNotMatch(input, /\brequired\b/, page);
    assert.doesNotMatch(src, /soovitame: vastame kiiremini|Telefon \(valikuline\)/, page);
  }
});

test('stale form: client shows server text, keeps data, refreshes timestamp', () => {
  for (const page of FORM_PAGES) {
    const src = read(page);
    assert.match(src, /let formLoadedAt = Date\.now\(\)/, page);
    assert.ok(src.includes('code === "form_stale"'), page);
    assert.ok(src.includes('Vorm oli liiga kaua lahti. Vajutage uuesti „Saada“, teie andmed on alles.'), page);
    const resets = src.match(/^\s+formLoadedAt = .*$/gm) ?? [];
    assert.ok(resets.length > 0, page);
    // Every refresh is older than the 3 s robot limit, so an immediate second press gets through.
    for (const line of resets) assert.match(line, /Date\.now\(\) - 4000;/, page);
  }
});

test('teekaart home form forwards name and phone inside the request summary, clipped', () => {
  const src = read('index');
  assert.ok(src.includes('payload.name && `Nimi: ${payload.name.slice(0, 80)}`'));
  assert.ok(src.includes('payload.phone && `Telefon: ${payload.phone.slice(0, 30)}`'));
  assert.ok(src.includes('.join(" · ").slice(0, 600)'));
  assert.ok(src.indexOf('Nimi: ${payload.name') < src.indexOf('Peamine mure:'), 'contact lines come first');
});

test('inquiry promise is one working day everywhere on the form pages', () => {
  for (const page of FORM_PAGES) assert.doesNotMatch(read(page), /(?<!\d)2 tööpäev/, page);
});

test('POST fallback and a working email link until the handler is attached, then one request at a time', async () => {
  for (const page of FORM_PAGES) {
    const src = read(page);
    assert.match(src, /<form id="lead-form" method="post"/, page);
    assert.match(src, /<button [^>]*type="submit" disabled>/, page);
    assert.match(src, /id="form-email-option">[^<]*<a href=\{emailHref\}/, page);
    const script = src.match(/<script is:inline define:vars=\{\{ emailHref(?:, page, submitUrl)? \}\}>([\s\S]*?)<\/script>/)[1];
    const button = { disabled: true }, fallback = { hidden: false }, requests = [];
    let submit;
    const form = {
      querySelector: () => button,
      addEventListener(type, fn) {
        assert.equal(type, 'submit');
        assert.equal(button.disabled, true);
        submit = fn;
      }
    };
    runInNewContext(script, {
      page: 'kuts', submitUrl: '/api/subscribe',
      document: {
        querySelector: s => ({ '#lead-form': form, '#form-status': {} })[s],
        getElementById: s => s === 'form-email-option' ? fallback : null
      },
      window: {}, FormData: class { get() { return ''; } },
      fetch: async (url, opts) => {
        requests.push([url, opts.method]);
        return { status: 429, json: async () => ({}) };
      }
    });
    assert.equal(button.disabled, false);
    assert.equal(fallback.hidden, true);
    let stopped = 0;
    const event = { preventDefault() { stopped++; } };
    const first = submit(event);
    assert.equal(button.disabled, true);
    await Promise.all([first, submit(event)]);
    assert.equal(stopped, 2);
    assert.deepEqual(requests, [['/api/subscribe', 'POST']]);
    assert.equal(button.disabled, false, 'retry after a rate limit');
  }
});
