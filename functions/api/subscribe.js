// Cloudflare Pages Function: POST /api/subscribe (lead capture for teekaart.ee).
// Web-standard APIs only (no Node globals); logic lives in lib/subscribe-core.mjs.

import { handleSubscribe, safeParse, MAX_BODY_BYTES } from '../../lib/subscribe-core.mjs';

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

function reply({ status, json }, checkedAt) {
  const headers = checkedAt === undefined ? HEADERS : { ...HEADERS, 'x-form-time': String(checkedAt) };
  return new Response(JSON.stringify(json), { status, headers });
}

function clientIp(request) {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  const xff = request.headers.get('x-forwarded-for') || '';
  return xff.split(',')[0].trim();
}

export function onRequestPost(context) {
  return submit(context);
}

export async function submit(context, sourcePage) {
  const { request, env } = context;
  let raw = '';
  try { raw = await request.text(); } catch { raw = ''; }
  const tooBig = new TextEncoder().encode(raw).length > MAX_BODY_BYTES;
  const body = tooBig ? null : safeParse(raw);
  const checkedAt = Date.now();
  return reply(await handleSubscribe({
    method: 'POST',
    body,
    sourcePage,
    env: env || {},
    fetchImpl: (...a) => fetch(...a),
    log: console,
    ip: clientIp(request),
  }, checkedAt), checkedAt);
}

export async function onRequestOptions() {
  // Same-origin form post: no CORS headers are sent (the Vercel function sends none either).
  return reply({ status: 405, json: { message: 'Method not allowed' } });
}

// Any other method (the POST handler above takes precedence for POST).
export async function onRequest(context) {
  return reply(await handleSubscribe({ method: context.request.method, body: null, env: context.env || {}, log: console }));
}
