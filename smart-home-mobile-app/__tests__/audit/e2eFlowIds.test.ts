// Static check of the Maestro flows against the app: every `id:` a flow taps or asserts must be
// a testID the app can produce, and every flow file must be listed in config.yaml's order.

import { kebab } from '../../src/components/kebab';

// The project has no @types/node, so the few Node calls used here are typed by hand.
declare const __dirname: string;
interface Dirent {
  name: string;
  isDirectory(): boolean;
}
const fs = jest.requireActual('fs') as unknown as {
  readdirSync(dir: string): string[];
  readdirSync(dir: string, options: { withFileTypes: true }): Dirent[];
  readFileSync(file: string, encoding: 'utf8'): string;
  existsSync(file: string): boolean;
};
const path = jest.requireActual('path') as unknown as {
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
  relative(from: string, to: string): string;
  dirname(p: string): string;
};

const ROOT = path.resolve(__dirname, '../..');
const E2E = path.join(ROOT, 'e2e');

function walk(dir: string, ext: RegExp): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p, ext);
    return ext.test(e.name) ? [p] : [];
  });
}

const source = walk(path.join(ROOT, 'src'), /\.(ts|tsx)$/)
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n');
const literals = new Set<string>();
for (const m of source.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)) literals.add(m[2]);
const kebabbed = new Set([...literals].map(kebab));

function appCanProduce(id: string): boolean {
  if (id.includes('${')) {
    const prefix = id.slice(0, id.indexOf('${'));
    return source.includes(prefix);
  }
  if (literals.has(id)) return true;
  if (id.startsWith('input-')) return kebabbed.has(id.slice('input-'.length));
  if (id.startsWith('button-')) return kebabbed.has(id.slice('button-'.length));
  if (id.startsWith('tab-')) return source.includes(`'${id}'`) || source.includes(`"${id}"`);
  return false;
}

const flows = walk(E2E, /\.yaml$/);

describe('Maestro flows only use testIDs the app has', () => {
  it.each(flows.map((f) => [path.relative(E2E, f), f]))('%s', (_name, file) => {
    const text = fs.readFileSync(file, 'utf8');
    const ids = [...text.matchAll(/^\s*(?:-\s+)?id:\s*'([^']+)'/gm)].map((m) => m[1]);
    const unknown = ids.filter((id) => !appCanProduce(id));
    expect(unknown).toEqual([]);
  });
});

describe('config.yaml', () => {
  const config = fs.readFileSync(path.join(E2E, 'config.yaml'), 'utf8');
  const order = [...config.matchAll(/^\s+- ([a-z0-9-]+)\s*$/gm)].map((m) => m[1]);

  it('lists every top-level flow once, and nothing else', () => {
    const top = fs
      .readdirSync(E2E)
      .filter((f: string) => f.endsWith('.yaml') && f !== 'config.yaml')
      .map((f) => f.replace(/\.yaml$/, ''))
      .sort();
    expect([...order].sort()).toEqual(top);
  });

  it('runs the flow that forgets servers last', () => {
    expect(order[order.length - 1]).toBe('remove-server');
  });

  it('runs flows that need the registered fixtures after the ones that create them', () => {
    expect(order.indexOf('register')).toBeLessThan(order.indexOf('switch-server'));
    expect(order.indexOf('switch-server')).toBeLessThan(order.indexOf('switch-three-servers'));
  });
});

describe('subflow references resolve', () => {
  it.each(flows.map((f) => [path.relative(E2E, f), f]))('%s', (_name, file) => {
    const text = fs.readFileSync(file, 'utf8');
    const refs = [
      ...text.matchAll(/^\s*(?:-\s+runFlow:\s*|file:\s*)([\w./-]+\.(?:yaml|js))\s*$/gm),
    ].map((m) => m[1]);
    for (const ref of refs) {
      expect(fs.existsSync(path.resolve(path.dirname(file), ref))).toBe(true);
    }
  });
});
