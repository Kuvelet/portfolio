import { handleChat } from './chat.mjs';

const site = new URL('https://kuvelet.github.io/portfolio/');

// Only read public files from this site. Visitors cannot choose a URL or supply facts.
async function readSite(path) {
  const response = await fetch(new URL(path, site), {
    cf: { cacheEverything: true, cacheTtl: 600 },
    signal: AbortSignal.timeout(4000)
  });
  if (!response.ok) throw new Error('Site unavailable');
  return response.text();
}

export default {
  fetch(request, env) {
    const allow = async () => {
      const key = request.headers.get('CF-Connecting-IP') || 'anonymous';
      return (await env.VISITOR_LIMIT.limit({ key })).success &&
        (await env.TOTAL_LIMIT.limit({ key: 'portfolio' })).success;
    };
    return handleChat(request, env, { origin: site.origin, readSite, allow });
  }
};
