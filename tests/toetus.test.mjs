import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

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
  assert.ok(v.includes('Ärge alustage tööd ega sõlmige siduvat lepingut enne, kui taotlus on esitatud'));
  assert.ok(v.includes('Ekspert on teada enne, kui taotlete toetust. Kui eksperti ei leia, te meile midagi ei võlgne.'));
  assert.ok(v.includes('Enne taotlust on teie tellimus meile kirjalik soov, mitte leping.'));
});

test('no later-grant sums, draft markers, file names or old name', () => {
  const h = html();
  for (const bad of ['100 000', '120 000', '[ALLIKAS', '[KONTROLLIDA', '.md', 'kübertaseme', '—']) assert.ok(!h.includes(bad), bad);
  assert.doesNotMatch(visible(), /tagame|garanteeri|trahv/i);
});

test('sitemap lists the page and llms.txt links it', () => {
  const sm = readFileSync(new URL('../dist/sitemap-0.xml', import.meta.url), 'utf8');
  assert.ok(sm.includes('https://teekaart.ee/kuberturbe-toetus/'));
  assert.ok(readFileSync(new URL('../public/llms.txt', import.meta.url), 'utf8').includes('https://teekaart.ee/kuberturbe-toetus/'));
});
