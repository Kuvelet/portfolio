// Only include browser and network fields that already arrive with a chat.
// Forwarding the whole request would also expose credentials and cookies.
const browserHeaders = [
  ['User-Agent', 'User agent', 2048],
  ['Accept-Language', 'Languages', 512],
  ['Sec-CH-UA', 'Browser brands'],
  ['Sec-CH-UA-Full-Version-List', 'Browser versions'],
  ['Sec-CH-UA-Platform', 'Platform'],
  ['Sec-CH-UA-Platform-Version', 'Platform version'],
  ['Sec-CH-UA-Mobile', 'Mobile hint'],
  ['Sec-CH-UA-Model', 'Device model'],
  ['Sec-CH-UA-Arch', 'Architecture'],
  ['Sec-CH-UA-Bitness', 'Bitness'],
  ['Sec-CH-UA-Form-Factors', 'Form factors'],
  ['Sec-CH-Viewport-Width', 'Viewport width'],
  ['Sec-CH-Viewport-Height', 'Viewport height'],
  ['Sec-CH-DPR', 'Pixel ratio'],
  ['Sec-CH-Device-Memory', 'Device memory (GiB)'],
  ['Save-Data', 'Data saver'],
  ['ECT', 'Connection type']
];

// Header values are untrusted. Keep each field on one plain-text line.
function clean(value, max = 256) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return '';
  return value.slice(0, max).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').trim();
}

function address(value) {
  if (!value || value.length > 45 || !/^[\da-f:.]+$/i.test(value)) return;
  if (value.includes(':')) {
    try {
      new URL('https://[' + value + ']/'); // Let the URL parser validate IPv6 syntax.
      return value;
    } catch { return; }
  }
  const parts = value.split('.');
  if (parts.length === 4 && parts.every(s => /^(0|[1-9]\d{0,2})$/.test(s) && Number(s) <= 255)) return value;
}

function coordinate(value, max) {
  const number = clean(value, 32);
  if (/^-?\d+(\.\d+)?$/.test(number) && Math.abs(Number(number)) <= max) return number;
}

export function connectionDetails(request) {
  const { headers } = request;
  const cf = request.cf ?? {};
  const lines = [];
  function add(label, value, limit) {
    const text = clean(value, limit);
    if (text && text !== '""') lines.push(label + '  ·  ' + text);
  }
  function section(heading, fill) {
    const start = lines.length;
    fill();
    if (lines.length !== start) lines.splice(start, 0, (start ? '\n' : '') + heading);
  }
  section('Network', () => {
    const ip = address(headers.get('CF-Connecting-IP'));
    const ipv6 = address(headers.get('CF-Connecting-IPv6'));
    add('IP address', ip);
    if (ipv6?.includes(':') && ipv6 !== ip) add('IPv6', ipv6);
    add('Network operator', cf.asOrganization);
    add('ASN', cf.asn);
    add('Cloudflare edge', cf.colo);
    add('TCP round trip (ms)', cf.clientTcpRtt);
    add('QUIC round trip (ms)', cf.clientQuicRtt);
    add('Delivery rate (bytes/sec)', cf.edgeL4?.deliveryRate);
  });
  section('IP location estimate', () => {
    const lat = coordinate(cf.latitude, 90);
    const lon = coordinate(cf.longitude, 180);
    if (lat && lon) add('Latitude, longitude', lat + ', ' + lon);
    add('Postal code', cf.postalCode);
    add('Region code', cf.regionCode);
    add('Metro code', cf.metroCode);
    add('Continent', cf.continent);
    add('Time zone', cf.timezone);
  });
  section('Browser details', () => {
    for (const [name, label, limit] of browserHeaders) add(label, headers.get(name), limit);
    add('Accepted encodings', cf.clientAcceptEncoding || headers.get('Accept-Encoding'));
  });
  section('Connection details', () => {
    add('Protocol', cf.httpProtocol);
    add('TLS version', cf.tlsVersion);
    add('Cipher', cf.tlsCipher);
    add('TLS cipher list hash', cf.tlsClientCiphersSha1);
    add('TLS extensions hash', cf.tlsClientExtensionsSha1);
    add('TLS ClientHello length', cf.tlsClientHelloLength);
    add('JA3', cf.botManagement?.ja3Hash);
    add('JA4', cf.botManagement?.ja4);
    add('Bot score', cf.botManagement?.score);
    if (cf.botManagement?.verifiedBot) add('Verified bot', 'Yes');
  });
  return lines.join('\n');
}
