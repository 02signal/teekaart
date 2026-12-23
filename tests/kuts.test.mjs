import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../dist/${p}`, import.meta.url), 'utf8');
const page = () => read('kuts/index.html');
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ');
const jsonLd = (html) => JSON.parse(html.match(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/)[1]);

test('page exists and head is in shape', () => {
  assert.ok(existsSync(new URL('../dist/kuts/index.html', import.meta.url)));
  const html = page();
  const title = html.match(/<title>([^<]*)<\/title>/)[1];
  assert.ok(title.length <= 60 && title.includes('KüTS'), title);
  const desc = html.match(/<meta name="description" content="([^"]*)"/)[1];
  assert.ok(desc.length >= 120 && desc.length <= 160, String(desc.length));
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1];
  assert.ok(h1.includes('KüTS') && h1.includes('küberturvalisuse seadus'));
  assert.match(html, /<link rel="canonical" href="https:\/\/teekaart\.ee\/kuts\/"/);
});

test('JSON-LD parses and FAQ matches visible text', () => {
  const html = page();
  const types = jsonLd(html)['@graph'].map((n) => n['@type']);
  for (const t of ['WebPage', 'BreadcrumbList', 'FAQPage', 'DefinedTerm', 'Organization']) assert.ok(types.includes(t), t);
  const faq = jsonLd(html)['@graph'].find((n) => n['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 5);
  const visible = text(html);
  const body = html.replace(/<script[\s\S]*?<\/script>/g, '');
  for (const q of faq.mainEntity) {
    assert.ok(body.includes(`<h2>${q.name}</h2>`), q.name);
    assert.ok(visible.includes(q.acceptedAnswer.text.replace(/\s+/g, ' ')), q.name);
  }
});

test('tracking and wording', () => {
  const html = page();
  assert.match(html, /data-leht-kood="kyber_kuts"/);
  assert.ok((html.match(/data-track-event=/g) || []).length >= 3);
  const visible = text(html);
  assert.ok(visible.includes('mitte õigusnõu'));
  for (const w of ['garantii', 'tagame', 'vastab nõuetele']) assert.ok(!visible.toLowerCase().includes(w), w);
  const main = text(html.match(/<main>([\s\S]*?)<\/main>/)[1]);
  const words = main.split(' ').filter(Boolean).length;
  assert.ok(words >= 500 && words <= 800, `words ${words}`);
  assert.ok(!visible.includes('—') && !visible.includes('–'));
});

test('sitemap, llms.txt and linking pages', () => {
  assert.match(read('sitemap-0.xml'), /https:\/\/teekaart\.ee\/kuts\//);
  assert.match(readFileSync(new URL('../public/llms.txt', import.meta.url), 'utf8'), /https:\/\/teekaart\.ee\/kuts\//);
  for (const p of ['kuberturvalisuse-seadus/index.html', 'kuberturvalisuse-seadus/perearstikeskus/index.html']) {
    const html = read(p);
    assert.ok(html.includes('KüTS') && html.includes('href="/kuts/"'), p);
  }
});

test('no roadmap sales: no price, no order CTA; info sentence and EIS link', () => {
  const html = page();
  const visible = text(html).toLowerCase();
  for (const w of ['5 000 €', 'hind on', 'meie hind', 'tellige', 'käibemaks']) assert.ok(!visible.includes(w), w);
  assert.ok(!html.match(/<main>([\s\S]*?)<\/main>/)[1].includes('href="/kubertaseme-teekaart/"'));
  assert.ok(visible.includes('ametlik kübertaseme teekaart, mille koostab määruses nõutud pädevusega ekspert'));
  assert.ok(html.includes('https://eis.ee/teenused/kuberturbe-tostmine-nis2/'));
});

test('conversion funnel: check box, hero CTA, sticky bar, nis2 link', () => {
  const html = page();
  const visible = text(html);
  assert.ok(visible.includes('Kas see puudutab teid?'));
  assert.ok(visible.includes('Vähemalt 50 töötajat.') && visible.includes('üle 10 miljoni euro'));
  assert.ok(visible.includes('Umbes 5 minutit · vastus ühe tööpäeva jooksul'));
  assert.ok(/data-track-event="cta_click"[^>]*data-track-label="kuts_eelkontroll_kast"/.test(html));
  assert.ok(/data-track-event="cta_click"[^>]*data-track-label="kuts_sticky"/.test(html));
  assert.ok(html.includes('class="sticky-cta"') && html.includes('has-sticky-cta'));
  assert.ok(html.includes('href="/kuberturvalisuse-seadus/#vorm"'));
  assert.ok(!/class="btn btn-secondary"/.test(html), 'perearst is a text link, not a second hero button');
  assert.ok(html.includes('data-track-label="kuts_perearst_hero"'));
  assert.ok(html.includes('href="/nis2/"'));
});
