// Vercel adapter (lead capture for teekaart.ee). The same logic also runs as the
// Cloudflare Pages Function in functions/api/subscribe.js; both use lib/subscribe-core.mjs.

import { handleSubscribe, safeParse } from '../lib/subscribe-core.mjs';

export { spamReason, turnstileReason, MIN_FILL_MS, MAX_FILL_MS } from '../lib/subscribe-core.mjs';

function clientIp(req) {
  const xff = req.headers && req.headers['x-forwarded-for'];
  const first = typeof xff === 'string' ? xff.split(',')[0].trim() : '';
  return first || (req.headers && req.headers['x-real-ip']) || '';
}

function readBody(req) {
  return new Promise((resolve) => {
    if (req.body) { resolve(typeof req.body === 'string' ? safeParse(req.body) : req.body); return; }
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 32768) req.destroy(); });
    req.on('end', () => resolve(safeParse(raw)));
    req.on('error', () => resolve(null));
  });
}

export default function handler(req, res) {
  return submit(req, res);
}

export async function submit(req, res, sourcePage) {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  const body = req.method === 'POST' ? await readBody(req) : null;
  const checkedAt = Date.now();
  if (req.method === 'POST') {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-form-time', String(checkedAt));
  }
  const { status, json } = await handleSubscribe({
    method: req.method,
    body,
    sourcePage,
    env: process.env,
    fetchImpl: (...a) => fetch(...a),
    log: console,
    ip: clientIp(req),
  }, checkedAt);
  res.status(status).json(json);
}
