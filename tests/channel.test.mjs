import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const origin = 'https://teekaart.ee';
const ad = '/nis2/?utm_source=google&utm_medium=cpc&utm_campaign=test_nis2&utm_content=a'
  + '&utm_term=RAW_TERM&gclid=RAW_ID&other=RAW_QUERY#RAW_HASH';

// Use the generated analytics and form scripts with an in-memory tab and transport.
function tab() {
  const values = new Map(), events = [], requests = [];
  const sessionStorage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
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
    const sandbox = {
      document, window, sessionStorage, URL, URLSearchParams, Element, HTMLAnchorElement, CustomEvent: class {},
      FormData: class { get(key) { return key === 'company' ? 'FORM_FIXTURE' : ''; } },
      fetch: async (url, opts) => {
        assert.equal(url, '/api/subscribe');
        requests.push(JSON.parse(opts.body));
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    };
    runInNewContext(scripts.find(s => s.includes('window.teekaartGetAttribution =')), sandbox);
    const submitScript = scripts.find(s => s.includes('formLoadedAt'));
    if (submitScript) runInNewContext(submitScript, sandbox);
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
        return requests[0].request_summary;
      }
    };
  }
  return { visit, events, values };
}

test('Google → NIS2 → KüTS → inquiry keeps the campaign without exposing click IDs or search terms', async () => {
  const { visit, events, values } = tab();
  const first = visit(ad, 'https://example.invalid/RAW_REF/?other=RAW_QUERY');
  const second = visit(first.click('nis2_kuts'), origin + ad);
  const form = visit(second.click('kuts_eelkontroll'), second.window.location.href);
  assert.match(await form.submit(), /Kampaania: test_nis2/);
  const { data } = events.find(e => e.name === 'lead_form_submit');
  assert.equal(data.landing_path, '/nis2/');
  assert.equal(data.utm_content, 'a');
  assert.equal(data.click_id_type, 'gclid');
  assert.equal(data.last_cta_label, 'kuts_eelkontroll');
  assert.doesNotMatch(JSON.stringify([events, ...values.values()]), /RAW_|FORM_FIXTURE/);
});

test('a different campaign or a direct arrival must not credit the previous ad', async () => {
  for (const suffix of ['?gclid=RAW_NEW', '?utm_source=youtube', '', '?utm_campaign=x&utm_campaign=y']) {
    const { visit } = tab();
    visit(ad).click('nis2_kuts');
    const next = visit('/kuts/' + suffix);
    assert.equal(next.window.teekaartGetLastCta().cta_label, undefined);
    assert.equal(next.window.teekaartGetAttribution().utm_content, undefined);
    const form = visit(next.click('kuts_eelkontroll'), next.window.location.href);
    assert.doesNotMatch(await form.submit(), /Kampaania:/);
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
