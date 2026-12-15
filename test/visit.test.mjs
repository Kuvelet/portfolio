import assert from 'node:assert/strict';
import test from 'node:test';
import { publicReferrer, referringSite } from '../assets/js/referral.js';
import { visitDetails } from '../server/visit.mjs';

test('the browser sends only a site name for referrals', () => {
  assert.equal(referringSite('https://profile.linkedin.com/in/person-123?contact=private#message'), 'linkedin.com');
  assert.equal(referringSite('https://kuvelet.github.io/portfolio/?from=person'), 'kuvelet.github.io');
  for (const from of ['', 'not a URL', 'http://127.0.0.1:8080/home', 'file:///local.html', 'app://private.org/info']) {
    assert.equal(referringSite(from), undefined);
  }
});

test('the short summary retains broad categories and a single language ahead of the transcript', () => {
  const cf = { city: 'Montréal', region: 'Québec', country: 'CA', postalCode: 'A1B 2C3',
    latitude: '42.123', longitude: '-73.456', asOrganization: 'Private ISP' };
  const headers = new Headers({
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
    'Accept-Language': 'fr-CA,fr;q=0.9,en;q=0.8', 'CF-Connecting-IP': '192.0.2.1',
    'Cookie': 'id=secret', Referer: 'https://kuvelet.github.io/portfolio/?token=private'
  });
  assert.deepEqual(visitDetails({ cf, headers }, 'member-1234.www.LinkedIn.com'), {
    location: 'Montréal, Québec, CA', device: 'Desktop', os: 'Windows', browser: 'Edge',
    language: 'fr-CA', referrer: 'linkedin.com'
  });
});

test('common desktop, phone and tablet agents resolve without device models or versions', () => {
  for (const [agent, device, os, browser] of [
    ['(iPhone; CPU iPhone OS 15_2 like Mac OS X) Version/15.2 Mobile/15E148 Safari/604.1', 'Mobile', 'iOS', 'Safari'],
    ['(iPad; CPU OS 16_3) CriOS/111.0 Mobile/15 Safari/604.1', 'Tablet', 'iPadOS', 'Chrome'],
    ['(Linux; Android 13; Pixel 7) Chrome/117.0 Mobile Safari/537.36', 'Mobile', 'Android', 'Chrome'],
    ['(Linux; Android 10) SamsungBrowser/25.0 Chrome/121.0 Safari/537.36', 'Tablet', 'Android', 'Samsung Internet'],
    ['(Macintosh; Intel Mac OS X 10_15_7) Gecko/20100101 Firefox/145.0', 'Desktop', 'macOS', 'Firefox'],
    ['(X11; Linux x86_64) Chrome/128.0 Safari/537.36 OPR/100.0', 'Desktop', 'Linux', 'Opera']
  ]) {
    const headers = new Headers({ 'User-Agent': agent });
    assert.deepEqual(visitDetails({ headers }), { device, os, browser });
  }
});

test('missing or unsafe hints are omitted and repeated places are shown once', () => {
  const headers = new Headers({ 'User-Agent': 'unknown', 'Accept-Language': 'de-DE-x-identifier' });
  assert.deepEqual(visitDetails({ headers }), {});
  for (const country of ['T1', 'XX', 'private', null]) {
    const cf = { city: 'Name\nAnother line', region: 'X'.repeat(81), country };
    assert.deepEqual(visitDetails({ cf, headers }), {});
  }
  const cf = { city: 'İstanbul', region: 'İstanbul', country: 'TR' };
  assert.deepEqual(visitDetails({ cf, headers }, 'kuvelet.github.io'), { location: 'İstanbul, TR', referrer: 'Internal' });
});

test('referral host reduction is stable across client and server and rejects non-public or malformed values', () => {
  for (const [host, expected] of [
    ['news.google.co.uk', 'google.co.uk'], ['www.google.com.tr', 'google.com.tr'],
    ['KUVELET.GITHUB.IO', 'kuvelet.github.io'], ['github.com', 'github.com'], ['t.co', 't.co'],
    ['tenant-1234.blog.site.net', 'site.net']
  ]) {
    assert.equal(publicReferrer(host), expected);
    assert.equal(publicReferrer(expected), expected);
  }
  for (const host of [
    '', null, 1, {}, ['linkedin.com'], 'localhost', 'a.local', 'a.internal', 'a.lan', 'a.localhost',
    '192.0.2.1', '0x7f.1', '[::1]', 'a.com:8080', 'account@private.org', 'https://example.org/id',
    'example.org/path', 'example.org?id=14', 'example.org#secret', 'evil.com\n', 'a..com', '-a.com',
    'a-.com', 'a.c', 'co.uk', 'a'.repeat(64) + '.org', 'host.'.repeat(70) + 'com'
  ]) assert.equal(publicReferrer(host), undefined);
});
