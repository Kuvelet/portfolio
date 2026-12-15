import { handleChat } from './chat.mjs';
import { openStore } from './storage.mjs';
import { DAILY_CHATS, refreshOne } from './refresh.mjs';
import { recordTurn, purgeExpired } from './transcripts.mjs';
import { mailboxEnabled, mailboxRequest } from './mailbox.mjs';
import { visitDetails } from './visit.mjs';
import { connectionDetails } from './connection.mjs';

const site = new URL('https://kuvelet.github.io/portfolio/');

// The original production secret was saved under OPENAI_MODEL. Accept only a
// key there, never a model name. New installations use OPENAI_API_KEY.
function credentials(env) {
  const legacy = env.OPENAI_MODEL?.trim() || '';
  const key = env.OPENAI_API_KEY?.trim() || (/^sk-[A-Za-z0-9_-]{20,}$/.test(legacy) ? legacy : '');
  return { OPENAI_API_KEY: key };
}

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
    // Expire undelivered mail even if the private mail script stops running.
    if (env.PORTFOLIO_DB) {
      await purgeExpired(env.PORTFOLIO_DB).catch(() => console.warn('Mail queue cleanup failed'));
    }
    const auth = credentials(env);
    if (!auth.OPENAI_API_KEY) return;
    const gallery = JSON.parse(await readSite('projects.json'));
    const status = await refreshOne(auth, gallery, await openStore(env.PORTFOLIO_DB));
    // The fixed status contains no source text, questions or credentials.
    console.log('Portfolio refresh', status);
  },
  fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/transcripts/')) return mailboxRequest(request, env);
    const auth = credentials(env);
    if (request.method === 'GET' && new URL(request.url).pathname === '/health') {
      const ready = Boolean(auth.OPENAI_API_KEY && env.PORTFOLIO_DB && env.VISITOR_LIMIT && env.TOTAL_LIMIT);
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
    return handleChat(request, auth, {
      origin: site.origin, readSite, allow, listNotes: () => store.list(),
      onTurn: mailboxEnabled(env) ? ({ referralHost, ...turn }) => recordTurn(env.PORTFOLIO_DB, {
        ...turn, visit: visitDetails(request, referralHost), connection: connectionDetails(request)
      }) : undefined
    });
  }
};
