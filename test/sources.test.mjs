import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readProject, readSources } from '../server/sources.mjs';

const repo = 'Kuvelet/Example-Project';
const revision = 'a'.repeat(40);
const root = 'b'.repeat(40);
const base = 'https://api.github.com/repos/' + repo;
const raw = 'https://raw.githubusercontent.com/' + repo + '/' + revision + '/';
const file = path => ({ path, type: 'blob', mode: '100644', size: 200 });
const entries = ['README.md', 'docs/source-guide.md', 'src/PlanningKnowledge.cs',
  'tests/LookupTests.cs', 'src/SQL Query.sql', 'docs/guide.md', 'z/some_other_file.cs'];

function fixture({ info, tree = entries.map(file), override, content = {} } = {}) {
  const calls = [];
  async function fetcher(url, options) {
    calls.push({ url, options });
    if (override) {
      const result = override(url);
      if (result) return result;
    }
    if (url === base) return Response.json({
      private: false, visibility: 'public', full_name: repo, default_branch: 'release/2', ...info
    });
    if (url === base + '/branches/release%2F2') {
      return Response.json({ commit: { sha: revision, commit: { tree: { sha: root } } } });
    }
    if (url === base + '/git/trees/' + root + '?recursive=1') return Response.json({ sha: root, tree });
    if (url.startsWith(raw)) {
      const path = decodeURIComponent(url.slice(raw.length));
      return new Response(content[path] ?? 'Example excerpt for ' + path);
    }
    throw new Error('Unexpected request');
  }
  return { calls, fetcher };
}

test('reads a bounded mix of documentation, tests and source at one verified public commit', async () => {
  const { calls, fetcher } = fixture({ content: Object.fromEntries(entries.map(path =>
    [path, 'A line.\n'.repeat(5000)])) });
  const data = await readSources(repo, { fetcher });
  assert.equal(data.revision, revision);
  assert.deepEqual(data.sources.map(s => s.path), entries.slice(0, 5));
  assert.equal(data.sources.reduce((n, s) => n + s.text.length, 0), 18000);
  assert.ok(data.sources.every(s => s.text.length >= 2400));
  assert.equal(calls.length, 8);
  for (const { options } of calls) {
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    assert.deepEqual(Object.keys(options.headers).sort(), ['Accept', 'User-Agent']);
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.ok(calls.some(c => c.url.endsWith('/src/SQL%20Query.sql')));
  assert.ok(calls.slice(3).every(c => c.url.startsWith(raw)));
});

test('an unchanged revision still checks public visibility, without fetching the tree or content', async () => {
  const { calls, fetcher } = fixture();
  assert.deepEqual(await readSources(repo, { fetcher, previousRevision: revision }), { revision, sources: [] });
  assert.equal(calls.length, 2);
});

test('a failed individual file does not discard the other verified excerpts', async () => {
  const mock = fixture({ override: url => url.endsWith('LookupTests.cs') ? new Response(null, { status: 503 }) : null });
  const data = await readProject(repo, mock);
  assert.equal(data.revision, revision);
  assert.deepEqual(data.sources.map(s => s.path), entries.slice(0, 5).filter(p => !p.endsWith('LookupTests.cs')));
});

function offlineApi({ info, ref, path = 'README.md', status = 429, malformed = false } = {}) {
  const payload = {
    codeViewLayoutRoute: { repo: {
      public: true, private: false, isArchived: false, ownerLogin: 'Kuvelet', name: 'Example-Project',
      defaultBranch: 'main', ...info
    } },
    codeViewRepoRoute: {
      refInfo: { name: 'main', currentOid: revision, ...ref }, tree: { items: [{ path, contentType: 'file' }] }
    }
  };
  const page = '<script type="application/json" data-target="react-app.embeddedData">' +
    JSON.stringify({ payload }) + '</script>';
  return fixture({ override: url => {
    if (url === base) return new Response(null, { status });
    if (url === 'https://github.com/' + repo) return new Response(malformed ? '<html></html>' : page);
    if (url === raw + 'README.md') return new Response('Public overview\npassword = hidden\nExample.');
  } });
}

test('a temporary API outage can use a verified public README at a pinned commit', async () => {
  const mock = offlineApi();
  const note = await readProject(repo, mock);
  assert.deepEqual(note, { revision: 'readme:' + revision, sources: [{ path: 'README.md', text: 'Public overview\nExample.' }] });
  assert.deepEqual(mock.calls.map(c => c.url), [base, 'https://github.com/' + repo, raw + 'README.md']);
  for (const { options } of mock.calls) {
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers.Authorization, undefined);
  }
  for (const previousRevision of [revision, note.revision]) {
    const unchanged = offlineApi();
    assert.deepEqual(await readProject(repo, { ...unchanged, previousRevision }), { revision: previousRevision, sources: [] });
    assert.equal(unchanged.calls.length, 2);
  }
  const recovered = await readProject(repo, { ...fixture(), previousRevision: note.revision });
  assert.equal(recovered.revision, revision);
  assert.equal(recovered.sources.length, 5);
});

test('the README fallback cannot bypass visibility, owner, path or revision checks', async () => {
  for (const options of [
    { status: 404 }, { status: 301 }, { info: { private: true } }, { info: { public: false } },
    { info: { ownerLogin: 'Other' } }, { info: { name: 'Different' } }, { info: { isArchived: true } },
    { ref: { name: 'another-branch' } }, { ref: { currentOid: 'HEAD' } }, { path: '../README.md' },
    { path: 'keys.txt' }, { malformed: true }
  ]) {
    const mock = offlineApi(options);
    await assert.rejects(readProject(repo, mock), { message: 'Public repository sources unavailable' });
    assert.equal(mock.calls.length, options.status ? 1 : 2);
  }
  const denied = fixture({ info: { private: true } });
  await assert.rejects(readProject(repo, denied), { unavailable: true });
  assert.equal(denied.calls.length, 1);
  await assert.rejects(readProject('Other/Project', denied), { unavailable: true });
  assert.equal(denied.calls.length, 1);
});

test('rejects foreign owners, malformed names, private, moved and archived repositories', async () => {
  const mock = fixture();
  for (const name of ['Other/Project', 'Kuvelet/../x', 'https://github.com/Kuvelet/Example',
    'Kuvelet/x.git', 'Kuvelet/name?y', 'Kuvelet/a%2fb', 'Kuvelet/.git', null]) {
    await assert.rejects(readSources(name, mock), { unavailable: true });
  }
  assert.equal(mock.calls.length, 0);
  for (const info of [{ private: true }, { visibility: 'internal' }, { archived: true },
    { full_name: 'Other/Project' }, { disabled: true }]) {
    const next = fixture({ info });
    await assert.rejects(readSources(repo, { ...next, previousRevision: revision }), { unavailable: true });
    assert.equal(next.calls.length, 1);
  }
});

test('excludes sensitive paths, binary data, links, traversal and oversized files', async () => {
  const tree = ['README.md', '../src/a.sql', 'docs/../note.md', '.env.py', 'docs/.private/file.md',
    'credentials.cs', 'docs/API-Key.md', 'src/secrets.py', 'tokens.cs', 'src/private/model.py',
    'keys/test.js', 'src/config.py', 'src/token.js', 'vendor/tools.py', 'a.xlsx', 'sample.ipynb',
    'docs/%2e%2e/x.md', 'bundle.min.js', 'logs/client.ts'].map(file);
  tree.push({ ...file('one.py'), mode: '120000' }, { ...file('a.py'), size: 120000 },
    { ...file('b.py'), type: 'commit' });
  const { calls, fetcher } = fixture({ tree });
  const result = await readSources(repo, { fetcher });
  assert.deepEqual(result.sources.map(s => s.path), ['README.md']);
  assert.equal(calls.length, 4);
});

test('skips likely secret material and refuses to return an unsafe or empty source set', async () => {
  const safe = fixture({
    content: {
      'README.md': 'Intro\npassword = sensitive\nAPI_KEY=do-not-copy\ntext@example.com\nEnd',
      'src/PlanningKnowledge.cs': '-----BEGIN PRIVATE KEY-----',
      'src/SQL Query.sql': '\0binary',
      'docs/source-guide.md': 'version https://git-lfs.github.com/spec/v1',
      'tests/LookupTests.cs': 'sk-' + 'x'.repeat(24)
    }
  });
  assert.deepEqual((await readSources(repo, safe)).sources, [{ path: 'README.md', text: 'Intro\nEnd' }]);
  await assert.rejects(readSources(repo, fixture({ tree: [] })), { unavailable: true });
});

test('redirects and missing repos cause removal, transient errors do not leak messages', async () => {
  for (const status of [302, 404, 403, 429, 503]) {
    const mock = fixture({ override: () => new Response('sensitive response', { status }) });
    await assert.rejects(readSources(repo, mock), { unavailable: [302, 404].includes(status),
      message: 'Public repository sources unavailable' });
    assert.equal(mock.calls.length, 1);
  }
  const down = fixture({ override: () => { throw new Error('network details'); } });
  await assert.rejects(readSources(repo, down), { unavailable: false, message: 'Public repository sources unavailable' });
  const tooLarge = fixture({ override: () => new Response('a'.repeat(60000)) });
  await assert.rejects(readSources(repo, tooLarge), { unavailable: false });
});
