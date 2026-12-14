import { handleChat } from './chat.mjs';
import { openStore } from './storage.mjs';
import { DAILY_CHATS, refreshOne } from './refresh.mjs';

const site = new URL('https://kuvelet.github.io/portfolio/');

// Only read public files from this site. Visitors cannot choose a URL or supply facts.
async function readSite(path) {
  const response = await fetch(new URL(path, site), {
    cf: { cacheEverything: true, cacheTtl: 600 },
    redirect: 'manual', signal: AbortSignal.timeout(4000)
  });
  if (!response.ok) throw new Error('Site unavailable');
  return response.text();
}

export default {
  async scheduled(event, env) {
    if (!env.OPENAI_API_KEY) return;
    const gallery = JSON.parse(await readSite('projects.json'));
    const status = await refreshOne(env, gallery, await openStore(env.PORTFOLIO_DB));
    // The fixed status contains no source text, questions or credentials.
    console.log('Portfolio refresh', status);
  },
  fetch(request, env) {
    if (request.method === 'GET' && new URL(request.url).pathname === '/health') {
      const ready = Boolean(env.OPENAI_API_KEY && env.PORTFOLIO_DB && env.VISITOR_LIMIT && env.TOTAL_LIMIT);
      return Response.json({ configured: ready }, {
        status: ready ? 200 : 503, headers: { 'Cache-Control': 'no-store' }
      });
    }
    let store;
    const allow = async () => {
      const key = request.headers.get('CF-Connecting-IP') || 'anonymous';
      if (!(await env.VISITOR_LIMIT.limit({ key })).success ||
          !(await env.TOTAL_LIMIT.limit({ key: 'portfolio' })).success) return false;
      store = await openStore(env.PORTFOLIO_DB);
      return store.reserve('chat', DAILY_CHATS);
    };
    return handleChat(request, env, { origin: site.origin, readSite, allow, listNotes: () => store.list() });
  }
};
