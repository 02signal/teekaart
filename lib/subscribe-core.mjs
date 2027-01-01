// Shared lead-capture core for teekaart.ee. Web-standard APIs only (no Node globals).
// Adapters: api/subscribe.js (Vercel) and functions/api/subscribe.js (Cloudflare Pages Function).
//
// Ported from ~/GitHub/automatiseerimine/api/subscribe.js (itself ported from
// mikrokvalifikatsioon — the ONE lead capture pattern proven end to end: site
// form -> this function -> AMOS outreach-capture -> Listmonk double opt-in ->
// confirmed subscriber). This site's form used to POST to a Supabase edge
// function (PUBLIC_SITE_LEAD_WEBHOOK_URL) whose hardcoded allow-list never
// included "funnel_teekaart" — every submission returned 400 and silently
// fell back to mailto:, so no lead from this site was ever recorded
// anywhere. Per owner direction, that Supabase path is being retired
// entirely (not patched) in favour of the AMOS path every other brand now
// shares. Same envelope contract as mkval/automatiseerimine
// (amos.outreach.lead_capture/v1), same double-opt-in + suppression +
// erasure path. This function stores nothing itself and never sees secrets
// beyond the forward token.
//
// Only ONE capture surface exists on this site today: the "suunav päring"
// (routing/direction request) form on / (index.astro). `source_site` is
// therefore fixed to `funnel_teekaart` — already a live member of both the
// AMOS lead-capture-contract ALLOWED_CAPTURE_SITES enum and the service's
// CAPTURE_SITE_TO_BRAND_KEY map (-> brand_key "teekaart", verified against
// 02S-AMOS infra/services/outreach-capture/app/service.mjs before this
// shipped — unlike automatiseerimine/digitaliseerimine, teekaart already has
// its OWN registered brand_key and its own Resend-verified sender address,
// tugi@teekaart.ee).
//
// Topic choice: `interest_topic` MUST be a member of AMOS's
// ALLOWED_INTEREST_TOPICS (infra/contracts/outreach/lead-capture-contract.mjs)
// — inventing a new one is out of scope for this change. None of the
// ratified topics name "teekaart" itself. `b2b_koolitus` is wired to the
// mkval trainer/provider list and Twenty classification
// (confirmed-subscriber-list-routing-contract.mjs,
// outreach-confirmed-capture-twenty-queue-contract.mjs) and would misroute
// this site's leads there; the other named topics (mikrokvalifikatsioon,
// digiteekaart, automatiseerimine, juhtimine) all belong to a SPECIFIC
// sibling brand's own course/program line and would falsely tag a teekaart
// lead as interested in that other brand's program when AMOS's topic-notify
// feature later mails confirmed subscribers about a new program under that
// topic. `projekt` ("Projektid") is the one ratified, brand-neutral bucket
// not yet claimed by any specific brand's course line — the correct fit for
// a one-off route/roadmap advisory request rather than a named course, same
// reasoning digitaliseerimine.ee and automatiseerimine.ee already applied by
// using consent_purpose "b2b_outreach" instead of "course_offers" (teekaart's
// own brand-sender registry entry already lists "advisory" and "b2b_outreach"
// in its purpose_scope, so this is not a new capability grant).
//
// Required env (hosting project settings — same ingress every ported site uses; read from the `env` argument):
//   AMOS_TOPIC_CAPTURE_URL   the AMOS ingress endpoint (https)
//   AMOS_CAPTURE_TOKEN       shared bearer the ingress checks
// Optional env:
//   TURNSTILE_SECRET_KEY     Cloudflare Turnstile secret; when set, the token
//                            in body.cf_turnstile_response is verified (see
//                            turnstileReason). Unset = check skipped.

// Only the five dedicated endpoint modules provide this argument.
// It identifies the receiving endpoint, never a browsing history or identity.
const CYBER_PAGES = new Set([
  'kuts', 'nis2', 'kuberturvalisuse-seadus',
  'kuberturbe-teekaart', 'perearstikeskuse-kuberturvalisus',
]);
const ALLOWED_TOPICS = new Set(['projekt']);
const ALLOWED_SITES = new Set(['funnel_teekaart']);
const ALLOWED_KINDS = new Set(['topic_subscribe', 'b2b_inquiry']);
// amos-ops#1944 (omanik 12.–13.11): suunav päring läheb AMOS-i lepingueelse päringuna (kind b2b_inquiry):
// CS saab kohe teate ettevõtte, vajaduse ja e-postiga; DOI kirja ega uudiskirja ei tule.
const MAX_COMPANY_LEN = 120;
const MAX_SUMMARY_LEN = 600;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Bounded per the shared envelope contract (infra/contracts/outreach/
// lead-capture-contract.mjs: MAX_CONTEXT_OUTCOMES=24, MAX_CONTEXT_TEXT_LENGTH=240,
// CONTEXT_FORBIDDEN_TEXT_REGEX rejects @ / http(s):// / < / > / control chars).
// `field` is clipped tighter (64) on purpose — it carries a short task label,
// never a paragraph.
const MAX_FIELD_LEN = 64;
const MAX_OUTCOMES = 24;
const MAX_OUTCOME_LEN = 240;
const FORBIDDEN_TEXT_RE = /(@|https?:\/\/|<|>|[\u0000-\u001f])/gi;

// Server-side spam traps (the browser checks alone are bypassed by bots that
// POST straight to this endpoint). Tripped requests get the SAME reply as a
// successful one, so a bot learns nothing, and are never forwarded.
//   honeypot  hidden field `website` is non-empty
//   no_ts     `form_ts` (page load time, ms since epoch) missing / not a number
//   too_fast  submitted < 3 s after page load
//   stale     page loaded > 24 h ago, or load time implausibly far in the future
// The form only submits through JS (no action attribute, submit is
// intercepted), so a missing form_ts means a non-browser caller or a very old
// cached page - it is dropped, not let through.
export const MIN_FILL_MS = 3000;
export const MAX_FILL_MS = 24 * 60 * 60 * 1000;
const FUTURE_SKEW_MS = 5 * 60 * 1000; // tolerate visitor clock running ahead

// Visible reply for a form that was open > 24 h (a real person can hit this): the page
// shows the text, keeps what was typed and refreshes its timestamp, so a second press works.
// A missing `form_ts` (no_ts) and a load time in the future stay silent drops, as before.
export const FORM_STALE_MESSAGE = 'Vorm oli liiga kaua lahti. Vajutage uuesti „Saada“, teie andmed on alles.';

export function spamReason(body, now = Date.now()) {
  if (typeof body.website === 'string' ? body.website.trim() !== '' : body.website != null && body.website !== false) return 'honeypot';
  const ts = body.form_ts;
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return 'no_ts';
  if (ts > now + FUTURE_SKEW_MS) return 'stale';
  const elapsed = now - ts;
  if (elapsed < MIN_FILL_MS) return 'too_fast';
  if (elapsed > MAX_FILL_MS) return 'stale';
  return null;
}

// Cloudflare Turnstile server-side check. Runs only when TURNSTILE_SECRET_KEY
// is set. Returns 'missing' (no token: visible 400, never a silent drop), 'turnstile' (invalid token), 'unverified'
// (siteverify unreachable / timed out / bad reply: FAIL OPEN so real leads are
// never lost) or null (verified, or check disabled).
export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_TIMEOUT_MS = 3000;

export async function turnstileReason(body, remoteip, env = {}, fetchImpl = globalThis.fetch, log = console) {
  // trim: a key pasted with a trailing space/newline must not read as 'invalid'.
  const secret = (env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) return null;
  const token = body.cf_turnstile_response;
  if (typeof token !== 'string' || token === '') return 'missing';
  if (token.length > 2048) return 'turnstile';
  try {
    const params = new URLSearchParams({ secret, response: token });
    if (remoteip) params.set('remoteip', remoteip);
    const r = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
    const data = await r.json();
    if (data && data.success === true) return null;
    if (data && data.success === false) {
      const codes = Array.isArray(data['error-codes']) ? data['error-codes'].map(String) : [];
      log.log(`subscribe: turnstile error-codes=${codes.join(',') || 'none'}`);
      // Phase 1 (VM 21.12): NEVER drop on success:false. A key-pair mistake can
      // also surface as invalid-input-response, and timeout-or-duplicate can be
      // a real person. Forward, log the codes; a bot-drop rule comes only after
      // live logs show which codes bots actually get.
      return 'unverified';
    }
    return 'unverified';
  } catch {
    return 'unverified';
  }
}

// Request bodies above this size are rejected by the Cloudflare adapter (Vercel enforces its own limit).
export const MAX_BODY_BYTES = 32768;

export function safeParse(s) { try { return JSON.parse(s); } catch { return null; } }

// Defensive client-side-adjacent sanitising: strip whatever the envelope
// contract would reject outright (never trust the browser), then bound
// length. Returns null for "nothing usable left" rather than an empty string,
// so callers can tell "not provided" from "provided but empty".
function cleanText(value, maxLen) {
  if (typeof value !== 'string') return null;
  const stripped = value.replace(FORBIDDEN_TEXT_RE, '').trim().slice(0, maxLen);
  return stripped || null;
}

function cleanOutcomes(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const text = cleanText(item, MAX_OUTCOME_LEN);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= MAX_OUTCOMES) break;
  }
  return out;
}

// GDPR erasure (Art. 17): route an account-deletion request to the AMOS erasure
// endpoint (POST /api/outreach/v1/erasure — suppression-first, then deletion).
// NEVER subscribes. Endpoint: AMOS_ERASURE_URL, else derived from
// AMOS_TOPIC_CAPTURE_URL (…/erasure). Kept even though this site has no
// account UI: it is the same public POST target, so the same fail-closed
// GDPR branch has to exist here too.
async function forwardErasure(email, sourceSite, env, fetchImpl, log) {
  const erasureUrl =
    env.AMOS_ERASURE_URL
    || (env.AMOS_TOPIC_CAPTURE_URL || '').replace(/\/[^/]*$/, '/erasure');
  if (erasureUrl) {
    try {
      const r = await fetchImpl(erasureUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(env.AMOS_CAPTURE_TOKEN ? { authorization: `Bearer ${env.AMOS_CAPTURE_TOKEN}` } : {}),
        },
        body: JSON.stringify({
          capture_version: 'amos.outreach.lead_capture/v1',
          email,
          requested_at: new Date().toISOString(),
          scope: 'all_outreach_data',
          status: 'received',
          source_site: sourceSite,
        }),
      });
      if (r.ok) return { status: 200, json: { ok: true, status: 'erasure_requested' } };
      log.error('subscribe: erasure ingress status', r.status);
    } catch (e) {
      log.error('subscribe: erasure ingress error', e && e.message);
    }
  } else {
    log.error('subscribe: no erasure endpoint configured (AMOS_ERASURE_URL / AMOS_TOPIC_CAPTURE_URL)');
  }
  // Fail-closed for GDPR: we did NOT subscribe. Honest response.
  return {
    status: 200,
    json: {
      ok: true,
      status: 'erasure_pending',
      message: 'Kustutustaotlus on vastu võetud. Kui see ei jõua automaatselt kohale, kirjuta info@02signal.ai.',
    },
  };
}

// Returns { status, json }; adapters turn it into a platform response.
// `body` is the already-parsed JSON (or null when unparseable); `ip` is the visitor IP, if the adapter knows it.
// The adapter samples its own clock once before the checks, including for silent replies.
export async function handleSubscribe({ method, body, sourcePage, env = {}, fetchImpl = globalThis.fetch, log = console, ip = '' }, checkedAt = Date.now()) {
  if (method !== 'POST') { return { status: 405, json: { message: 'Method not allowed' } }; }

  if (!body || typeof body !== 'object') { return { status: 400, json: { message: 'Vigane päring.' } }; }

  const kind = ALLOWED_KINDS.has(body.kind) ? body.kind : 'topic_subscribe';
  const email = String(body.email || '').trim().toLowerCase();
  const field = cleanText(body.field, MAX_FIELD_LEN);
  const outcomes = cleanOutcomes(body.outcomes);
  const sourceSite = ALLOWED_SITES.has(body.source_site) ? body.source_site : 'funnel_teekaart';

  // Spam traps run before validation so a bot cannot probe the 400 messages.
  // GDPR erasure requests are exempt (fail-closed branch below, no form).
  if (body.kind !== 'account_delete' && body.kind !== 'erasure') {
    const reason = spamReason(body, checkedAt);
    if (reason === 'stale' && body.form_ts <= checkedAt) {
      log.log(`subscribe: rejected reason=stale_visible site=${sourceSite}`);
      return { status: 400, json: { code: 'form_stale', message: FORM_STALE_MESSAGE } };
    }
    if (reason) {
      // Reason and site only - never email, name, phone or content.
      log.log(`subscribe: dropped reason=${reason} site=${sourceSite}`);
      return { status: 200, json: { ok: true } };
    }
    const tsReason = await turnstileReason(body, ip, env, fetchImpl, log);
    if (tsReason === 'missing') {
      // No token: the widget did not load (blocked script, old cached page) or
      // a non-browser caller. Never a silent drop - a real person would believe
      // the inquiry was sent. Visible error; the page falls back to e-mail.
      log.log(`subscribe: rejected reason=turnstile_missing site=${sourceSite}`);
      return { status: 400, json: { message: 'Robotikontroll ei laadinud. Palun proovi uuesti või saada päring e-postiga.' } };
    }
    if (tsReason === 'turnstile') {
      log.log(`subscribe: dropped reason=turnstile site=${sourceSite}`);
      return { status: 200, json: { ok: true } };
    }
    if (tsReason === 'unverified') log.log(`subscribe: turnstile=unverified site=${sourceSite}`);
  }

  // Dedicated endpoints accept only their own inquiry. The general endpoint
  // has no sourcePage argument, regardless of body fields or free text.
  if (sourcePage !== undefined && (!CYBER_PAGES.has(sourcePage) || kind !== 'b2b_inquiry'
      || body.topic !== 'projekt' || body.source_site !== 'funnel_teekaart')) {
    return { status: 400, json: { message: 'Vigane päring.' } };
  }

  if (!EMAIL_RE.test(email) || email.length > 254) { return { status: 400, json: { message: 'Palun sisesta korrektne e-post.' } }; }

  // PBI-01-equivalent (GDPR Art. 17): account deletion must NEVER fall through
  // to a subscription. Checked on the RAW body.kind, before normalisation.
  if (body.kind === 'account_delete' || body.kind === 'erasure') {
    return forwardErasure(email, sourceSite, env, fetchImpl, log);
  }

  const topic = String(body.topic || '').trim();
  if (!ALLOWED_TOPICS.has(topic)) { return { status: 400, json: { message: 'Tundmatu teema.' } }; }

  const ingress = env.AMOS_TOPIC_CAPTURE_URL;
  if (!ingress) {
    // Never silently drop a subscriber: tell them honestly + log for the operator.
    log.error('subscribe: AMOS_TOPIC_CAPTURE_URL is not configured');
    return { status: 503, json: { message: 'Ühenduse võtmine on hetkel ajutiselt suletud. Proovi varsti uuesti või helista +372 5818 0435.' } };
  }

  try {
    const r = await fetchImpl(ingress, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(env.AMOS_CAPTURE_TOKEN ? { authorization: `Bearer ${env.AMOS_CAPTURE_TOKEN}` } : {}),
      },
      body: JSON.stringify({
        // Forward ONLY keys the AMOS lead_capture ingress allow-lists (kind,
        // email, interest_topic, field, outcomes, consent_purpose, source_site,
        // captured_at, and source_page only after receiver support is enabled).
        kind,
        email,
        interest_topic: topic,
        ...(kind === 'b2b_inquiry'
          ? {
              // Lepingueelne päring: nõusolekueesmärki ei saadeta (AMOS keelab field/outcomes'i sellel kind'il).
              ...(sourcePage && env.TEEKAART_SOURCE_PAGE === '1' ? { source_page: sourcePage } : {}),
              ...(cleanText(body.company_name, MAX_COMPANY_LEN) ? { company_name: cleanText(body.company_name, MAX_COMPANY_LEN) } : {}),
              ...(cleanText(body.request_summary, MAX_SUMMARY_LEN) ? { request_summary: cleanText(body.request_summary, MAX_SUMMARY_LEN) } : {}),
            }
          : {
              ...(field ? { field } : {}),
              ...(outcomes.length ? { outcomes } : {}),
              // Teekaart sells one-off route/roadmap advisory work, not a course —
              // b2b_outreach is the correct ratified consent purpose
              // (amos.outreach.lead_capture/v1), distinct from course_offers, and
              // already listed in teekaart's own brand-sender registry purpose_scope.
              consent_purpose: 'b2b_outreach',
            }),
        source_site: sourceSite,
        captured_at: new Date().toISOString(),
      }),
    });
    if (r.status === 429) {
      // The rate limiter working as designed, not a server failure — must
      // not be reported to the visitor or logged as one (measured live,
      // 28.08.2026: this was being mapped to 502 "Saatmine ebaõnnestus",
      // indistinguishable from a real outage in both the response and our
      // own error logs).
      return { status: 429, json: { ok: false, message: 'Korraga tuli liiga palju päringuid. Palun proovi mõne minuti pärast uuesti.' } };
    }
    if (!r.ok) { log.error('subscribe: ingress status', r.status); return { status: 502, json: { message: 'Saatmine ebaõnnestus. Proovi hiljem uuesti.' } }; }
    return { status: 200, json: { ok: true } };
  } catch (e) {
    log.error('subscribe: ingress error', e && e.message);
    return { status: 502, json: { message: 'Saatmine ebaõnnestus. Proovi hiljem uuesti.' } };
  }
}
