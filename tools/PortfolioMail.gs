// Run install once in a private, standalone Apps Script. No web app is needed.
const endpoint = 'https://kuvelet-portfolio-chat.cankuvelet.workers.dev/transcripts/';
const inbox = 'cankuvelet@gmail.com';

function install() {
  const settings = PropertiesService.getUserProperties();
  let key = settings.getProperty('mailKey');
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase();
    settings.setProperty('mailKey', key);
  }
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, key)
    .map(b => (b & 255).toString(16).padStart(2, '0')).join('');
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'deliverMail')) {
    ScriptApp.newTrigger('deliverMail').timeBased().everyMinutes(1).create();
  }
  // Only the one-way fingerprint belongs in the Worker. Never print the key.
  console.log('TRANSCRIPT_KEY_HASH ' + hash);
}

function request_(path, data, key) {
  const response = UrlFetchApp.fetch(endpoint + path, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(data),
    headers: { Authorization: 'Bearer ' + key },
    followRedirects: false, muteHttpExceptions: true
  });
  const status = response.getResponseCode();
  if (status === 404 && path === 'claim') return null;
  if (status !== (path === 'claim' ? 200 : 204)) throw new Error('Mail service unavailable (' + status + ')');
  return path === 'claim' ? JSON.parse(response.getContentText()) : null;
}

function deliverMail() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const settings = PropertiesService.getUserProperties();
    const key = settings.getProperty('mailKey');
    if (!key) throw new Error('Run install first.');
    const batch = request_('claim', {}, key);
    if (batch === null) {
      console.log('Waiting for the Worker to be connected.');
      return;
    }
    // Keep only delivery receipts, never chat text, if an acknowledgement fails.
    const receipts = settings.getProperties();
    for (const name of Object.keys(receipts)) {
      if (name.startsWith('sent_') && Date.now() - Number(receipts[name]) > 86400000) {
        settings.deleteProperty(name);
      }
    }
    const ids = [];
    for (const { id, turns, summary, connection } of batch) {
      const receipt = 'sent_' + id;
      if (!receipts[receipt]) {
        if (!MailApp.getRemainingDailyQuota()) break;
        const transcript = turns.map(t => 'Visitor\n' + t.question + '\n\nCan’s AI\n' + t.answer).join('\n\n\n');
        const text = [summary, transcript, connection].filter(Boolean).join('\n\n\n');
        const subject = 'Portfolio conversation ' + id.slice(0, 8);
        MailApp.sendEmail(inbox, subject, text);
        settings.setProperty(receipt, String(Date.now()));
      }
      ids.push(id);
    }
    if (ids.length) {
      request_('ack', { ids }, key);
      ids.forEach(id => settings.deleteProperty('sent_' + id));
    }
    console.log('Connected. Conversations delivered: ' + ids.length);
  } finally {
    lock.releaseLock();
  }
}
