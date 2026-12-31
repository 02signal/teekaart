import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Count even attempted accesses inside try/catch, including globalThis and window aliases.
function forbidStorage(window, sandbox, accesses) {
  for (const scope of [window, sandbox]) {
    for (const key of ['sessionStorage', 'localStorage']) {
      const fail = () => { accesses.push(key); throw new Error('Storage access: ' + key); };
      Object.defineProperty(scope, key, {get: fail, set: fail});
    }
  }
}

const origin = 'https://teekaart.ee';
const ad = '/nis2/?utm_source=google&utm_medium=cpc&utm_campaign=test_nis2&utm_content=a'
  + '&utm_term=RAW_TERM&gclid=RAW_ID&other=RAW_QUERY#RAW_HASH';

// Use the generated analytics and form scripts with an in-memory tab and transport.
function tab() {
  const accesses = [], events = [], requests = [];
  function visit(path, referrer = '') {
    const location = new URL(path, origin);
    const html = readFileSync(new URL('../dist' + location.pathname + 'index.html', import.meta.url), 'utf8');
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    const listeners = {}, button = { disabled: true };
    class Element {
      closest() { return this; }
      getAttribute() { return null; }
    }
    class HTMLAnchorElement extends Element {
      constructor(tag) {
        super();
        this.attrs = Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2].replaceAll('&amp;', '&')]));
        const link = new URL(this.attrs.href, location);
        this.href = link.href;
        this.pathname = link.pathname;
      }
      getAttribute(k) { return this.attrs[k] || null; }
    }
    const form = Object.assign(new Element(), {
      querySelector: () => button, addEventListener: (key, fn) => { listeners[key] = fn; }, reset() {}
    });
    const document = {
      referrer, body: new Element(), title: 'Test',
      querySelector: key => ({ '#lead-form': form, '#form-status': {} })[key], getElementById: () => ({}),
      addEventListener: (key, fn) => { listeners[key] = fn; }
    };
    const window = { location, dispatchEvent() {}, umami: { track: (name, data) => events.push({ name, data }) } };
    const opened = Date.UTC(2026, 0, 1);
    let elapsed = 0;
    const sandbox = {
      Date: class extends Date { static now() { return opened + elapsed; } },
      document, window, URL, URLSearchParams, Element, HTMLAnchorElement, CustomEvent: class {},
      FormData: class { get(key) { return key === 'company' ? 'FORM_FIXTURE' : ''; } },
      fetch: async (url, opts) => {
        const tag = location.pathname === '/kuberturvalisuse-seadus/perearstikeskus/'
          ? 'perearstikeskuse-kuberturvalisus' : location.pathname.slice(1, -1);
        const expected = process.env.PUBLIC_TEEKAART_SOURCE_PAGE === '1' && tag
          ? '/api/kyber/' + tag : '/api/subscribe';
        requests.push({ url, expected, body: JSON.parse(opts.body) });
        return { ok: true, status: 200, headers: new Headers({ 'x-form-time': String(opened + elapsed) }), json: async () => ({ ok: true }) };
      }
    };
    forbidStorage(window, sandbox, accesses);
    runInNewContext(scripts.find(s => s.includes('window.teekaartGetAttribution =')), sandbox);
    for (const script of scripts.filter(s => s.includes('teekaartTiming'))) runInNewContext(script, sandbox);
    elapsed = 5000;
    return {
      window,
      click(label) {
        const tag = [...html.matchAll(/<a\b[^>]*>/g)].find(([t]) => t.includes('data-track-label="' + label + '"'));
        const target = new HTMLAnchorElement(tag[0]);
        listeners.click({ target });
        return target.href;
      },
      async submit() {
        listeners.focusin({ target: form });
        await listeners.submit({ preventDefault() {} });
        assert.equal(requests.length, 1);
        assert.equal(events.filter(e => e.name === 'lead_form_submit').length, 1);
        const { url, expected, body } = requests[0];
        assert.equal(url, expected);
        assert.equal(Object.hasOwn(body, 'source_page'), false);
        return body.request_summary;
      }
    };
  }
  return { visit, events, accesses };
}

test('the NIS2 ad belongs to the first document only. Internal links remain untagged', async () => {
  const { visit, events, accesses } = tab();
  const first = visit(ad, 'https://example.invalid/RAW_REF/?other=RAW_QUERY');
  const href = first.click('nis2_kuts');
  assert.equal(href, origin + '/kuts/');
  assert.equal(events.at(-1).data.utm_campaign, 'test_nis2');
  assert.equal(events.at(-1).data.click_id_type, 'gclid');
  assert.equal(events.at(-1).data.last_cta_label, 'nis2_kuts');
  const second = visit(href, origin + ad);
  const next = second.click('kuts_eelkontroll');
  assert.equal(next, origin + '/kuts/#vorm');
  assert.equal(events.at(-1).data.utm_campaign, '');
  assert.equal(events.at(-1).data.last_cta_label, 'kuts_eelkontroll');
  assert.doesNotMatch(await second.submit(), /Kampaania:/);
  const { data } = events.find(e => e.name === 'lead_form_submit');
  assert.equal(data.landing_path, '/kuts/');
  assert.equal(data.last_cta_label, 'kuts_eelkontroll');
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'click_id_type']) {
    assert.equal(data[key], '', key);
  }
  assert.doesNotMatch(JSON.stringify(events), /RAW_|FORM_FIXTURE/);
  assert.deepEqual(accesses, []);
});

test('ads landing on a form retain the four current tags and in-page CTA without storage', async () => {
  for (const [path, label] of [
    ['/kuts/', 'kuts_eelkontroll'],
    ['/kuts/', 'kuts_sticky'],
    ['/nis2/', 'nis2_eelkontroll_hero'],
    ['/nis2/', 'nis2_sticky'],
    ['/kuberturvalisuse-seadus/', 'kyber_eelkontroll_nav'],
    ['/kuberturvalisuse-seadus/', 'kyber_hero_eelkontroll'],
    ['/kuberturvalisuse-seadus/perearstikeskus/', 'kyber_perearst_hero'],
    ['/kuberturbe-teekaart/', 'kyber_teekaart_hero']
  ]) {
    const { visit, events, accesses } = tab();
    const page = visit(ad.replace('/nis2/', path));
    page.click(label);
    page.window.teekaartGetLastCta().cta_label = 'changed';
    page.window.teekaartGetAttribution().utm_campaign = 'changed';
    const summary = await page.submit();
    assert.match(summary, /Kampaania: test_nis2/);
    if (path === '/nis2/' || path === '/kuts/') {
      assert.ok(summary.endsWith(`Leht: ${path.slice(1, -1)} · Kampaania: test_nis2`));
    }
    const { data } = events.find(e => e.name === 'lead_form_submit');
    assert.equal(data.landing_path, path);
    assert.deepEqual([data.utm_source, data.utm_medium, data.utm_campaign, data.utm_content],
      ['google', 'cpc', 'test_nis2', 'a']);
    assert.equal(data.click_id_type, 'gclid');
    assert.equal(data.last_cta_label, label);
    assert.equal(data.last_cta_event, 'cta_click');
    assert.doesNotMatch(JSON.stringify(events), /RAW_|FORM_FIXTURE/);
    assert.deepEqual(accesses, []);
  }
});

test('a different campaign or a direct arrival must not credit the previous ad', async () => {
  for (const suffix of ['?gclid=RAW_NEW', '?utm_source=youtube', '', '?utm_campaign=x&utm_campaign=y']) {
    const { visit } = tab();
    visit(ad).click('nis2_kuts');
    const next = visit('/kuts/' + suffix);
    assert.equal(next.window.teekaartGetLastCta().cta_label, undefined);
    assert.equal(next.window.teekaartGetAttribution().utm_content, undefined);
    next.click('kuts_eelkontroll');
    assert.doesNotMatch(await next.submit(), /Kampaania:/);
  }
});

test('Umami receives only bounded campaign tags, a referrer origin and clean in-page links', () => {
  const { visit, events } = tab();
  const page = visit(ad.replace('/nis2/', '/kuberturvalisuse-seadus/'));
  const { url, referrer } = page.window.teekaartBeforeSend('event', {
    url: origin + ad, referrer: 'https://example.invalid/RAW_PATH/?extra=RAW_QUERY'
  });
  assert.equal(url, origin + ad.split('&utm_term')[0]);
  assert.equal(referrer, 'https://example.invalid/');
  page.click('kyber_hero_eelkontroll');
  assert.equal(events[0].data.cta_href, origin + '/kuberturvalisuse-seadus/');
  assert.doesNotMatch(JSON.stringify(events), /RAW_/);
});

test('the rendered homepage always uses the general endpoint, even with campaign markers', async () => {
  const { visit } = tab();
  await visit('/?utm_campaign=nis2&source_page=kuts').submit();
});

for (const slug of ['nis2', 'kuts']) {
  test(slug + ': the assessment and oversight links belong to 02ai, not an external brand', () => {
    const { visit, events, accesses } = tab();
    const page = visit(ad.replaceAll('nis2', slug));
    for (const [label, path] of [['algus_enesehindamine', '/nis2/'], ['abi_kontroll', '/nis2/'], ['abi_teenus', '/']]) {
      const target = new URL(page.click(slug + '_' + label));
      const { name, data } = events.at(-1);
      assert.equal(name, 'partner_site_click');
      assert.equal(data.brand, 'teekaart');
      assert.equal(data.target_brand, '02ai');
      assert.equal(data.utm_campaign, 'test_' + slug);
      assert.equal(data.cta_href, 'https://02ai.ee' + path);
      assert.equal(target.searchParams.get('utm_source'), 'teekaart.ee');
      assert.equal(target.searchParams.get('utm_campaign'), 'kuberturve');
      assert.equal(target.hash, label === 'abi_teenus' ? '#jarelevalve' : '');
    }
    page.click(slug + '_algus_toetus');
    assert.equal(events.at(-1).data.target_brand, undefined);
    assert.deepEqual(accesses, []);
  });
}
