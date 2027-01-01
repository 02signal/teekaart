import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));

const origin = "https://teekaart.ee";
const sitemap = readFileSync(DIST + "sitemap-0.xml", "utf8");
const guide = readFileSync(DIST + "llms.txt", "utf8");
const built = readdirSync(DIST, { recursive: true })
  .filter(file => file.endsWith("index.html"))
  .map(file => ({file: file.replaceAll("\\", "/"), html: readFileSync(DIST + file, "utf8")}))
  .filter(({html}) => !html.includes('name="robots" content="noindex"'));
const decode = s => s.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
function meta(head, key) {
  const values = [...head.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)"[^>]*>/g)]
    .filter(m => m[1] === key).map(m => decode(m[2]));
  assert.equal(values.length, 1, key);
  assert.ok(values[0].trim(), key);
  return values[0];
}

for (const {file, html} of built) {
  const path = "/" + file.replace(/index\.html$/, "");
  const url = origin + path;
  const slug = path.split("/").filter(Boolean).join("-") || "home";
  const image = origin + "/og/" + slug + ".png";
  test(`${file}: one Estonian preview shared by Open Graph, Twitter and WebPage`, () => {
    const head = html.split("</head>")[0];
    const title = decode(head.match(/<title>([^<]+)<\/title>/)[1]);
    const description = meta(head, "description");
    assert.match(head, /<html lang="et"/);
    assert.deepEqual([...head.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(m=>m[1]), [url]);
    assert.ok(sitemap.includes(`<loc>${url}</loc>`));
    assert.ok(guide.split(/[\s()]+/).includes(url));
    assert.equal(meta(head, "robots"), "max-image-preview:large");
    for (const [key, value] of Object.entries({
      "og:url": url, "og:locale": "et_EE", "og:site_name": "Teekaart.ee", "og:type": "website",
      "og:title": title, "og:description": description,
      "og:image": image, "og:image:secure_url": image, "og:image:type": "image/png",
      "og:image:width": "1200", "og:image:height": "630",
      "twitter:card": "summary_large_image", "twitter:title": title,
      "twitter:description": description, "twitter:image": image
    })) assert.equal(meta(head, key), value, key);
    const alt = meta(head, "og:image:alt");
    assert.equal(meta(head, "twitter:image:alt"), alt);
    if (url === origin + "/omaniku-teekaart/") {
      assert.match(alt, /näidist koos hinnaraamiga\./);
      assert.match(html, />Hinnaraam</);
    }
    assert.doesNotMatch(alt, /https?:|\.png|utm_/);
    const graph = JSON.parse(head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const page = graph["@graph"]?.find(n => n["@type"] === "WebPage") ?? graph;
    assert.equal(page.url, url);
    assert.ok(page.name);
    assert.equal(page.description, description);
    assert.equal(page.inLanguage, "et");
    const picture = page.primaryImageOfPage;
    assert.equal(picture["@type"], "ImageObject");
    assert.equal(picture.contentUrl, image);
    assert.equal(picture.url, image);
    assert.equal(picture.inLanguage, "et");
    assert.equal(picture.caption, alt);
    assert.equal(picture.encodingFormat, "image/png");
    assert.equal(picture.width, 1200);
    assert.equal(picture.height, 630);
  });
}

test("every indexed route ships a distinct 1200 x 630 PNG with its own title and alt text", () => {
  assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]).sort(),
    built.map(({file}) => origin + "/" + file.replace(/index\.html$/, "")).sort());
  const seen = new Set(), titles = new Set(), images = [];
  for (const {file, html} of built) {
    const src = new URL(meta(html, "og:image"));
    const bytes = readFileSync(DIST + src.pathname.slice(1));
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", file);
    assert.equal(bytes.toString("ascii", 12, 16), "IHDR", file);
    assert.equal(bytes.readUInt32BE(16), 1200, file);
    assert.equal(bytes.readUInt32BE(20), 630, file);
    assert.equal(bytes.subarray(-8, -4).toString("ascii"), "IEND", file);
    assert.ok(!images.some(previous => previous.equals(bytes)), file);
    images.push(bytes);
    seen.add(meta(html, "og:image:alt"));
    titles.add(meta(html, "og:title"));
  }
  assert.equal(seen.size, built.length);
  assert.equal(titles.size, built.length);
});

test("the old route remains a redirect, and the original homepage background still ships", () => {
  const html = readFileSync(DIST + "kubertaseme-teekaart/index.html", "utf8");
  assert.equal(meta(html, "robots"), "noindex");
  assert.doesNotMatch(html, /og:image|twitter:image/);
  assert.match(html, /rel="canonical" href="https:\/\/teekaart\.ee\/kuberturbe-teekaart\/"/);
  assert.ok(readFileSync(DIST + "hero-teekaart.png").length > 0);
});
