import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../tools/PortfolioMail.gs', import.meta.url), 'utf8');
const digest = key => createHash('sha256').update(key).digest();
const first = { id: '12345678-a', turns: [{ question: 'Hi!', answer: 'Hello!' }, { question: 'Tools?', answer: 'SQL.' }] };
const second = { id: '87654321-b', turns: [{ question: '<b>Example?</b>', answer: 'Lookups.' }] };

function fixture(batch = []) {
  const properties = {}, triggers = [], sent = [], acks = [], logs = [];
  const context = {
    console: { log: message => logs.push(message) },
    PropertiesService: { getUserProperties: () => ({
      getProperties: () => ({ ...properties }), getProperty: name => properties[name],
      setProperty: (name, value) => { properties[name] = value; }, deleteProperty: name => delete properties[name]
    }) },
    Utilities: { getUuid: randomUUID, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_, key) => Array.from(new Int8Array(digest(key))) },
    ScriptApp: { getProjectTriggers: () => triggers, newTrigger: name => ({
      timeBased() { return this; }, everyMinutes(n) { assert.equal(n, 1); return this; },
      create: () => triggers.push({ getHandlerFunction: () => name })
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: (...args) => sent.push(args) },
    UrlFetchApp: { fetch(url, options) {
      assert.equal(options.headers.Authorization, 'Bearer ' + properties.mailKey);
      assert.equal(options.followRedirects, false);
      assert.match(url, /^https:\/\/kuvelet-portfolio-chat\.cankuvelet\.workers\.dev\/transcripts\/(claim|ack)$/);
      if (url.endsWith('/claim')) return { getResponseCode: () => 200, getContentText: () => JSON.stringify(batch) };
      acks.push(JSON.parse(options.payload).ids);
      return { getResponseCode: () => context.ackStatus ?? 204 };
    } }
  };
  runInNewContext(source, context);
  context.install();
  return { context, properties, triggers, sent, acks, logs };
}

test('install keeps one private key and trigger and prints only the stable fingerprint', () => {
  const { context, properties, triggers, logs } = fixture();
  const key = properties.mailKey;
  assert.match(key, /^[a-f0-9]{64}$/);
  context.install();
  assert.equal(properties.mailKey, key);
  assert.deepEqual(triggers.map(t => t.getHandlerFunction()), ['deliverMail']);
  assert.deepEqual(logs, Array(2).fill('TRANSCRIPT_KEY_HASH ' + digest(key).toString('hex')));
});

test('one plain email per conversation, with no duplicate deliveries after a lost acknowledgement', () => {
  const { context, sent, acks, properties } = fixture([first, second]);
  context.ackStatus = 503;
  assert.throws(() => context.deliverMail(), /503/);
  assert.ok(!JSON.stringify(properties).includes('Lookups.'));
  context.ackStatus = 204;
  context.deliverMail();
  assert.deepEqual(sent, [
    ['cankuvelet@gmail.com', 'Portfolio conversation 12345678', 'Visitor\nHi!\n\nCan’s AI\nHello!\n\n\nVisitor\nTools?\n\nCan’s AI\nSQL.'],
    ['cankuvelet@gmail.com', 'Portfolio conversation 87654321', 'Visitor\n<b>Example?</b>\n\nCan’s AI\nLookups.']
  ]);
  assert.deepEqual(acks, [[first.id, second.id], [first.id, second.id]]);
  assert.deepEqual(Object.keys(properties), ['mailKey']);
});

test('the private mailer adds the summary above the original transcript and keeps it out of logs', () => {
  const summary = '4 messages · 2 min\n\nApprox. location  ·  Montréal, Québec, CA';
  const { context, sent, acks, logs, properties } = fixture([{ ...first, summary }]);
  context.deliverMail();
  assert.deepEqual(sent, [['cankuvelet@gmail.com', 'Portfolio conversation 12345678',
    summary + '\n\n\nVisitor\nHi!\n\nCan’s AI\nHello!\n\n\nVisitor\nTools?\n\nCan’s AI\nSQL.']]);
  assert.deepEqual(acks, [[first.id]]);
  assert.doesNotMatch(JSON.stringify({ logs, properties }), /Montréal|Tools/);
});

test('a failed send stays unacknowledged and can be retried', () => {
  const { context, sent, acks } = fixture([first]);
  const send = context.MailApp.sendEmail;
  context.MailApp.sendEmail = () => { throw new Error('Mail failed'); };
  assert.throws(() => context.deliverMail(), /Mail failed/);
  assert.deepEqual(acks, []);
  context.MailApp.sendEmail = send;
  context.deliverMail();
  assert.equal(sent.length, 1);
  assert.deepEqual(acks, [[first.id]]);
});

test('connection details appear once after the right chat and stay out of subjects, logs and receipts', () => {
  const connection = 'Network\nIP address  ·  192.0.2.25\n\nBrowser details\nUser agent  ·  Test client';
  const { context, sent, acks, logs, properties } = fixture([{ ...first, summary: '4 messages', connection }, second]);
  context.ackStatus = 503;
  assert.throws(() => context.deliverMail(), /503/);
  assert.equal(sent.length, 2);
  assert.equal(sent[0][2], '4 messages\n\n\nVisitor\nHi!\n\nCan’s AI\nHello!\n\n\nVisitor\nTools?\n\nCan’s AI\nSQL.\n\n\n' + connection);
  assert.doesNotMatch(JSON.stringify([sent[0].slice(0, 2), sent[1], acks, logs, properties]), /192\.0\.2\.25|Test client/);
  context.ackStatus = 204;
  context.deliverMail();
  assert.equal(sent.length, 2);
});
