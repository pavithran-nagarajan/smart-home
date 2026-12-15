import { ESLint } from 'eslint';

// Probes the design-rule ESLint block (design 003, 6.1) with snippets that try to get a hard-coded
// colour, size or font past it. `it.failing` marks a confirmed gap: it passes while the rule has
// the hole, and starts failing (so the marker must be removed) once the rule is fixed.
const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: jest.requireActual('../../eslint.config.js'),
});

async function errors(code: string, filePath = 'src/screens/__fixture__.tsx') {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter(
    (m) =>
      m.severity === 2 &&
      (m.ruleId === 'no-restricted-syntax' || m.ruleId === 'no-restricted-imports'),
  );
}

const wrap = (body: string) =>
  `import { StyleSheet } from 'react-native';\nexport const s = StyleSheet.create({ a: { ${body} } });\n`;

describe('guarded locations', () => {
  it.each([
    'src/screens/__fixture__.tsx',
    'src/components/__fixture__.tsx',
    'src/navigation/__fixture__.tsx',
    'src/App.tsx',
  ])('reports a hex colour in %s', async (file) => {
    expect((await errors(wrap("backgroundColor: '#123456'"), file)).length).toBeGreaterThan(0);
  });

  it('reports hard-coded values in a nested folder of src/components', async () => {
    expect(
      (await errors(wrap('fontSize: 14'), 'src/components/deep/er/__fixture__.tsx')).length,
    ).toBeGreaterThan(0);
  });

  it('is not applied to non-UI folders by design (src/ui, src/home)', async () => {
    expect(await errors(wrap("color: 'red'"), 'src/ui/__fixture__.tsx')).toEqual([]);
  });
});

describe('patterns that must be caught', () => {
  it.each([
    ['inline style object in JSX', 'export const X = () => <View style={{ marginTop: 12 }} />;\n'],
    ['inline style array', 'export const X = () => <View style={[{ width: 100 }]} />;\n'],
    ['named colour, upper case', wrap("backgroundColor: 'Red'")],
    ['rgb() colour', wrap("shadowColor: 'rgb(0,0,0)'")],
    ['8-digit hex colour', wrap("borderColor: '#11223344'")],
    ['gap with a decimal', wrap('gap: 0.5')],
    ['negative inset', wrap('top: -8')],
    [
      'namespace import of react-native Text',
      "import * as RN from 'react-native';\nexport const x = RN.Text;\n",
    ],
    ['aliased Text import', "import { Text as T } from 'react-native';\nexport const x = T;\n"],
    ['thumbColor with a name', 'export const X = () => <Switch thumbColor="white" />;\n'],
    [
      'placeholderTextColor name',
      'export const X = () => <TextInput placeholderTextColor="gray" />;\n',
    ],
    [
      'colour name nested in an object in a prop',
      "export const X = () => <Switch trackColor={{ true: 'green', false: 'grey' }} />;\n",
    ],
    ['fontWeight as a number', wrap('fontWeight: 600')],
    ['fontFamily from a string', wrap("fontFamily: 'System'")],
  ])('reports %s', async (_name, code) => {
    expect((await errors(code)).length).toBeGreaterThan(0);
  });
});

describe('exemptions stay narrow', () => {
  it('lets AppText colour names through, and nothing else on a colour prop', async () => {
    expect(await errors('export const X = () => <AppText color="alertText" />;\n')).toEqual([]);
    expect(
      (await errors('export const X = () => <AppText color="primary" />;\n')).length,
    ).toBeGreaterThan(0);
    expect(
      (await errors('export const X = () => <AppText color="red" />;\n')).length,
    ).toBeGreaterThan(0);
  });

  it('allows the state.* names but not an invented state name with a hex', async () => {
    expect(await errors('export const X = () => <Icon color="state.lightOn" />;\n')).toEqual([]);
    expect(
      (await errors('export const X = () => <Icon color="#fff" />;\n')).length,
    ).toBeGreaterThan(0);
  });
});

// ---- Confirmed gaps: a literal that is not the direct child of the style property --------------
describe('known gaps in the lint rule (bypasses)', () => {
  it.failing(
    'reports a numeric literal inside a conditional (fontSize: big ? 18 : 14)',
    async () => {
      expect((await errors(wrap('fontSize: big ? 18 : 14'))).length).toBeGreaterThan(0);
    },
  );

  it.failing('reports arithmetic on a literal (padding: t.space.md + 3)', async () => {
    expect((await errors(wrap('padding: t.space.md + 3'))).length).toBeGreaterThan(0);
  });

  it.failing('reports a named colour inside a conditional', async () => {
    expect(
      (await errors(wrap("backgroundColor: on ? 'orange' : 'transparent'"))).length,
    ).toBeGreaterThan(0);
  });

  it.failing('reports a named colour in a logical fallback (color ?? "red")', async () => {
    expect((await errors(wrap("backgroundColor: maybe ?? 'red'"))).length).toBeGreaterThan(0);
  });

  it.failing('reports a named colour in a template literal with no placeholders', async () => {
    expect((await errors(wrap('backgroundColor: `red`'))).length).toBeGreaterThan(0);
  });

  it.failing.each([
    ['shadowRadius', 'shadowRadius: 8'],
    ['flexBasis', 'flexBasis: 120'],
    ['inset', 'inset: 4'],
    ['borderStartWidth', 'borderStartWidth: 2'],
    ['borderTopStartRadius', 'borderTopStartRadius: 12'],
    ['borderEndEndRadius', 'borderEndEndRadius: 12'],
    ['marginInline', 'marginInline: 8'],
    ['paddingBlock', 'paddingBlock: 8'],
    ['outlineWidth', 'outlineWidth: 2'],
  ])('reports a numeric %s', async (_name, body) => {
    expect((await errors(wrap(body))).length).toBeGreaterThan(0);
  });

  it.failing('reports a string key ({ "fontSize": 14 })', async () => {
    expect((await errors(wrap("'fontSize': 14"))).length).toBeGreaterThan(0);
  });

  it.failing('reports a hard-coded size prop such as <ActivityIndicator size={20} />', async () => {
    expect(
      (await errors('export const X = () => <ActivityIndicator size={20} />;\n')).length,
    ).toBeGreaterThan(0);
  });

  it.failing('reports require("react-native").Text', async () => {
    expect(
      (await errors("const RN = require('react-native');\nexport const x = RN.Text;\n")).length,
    ).toBeGreaterThan(0);
  });
});
