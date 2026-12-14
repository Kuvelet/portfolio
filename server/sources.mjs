// Cron only. Follow no links from the repository and never evaluate its contents.
const sha = /^[0-9a-f]{40}$/;
const sensitive = /secret|credential|password|passwd|private|confidential|token|connectionstring|appsettings|config|(?:api|access)[_ -]?key|keystore|keypair/i;
const excluded = /(?:^|[\/._ -])(?:keys?|auth|env|environment|settings|backup|vendor|generated|dist|node_modules|bin|obj|packages|fixtures?|migrations?|logs?|dumps?|min)(?:[\/._ -]|$)/i;

function failure(unavailable = false) {
  return Object.assign(new Error('Public repository sources unavailable'), { unavailable });
}

// Enforce byte limits even for compressed or chunked responses.
async function read(fetcher, url, limit) {
  const accept = url.startsWith('https://api.github.com/') ? 'application/vnd.github+json' : '*/*';
  const result = await fetcher(url, {
    headers: { 'User-Agent': 'Kuvelet-Portfolio', Accept: accept },
    redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(6000)
  });
  if (result.redirected || !result.ok) {
    throw failure(result.redirected || [301, 302, 307, 308, 404, 410, 451].includes(result.status));
  }
  if (Number(result.headers.get('content-length')) > limit) throw failure();
  const reader = result.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    limit -= value.byteLength;
    if (limit < 0) {
      await reader.cancel();
      throw failure();
    }
    text += decoder.decode(value, { stream: true });
  }
}

function selectFiles(tree) {
  const groups = { readme: [], docs: [], code: [], tests: [] };
  for (const { path, mode, type, size } of tree) {
    if (type !== 'blob' || !['100644', '100755'].includes(mode) ||
        !Number.isInteger(size) || size <= 0 || size > 96000) continue;
    if (typeof path !== 'string' || path.length > 200 || !/^\w[\w./ ()-]*$/.test(path) ||
        path.includes('/.') || path.includes('//') || sensitive.test(path) || excluded.test(path)) continue;
    if (/^readme(?:\.(md|txt|rst))?$/i.test(path)) groups.readme.push(path);
    else if (/(?:^docs?\/.+|^(?:architecture|overview|design|technical-guide|source-guide))\.(md|rst|txt)$/i.test(path)) {
      groups.docs.push(path);
    } else if (/\.(?:cs|py|sql|m|pq|dax|bas|vb|ts|js|go|java|rs)$/i.test(path)) {
      groups[/tests?\b|(?:^|\/)test_/i.test(path) ? 'tests' : 'code'].push(path);
    }
  }
  const priority = path => /architecture|source-guide|overview|planningknowledge|workflow|pipeline|lookup/i.test(path) ? 0 : 1;
  for (const paths of Object.values(groups)) {
    paths.sort((a, b) => priority(a) - priority(b) || a.length - b.length);
  }
  const { readme, docs, code, tests } = groups;
  return [readme[0], docs[0], code[0], tests[0], code[1], docs[1]].filter(Boolean).slice(0, 5);
}

function excerpt(text) {
  if (/[\0\uFFFD]/.test(text) || text.startsWith('version https://git-lfs.github.com/')) return '';
  // Conservative secondary filter for accidental secrets in otherwise public files.
  if (/-----BEGIN [^-\n]*PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{16,}/i.test(text)) return '';
  return text.slice(0, 20000).split(/\r?\n/)
    .filter(line => line.length <= 600 && !/password|passwd|credential|secret|api[_-]?key|connectionstring|bearer |token\s*[:=]|@[\w.-]+\.\w+/i.test(line))
    .join('\n').trim();
}

// An empty list means the same public revision was rechecked. Callers may reuse
// its summary. Treat unavailable=true as a signal to remove outdated notes.
export async function readSources(repo, { fetcher = fetch, previousRevision } = {}) {
  if (typeof repo !== 'string' || !/^Kuvelet\/[\w][\w.-]{0,99}$/.test(repo) ||
      repo.includes('..') || /\.git$/i.test(repo)) throw failure(true);
  const api = 'https://api.github.com/repos/' + repo;
  const request = async path => JSON.parse(await read(fetcher, api + path, path.includes('/git/trees/') ? 512000 : 48000));
  try {
    const info = await request('');
    if (info.private !== false || info.visibility !== 'public' || info.archived || info.disabled ||
        info.full_name?.toLowerCase() !== repo.toLowerCase()) throw failure(true);
    if (!info.default_branch || /(^|\/)\.{1,2}(\/|$)/.test(info.default_branch)) throw failure();
    const { commit } = await request('/branches/' + encodeURIComponent(info.default_branch));
    const revision = commit.sha;
    if (!sha.test(revision)) throw failure();
    if (revision === previousRevision) return { revision, sources: [] };
    const root = commit.commit.tree.sha;
    if (!sha.test(root)) throw failure();
    const listing = await request('/git/trees/' + root + '?recursive=1');
    if (listing.truncated || listing.sha !== root || !Array.isArray(listing.tree)) throw failure();

    const paths = selectFiles(listing.tree);
    const files = await Promise.allSettled(paths.map(async path => {
      const file = path.split('/').map(encodeURIComponent).join('/');
      const url = 'https://raw.githubusercontent.com/' + repo + '/' + revision + '/' + file;
      return { path, text: excerpt(await read(fetcher, url, 96000)) };
    }));
    const clean = files.filter(file => file.status === 'fulfilled' && file.value.text).map(file => file.value);
    if (!clean.length && files.some(file => file.status === 'rejected')) throw failure();
    if (!clean.length) throw failure(true);
    let remaining = 18000;
    for (const [index, source] of clean.entries()) {
      const reserve = 2400 * (clean.length - index - 1);
      source.text = source.text.slice(0, remaining - reserve);
      remaining -= source.text.length;
    }
    return { revision, sources: clean };
  } catch (error) {
    // Do not include upstream bodies, URLs or exception text in scheduled logs.
    throw failure(error?.unavailable === true);
  }
}

// If the API is temporarily unavailable, the public repository page also
// identifies the owner, visibility, default branch and commit. Fail closed
// if GitHub changes that format. Only the README excerpt goes to the model.
async function readPublicReadme(repo, { fetcher = fetch, previousRevision } = {}) {
  const page = await read(fetcher, 'https://github.com/' + repo, 1000000);
  const data = page.match(/<script type="application\/json" data-target="react-app\.embeddedData">([^<]+)<\/script>/);
  if (!data) throw failure();
  const { codeViewLayoutRoute, codeViewRepoRoute } = JSON.parse(data[1]).payload;
  const info = codeViewLayoutRoute.repo;
  if (info.public !== true || info.private !== false || info.isArchived !== false || info.disabled ||
      (info.ownerLogin + '/' + info.name).toLowerCase() !== repo.toLowerCase()) throw failure(true);
  const { refInfo, tree } = codeViewRepoRoute;
  if (!info.defaultBranch || refInfo.name !== info.defaultBranch || !sha.test(refInfo.currentOid)) throw failure();
  // Retain richer notes for this commit. Upgrade a README-only entry when
  // the full API becomes available again.
  const revision = 'readme:' + refInfo.currentOid;
  if (previousRevision === revision || previousRevision === refInfo.currentOid) {
    return { revision: previousRevision, sources: [] };
  }
  const file = tree.items.find(item => item.contentType === 'file' && /^readme(?:\.(md|rst|txt))?$/i.test(item.path));
  if (!file) throw failure();
  const url = 'https://raw.githubusercontent.com/' + repo + '/' + refInfo.currentOid + '/' + file.path;
  const text = excerpt(await read(fetcher, url, 96000)).slice(0, 18000);
  if (!text) throw failure(true);
  return { revision, sources: [{ path: file.path, text }] };
}

export async function readProject(repo, options) {
  try {
    return await readSources(repo, options);
  } catch (error) {
    // A confirmed private, moved or unavailable repository stays excluded.
    if (error.unavailable) throw error;
    try {
      return await readPublicReadme(repo, options);
    } catch (fallback) {
      throw failure(fallback?.unavailable === true);
    }
  }
}
