// Run with Node 22+ from a checkout. Only serve public site assets on loopback.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { handleChat } from './chat.mjs';

const port = Number(process.env.PORT || 8080);
const origin = 'http://127.0.0.1:' + port;
const root = new URL('../', import.meta.url);
const readSite = path => readFile(new URL(path, root), 'utf8');
const types = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.vtt': 'text/vtt'
};
const ai = Boolean(process.env.OPENAI_API_KEY);
let recent = [];
function allow() {
  const now = Date.now();
  recent = recent.filter(t => now - t < 60000);
  if (recent.length >= 8) return false;
  recent.push(now);
  return true;
}

createServer(async (req, res) => {
  const fail = status => res.writeHead(status).end();
  try {
    if (req.headers.host !== '127.0.0.1:' + port) return fail(403);
    const url = new URL(req.url, origin);
    if (url.pathname === '/chat' && req.method === 'POST') {
      const request = new Request(url, { method: 'POST', headers: req.headers, body: req, duplex: 'half' });
      const reply = await handleChat(request, process.env, { origin, readSite, allow });
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      return res.end(Buffer.from(await reply.arrayBuffer()));
    }
    if (!['GET', 'HEAD'].includes(req.method)) return fail(405);
    const path = url.pathname.slice(1).replace(/(^|\/)$/, '$1index.html');
    if (!/^(index\.html|projects\.json|(assets|images|walkthrough|az-nya|scraping)\/[\w&.\/-]+)$/.test(path)) return fail(404);
    const type = types[extname(path)];
    if (!type || path.includes('..')) return fail(404);
    let data = await readFile(new URL(path, root));
    if (path === 'index.html') {
      data = Buffer.from(data.toString().replace(/data-endpoint="[^"]*"/, ai ? 'data-endpoint="/chat"' : 'data-endpoint=""'));
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'no-store' });
    res.end(data);
  } catch {
    fail(404);
  }
}).listen(port, '127.0.0.1', () => console.log(origin, ai ? 'OpenAI enabled' : 'Local portfolio answers'));
