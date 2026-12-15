import assert from 'node:assert/strict';
import test from 'node:test';
import { connectionDetails } from '../server/connection.mjs';

const report = (cf, headers = {}) => connectionDetails({ cf, headers: new Headers(headers) });

test('Cloudflare estimates, network and TLS fields are labeled and retain supplied precision', () => {
  const cf = {
    latitude: '40.72550', longitude: '-73.99930', postalCode: '00123', regionCode: 'NY', metroCode: '501',
    continent: 'NA', timezone: 'America/New_York', asn: 64496, asOrganization: 'Example Network',
    httpProtocol: 'HTTP/3', tlsVersion: 'TLSv1.3', tlsCipher: 'AES', colo: 'EWR',
    clientQuicRtt: 0, edgeL4: { deliveryRate: 25180 }, clientAcceptEncoding: 'br, gzip',
    tlsClientCiphersSha1: 'cipherHash', tlsClientExtensionsSha1: 'extensionsHash',
    botManagement: { ja3Hash: 'hash3', ja4: 'hash4', score: 50 }
  };
  const text = report(cf, { 'CF-Connecting-IP': '2001:db8::1', 'Sec-CH-UA-Model': '"Example phone"',
    'Sec-CH-UA-Platform': '"Example OS"', 'Accept-Encoding': 'replaced' });
  for (const field of ['2001:db8::1', 'IP location estimate', '40.72550, -73.99930', '00123', 'NY', '501',
    'NA', 'America/New_York', '64496', 'Example Network', 'HTTP/3', 'TLSv1.3', 'AES', 'EWR',
    'QUIC round trip (ms)  ·  0', '25180', 'br, gzip', 'cipherHash', 'extensionsHash', 'hash3', 'hash4',
    'Example phone', 'Example OS']) assert.ok(text.includes(field), field);
  assert.doesNotMatch(text, /replaced|GPS|undefined/);
});

test('missing or malformed fields cannot fake IPs, location or extra lines', () => {
  assert.equal(report(null), '');
  assert.equal(report({ latitude: 0, longitude: '0.000' }), 'IP location estimate\nLatitude, longitude  ·  0, 0.000');
  for (const ip of ['1.2.3.900', '00.0.0.0', ':::', '192.0.2.1, 192.0.2.2', 'invalid']) {
    assert.equal(report({ latitude: 100, longitude: 'fake' }, { 'CF-Connecting-IP': ip }), '');
  }
  assert.equal(report({ latitude: '12', longitude: '192.4' }), '');
  assert.equal(report({ asOrganization: 'Test\n\u202Eextra' }), 'Network\nNetwork operator  ·  Test  extra');
  assert.ok(report({}, { 'User-Agent': 'X'.repeat(5000) }).length < 2200);
});

test('only explicitly supported connection fields are included', () => {
  const cf = { tlsClientAuth: { certSubjectDN: 'private' }, tlsClientRandom: 'private', hostMetadata: 'private' };
  const headers = {
    'X-Forwarded-For': '192.0.2.2', Referer: 'https://other.site/path?code=private',
    Cookie: 'session=private', Authorization: 'Bearer private', 'X-API-Key': 'private', 'Sec-CH-UA-Model': '""'
  };
  assert.equal(report(cf, headers), '');
});
