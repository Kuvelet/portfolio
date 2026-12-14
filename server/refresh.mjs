import { readSources } from './sources.mjs';
import { summarizeProject } from './summarize.mjs';

const hour = 3600000;
export const DAILY_CHATS = 50;
export const DAILY_SUMMARIES = 20;

// Only explicitly listed projects are eligible. Never use a visitor-supplied URL.
export function repository(project) {
  const url = project.repositoryUrl ?? project.url;
  const name = typeof url === 'string' &&
    /^https:\/\/github\.com\/Kuvelet\/([\w][\w.-]{0,99})\/?$/i.exec(url)?.[1];
  if (!name || name.includes('..') || /\.git$/i.test(name)) return null;
  return 'Kuvelet/' + name.toLowerCase();
}

// One repo per tick keeps the initial import and subsequent refreshes bounded.
// A new repo goes ahead of the regular daily recheck of existing entries.
export async function refreshOne(env, gallery, store, {
  now = Date.now(), read = readSources, summarize = summarizeProject
} = {}) {
  if (!env.OPENAI_API_KEY) return 'disabled';
  if (!Array.isArray(gallery) || !gallery.length) throw new Error('Invalid gallery');
  const projects = new Map();
  for (const project of gallery) {
    const repo = repository(project);
    if (repo && project.title && project.description) projects.set(repo, project);
  }
  const existing = new Map((await store.list()).map(entry => [entry.repo, entry]));
  // Removed projects cannot appear in answers, even before storage is pruned.
  for (const repo of [...existing.keys()].filter(key => !projects.has(key)).slice(0, 10)) {
    await store.remove(repo);
  }
  const due = [...projects.keys()].filter(repo => {
    const old = existing.get(repo);
    if (!old) return true;
    if (old.checkedAt === old.lastAttempt) return now - old.checkedAt >= 24 * hour;
    return now - old.lastAttempt >= 2 * hour;
  });
  const last = repo => existing.get(repo)?.lastAttempt ?? 0;
  const hasSummary = repo => Number(Boolean(existing.get(repo)?.summary));
  const repo = due.sort((a, b) => hasSummary(a) - hasSummary(b) || last(a) - last(b))[0];
  if (!repo) return 'current';

  const empty = { repo, revision: '', summary: '', paths: [], checkedAt: 0, lastAttempt: now };
  const old = existing.get(repo) ?? empty;
  try {
    const { revision, sources } = await read(repo, { previousRevision: old.revision });
    if (revision === old.revision && old.summary) {
      await store.save({ ...old, checkedAt: now, lastAttempt: now });
      return 'unchanged';
    }
    if (!sources.length) throw new Error('No eligible public files');
    if (!await store.reserve('summary', DAILY_SUMMARIES, now)) {
      await store.save({ ...old, lastAttempt: now });
      return 'limited';
    }
    const summary = await summarize(env, projects.get(repo), sources);
    const paths = sources.map(source => source.path);
    await store.save({ repo, revision, summary, paths, checkedAt: now, lastAttempt: now });
    return 'updated';
  } catch (error) {
    // Remove confirmed unavailable content. Keep a recent good summary on a transient error.
    await store.save(error?.unavailable ? empty : { ...old, lastAttempt: now });
    return error?.unavailable ? 'unavailable' : 'retry';
  }
}

// Curated project facts are always included. Supply a few relevant technical
// summaries separately as lower-trust data, never as developer instructions.
export function relevantNotes(gallery, notes, { question, history }, now = Date.now()) {
  const recent = new Map(notes.filter(n => n.summary && now - n.checkedAt < 48 * hour)
    .map(n => [n.repo, n.summary]));
  const words = text => text.toLowerCase().match(/[\p{L}\p{N}#+]+/gu) || [];
  const terms = text => [...new Set(words(text).filter(w => (w.length > 2 || w === 'ai' || w === 'c#' || w === 'bi') &&
    !/^(the|how|and|what|have|with|you|can|for|from|that|does|your|about|project|projects|this|did|use|which)$/.test(w)))];
  const current = terms(question);
  const previous = terms(history.slice(-1).map(turn => turn.question + ' ' + turn.answer).join(' '));
  const score = (terms, text) => {
    const tokens = new Set(words(text));
    return terms.filter(t => tokens.has(t)).length;
  };
  const matches = [];
  for (const project of gallery) {
    const summary = recent.get(repository(project));
    if (!summary) continue;
    const text = [project.title, project.description, ...project.tags, summary].join(' ');
    const weight = score(current, project.title) * 8 + score(current, text) * 3 + score(previous, project.title);
    if (weight) matches.push({ title: project.title, summary, weight });
  }
  return matches.sort((a, b) => b.weight - a.weight).slice(0, 4)
    .map(({ title, summary }) => ({ title, summary }));
}
