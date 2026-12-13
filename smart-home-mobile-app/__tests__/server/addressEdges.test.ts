import { displayAddress, isHomeNetworkHost, parseServerAddress } from '../../src/server/address';
import { E1, E2, E3, E4, E5 } from '../../src/server/messages';

function ok(input: string): string {
  const r = parseServerAddress(input);
  if (!r.ok) throw new Error(`expected ok for ${JSON.stringify(input)}, got ${r.error}`);
  return r.baseUrl;
}
function err(input: string): string {
  const r = parseServerAddress(input);
  if (r.ok) throw new Error(`expected error for ${JSON.stringify(input)}, got ${r.baseUrl}`);
  return r.error;
}

describe('credentials, query, fragment and odd separators', () => {
  it.each([
    ['user@192.168.1.20', E4],
    ['user:pw@192.168.1.20:8000', E4],
    ['http://user:pw@192.168.1.20', E4],
    ['https://a@b.example.com', E4],
    ['@192.168.1.20', E4],
    ['192.168.1.20@', E4],
    ['http://evil.com\\@192.168.1.20', E4],
    ['192.168.1.20:8000?x=1', E2],
    ['192.168.1.20?x=1', E2],
    ['192.168.1.20/a?b', E2],
    ['192.168.1.20#top', E2],
    ['192.168.1.20/a#b', E2],
    ['https://home.example.com/?', E2],
    ['https://home.example.com/#', E2],
  ])('%s -> %s', (input, message) => {
    expect(err(input)).toBe(message);
  });

  it('an "@" after the first slash is part of the path, not credentials', () => {
    expect(ok('192.168.1.20/@x')).toBe('http://192.168.1.20/@x');
  });

  it('a backslash is never accepted in the host or the path', () => {
    expect(err('192.168.1.20\\x')).toBe(E2);
    expect(err('http://192.168.1.20/a\\b')).toBe(E2);
    expect(err('https://home.example.com\\.evil.com')).toBe(E2);
  });

  it.each([
    'http://192.168.1.20 /x',
    '192.168.1.20\t:8000',
    '192.168.1.20\n',
    'ho me.example.com',
    '192.168.1.20\u00a0',
    'home\u2003.example.com',
  ])('whitespace inside gives E2 or is trimmed at the ends: %j', (input) => {
    const trimmed = input.trim();
    if (trimmed === input) expect(err(input)).toBe(E2);
    else expect(parseServerAddress(input).ok).toBe(trimmed === '192.168.1.20');
  });

  it('control characters and zero-width characters are rejected', () => {
    expect(err('192.168.1.20\u0000')).toBe(E2);
    expect(err('home\u200b.example.com')).toBe(E2);
    expect(err('home.example.com\u202e')).toBe(E2);
    expect(err('192.168.1.２０')).toBe(E2); // full-width digits
  });
});

describe('schemes', () => {
  it.each([
    'ftp://192.168.1.20',
    'ws://192.168.1.20',
    'wss://home.example.com',
    'file:///etc/passwd',
    'javascript://x',
    'data://text',
    'a+b://x',
  ])('%s -> E3', (input) => {
    expect(err(input)).toBe(E3);
  });

  it.each([
    ['javascript:alert(1)'],
    ['mailto:a@b.c'],
    ['http:/192.168.1.20'],
    ['http:192.168.1.20'],
    ['://192.168.1.20'],
  ])('malformed scheme %s is rejected', (input) => {
    expect(parseServerAddress(input).ok).toBe(false);
  });

  it('a typo like "http//host" is read as host "http" with a path, and fails at the check (E6)', () => {
    expect(ok('http//192.168.1.20')).toBe('http://http//192.168.1.20');
  });

  it('mixed-case scheme is accepted and normalised', () => {
    expect(ok('HtTpS://Home.Example.COM')).toBe('https://home.example.com');
    expect(ok('HTTP://192.168.1.20:8000')).toBe('http://192.168.1.20:8000');
  });

  it('empty after the scheme is an error', () => {
    expect(err('http://')).toBe(E2);
    expect(err('https:///')).toBe(E2);
    expect(err('http://:8000')).toBe(E2);
  });

  it('empty and blank input is E1, including exotic whitespace', () => {
    expect(err('')).toBe(E1);
    expect(err(' \t\n ')).toBe(E1);
    expect(err('\u00a0')).toBe(E1); // trim() removes NBSP
  });
});

describe('ports', () => {
  it.each([
    ['192.168.1.20:0', E2],
    ['192.168.1.20:65536', E2],
    ['192.168.1.20:-1', E2],
    ['192.168.1.20:+80', E2],
    ['192.168.1.20:8o00', E2],
    ['192.168.1.20:', E2],
    ['192.168.1.20:80:80', E2],
    ['192.168.1.20:123456', E2],
    ['192.168.1.20:0x50', E2],
    ['192.168.1.20: 80', E2],
    ['[::1]:', E2],
    ['[::1]x', E2],
    ['[::1', E2],
    ['::1]', E2],
  ])('%s -> error', (input, message) => {
    expect(err(input)).toBe(message);
  });

  it.each([
    ['192.168.1.20:1', 'http://192.168.1.20:1'],
    ['192.168.1.20:65535', 'http://192.168.1.20:65535'],
    ['192.168.1.20:80', 'http://192.168.1.20'],
    ['192.168.1.20:00080', 'http://192.168.1.20'],
    ['http://192.168.1.20:443', 'http://192.168.1.20:443'],
    ['https://home.example.com:80', 'https://home.example.com:80'],
    ['https://home.example.com:443', 'https://home.example.com'],
    ['home.example.com:443', 'https://home.example.com'],
    ['home.example.com:8443', 'https://home.example.com:8443'],
    ['[::1]:80', 'http://[::1]'],
    ['[fd00::1]:8000', 'http://[fd00::1]:8000'],
  ])('%s -> %s', (input, expected) => {
    expect(ok(input)).toBe(expected);
  });
});

describe('IPv4 literals', () => {
  it.each([
    '256.1.1.1',
    '1.1.1.256',
    '999.999.999.999',
    '01.2.3.4',
    '1.2.3.04',
    '1.2.3.',
    '.1.2.3',
    '1..2.3',
    '192.168.1.20.',
  ])('%s is rejected', (input) => {
    expect(parseServerAddress(input).ok).toBe(false);
  });

  it.each([
    ['192.168.1.20', true],
    ['10.255.255.255', true],
    ['172.16.0.1', true],
    ['172.31.255.255', true],
    ['127.0.0.1', true],
    ['127.255.255.255', true],
    ['169.254.1.1', true],
    ['100.64.0.1', true],
    ['100.127.255.255', true],
    ['172.15.255.255', false],
    ['172.32.0.0', false],
    ['100.63.255.255', false],
    ['100.128.0.0', false],
    ['192.167.1.1', false],
    ['192.169.1.1', false],
    ['11.0.0.1', false],
    ['9.255.255.255', false],
    ['168.254.1.1', false],
    ['169.253.1.1', false],
    ['0.0.0.0', false],
    ['8.8.8.8', false],
    ['255.255.255.255', false],
  ])('isHomeNetworkHost(%s) = %s', (host, expected) => {
    expect(isHomeNetworkHost(host)).toBe(expected);
  });

  it('public IPv4 needs https and a typed http is E5', () => {
    expect(ok('8.8.8.8')).toBe('https://8.8.8.8');
    expect(err('http://8.8.8.8')).toBe(E5);
    expect(err('http://172.32.0.1:8000')).toBe(E5);
  });
});

describe('IPv6 literals', () => {
  it.each([
    ['[::1]', true],
    ['[0:0:0:0:0:0:0:1]', true],
    ['[0000:0000:0000:0000:0000:0000:0000:0001]', true],
    ['[fc00::]', true],
    ['[fdff:ffff::1]', true],
    ['[fe80::1]', true],
    ['[febf::1]', true],
    ['[FE80::ABCD]', true],
    ['[fec0::1]', false],
    ['[fe7f::1]', false],
    ['[fbff::1]', false],
    ['[fe00::1]', false],
    ['[::]', false],
    ['[::2]', false],
    ['[2001:db8::1]', false],
    ['[2606:4700::1111]', false],
    ['[::ffff:c0a8:101]', false], // mapped private address: treated as public (safe side)
  ])('%s home network = %s', (input, expected) => {
    const r = parseServerAddress(`https://${input}`);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.homeNetwork).toBe(expected);
  });

  it.each([
    '[]',
    '[:]',
    '[:::]',
    '[1::2::3]',
    '[1:2:3:4:5:6:7:8:9]',
    '[1:2:3:4:5:6:7]',
    '[12345::1]',
    '[g::1]',
    '[::1%25eth0]',
    '[::ffff:192.168.1.1]',
    '[fe80::1]x',
    '[1:2:3:4:5:6:7:8::]',
  ])('malformed or unsupported literal %s is rejected', (input) => {
    expect(parseServerAddress(input).ok).toBe(false);
  });

  it('http to a public IPv6 literal is E5; to a private one it is allowed', () => {
    expect(err('http://[2001:db8::1]')).toBe(E5);
    expect(ok('http://[fd12:3456::1]:8000/x/')).toBe('http://[fd12:3456::1]:8000/x');
  });

  it('an unbracketed IPv6 address is rejected', () => {
    expect(err('::1')).toBe(E2);
    expect(err('fd00::1')).toBe(E2);
  });
});

describe('DNS names', () => {
  it.each([
    ['homeserver', true],
    ['HomeServer', true],
    ['nas.local', true],
    ['nas.LOCAL', true],
    ['router.home.arpa', true],
    ['box.tailnet-abc.ts.net', true],
    ['localhost', true],
    ['a.b.c.local', true],
    ['example.com', false],
    ['ts.net', false],
    ['local.com', false],
    ['mylocal', true], // single label
    ['evil.ts.net.example.com', false],
    ['evil.local.example.com', false],
    ['xn--bcher-kva.example', false],
  ])('isHomeNetworkHost(%s) = %s', (host, expected) => {
    expect(isHomeNetworkHost(host)).toBe(expected);
  });

  it.each([
    '-bad.example.com',
    'bad-.example.com',
    'bad..example.com',
    '.example.com',
    'example.com.',
    'exa_mple.com',
    'exa mple.com',
    'exämple.com',
    '例え.jp',
    `${'a'.repeat(64)}.example.com`,
    `${'a.'.repeat(130)}com`,
    'a'.repeat(250) + '.com',
    'under_score',
    'sp@ce.com',
    'ex*mple.com',
  ])('rejects %s', (input) => {
    expect(parseServerAddress(input).ok).toBe(false);
  });

  it('accepts a 63-character label and the xn-- form', () => {
    expect(ok(`${'a'.repeat(63)}.example.com`)).toBe(`https://${'a'.repeat(63)}.example.com`);
    expect(ok('xn--bcher-kva.example')).toBe('https://xn--bcher-kva.example');
  });

  it('the 200-character limit is applied to the trimmed input', () => {
    expect(parseServerAddress(`${'a'.repeat(63)}.${'b'.repeat(63)}.com`).ok).toBe(true);
    expect(err(`https://home.example.com/${'p'.repeat(176)}`)).toBe(E2); // 201 characters
    expect(parseServerAddress(`https://home.example.com/${'p'.repeat(175)}`).ok).toBe(true); // 200
  });

  it('a name that merely looks like a private IP is a DNS name (public, needs https)', () => {
    expect(ok('192.168.1.20.example.com')).toBe('https://192.168.1.20.example.com');
    expect(err('http://192.168.1.20.example.com')).toBe(E5);
    expect(ok('1.2.3')).toBe('https://1.2.3');
  });
});

describe('paths', () => {
  it.each([
    ['https://home.example.com/smarthome/', 'https://home.example.com/smarthome'],
    ['https://home.example.com//', 'https://home.example.com'],
    ['https://home.example.com/a//b///', 'https://home.example.com/a//b'],
    ['https://home.example.com/a%20b', 'https://home.example.com/a%20b'],
    ['192.168.1.20:8000/api', 'http://192.168.1.20:8000/api'],
    ['https://home.example.com/~me/v1.0', 'https://home.example.com/~me/v1.0'],
  ])('%s -> %s', (input, expected) => {
    expect(ok(input)).toBe(expected);
  });

  it.each(['/a"b', '/a<b', '/a>b', '/a|b', '/a^b', '/a`b', '/a{b}', '/é', '/a[b]'])(
    'path %s is rejected',
    (path) => {
      expect(err(`https://home.example.com${path}`)).toBe(E2);
    },
  );

  it('the base URL never contains whitespace, ?, #, a backslash or credentials', () => {
    for (const input of [
      '192.168.1.20/a/../b',
      'https://home.example.com/./x/',
      'http://localhost:8000//x',
    ]) {
      const url = ok(input);
      expect(url).not.toMatch(/[\s?#\\]/);
      expect(url.replace(/^https?:\/\//, '')).not.toMatch(/^[^/]*@/);
    }
  });
});

describe('properties over many inputs', () => {
  const pieces = [
    'http://',
    'https://',
    'HTTP://',
    'ftp://',
    '',
    'user:pw@',
    '[::1]',
    '[fd00::1]',
    '[2001:db8::1]',
    '192.168.1.20',
    '8.8.8.8',
    '10.0.0.1',
    'localhost',
    'Home.Example.com',
    'nas.local',
    'x.ts.net',
    'a_b',
    '',
    ':8000',
    ':80',
    ':443',
    ':0',
    ':99999',
    '/',
    '/api',
    '/a b',
    '?q=1',
    '#f',
    '\\',
    '%',
  ];
  function* combos(): Generator<string> {
    for (let i = 0; i < pieces.length; i++) {
      for (let j = 0; j < pieces.length; j++) {
        for (let k = 0; k < pieces.length; k += 3) yield `${pieces[i]}${pieces[j]}${pieces[k]}`;
      }
    }
  }

  it('never throws, and every accepted address is normalised, idempotent and safe', () => {
    let accepted = 0;
    for (const input of combos()) {
      const r = parseServerAddress(input);
      if (!r.ok) {
        expect(typeof r.error).toBe('string');
        continue;
      }
      accepted++;
      expect(r.baseUrl).toMatch(/^https?:\/\//);
      expect(r.baseUrl).not.toMatch(/[\s?#\\@]\S*$|\s|[?#\\]/);
      expect(r.baseUrl.endsWith('/')).toBe(false);
      // plain http is only ever produced for a home-network host
      if (r.baseUrl.startsWith('http://')) expect(r.homeNetwork).toBe(true);
      // idempotent: parsing the saved base URL gives the same base URL
      expect(ok(r.baseUrl)).toBe(r.baseUrl);
      // the display form keeps http:// and drops https://
      expect(displayAddress(r.baseUrl).startsWith('https://')).toBe(false);
    }
    expect(accepted).toBeGreaterThan(100);
  });

  it('random printable and unicode noise never throws and never yields an http public host', () => {
    let seed = 12345;
    const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
    const alphabet = 'abcXYZ019.:-_/@?#[]%\\ \u00e9\u4f8b\u0000http';
    for (let n = 0; n < 5000; n++) {
      let s = '';
      const len = Math.floor(next() * 40);
      for (let i = 0; i < len; i++) s += alphabet[Math.floor(next() * alphabet.length)];
      const r = parseServerAddress(s);
      if (r.ok && r.baseUrl.startsWith('http://')) expect(r.homeNetwork).toBe(true);
    }
  });
});

describe('KNOWN BUG: numeric single-label hosts bypass the http rule (design 8.1 step 6)', () => {
  // A host made only of digits (or 0x-hex) is a "single-label name", so the parser calls it a
  // home-network host and allows plain http. Android's resolver (getaddrinfo) reads such text as
  // an IPv4 address in decimal or hex form, so http://134744072 is really http://8.8.8.8.
  it.each(['http://134744072', 'http://0x08080808', '134744072', 'http://2130706433x'])(
    'KNOWN BUG: %s must not be treated as a home-network host',
    (input) => {
      const r = parseServerAddress(input);
      expect(r.ok && r.baseUrl.startsWith('http://') && r.homeNetwork).toBeFalsy();
    },
  );

  it('KNOWN BUG: an all-digit host is rejected or needs https', () => {
    expect(isHomeNetworkHost('134744072')).toBe(false);
  });
});
