import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}
const files = walk(DIST).filter((f) => /\.(html|xml|txt|json)$/.test(f));
const read = (f) => readFileSync(f, 'utf8');
const OLD = path.join(DIST, 'kubertaseme-teekaart', 'index.html');
const visibleOf = (html) => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('old address redirects to the new one', () => {
  assert.ok(existsSync(OLD));
  const h = read(OLD);
  assert.match(h, /http-equiv="refresh"[^>]*\/kuberturbe-teekaart\//);
  assert.match(h, /rel="canonical" href="https:\/\/teekaart\.ee\/kuberturbe-teekaart\/"/);
  assert.ok(existsSync(path.join(DIST, 'kuberturbe-teekaart', 'index.html')));
});

test('no "10 tööpäeva" promise anywhere in dist', () => {
  for (const f of files) assert.ok(!/10 tööpäeva|10 tööpäeva/.test(read(f)), f);
});

test('old name "kübertaseme" is gone from visible text and from everything but the redirect', () => {
  for (const f of files) {
    if (f === OLD) continue;
    const h = read(f);
    assert.ok(!/kübertaseme/i.test(h), f);
    assert.ok(!/kubertaseme/i.test(h), f);
    assert.ok(!/k%C3%BCbertaseme/i.test(h), f);
  }
  assert.ok(!/kübertaseme/i.test(visibleOf(read(OLD))));
});

test('"eksperditund" is gone', () => {
  for (const f of files) assert.ok(!/eksperditund/i.test(read(f)), f);
});

test('timeline and expert wording on service page and home', () => {
  for (const p of ['kuberturbe-teekaart', '']) {
    const v = visibleOf(read(path.join(DIST, p, 'index.html')));
    assert.ok(v.includes('Ajakava lepime teiega kokku; toetuse korral on aega kuni kuus kuud. Ekspert on teada enne, kui taotlete toetust. Kui eksperti ei leia, te meile midagi ei võlgne.'), p);
  }
  const v = visibleOf(read(path.join(DIST, 'kuberturbe-teekaart', 'index.html')));
  assert.ok(v.includes('käime teie juures kohal') && v.includes('Kontrollime teie arvutivõrku, tulemüüri ja Wi-Fi-t'));
  assert.ok(v.includes('Tehnilise kontrolli teeme ainult teie kirjaliku loaga.'));
  assert.ok(v.includes('Enne taotlust saate meilt hinnapakkumise. Lepingu sõlmime pärast seda, kui olete taotluse esitanud.'));
  assert.ok(!v.includes('6 kuni 8 tundi'));
});

test('fine amount appears only on the KüTS page', () => {
  for (const f of files) {
    const h = read(f);
    const has = /7 000 000|10 000 000/.test(h);
    assert.equal(has, f === path.join(DIST, 'kuts', 'index.html'), f);
  }
});

test('no "toetus ei laiene" wording on any page', () => {
  for (const f of files) assert.ok(!/sest siis toetus ei laiene/.test(read(f)), f);
});

test('KüTS page cross-links to grant page and board-member page, not the old AI page', () => {
  const h = read(path.join(DIST, 'kuberturvalisuse-seadus', 'index.html'));
  assert.ok(!h.includes('02ai.ee/tehisaru-kuberturve/'));
  assert.ok(h.includes('href="/kuberturbe-toetus/"'));
  assert.ok(h.includes('02ai.ee/juhatuse-liikme-vastutus/'));
});
