# Teekaart.ee

Neutraalne otsustusleht Eesti ettevõtte omanikule, kes ei tea veel, kas järgmine õige samm on digiteekaart, digitaliseerimine, automatiseerimine või väiksem praktiline töö.

Fookus:

- omaniku keeles esimene suunav vastus;
- 3-5 võimaliku tee eristamine;
- lead'i kogumine enne täpsemat käsitsi analüüsi;
- suunamine õigele järgmisele maandumislehele.

## Local

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Environment

- `PUBLIC_UMAMI_WEBSITE_ID` - Umami website id (cookieless statistics)
- `PUBLIC_SITE_LEAD_WEBHOOK_URL` - n8n/Supabase/Resend lead webhook

## Cloudflare Pages

Sait töötab Cloudflare Pagesis ja Verceli kõrval (mõlemad sama koodiga), kuni domeen on kolitud. Vormi tuum on `lib/subscribe-core.mjs`; Verceli adapter `api/subscribe.js`, Pagesi funktsioon `functions/api/subscribe.js` (marsruut `/api/subscribe`).

- Build command: `npm run build` (sisaldab kontrolli, ehitust ja teste)
- Build output directory: `dist`
- Node: 22 (`.nvmrc`; vajadusel Pagesis keskkonnamuutuja `NODE_VERSION=22`)
- Keskkonnamuutujad (väärtusi repos ei hoita):
  - Funktsioon (käitusajal): `AMOS_TOPIC_CAPTURE_URL`, `AMOS_CAPTURE_TOKEN`; valikulised `AMOS_ERASURE_URL`, `TURNSTILE_SECRET_KEY` (saladused märgi „Encrypt“).
  - Ehitus (avalikud, lähevad lehe koodi): `PUBLIC_UMAMI_WEBSITE_ID`, `PUBLIC_UMAMI_HOST`, `PUBLIC_TURNSTILE_SITE_KEY`.
- Suunamisi ega eripäiseid ei kanta üle: Verceli seadeid (`vercel.json`) ei ole.

Kolimise kontroll-loend:

1. Loo Pages projekt Git-ühendusega, sea build command, väljundkaust ja Node'i versioon.
2. Lisa käitusaja muutujad ainult Production-keskkonda. Preview jääb ilma, et eelvaate vorm ei saadaks midagi päris vastuvõtjale. Ehituse avalikud muutujad võivad olla mõlemas.
3. Proovi `*.pages.dev` aadressil: leht avaneb, vormi saatmine annab 200, vale e-post 400, `GET /api/subscribe` 405.
4. Kontrolli, et päring jõudis vastuvõtjani ja Turnstile (kui sees) ei blokeeri päris saatjat.
5. Alles siis vaheta domeen; hoia Vercel töös kuni uus on kinnitatud.
