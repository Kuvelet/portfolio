import { answerLocally } from './answers.js?v=portfolio-4';
import { referringSite } from './referral.js?v=portfolio-8';

const chat = document.querySelector('.talk');
const form = chat.querySelector('form');
const input = form.querySelector('textarea');
const send = form.querySelector('button');
const log = chat.querySelector('.talk-log');
const clear = chat.querySelector('.talk-clear');
const info = chat.querySelector('.talk-info');
const privacy = chat.querySelector('.talk-privacy');
const initialPrompt = input.placeholder;
const endpoint = chat.dataset.endpoint;
if (endpoint) {
  chat.querySelector('.talk-mode').textContent = 'AI assistant';
  info.hidden = false;
  input.setAttribute('aria-describedby', privacy.id);
  info.addEventListener('click', () => {
    privacy.hidden = !privacy.hidden;
    info.setAttribute('aria-expanded', String(!privacy.hidden));
  });
}
chat.hidden = false;

// Browsers match :focus-visible on textareas even after a click or tap.
chat.addEventListener('pointerdown', () => chat.classList.add('pointer-focus'));
document.addEventListener('keydown', event => {
  if (event.key === 'Tab') chat.classList.remove('pointer-focus');
});

// Only load the chat's sources after a visitor asks. The gallery runs independently.
async function loadKnowledge() {
  const read = async path => {
    const response = await fetch(path, { cache: 'no-cache', signal: AbortSignal.timeout?.(5000) });
    if (!response.ok) throw new Error('Source unavailable');
    return response.json();
  };
  const [projects, notes] = await Promise.all([
    read('projects.json').catch(() => []),
    read('assets/data/project-details.json').catch(() => ({}))
  ]);
  return {
    name: document.querySelector('.profile h1').textContent,
    specialties: document.querySelector('.specialties').textContent,
    bio: document.querySelector('.bio').textContent.trim().replace(/\s+/g, ' '),
    projects: projects.filter(p =>
      typeof p?.title === 'string' && p.title.trim() && typeof p.description === 'string' &&
      p.description.trim() && Array.isArray(p.tags) && p.tags.every(t => typeof t === 'string') &&
      typeof p.url === 'string' && p.url.startsWith('https://')
    ).map(p => ({ ...p, details: p.details || notes?.[p.title] }))
  };
}

let knowledge;
let refreshAfter = 0;
let pending;
let lastReply;
let conversationId;
const history = [];

function syncInput() {
  send.disabled = Boolean(pending) || !input.value.trim();
  input.style.height = 'auto';
  input.style.height = input.scrollHeight + 'px';
}

function showConversation(open) {
  clear.hidden = log.hidden = !open;
  input.placeholder = open ? 'Ask a follow-up…' : initialPrompt;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function entry(label, text, className) {
  const row = element('div', '', className);
  row.append(element('span', label, 'talk-speaker'), element('p', text));
  return row;
}

// Use the site's own destinations. Neither visitor nor model text becomes HTML or a link target.
function showAnswer(waiting, reply, projects, fallback) {
  const message = entry(endpoint && !fallback ? 'Can’s AI' : 'Portfolio', reply.answer, 'talk-answer');
  if (fallback) message.querySelector('p').prepend(element('small', 'AI is unavailable. Here’s what portfolio search found.'));
  const sources = element('div', '', 'talk-sources');
  const addLink = (label, url) => {
    const link = element('a', label + ' ↗');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    sources.append(link);
  };
  for (const title of new Set(reply.projects.slice(0, 3))) {
    const project = projects.find(p => p.title === title);
    if (!project?.url.startsWith('https://')) continue;
    addLink(title, project.url);
    if (reply.projects.length === 1 && project.walkthroughUrl?.startsWith('https://')) {
      addLink('Watch walkthrough', project.walkthroughUrl);
    }
  }
  if (sources.childElementCount) message.append(sources);
  // Leave earlier answers in place if the visitor scrolled up during the request.
  const following = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  waiting.replaceWith(message);
  if (!following) return;

  // A long answer should open at its first line, with room for a phone keyboard.
  log.scrollTop = message.offsetTop - log.firstElementChild.offsetTop;
  const bounds = log.getBoundingClientRect();
  const top = window.visualViewport?.offsetTop ?? 0;
  const height = window.visualViewport?.height ?? window.innerHeight;
  if (document.activeElement !== input || bounds.bottom <= top || bounds.top >= top + height) return;
  const fits = form.getBoundingClientRect().bottom - bounds.top <= height;
  const target = bounds.top < top && fits ? log : form;
  target.scrollIntoView({ block: 'nearest' });
}

async function askAI(question, signal) {
  // One random reference for this chat only. Never persist it across page loads.
  conversationId ??= globalThis.crypto?.randomUUID?.();
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, history, conversationId, referralHost: conversationId && referringSite(document.referrer) }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(16000)]),
    credentials: 'omit', referrerPolicy: 'no-referrer'
  });
  if (!response.ok) throw new Error('AI unavailable');
  const reply = await response.json();
  if (typeof reply.answer !== 'string' || !reply.answer.trim() || !Array.isArray(reply.projects)) {
    throw new Error('Invalid answer');
  }
  return reply;
}

async function ask(question) {
  if (!question || pending) return;
  const request = new AbortController();
  pending = request;
  showConversation(true);
  input.value = '';
  syncInput();
  input.focus({ preventScroll: true });
  const waiting = entry(endpoint ? 'Can’s AI' : 'Portfolio', 'Looking through the portfolio…', 'talk-answer talk-waiting');
  log.append(entry('You', question, 'talk-question'), waiting);
  log.scrollTop = log.scrollHeight;
  form.scrollIntoView({ block: 'nearest' });
  try {
    const [data, result] = await Promise.all([
      knowledge && Date.now() < refreshAfter ? knowledge : loadKnowledge(),
      endpoint ? askAI(question, request.signal).catch(() => null) : null
    ]);
    if (request.signal.aborted) return;
    if (data !== knowledge && data.projects.length) {
      knowledge = data;
      refreshAfter = Date.now() + 600000;
    }
    if (!result && !data.projects.length) throw new Error('Project list unavailable');
    lastReply = result || answerLocally(question, data, lastReply);
    showAnswer(waiting, lastReply, data.projects, endpoint && !result);
    history.push({ question, answer: lastReply.answer.slice(0, 1000) });
    if (history.length > 3) history.shift();
  } catch {
    if (request.signal.aborted) return;
    showAnswer(waiting, {
      answer: 'I couldn’t read the portfolio. Please refresh the page and try again.',
      projects: []
    }, []);
  } finally {
    if (pending === request) {
      pending = null;
      syncInput();
    }
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  ask(input.value.trim());
});
input.addEventListener('input', syncInput);
input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});
clear.addEventListener('click', () => {
  pending?.abort();
  pending = lastReply = null;
  log.replaceChildren();
  conversationId = undefined;
  history.length = 0;
  showConversation(false);
  input.value = '';
  syncInput();
  input.focus({ preventScroll: true });
});
