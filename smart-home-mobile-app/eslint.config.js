const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierConfig = require('eslint-config-prettier/flat');

// Design 003, section 6.1: screens, components and navigation take every colour, size and font
// from the theme and draw text, icons and switches only through the shared components.
const GUARDED_FILES = [
  'src/screens/**/*.{ts,tsx}',
  'src/components/**/*.{ts,tsx}',
  'src/navigation/**/*.{ts,tsx}',
  'src/App.tsx',
];

const COLOR_MESSAGE = 'Use a theme colour (theme.colors / state), not a hex literal.';
const SIZE_NAMES = String.raw`^(fontSize|lineHeight|letterSpacing|(margin|padding)(Top|Bottom|Left|Right|Start|End|Horizontal|Vertical|Inline|Block)?(Start|End)?|gap|rowGap|columnGap|flexBasis|shadowRadius|outlineWidth|outlineOffset|border(Top|Bottom|Left|Right|Start|End)?Width|border(Top|Bottom|Start|End)?(Left|Right|Start|End)?Radius|width|height|min(Width|Height)|max(Width|Height)|top|bottom|left|right|start|end|inset(Horizontal|Vertical|Block|Inline)?(Start|End|Top|Bottom|Left|Right)?|elevation|opacity)$`;
// A property whose key is the identifier or the string: { fontSize: 1 } and { 'fontSize': 1 }.
const sizeProp = `:matches(Property[key.name=/${SIZE_NAMES}/], Property[key.value=/${SIZE_NAMES}/])`;
const colorProp = String.raw`:matches(Property[key.name=/[cC]olor$/], Property[key.value=/[cC]olor$/])`;
const NUMBER = String.raw`Literal[raw=/^[0-9.]/]:not([value=0])`;
const COLOR_STRING = String.raw`Literal[raw=/^['"]/]:not([value='transparent'])`;
// AppText / Icon take a colour *name* from the theme; those names are not colour literals.
const TOKEN_NAMES = String.raw`^(textPrimary|textSecondary|primaryText|alertText|onPrimaryFill|onAlertFill|soonText|state\.[A-Za-z]+)$`;

const RESTRICTED_SYNTAX = [
  {
    selector: String.raw`Literal[value=/^#[0-9a-fA-F]{3,8}$/]`,
    message: COLOR_MESSAGE,
  },
  {
    selector: String.raw`Literal[value=/^(rgb|rgba|hsl|hsla)\(/i]`,
    message: COLOR_MESSAGE,
  },
  {
    selector: String.raw`TemplateElement[value.raw=/(#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\()/i]`,
    message: COLOR_MESSAGE,
  },
  {
    selector: `${colorProp} > ${COLOR_STRING}`,
    message: 'Colours come from the theme.',
  },
  {
    // A colour name inside a conditional or a fallback: on ? 'orange' : x, a ?? 'red'.
    selector: `${colorProp} :matches(ConditionalExpression > ${COLOR_STRING}.consequent, ConditionalExpression > ${COLOR_STRING}.alternate, LogicalExpression > ${COLOR_STRING})`,
    message: 'Colours come from the theme.',
  },
  {
    selector: `${colorProp} > TemplateLiteral[expressions.length=0]:not([quasis.0.value.raw='transparent'])`,
    message: 'Colours come from the theme.',
  },
  {
    selector: `JSXAttribute[name.name=/([cC]olor|^colors)$/] Literal[raw=/^['"]/]:not([value='transparent']):not([value=/${TOKEN_NAMES}/])`,
    message: 'Colours come from the theme.',
  },
  {
    selector: `${sizeProp} > ${NUMBER}`,
    message: 'Use a token from theme.space / radius / size / type.',
  },
  {
    selector: `${sizeProp} > UnaryExpression[operator='-'] > Literal`,
    message: 'Use a token from theme.space / radius / size / type.',
  },
  {
    // A number inside a conditional or arithmetic: big ? 18 : 14, t.space.md + 3.
    selector: `${sizeProp} :matches(ConditionalExpression > ${NUMBER}.consequent, ConditionalExpression > ${NUMBER}.alternate, LogicalExpression > ${NUMBER}, BinaryExpression[operator=/^[-+*/%]$/] > ${NUMBER})`,
    message: 'Use a token from theme.space / radius / size / type.',
  },
  {
    selector: `JSXAttribute[name.name='size'] > JSXExpressionContainer > ${NUMBER}`,
    message: 'Use a size token (theme.size), not a number.',
  },
  {
    selector: `MemberExpression[object.callee.name='require'][object.arguments.0.value='react-native'][property.name=/^(Text|TextInput|Switch|StatusBar)$/]`,
    message: 'Use AppText / TextField / Toggle / ThemedStatusBar.',
  },
  {
    selector: `VariableDeclarator[init.callee.name='require'][init.arguments.0.value='react-native'] > Identifier.id`,
    message:
      "Import names from 'react-native' with import { ... } so the design rules can check them.",
  },
  {
    selector: `VariableDeclarator[init.callee.name='require'][init.arguments.0.value='react-native'] > ObjectPattern > Property[key.name=/^(Text|TextInput|Switch|StatusBar)$/]`,
    message: 'Use AppText / TextField / Toggle / ThemedStatusBar.',
  },
  {
    selector:
      ':matches(Property[key.name=/^(fontWeight|fontFamily)$/], Property[key.value=/^(fontWeight|fontFamily)$/])',
    message: 'Use AppText variants; Inter weights are separate families.',
  },
  {
    selector: "JSXAttribute[name.name='hitSlop']",
    message: 'Make the target 48 × 48 instead of using hitSlop.',
  },
];

const RESTRICTED_COMPONENTS = ['Text', 'TextInput', 'Switch', 'StatusBar'];

function restrictedImports(allowed = []) {
  return [
    'error',
    {
      paths: [
        {
          name: 'react-native',
          importNames: RESTRICTED_COMPONENTS.filter((name) => !allowed.includes(name)),
          message: 'Use AppText / TextField / Toggle / ThemedStatusBar.',
        },
      ],
    },
  ];
}

const FILE_EXCEPTIONS = [
  [['src/components/AppText.tsx', 'src/components/Icon.tsx'], ['Text']],
  [['src/components/TextField.tsx', 'src/components/FormScrollView.tsx'], ['TextInput']],
  [['src/components/Toggle.tsx'], ['Switch']],
];

module.exports = defineConfig([
  expoConfig,
  prettierConfig,
  { ignores: ['dist/*', 'android/*', 'ios/*', '.expo/*', 'coverage/*'] },
  {
    files: GUARDED_FILES,
    rules: {
      'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX],
      'no-restricted-imports': restrictedImports(),
    },
  },
  ...FILE_EXCEPTIONS.map(([files, allowed]) => ({
    files,
    rules: { 'no-restricted-imports': restrictedImports(allowed) },
  })),
]);
