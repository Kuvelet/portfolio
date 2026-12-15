import { publicReferrer } from '../assets/js/referral.js';

// Keep broad categories only. User-agent strings and referral hosts are hints,
// never proof of who sent a message.
const browsers = [
  [/\b(?:Edg(?:A|iOS)?|Edge)\//i, 'Edge'],
  [/\b(?:OPR|OPiOS|Opera)\//i, 'Opera'],
  [/\bSamsungBrowser\//i, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\//i, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//i, 'Chrome'],
  [/\bVersion\/.*\bSafari\//i, 'Safari']
];
const systems = [
  [/\biPad\b/i, 'iPadOS'],
  [/\b(?:iPhone|iPod)\b/i, 'iOS'],
  [/\bAndroid\b/i, 'Android'],
  [/\bWindows\b/i, 'Windows'],
  [/\bCrOS\b/i, 'ChromeOS'],
  [/\bMacintosh\b/i, 'macOS'],
  [/\bLinux\b/i, 'Linux']
];

function place(value) {
  if (typeof value === 'string' && value.length <= 80 && /^[\p{L}\p{M} .'’()-]+$/u.test(value)) {
    return value.trim();
  }
}

export function visitDetails(request, referralHost) {
  const { city, region, country } = request.cf || {};
  const code = typeof country === 'string' && /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : '';
  const parts = [place(city), place(region), code].filter(Boolean);
  const location = [...new Set(parts)].join(', ');
  const agent = (request.headers.get('User-Agent') || '').slice(0, 512);
  const browser = browsers.find(([rule]) => rule.test(agent))?.[1];
  const os = systems.find(([rule]) => rule.test(agent))?.[1];
  let device;
  if (/\b(iPad|Tablet|Kindle|Silk)\b/i.test(agent) || (os === 'Android' && !/Mobile/i.test(agent))) device = 'Tablet';
  else if (/Mobile|iPhone|iPod/i.test(agent)) device = 'Mobile';
  else if (os) device = 'Desktop';

  const first = (request.headers.get('Accept-Language') || '').slice(0, 128).split(/[,;]/, 1)[0].trim();
  const language = /^[a-z]{2,3}(-[a-z]{4})?(-[a-z]{2}|-\d{3})?$/i.test(first) ? first : '';
  const host = publicReferrer(referralHost);
  const referrer = host === 'kuvelet.github.io' ? 'Internal' : host;
  const details = { location, device, browser, os, language, referrer };
  return Object.fromEntries(Object.entries(details).filter(([, value]) => value));
}
