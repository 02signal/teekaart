import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = (p) => readFileSync(new URL(`../dist/${p}index.html`, import.meta.url), 'utf8').replaceAll('&amp;', '&');
const LEHED = { 'kuts/': 'kuts', 'nis2/': 'nis2', 'kuberturbe-teekaart/': 'teekaart', 'kuberturvalisuse-seadus/': 'seadus', 'kuberturvalisuse-seadus/perearstikeskus/': 'perearst' };

for (const [p, leht] of Object.entries(LEHED)) {
  test(`${p}: one step to the service, measured`, () => {
    const h = page(p);
    assert.equal(h.split('id="abi"').length, 2);
    for (const [kind, path, ankur] of [['kontroll', 'nis2/', ''], ['teenus', '', '#jarelevalve']]) {
      const a = h.match(new RegExp(`<a[^>]*data-track-label="${leht}_abi_${kind}"[^>]*>`))?.[0] ?? '';
      assert.ok(a.includes(`href="https://02ai.ee/${path}?utm_source=teekaart.ee&utm_medium=ristviide&utm_campaign=kuberturve&utm_content=${leht}_abi${ankur}"`) && a.includes('partner_site_click'), kind);
    }
    // The price only on the two service pages, always with VAT, hours and the minimum term.
    const priced = ['teekaart', 'seadus'].includes(leht);
    const own = h.slice(h.indexOf('id="abi"'), h.indexOf('Õigusnõu annab jurist', h.indexOf('id="abi"')));
    assert.equal(own.includes('3 000 €'), priced);
    if (priced) for (const t of ['Järelevalve alates 3 000 € + käibemaks kuus. Kuni 8 tundi kuus teiega koos. Lepingu miinimumaeg on 12 kuud.']) assert.ok(own.includes(t), t);
    assert.equal(own.includes('siduvat lepingut enne taotluse esitamist'), priced);
    assert.ok(own.includes('Enesehindamise vastused jäävad teie brauserisse'));
    assert.ok(own.includes('vastutab teie ettevõte ja vastutav juhatuse liige'));
    const main = own.match(/<a[^>]*btn-primary[^>]*>/)[0];
    assert.ok(main.includes(leht === 'perearst' ? 'perearst_abi_teenus' : `${leht}_abi_kontroll`));
    assert.doesNotMatch(own, /tagame|garanteeri|trahv/i);
  });
}
test('service button text is the supervision and price wording', () => {
  for (const p of Object.keys(LEHED)) assert.ok(page(p).includes('Vaadake järelevalvet ja hinda') && !page(p).includes('Vaadake, kuidas aitame'), p);
});
test('home links to the service from the cyber section', () => { const h = page(''); assert.ok(h.includes('data-track-label="home_kyber_abi_teenus"')); assert.match(h, /href="https:\/\/02ai\.ee\/\?utm_source=teekaart\.ee&utm_medium=ristviide&utm_campaign=kuberturve&utm_content=avaleht_abi#jarelevalve"/); });
