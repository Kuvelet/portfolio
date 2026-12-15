// Discard paths, queries and fragments in the browser, before the chat request.
export function referringSite(referrer) {
  if (!referrer) return;
  try {
    const url = new URL(referrer);
    if (url.protocol === 'https:' || url.protocol === 'http:') return publicReferrer(url.hostname);
  } catch {
    // A missing or malformed referrer should never interrupt a chat.
  }
}

// Run on both sides of the request. Drop potentially identifying subdomains
// and keep common country suffixes together without looking up the host.
export function publicReferrer(value) {
  if (typeof value !== 'string' || value.length > 253 || /[^a-zA-Z0-9.-]/.test(value)) return;
  const host = value.toLowerCase();
  if (host === 'kuvelet.github.io') return host;
  const labels = host.split('.');
  const suffix = labels.at(-1);
  if (labels.length < 2 || !/^[a-z]{2,63}$/.test(suffix) ||
      /^(localhost|local|localdomain|lan|corp|private|internal|intranet|home|test|example|invalid|onion|arpa)$/.test(suffix) ||
      !labels.every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))) return;
  const count = suffix.length === 2 && /^(co|com|org|edu|gov|net|ac)$/.test(labels.at(-2)) ? 3 : 2;
  if (labels.length >= count) return labels.slice(-count).join('.');
}
