import { ESLint } from 'eslint';

// Protects the design rules themselves (design 003, 6.2): each forbidden pattern must be reported
// and a token-only snippet must be clean.
// The config array is passed in directly: ESLint cannot load a config file under Jest (it uses a
// dynamic import).
const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: jest.requireActual('../../eslint.config.js'),
});

async function messagesFor(code: string, filePath = 'src/screens/__fixture__.tsx') {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.severity === 2);
}

const WRAP = (body: string) =>
  `import { StyleSheet } from 'react-native';\nexport const styles = StyleSheet.create({ a: { ${body} } });\n`;

describe('forbidden patterns in screens', () => {
  it.each([
    ['hex colour literal', WRAP("backgroundColor: '#FFFFFF'")],
    ['short hex colour literal', WRAP("borderColor: '#fff'")],
    ['hex literal outside a colour key', "export const x = '#0F1419';\n"],
    ['rgba literal', "export const x = 'rgba(0, 0, 0, 0.5)';\n"],
    ['hsl literal', "export const x = 'hsl(10, 20%, 30%)';\n"],
    ['hex inside a template', 'export const x = `0 0 4px #123456`;\n'],
    ['rgba inside a template', 'export const x = `rgba(${1}, 0, 0, 1)`;\n'],
    ['named colour in a style', WRAP("color: 'red'")],
    [
      'named colour in a JSX attribute',
      "export const X = () => <View trackColor={{ false: 'gray' }} />;\n",
    ],
    ['colour prop with a literal', 'export const X = () => <Icon color="blue" />;\n'],
    ['colours array with a literal', "export const X = () => <R colors={['tomato']} />;\n"],
    ['numeric fontSize', WRAP('fontSize: 14')],
    ['numeric margin', WRAP('marginTop: 12')],
    ['numeric padding', WRAP('paddingHorizontal: 16')],
    ['numeric gap', WRAP('gap: 8')],
    ['numeric radius', WRAP('borderTopLeftRadius: 20')],
    ['numeric border width', WRAP('borderBottomWidth: 2')],
    ['numeric minHeight', WRAP('minHeight: 48')],
    ['decimal opacity', WRAP('opacity: 0.5')],
    ['negative offset', WRAP('marginLeft: -4')],
    ['fontWeight', WRAP("fontWeight: '600'")],
    ['fontFamily', WRAP("fontFamily: 'Inter_400Regular'")],
    ['hitSlop', 'export const X = () => <Pressable hitSlop={8} />;\n'],
    ['Text import', "import { Text } from 'react-native';\nexport const x = Text;\n"],
    [
      'TextInput import',
      "import { TextInput } from 'react-native';\nexport const x = TextInput;\n",
    ],
    ['Switch import', "import { Switch } from 'react-native';\nexport const x = Switch;\n"],
    [
      'StatusBar import',
      "import { StatusBar } from 'react-native';\nexport const x = StatusBar;\n",
    ],
  ])('reports %s', async (_name, code) => {
    expect((await messagesFor(code)).length).toBeGreaterThan(0);
  });
});

describe('allowed patterns in screens', () => {
  it('accepts a token-only snippet', async () => {
    const code = `
import { View } from 'react-native';
import AppText from '../components/AppText';
import { makeStyles } from '../theme/makeStyles';

const useStyles = makeStyles((t) => ({
  a: {
    flex: 1,
    zIndex: 1,
    margin: 0,
    width: '70%',
    padding: t.space.md,
    borderRadius: t.radius.card,
    backgroundColor: 'transparent',
    borderColor: t.colors.outline,
    minHeight: t.size.touch,
  },
}));

export function X() {
  const styles = useStyles();
  return (
    <View style={styles.a}>
      <AppText color="textSecondary">hello</AppText>
      <AppText color="state.lightOn">on</AppText>
    </View>
  );
}
`;
    expect(await messagesFor(code)).toEqual([]);
  });

  it('allows Text in AppText.tsx and Icon.tsx', async () => {
    const code = "import { Text } from 'react-native';\nexport const x = Text;\n";
    expect(await messagesFor(code, 'src/components/AppText.tsx')).toEqual([]);
    expect(await messagesFor(code, 'src/components/Icon.tsx')).toEqual([]);
  });

  it('allows TextInput in TextField.tsx and FormScrollView.tsx only', async () => {
    const code = "import { TextInput } from 'react-native';\nexport const x = TextInput;\n";
    expect(await messagesFor(code, 'src/components/FormScrollView.tsx')).toEqual([]);
    expect(await messagesFor(code, 'src/components/Toggle.tsx')).not.toEqual([]);
  });

  it('allows Switch in Toggle.tsx only', async () => {
    const code = "import { Switch } from 'react-native';\nexport const x = Switch;\n";
    expect(await messagesFor(code, 'src/components/Toggle.tsx')).toEqual([]);
    expect(await messagesFor(code, 'src/components/Card.tsx')).not.toEqual([]);
  });

  it('does not apply the rules inside src/theme', async () => {
    expect(
      await messagesFor(WRAP("backgroundColor: '#FFFFFF', fontSize: 14"), 'src/theme/x.ts'),
    ).toEqual([]);
  });
});
