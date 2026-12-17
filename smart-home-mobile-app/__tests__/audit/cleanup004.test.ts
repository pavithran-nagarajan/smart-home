// The project has no @types/node, so the few Node calls used here are typed by hand.
declare const __dirname: string;
declare const __filename: string;
const fs = jest.requireActual('fs') as unknown as {
  readdirSync(dir: string): string[];
  readFileSync(file: string, encoding: 'utf8'): string;
  existsSync(file: string): boolean;
  statSync(file: string): { isDirectory(): boolean };
};
const path = jest.requireActual('path') as unknown as { join(...parts: string[]): string };

// X13 clean-up (design 004): what was removed is really gone, and nothing exported is left unused.
const SRC = path.join(__dirname, '..', '..', 'src');
const TESTS = path.join(__dirname, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const srcFiles = walk(SRC);
const srcText = new Map(srcFiles.map((f) => [f, fs.readFileSync(f, 'utf8')]));
const testText = walk(TESTS)
  .filter((f) => f !== __filename)
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n');

describe('removed code is gone from src and tests', () => {
  it.each([
    'NavCard',
    'navCardMin',
    'themePreferenceStorage',
    'readThemePreference',
    'writeThemePreference',
    'THEME_SAVE_FAILED',
    'MEMBERS_CAPTION',
    'MEMBERS_HINT',
    'ACCOUNT_CAPTION',
  ])('%s is not referenced anywhere', (name) => {
    const hits = [...srcText].filter(([, text]) => text.includes(name)).map(([f]) => f);
    expect(hits).toEqual([]);
    expect(testText).not.toContain(name);
  });

  it('the deleted files are really deleted', () => {
    expect(fs.existsSync(path.join(SRC, 'components', 'NavCard.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(SRC, 'theme', 'themePreferenceStorage.ts'))).toBe(false);
  });

  it('Card has no pressed prop left', () => {
    const card = srcText.get(path.join(SRC, 'components', 'Card.tsx')) ?? '';
    expect(card).not.toMatch(/pressed/i);
    const callers = [...srcText].filter(([, t]) => /<Card[^>]*\bpressed\b/.test(t));
    expect(callers).toEqual([]);
  });

  it('the session-ended notice no longer talks about expiry', () => {
    const text = srcText.get(path.join(SRC, 'server', 'messages.ts')) ?? '';
    expect(text).not.toMatch(/expire/i);
  });
});

describe('every exported string constant in the message modules is used', () => {
  const modules = [
    'applock/messages.ts',
    'members/messages.ts',
    'server/messages.ts',
    'ui/messages.ts',
  ];
  it.each(modules)('%s has no unused export', (rel) => {
    const file = path.join(SRC, ...rel.split('/'));
    const exports = [...(srcText.get(file) ?? '').matchAll(/^export const (\w+)/gm)].map(
      (m) => m[1],
    );
    expect(exports.length).toBeGreaterThan(0);
    const unused = exports.filter((name) => {
      const re = new RegExp(`\\b${name}\\b`);
      const usedInSrc = [...srcText].some(([f, text]) => f !== file && re.test(text));
      const usedInSameFile = (srcText.get(file) ?? '').split(re).length > 2;
      return !usedInSrc && !usedInSameFile;
    });
    expect(unused).toEqual([]);
  });
});
