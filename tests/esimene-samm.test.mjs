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
    assert.equal(link('cta_click', label), '#vorm');
    assert.match(hero, /vastus ühe tööpäeva jooksul/);
    assert.match(hero, /kolme järgmist sammu/);
    assert.match(hero, /Vastused jäävad teie brauserisse/);
    assert.match(hero, /Inimene vaatab üle/);
    assert.match(hero, /esmast vastust kohe/);
    assert.match(hero, /enesehindamine 02ai\.ee lehel/);
    assert.match(hero, /E-posti aadressi pole vaja/);
    assert.doesNotMatch(page(slug), /tehke (tasuta )?eelkontroll/i);
    assert.equal((page(slug).match(/>Küsige tasuta eelkontrolli<\/a>/g) || []).length, 4);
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

test('home route signs keep the original click labels and pass only the four fixed campaign tags', () => {
  const home = page('');
  assert.ok(home.includes('<link rel="canonical" href="https://teekaart.ee/"'));
  const hero = home.split('class="route-signs"')[1].split('</div>')[0];
  const signs = [...hero.matchAll(/<a\b[^>]*data-track-event="partner_site_click"[^>]*>/g)].map(([a]) => a);
  assert.equal(signs.length, 3);
  for (const brand of ['digiteekaart', 'digitaliseerimine', 'automatiseerimine']) {
    const sign = signs.find(a => a.includes(`data-track-label="hero_sign_${brand}"`));
    const url = new URL(sign.match(/href="([^"]+)"/)[1]);
    assert.equal(url.origin + url.pathname, `https://${brand}.ee/`);
    assert.deepEqual([...url.searchParams], [
      ['utm_source', 'teekaart.ee'], ['utm_medium', 'ristviide'],
      ['utm_campaign', 'suunamine'], ['utm_content', `hero_${brand}`]
    ]);
  }
  assert.match(hero, /href="#kontakt"[^>]*data-track-label="hero_sign_unknown"/);
});

for (const slug of ['kuts', 'nis2']) {
  test(slug + ': each route to the free check ends at one labelled, local form', () => {
    const html = page(slug);
    assert.equal((html.match(/<form\b/g) || []).length, 1);
    assert.equal((html.match(/id="vorm"/g) || []).length, 1);
    assert.match(html, /id="vorm"[^>]+aria-labelledby="vorm-pealkiri"/);
    assert.match(html, /id="vorm-pealkiri">Küsige tasuta eelkontrolli/);
    const links = [...html.matchAll(/<a\b[^>]+href="[^"]*#vorm"[^>]*>/g)].map(([a]) => a);
    assert.equal(links.length, 6);
    for (const a of links) {
      assert.ok(a.includes('href="#vorm"'), a);
      assert.ok(a.includes('data-track-event="cta_click"'), a);
      assert.ok(a.includes('data-track-label="' + slug + '_'), a);
    }
    const form = html.split('id="vorm"')[1].split('</section>')[0];
    assert.doesNotMatch(form, /kolme järgmist sammu/);
    assert.match(form, /Kui vastus sõltub käibest, bilansimahust või kontsernist, küsime juurde/);
    assert.match(form, /esmane hinnang, mitte ametlik otsus/);
    assert.match(form, /Vastame ühe tööpäeva jooksul/);
    assert.match(form, /<form id="lead-form" method="post"[^>]*data-form-name="teekaart_kyber_eelkontroll"/);
    assert.match(form, /name="consent" required/);
    assert.match(form, /type="submit" disabled/);
    assert.match(form, /id="form-email-option"[^>]*>[^<]*<a href="mailto:/);
    assert.ok(!form.includes('data-track-label="tanu_' + slug + '"'));
    assert.ok(form.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length <= 160);
  });
}

for (const [slug, topic] of [['kuts', 'Küsimus KüTS-i kohta'], ['nis2', 'Küsimus NIS2 kohta']]) {
  test(slug + ': a short question needs no form and the IT discussion has a concrete starting point', () => {
    const html = page(slug);
    const hero = html.split('</h1>')[1].split('class="check-box"')[0];
    const mail = [...hero.matchAll(/<a\b[^>]*href="(mailto:[^"]+)"[^>]*>([^<]+)<\/a>/g)];
    assert.equal(mail.length, 1);
    assert.equal(mail[0][1], 'mailto:info@02signal.ai?subject=' + encodeURIComponent(topic));
    assert.equal(mail[0][2], 'Küsige e-postiga');
    assert.doesNotMatch(mail[0][0], /data-track-|onclick=/);
    assert.match(hero, /Vormi pole vaja täita/);
    assert.match(hero, /<summary\b[^>]*>Mida küsida IT-juhilt või IT-partnerilt\?<\/summary>/);
    assert.match(hero, /Millal te seda viimati proovisite/);
    assert.match(hero, /kas ettevõte talub nii pikka pausi/);
    assert.equal((html.match(/>info@02signal\.ai<\/a>/g) || []).length, 2);
  });
}

test('assessment links on inquiry pages open separately and leave the form in place', () => {
  for (const [slug, count] of [
    ['kuts', 2], ['nis2', 2], ['kuberturvalisuse-seadus', 1],
    ['kuberturbe-teekaart', 1], ['kuberturvalisuse-seadus/perearstikeskus', 1]
  ]) {
    const html = page(slug);
    assert.match(html, /<form\b[^>]*id="lead-form"/);
    const links = [...html.matchAll(/<a\b([^>]*href="https:\/\/02ai\.ee\/nis2\/\?[^>]*)>(.*?)<\/a>/gs)];
    assert.equal(links.length, count, slug);
    for (const [, attrs, text] of links) {
      assert.match(attrs, /target="_blank"/);
      assert.match(attrs, /rel="noopener noreferrer"/);
      assert.match(attrs, /data-track-event="partner_site_click"/);
      assert.match(text, /avaneb uuel vahelehel/);
    }
    const pricing = html.match(/<a\b[^>]*data-track-label="[^"]+_abi_teenus"[^>]*>/);
    assert.ok(pricing, slug);
    assert.doesNotMatch(pricing[0], /target="_blank"/);
  }
});

test('the notification comes before the funding step and the application before work', () => {
  const section = page('kuts').split('<h2>Järgmine samm</h2>')[1].split('</p>')[0];
  assert.match(section, /teatis.*Riigi Infosüsteemi Ametile[\s\S]*EIS-i lehelt[\s\S]*Otsuse teeb EIS\. Enne taotluse esitamist ärge alustage tööd ega sõlmige siduvat lepingut/);
});

test('the privacy notice identifies the campaign source and separate self-check site', () => {
  assert.match(page('privaatsus'), /lehe nime ja kampaania tunnuse[\s\S]*teisel veebilehel 02ai\.ee/);
});
