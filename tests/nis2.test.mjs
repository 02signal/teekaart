import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../dist/${p}`, import.meta.url), 'utf8');
const page = () => read('nis2/index.html');
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const jsonLd = (html) => JSON.parse(html.match(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/)[1]);

test('NIS2 page exists and head is in shape', () => {
  assert.ok(existsSync(new URL('../dist/nis2/index.html', import.meta.url)));
  const html = page();
  const title = html.match(/<title>([^<]*)<\/title>/)[1];
  assert.ok(title.length <= 60 && title.includes('NIS2'), title);
  const desc = html.match(/<meta name="description" content="([^"]*)"/)[1];
  assert.ok(desc.length >= 100 && desc.length <= 155 && desc.includes('NIS2'), String(desc.length));
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1], /NIS2/);
  assert.match(html, /<link rel="canonical" href="https:\/\/teekaart\.ee\/nis2\/"/);
});

test('JSON-LD has WebPage, BreadcrumbList and FAQPage matching visible text', () => {
  const html = page();
  const graph = jsonLd(html)['@graph'];
  const types = graph.map((n) => n['@type']);
  for (const t of ['WebPage', 'BreadcrumbList', 'FAQPage', 'Organization']) assert.ok(types.includes(t), t);
  const faq = graph.find((n) => n['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 5 && faq.mainEntity.length <= 7);
  const visible = text(html);
  for (const q of faq.mainEntity) {
    assert.ok(visible.includes(q.name), q.name);
    assert.ok(visible.includes(q.acceptedAnswer.text.replace(/\s+/g, ' ')), q.name);
  }
});

test('wording: disclaimer, NIS2 count, no promises, no price', () => {
  const visible = text(page());
  assert.ok(visible.includes('mitte õigusnõu'));
  assert.ok(visible.includes('Lõpliku vastuse annavad seadus ja Riigi Infosüsteemi Amet.'));
  assert.ok(visible.includes('Lühidalt'));
  assert.ok((visible.match(/NIS2/g) || []).length >= 6);
  assert.ok(visible.includes('NIS2 direktiiv') && visible.includes('küberturvalisuse seadus'));
  assert.ok(visible.toLowerCase().includes('seisuga 19.12.2026'));
  for (const w of ['garantii', 'tagame', 'vastab nõuetele']) assert.ok(!visible.toLowerCase().includes(w), w);
  // Hind: ei ole hinnapakkumist ega teekaardi müüki (toetuse summad on EIS-i andmed).
  const main = text(page().match(/<main>([\s\S]*?)<\/main>/)[1]).toLowerCase();
  for (const w of ['hind on', 'meie hind', 'tellige', 'pakkumine', '+ käibemaks', 'küberturbe teekaart kindla hinnaga']) assert.ok(!main.includes(w), w);
  assert.ok(!visible.includes('—') && !visible.includes('–'));
  assert.ok(!/AMOS|amos-ops/i.test(visible));
});

test('links, tracking, llms.txt, sitemap and sibling pages', () => {
  const html = page();
  assert.ok(html.includes('href="/kuberturvalisuse-seadus/#vorm"'));
  assert.ok(html.includes('href="/kuberturvalisuse-seadus/perearstikeskus/"'));
  assert.ok(html.includes('https://eis.ee/teenused/kuberturbe-tostmine-nis2/'));
  assert.match(html, /02ai\.ee\/tehisaru-kuberturve\/\?utm_source=teekaart\.ee&(amp;)?utm_medium=ristviide&(amp;)?utm_campaign=kuberturve&(amp;)?utm_content=nis2/);
  assert.ok(/data-track-event="partner_site_click"[^>]*data-track-label="nis2_02ai_kuberturve"/.test(html));
  assert.match(read('sitemap-0.xml'), /https:\/\/teekaart\.ee\/nis2\//);
  assert.match(readFileSync(new URL('../public/llms.txt', import.meta.url), 'utf8'), /https:\/\/teekaart\.ee\/nis2\//);
  const law = read('kuberturvalisuse-seadus/index.html');
  assert.ok(law.includes('href="/nis2/"') && law.includes('NIS2 direktiivi Eesti versioon'));
  assert.ok(/<meta name="description" content="[^"]*NIS2/.test(law));
  assert.ok(law.match(/<meta name="description" content="([^"]*)"/)[1].length <= 155);
});

test('no roadmap purchase invitation, funnel box and sticky bar', () => {
  const html = page();
  const visible = text(html).toLowerCase();
  for (const w of ['tellige', 'meie hind', 'hind on', 'käibemaks ja']) assert.ok(!visible.includes(w), w);
  assert.ok(!html.match(/<main>([\s\S]*?)<\/main>/)[1].includes('href="/kuberturbe-teekaart/"'));
  assert.ok(visible.includes('kas see puudutab teid?'));
  assert.ok(visible.includes('umbes 5 minutit · vastus ühe tööpäeva jooksul'));
  assert.ok(/data-track-event="cta_click"[^>]*data-track-label="nis2_eelkontroll_kast"/.test(html));
  assert.ok(/data-track-event="cta_click"[^>]*data-track-label="nis2_sticky"/.test(html));
  assert.ok(html.includes('class="sticky-cta"') && html.includes('has-sticky-cta'));
});
