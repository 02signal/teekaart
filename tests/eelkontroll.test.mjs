import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../dist/kuberturvalisuse-seadus/index.html', import.meta.url), 'utf8');

test('form: registrikood optional, tegevusala select with Muu, consent kept', () => {
  assert.match(html, /<label for="regcode">Registrikood \(kui teate\)<\/label>/);
  const reg = html.match(/<input id="regcode"[^>]*>/)[0];
  assert.ok(reg.includes('pattern="[0-9]{8}"') && !/\brequired\b/.test(reg));
  const sel = html.match(/<select id="activity"[\s\S]*?<\/select>/)[0];
  assert.ok(/required/.test(sel) && sel.includes('<option>Tootmine</option>') && sel.includes('<option>Muu</option>'));
  assert.ok(!html.includes('<datalist'));
  assert.ok(/<input type="checkbox" name="consent" required/.test(html));
  assert.ok(html.includes('id="lead-form"') && html.includes('id="vorm"'));
});

test('summary builder skips empty registrikood and keeps activity', () => {
  assert.ok(html.includes('data.regcode && `Registrikood: ${data.regcode}`'));
  assert.ok(html.includes('`Tegevusala: ${data.activity}`'));
});

test('thank-you block, tracking and unchanged mailto fallback', () => {
  assert.match(html, /id="lead-thanks"[^>]*hidden/);
  assert.ok(html.includes('Aitäh, päring on käes.') && html.includes('Vastame ühe tööpäeva jooksul.'));
  assert.ok(html.includes('href="/nis2/"') && html.includes('Mis on NIS2 Eestis'));
  assert.ok(html.includes('KüTS lihtsas keeles'));
  assert.match(html, /02ai\.ee\/juhatuse-liikme-vastutus\/\?utm_source=teekaart\.ee&(amp;)?utm_medium=ristviide&(amp;)?utm_campaign=kuberturve&(amp;)?utm_content=tanu/);
  assert.ok(/data-track-event="partner_site_click"[^>]*data-track-label="kyber_tanu_02ai_kuberturve"/.test(html));
  assert.ok(html.includes('track("lead_form_thanks_view")'));
  assert.ok(html.includes('thanksEl.focus') && html.includes('scrollIntoView'));
  assert.ok(html.includes('mailFallback(data)'));
  assert.ok(html.includes('lead_form_submit_attempt') && html.includes('"lead_form_submit"'));
});

test('eelkontroll: the first action precedes background links, and reading the law stays distinct', () => {
  const links = Array.from(html.matchAll(/<a\b[^>]+>/g), m => m[0]);
  const link = (label) => {
    const matches = links.filter(a => a.includes(`data-track-label="${label}"`));
    assert.equal(matches.length, 1, label);
    assert.ok(matches[0].includes('data-track-event="cta_click"'), label);
    return matches[0];
  };
  const nav = link('kyber_eelkontroll_nav');
  const main = link('kyber_hero_eelkontroll');
  assert.match(nav, /href="#vorm"/);
  assert.match(main, /href="#vorm"/);
  assert.ok(html.indexOf(nav) < html.indexOf('<main>'));
  assert.ok(html.indexOf(main) < html.indexOf(link('kyber_eelkontroll_kuts')));
  assert.ok(html.indexOf(main) < html.indexOf(link('kyber_eelkontroll_nis2')));
  assert.match(link('kyber_link_seadus'), /href="https:\/\/www\.riigiteataja\.ee\/akt\//);
});
