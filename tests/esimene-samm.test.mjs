import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = (slug) => readFileSync(new URL(`../dist/${slug}/index.html`, import.meta.url), 'utf8').replaceAll('&amp;', '&');

for (const [slug, label] of [['nis2', 'nis2_eelkontroll_hero'], ['kuts', 'kuts_eelkontroll']]) {
  test(`${slug}: the first choice distinguishes a reply, an instant check and grant information`, () => {
    const hero = page(slug).split('</h1>')[1].split('class="check-box"')[0];
    const links = [...hero.matchAll(/<a\b[^>]*>/g)].map(([a]) => a);
    const link = (event, name) => {
      const found = links.filter(a => a.includes(`data-track-label="${name}"`));
      assert.equal(found.length, 1, name);
      assert.ok(found[0].includes(`data-track-event="${event}"`));
      return found[0].match(/href="([^"]+)"/)[1];
    };
    assert.equal(links.filter(a => a.includes('btn-primary')).length, 1);
    assert.equal(link('cta_click', label), '/kuberturvalisuse-seadus/#vorm');
    assert.match(hero, /vastus ühe tööpäeva jooksul/);
    assert.match(hero, /kolme järgmist sammu/);
    assert.match(hero, /Vastused jäävad teie brauserisse/);
    const check = new URL(link('partner_site_click', `${slug}_algus_enesehindamine`));
    assert.equal(check.origin + check.pathname, 'https://02ai.ee/nis2/');
    assert.deepEqual(Object.fromEntries(check.searchParams), {
      utm_source: 'teekaart.ee', utm_medium: 'ristviide', utm_campaign: 'kuberturve', utm_content: `${slug}_algus`
    });
    assert.equal(link('cta_click', `${slug}_algus_toetus`), '/kuberturbe-toetus/');
    assert.ok(page('kuberturbe-toetus').includes('<h1>'));
  });
}

test('direct form destination repeats the outcome and the one-working-day reply time', () => {
  const form = page('kuberturvalisuse-seadus').split('id="vorm"')[1].split('id="lead-thanks"')[0];
  assert.match(form, /kolme järgmist sammu/);
  assert.match(form, /Vastame ühe tööpäeva jooksul/);
});
