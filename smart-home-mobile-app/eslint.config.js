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
const SIZE_PROPS = String.raw`^(fontSize|lineHeight|letterSpacing|margin(Top|Bottom|Left|Right|Start|End|Horizontal|Vertical)?|padding(Top|Bottom|Left|Right|Start|End|Horizontal|Vertical)?|gap|rowGap|columnGap|border(Top|Bottom|Left|Right)?Width|border(TopLeft|TopRight|BottomLeft|BottomRight)?Radius|width|height|min(Width|Height)|max(Width|Height)|top|bottom|left|right|start|end|elevation|opacity)$`;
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
    selector: String.raw`Property[key.name=/[cC]olor$/] > Literal[raw=/^['"]/]:not([value='transparent'])`,
    message: 'Colours come from the theme.',
  },
  {
    selector: `JSXAttribute[name.name=/([cC]olor|^colors)$/] Literal[raw=/^['"]/]:not([value='transparent']):not([value=/${TOKEN_NAMES}/])`,
    message: 'Colours come from the theme.',
  },
  {
    selector: `Property[key.name=/${SIZE_PROPS}/] > Literal[raw=/^[0-9.]/]:not([value=0])`,
    message: 'Use a token from theme.space / radius / size / type.',
  },
  {
    selector: `Property[key.name=/${SIZE_PROPS}/] > UnaryExpression[operator='-'] > Literal`,
    message: 'Use a token from theme.space / radius / size / type.',
  },
  {
    selector: 'Property[key.name=/^(fontWeight|fontFamily)$/]',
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
