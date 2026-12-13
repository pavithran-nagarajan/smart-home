import { displayAddress, isHomeNetworkHost, parseServerAddress } from '../../src/server/address';
import { E1, E2, E3, E4, E5 } from '../../src/server/messages';

function ok(input: string): string {
  const r = parseServerAddress(input);
  if (!r.ok) throw new Error(`expected ok for "${input}", got: ${r.error}`);
  return r.baseUrl;
}

function err(input: string): string {
  const r = parseServerAddress(input);
  if (r.ok) throw new Error(`expected error for "${input}", got ${r.baseUrl}`);
  return r.error;
}

describe('parseServerAddress: design 8.1 examples', () => {
  it.each([
    ['192.168.1.20:8000', 'http://192.168.1.20:8000'],
    ['http://192.168.1.20:8000/', 'http://192.168.1.20:8000'],
    ['localhost:8000', 'http://localhost:8000'],
    ['homeserver.tailnet-abc.ts.net', 'http://homeserver.tailnet-abc.ts.net'],
    ['https://homeserver.tailnet-abc.ts.net', 'https://homeserver.tailnet-abc.ts.net'],
    ['Home.Example.com', 'https://home.example.com'],
    ['https://home.example.com:443/smarthome/', 'https://home.example.com/smarthome'],
  ])('%s -> %s', (input, expected) => {
    expect(ok(input)).toBe(expected);
  });

  it('rejects http to a public host with E5', () => {
    expect(err('http://example.com')).toBe(E5);
  });

  it.each([
    ['ftp://x', E3],
    ['user:pw@192.168.1.20', E4],
    ['192.168.1.20/?a=1', E2],
    ['192.168.1.20:99999', E2],
    ['my server', E2],
  ])('%s is rejected', (input, message) => {
    expect(err(input)).toBe(message);
  });
});

describe('parseServerAddress: other rules', () => {
  it('empty and blank give E1', () => {
    expect(err('')).toBe(E1);
    expect(err('   ')).toBe(E1);
  });

  it('too long gives E2', () => {
    expect(err(`https://${'a'.repeat(190)}.com`)).toBe(E2);
  });

  it('trims surrounding spaces', () => {
    expect(ok('  192.168.1.20:8000  ')).toBe('http://192.168.1.20:8000');
  });

  it('rejects # and ? anywhere', () => {
    expect(err('192.168.1.20#x')).toBe(E2);
    expect(err('https://a.example.com?x=1')).toBe(E2);
  });

  it.each([
    ['0', false],
    ['1', true],
    ['65535', true],
    ['65536', false],
    ['abc', false],
    ['', false],
  ])('port %s valid=%s', (port, valid) => {
    const r = parseServerAddress(`192.168.1.20:${port}`);
    expect(r.ok).toBe(valid);
    if (!r.ok) expect(r.error).toBe(E2);
  });

  it('uppercase scheme and host are lower-cased', () => {
    expect(ok('HTTPS://Home.Example.COM')).toBe('https://home.example.com');
    expect(ok('HTTP://LOCALHOST:8000')).toBe('http://localhost:8000');
  });

  it('drops the default port of the scheme only', () => {
    expect(ok('http://192.168.1.20:80')).toBe('http://192.168.1.20');
    expect(ok('https://home.example.com:8443')).toBe('https://home.example.com:8443');
    expect(ok('http://192.168.1.20:443')).toBe('http://192.168.1.20:443');
  });

  it('rejects non-ASCII hosts', () => {
    expect(err('https://münchen.example.com')).toBe(E2);
  });

  it('rejects bad DNS names and IPv4 literals', () => {
    expect(err('-a.example.com')).toBe(E2);
    expect(err('a-.example.com')).toBe(E2);
    expect(err('a..example.com')).toBe(E2);
    expect(err('256.1.1.1')).toBe(E2);
    expect(err(`${'a'.repeat(64)}.example.com`)).toBe(E2);
  });

  it('keeps a path and rejects bad path characters', () => {
    expect(ok('192.168.1.20:8000/api/')).toBe('http://192.168.1.20:8000/api');
    expect(ok('192.168.1.20:8000///')).toBe('http://192.168.1.20:8000');
    expect(err('192.168.1.20/a"b')).toBe(E2);
  });

  it('reports homeNetwork', () => {
    const lan = parseServerAddress('192.168.1.20');
    const pub = parseServerAddress('home.example.com');
    expect(lan.ok && lan.homeNetwork).toBe(true);
    expect(pub.ok && pub.homeNetwork).toBe(false);
  });

  it('https is always allowed, even for a home host', () => {
    expect(ok('https://192.168.1.20:8443')).toBe('https://192.168.1.20:8443');
  });
});

describe('IPv6', () => {
  it('accepts bracketed home-network literals with http', () => {
    expect(ok('[::1]:8000')).toBe('http://[::1]:8000');
    expect(ok('[fd00::1]')).toBe('http://[fd00::1]');
    expect(ok('[fe80::1]:8000')).toBe('http://[fe80::1]:8000');
  });

  it('a public literal needs https', () => {
    expect(err('http://[2001:db8::1]')).toBe(E5);
    expect(ok('[2001:db8::1]')).toBe('https://[2001:db8::1]');
  });

  it('rejects malformed literals', () => {
    expect(err('[::1')).toBe(E2);
    expect(err('[::1]x')).toBe(E2);
    expect(err('[:::1]')).toBe(E2);
    expect(err('[1:2:3]')).toBe(E2);
    expect(err('[zz::1]')).toBe(E2);
    expect(err('::1')).toBe(E2);
  });
});

describe('isHomeNetworkHost range edges', () => {
  it.each([
    ['10.0.0.1', true],
    ['9.255.255.255', false],
    ['11.0.0.1', false],
    ['172.15.255.255', false],
    ['172.16.0.1', true],
    ['172.31.255.255', true],
    ['172.32.0.1', false],
    ['192.168.0.1', true],
    ['192.169.0.1', false],
    ['127.0.0.1', true],
    ['127.5.5.5', true],
    ['169.254.1.1', true],
    ['169.253.1.1', false],
    ['100.63.255.255', false],
    ['100.64.0.1', true],
    ['100.127.255.255', true],
    ['100.128.0.1', false],
    ['8.8.8.8', false],
  ])('%s -> %s', (host, expected) => {
    expect(isHomeNetworkHost(host)).toBe(expected);
  });

  it.each([
    ['localhost', true],
    ['homeserver', true],
    ['nas.local', true],
    ['router.home.arpa', true],
    ['box.tailnet-abc.ts.net', true],
    ['home.example.com', false],
    ['evil-ts.net', false],
    ['[::1]', true],
    ['::1', true],
    ['fc00::1', true],
    ['fdff::1', true],
    ['fe00::1', false],
    ['fe80::1', true],
    ['febf::1', true],
    ['fec0::1', false],
    ['2001:db8::1', false],
  ])('%s -> %s', (host, expected) => {
    expect(isHomeNetworkHost(host)).toBe(expected);
  });
});

describe('displayAddress', () => {
  it('drops https:// and keeps http://', () => {
    expect(displayAddress('https://home.example.com')).toBe('home.example.com');
    expect(displayAddress('http://192.168.1.20:8000')).toBe('http://192.168.1.20:8000');
  });
});
