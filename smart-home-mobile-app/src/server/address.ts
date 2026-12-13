// Server address parsing (design 8.1, ADR 0006). Pure TypeScript: React Native's URL class does
// not implement hostname/port, so it is deliberately not used here.
import { E1, E2, E3, E4, E5 } from './messages';

export type ParsedAddress =
  { ok: true; baseUrl: string; homeNetwork: boolean } | { ok: false; error: string };

const MAX_LENGTH = 200;
const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;
const PATH_RE = /^[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/;
const IPV4_RE = /^\d+\.\d+\.\d+\.\d+$/;
const LABEL_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

function parseIpv4(host: string): number[] | null {
  if (!IPV4_RE.test(host)) return null;
  const parts = host.split('.');
  const nums: number[] = [];
  for (const part of parts) {
    if (part.length > 3 || (part.length > 1 && part.startsWith('0'))) return null;
    const n = Number(part);
    if (n > 255) return null;
    nums.push(n);
  }
  return nums;
}

/** Expands an IPv6 literal (no brackets) into 8 numeric groups, or null if malformed. */
function parseIpv6(host: string): number[] | null {
  if (!/^[0-9a-f:]+$/.test(host) || !host.includes(':')) return null;
  const halves = host.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string): string[] => (part === '' ? [] : part.split(':'));
  const head = toGroups(halves[0] ?? '');
  const tail = halves.length === 2 ? toGroups(halves[1] ?? '') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (all.length !== 8) return null;
  const nums: number[] = [];
  for (const g of all) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(parseInt(g, 16));
  }
  return nums;
}

function isDnsName(host: string): boolean {
  if (host.length === 0 || host.length > 253) return false;
  return host.split('.').every((label) => label.length <= 63 && LABEL_RE.test(label));
}

/** True for hosts where plain http is allowed: private, loopback, link-local, Tailscale, .local. */
export function isHomeNetworkHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = parseIpv4(host);
  if (v4) {
    const [a, b] = v4 as [number, number, number, number];
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const v6 = parseIpv6(host);
  if (v6) {
    const first = v6[0] as number;
    const loopback = v6.slice(0, 7).every((g) => g === 0) && v6[7] === 1;
    return loopback || (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
  }
  return (
    host === 'localhost' ||
    // A single label that starts with a digit may be a numeric IPv4 form (134744072, 0x7f000001).
    (!host.includes('.') && !/^[0-9]/.test(host)) ||
    host.endsWith('.local') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.ts.net')
  );
}

function fail(error: string): ParsedAddress {
  return { ok: false, error };
}

export function parseServerAddress(input: string): ParsedAddress {
  const text = input.trim();
  if (text === '') return fail(E1);
  if (text.length > MAX_LENGTH || /\s/.test(text)) return fail(E2);

  let scheme: 'http' | 'https' | null = null;
  let rest = text;
  const schemeMatch = SCHEME_RE.exec(text);
  if (schemeMatch) {
    const typed = schemeMatch[0].slice(0, -3).toLowerCase();
    if (typed !== 'http' && typed !== 'https') return fail(E3);
    scheme = typed;
    rest = text.slice(schemeMatch[0].length);
  }

  if (rest.includes('?') || rest.includes('#')) return fail(E2);
  const slash = rest.indexOf('/');
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  const rawPath = slash === -1 ? '' : rest.slice(slash);
  if (authority.includes('@')) return fail(E4);

  let hostPart: string;
  let portPart: string | null = null;
  if (authority.startsWith('[')) {
    const close = authority.indexOf(']');
    if (close === -1) return fail(E2);
    hostPart = authority.slice(0, close + 1);
    const after = authority.slice(close + 1);
    if (after !== '') {
      if (!after.startsWith(':')) return fail(E2);
      portPart = after.slice(1);
    }
  } else {
    const colon = authority.indexOf(':');
    if (colon === -1) {
      hostPart = authority;
    } else {
      hostPart = authority.slice(0, colon);
      portPart = authority.slice(colon + 1);
    }
  }
  let port: number | null = null;
  if (portPart !== null) {
    if (!/^[0-9]{1,5}$/.test(portPart)) return fail(E2);
    port = Number(portPart);
    if (port < 1 || port > 65535) return fail(E2);
  }

  const host = hostPart.toLowerCase();
  let hostText: string;
  if (host.startsWith('[')) {
    if (!host.endsWith(']') || parseIpv6(host.slice(1, -1)) === null) return fail(E2);
    hostText = host;
  } else if (IPV4_RE.test(host)) {
    if (parseIpv4(host) === null) return fail(E2);
    hostText = host;
  } else {
    if (!isDnsName(host)) return fail(E2);
    hostText = host;
  }

  const homeNetwork = isHomeNetworkHost(hostText);
  const finalScheme = scheme ?? (homeNetwork ? 'http' : 'https');
  if (finalScheme === 'http' && !homeNetwork) return fail(E5);

  const defaultPort = finalScheme === 'http' ? 80 : 443;
  const portText = port !== null && port !== defaultPort ? `:${port}` : '';

  if (!PATH_RE.test(rawPath)) return fail(E2);
  const path = rawPath.replace(/\/+$/, '');

  return {
    ok: true,
    baseUrl: `${finalScheme}://${hostText}${portText}${path}`,
    homeNetwork,
  };
}

/** The base URL without a leading https://. http:// stays so unencrypted servers are visible. */
export function displayAddress(baseUrl: string): string {
  return baseUrl.replace(/^https:\/\//, '');
}
