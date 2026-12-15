import { acknowledge, claimDue } from './transcripts.mjs';

// The private Apps Script generates and keeps the random key. Cloudflare only
// needs its SHA-256 fingerprint, never a Gmail credential or mailbox access.
export function mailboxEnabled(env) {
  return Boolean(env.PORTFOLIO_DB && typeof env.TRANSCRIPT_KEY_HASH === 'string' &&
    /^[a-f0-9]{64}$/.test(env.TRANSCRIPT_KEY_HASH));
}

async function authorized(request, env) {
  if (!mailboxEnabled(env) || request.headers.has('Origin')) return false;
  const key = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') || '')?.[1];
  if (!key) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return hex === env.TRANSCRIPT_KEY_HASH;
}

// Separate from the public chat API. No cross-origin browser access, list by
// visitor, URL credentials, or client-controlled recipients.
export async function mailboxRequest(request, env) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const empty = status => new Response(null, { status, headers });
  const path = new URL(request.url).pathname;
  if (request.method !== 'POST' || !(await authorized(request, env))) return empty(404);
  try {
    if (path === '/transcripts/claim') {
      return Response.json(await claimDue(env.PORTFOLIO_DB), { headers });
    }
    if (path === '/transcripts/ack') {
      const { ids } = await request.json().catch(() => ({}));
      if (!Array.isArray(ids) || !ids.length || ids.length > 5 ||
          !ids.every(id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id))) return empty(400);
      await acknowledge(env.PORTFOLIO_DB, ids);
      return empty(204);
    }
    return empty(404);
  } catch {
    return empty(503);
  }
}
