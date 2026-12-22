import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Form pages: phone is optional with one fixed label; a form left open over 24 h
// shows the server text, keeps the typed data and gets a fresh timestamp.
const read = (page) => readFileSync(new URL(`../src/pages/${page}.astro`, import.meta.url), 'utf8');
const FORM_PAGES = ["index", "kubertaseme-teekaart", "kuberturvalisuse-seadus", "kuberturvalisuse-seadus/perearstikeskus"];
const PHONE_PAGES = ["index", "kubertaseme-teekaart", "kuberturvalisuse-seadus/perearstikeskus"];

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
