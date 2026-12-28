import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const FILE = new URL('../dist/kuberturbe-toetus/index.html', import.meta.url);
const html = () => readFileSync(FILE, 'utf8');
const visible = () => html().replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('toetus page exists with one H1', () => {
  assert.ok(existsSync(FILE));
  assert.equal(html().match(/<h1[\s>]/g).length, 1);
});

test('six numbered steps in one ordered list', () => {
  const ol = html().match(/<main>[\s\S]*?<ol>([\s\S]*?)<\/ol>/)[1];
  assert.equal(ol.match(/<li[\s>]/g).length, 6);
  assert.equal(html().match(/<ol[\s>]/g).length, 1);
});

test('start rule and expert sentence are present', () => {
  const v = visible();
  for (const x of ['Ärge sõlmige siduvat lepingut ei meiega ega kellegi teisega.', 'Ärge alustage teekaardi koostamist.', 'Ärge makske ettemaksu enne taotluse esitamist.', 'kolmas on meie soovitus', 'kinnitus, et koostaja ei ole taotleja volitatud esindaja (§ 12 lõige 4)', 'seaduslik esindaja (§ 12 lõige 1)', 'EIS-i lehe järgi', 'Ei sobi:']) assert.ok(v.includes(x), x);
  assert.ok(!v.replaceAll('Enne taotlust saate meilt hinnapakkumise.', '').includes('hinnapakkum'));
  assert.ok(v.includes('Küsige tasuta toetuse kontrolli'));
  assert.ok(v.includes('Päring ei kohusta teid midagi tellima.'));
  assert.ok(html().includes('href="/kuberturbe-teekaart/#vorm"'));
  assert.ok(html().includes('#jarelevalve'));
  assert.ok(v.includes('Ekspert on teada enne, kui taotlete toetust. Kui eksperti ei leia, te meile midagi ei võlgne.'));
  assert.ok(v.includes('Enne taotlust saate meilt hinnapakkumise. Lepingu sõlmime pärast seda, kui olete taotluse esitanud.'));
});

test('no combined sum, draft markers, file names or old name', () => {
  const h = html();
  for (const bad of ['120 000', '[ALLIKAS', '[KONTROLLIDA', '.md', 'kübertaseme', '—']) assert.ok(!h.includes(bad), bad);
  assert.doesNotMatch(visible(), /tagame|garanteeri|trahv/i);
});

test('sitemap lists the page and llms.txt links it', () => {
  const sm = readFileSync(new URL('../dist/sitemap-0.xml', import.meta.url), 'utf8');
  assert.ok(sm.includes('https://teekaart.ee/kuberturbe-toetus/'));
  assert.ok(readFileSync(new URL('../public/llms.txt', import.meta.url), 'utf8').includes('https://teekaart.ee/kuberturbe-toetus/'));
});

test('old order-before-application sentence is gone everywhere, new one on both pages', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(new URL(e.name + '/', d)) : [new URL(e.name, d)]));
  for (const f of walk(new URL('../dist/', import.meta.url))) {
    if (!/\.(html|xml|txt|json)$/.test(f.pathname)) continue;
    assert.ok(!readFileSync(f, 'utf8').includes('mitte leping'), f.pathname);
  }
  const NEW = 'Enne taotlust saate meilt hinnapakkumise. Lepingu sõlmime pärast seda, kui olete taotluse esitanud.';
  for (const p of ['kuberturbe-toetus', 'kuberturbe-teekaart']) {
    assert.ok(readFileSync(new URL(`../dist/${p}/index.html`, import.meta.url), 'utf8').includes(NEW), p);
  }
});
