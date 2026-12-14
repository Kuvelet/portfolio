import { answerLocally } from './answers.js';

const chat = document.querySelector('.talk');
const form = chat.querySelector('form');
const input = form.querySelector('textarea');
const send = form.querySelector('button');
const log = chat.querySelector('.talk-log');
const clear = chat.querySelector('.talk-clear');
const info = chat.querySelector('.talk-info');
const privacy = chat.querySelector('.talk-privacy');
const prompts = chat.querySelector('.talk-prompts');
const initialPrompt = input.placeholder;
const endpoint = chat.dataset.endpoint;
const email = document.querySelector('.social-links a[href^="mailto:"]').href;
chat.querySelector('.talk-intro a').href = email;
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
const history = [];

function syncInput() {
  send.disabled = Boolean(pending) || !input.value.trim();
  input.style.height = 'auto';
  input.style.height = input.scrollHeight + 'px';
}

function showConversation(open) {
  clear.hidden = log.hidden = !open;
  prompts.hidden = open;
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
function showAnswer(reply, projects, fallback) {
  const message = entry(endpoint && !fallback ? 'Can’s AI' : 'Portfolio', reply.answer, 'talk-answer');
  if (fallback) message.querySelector('p').prepend(element('small', 'AI is unavailable. Here’s what portfolio search found.'));
  const sources = element('div', '', 'talk-sources');
  const addLink = (label, url) => {
    const link = element('a', label + ' ↗');
    link.href = url;
    if (!url.startsWith('mailto:')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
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
  if (reply.contact) addLink('Email Can', email);
  if (sources.childElementCount) message.append(sources);
  log.append(message);
  log.scrollTop = message.offsetTop;
}

async function askAI(question, signal) {
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, history }),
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

async function ask(question, suggested = false) {
  if (!question || pending) return;
  const request = new AbortController();
  pending = request;
  showConversation(true);
  input.value = '';
  syncInput();
  // Tapping a suggestion should leave room to read the reply on a phone.
  const focusTarget = suggested && matchMedia('(pointer: coarse)').matches ? log : input;
  focusTarget.focus({ preventScroll: true });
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
    waiting.remove();
    showAnswer(lastReply, data.projects, endpoint && !result);
    history.push({ question, answer: lastReply.answer.slice(0, 1000) });
    if (history.length > 3) history.shift();
  } catch {
    if (request.signal.aborted) return;
    waiting.remove();
    showAnswer({
      answer: 'I couldn’t read the portfolio. Please refresh the page or email Can directly.',
      projects: [], contact: true
    }, []);
  } finally {
    if (pending === request) {
      pending = null;
      syncInput();
      if (document.activeElement === focusTarget && log.getBoundingClientRect().bottom > 0 &&
          log.getBoundingClientRect().top < window.innerHeight) {
        form.scrollIntoView({ block: 'nearest' });
      }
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
prompts.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button) ask(button.textContent.trim(), true);
});
clear.addEventListener('click', () => {
  pending?.abort();
  pending = lastReply = null;
  log.replaceChildren();
  history.length = 0;
  showConversation(false);
  input.value = '';
  syncInput();
  input.focus({ preventScroll: true });
});
