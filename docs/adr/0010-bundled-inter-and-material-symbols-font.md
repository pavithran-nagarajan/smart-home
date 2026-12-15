# 0010 Inter and Material Symbols Rounded bundled as font files and loaded at start-up with expo-font

Date: 2026-12-15
Status: Proposed
Requirement: [003 UI design system](../requirements/003-ui-design-system.md)
Design: [003 UI design system](../design/003-ui-design-system.md)

## Context
Requirement 003 requires Inter only, bundled and working offline, and Material Symbols **Rounded** icons at 24.
It also requires no new native module that forces a rebuild unless the design explains why.

Facts checked on 2026-12-15:
- The dev client already contains expo-font's native module (`FontLoaderModule`, expo-font 58.0.12, a dependency of `expo`).
- expo-font can load fonts in two ways:
  - **Runtime (`useFonts`/`loadAsync`):** works with the installed dev client. The font files travel as Metro assets and are packed into the APK in release builds, so no network is used.
  - **Config plugin:** embeds the fonts natively at build time, which is a little faster at start-up. It needs `expo prebuild` and a native rebuild.
- On Android a custom font must be selected by family name. Do not mix it with `fontWeight` (synthetic bold, or a fall back to the system font).
  So each weight gets its own family name.
- `@expo/vector-icons` `MaterialIcons` is the old Material Icons set (frozen in 2022), not Material Symbols Rounded.
  `react-native-svg` is not installed (it would need a rebuild). Google publishes Material Symbols as variable fonts
  (`variablefont/MaterialSymbolsRounded[FILL,GRAD,opsz,wght].ttf` plus a `.codepoints` file, Apache 2.0).
- Android cannot set variable-font axes (`FILL`, `wght`) from React Native styles, and the default instance of the variable font is the outlined style.
  The npm packages for Material Symbols ship only woff/woff2, which Android's `Typeface` does not load.

## Decision
- **Inter:** add `@expo-google-fonts/inter` (JS and TTF assets only). Load four weights with `useFonts` in `App.tsx`:
  `Inter_400Regular`, `Inter_500Medium`, `Inter_600SemiBold`, `Inter_700Bold`. Import them by subpath, so only these four files are bundled.
  The app's own splash stays up until they are loaded (or have failed).
- **Icons:** a committed developer script (`scripts/build-icon-font.py`, fontTools) takes the Rounded variable TTF from a pinned
  commit of `google/material-design-icons`. It writes two **static, subset** instances, `MaterialSymbolsRounded-Outline.ttf`
  (FILL 0, wght 400, GRAD 0, opsz 24) and `MaterialSymbolsRounded-Filled.ttf` (FILL 1), containing only the icons the app uses.
  It also generates `src/theme/iconGlyphs.ts` (name to codepoint). The two TTFs load with the Inter fonts.
  An `Icon` component renders the glyph as text, with `allowFontScaling={false}`.
- Add `expo-font@58.0.12` as a direct dependency at the exact version already compiled into the dev client. No config plugin.

## Consequences
- No dev-client rebuild. The fonts reach the phone through Metro.
- Release builds pack the six TTFs into the APK (about 1.2 MB for Inter and under 40 KB for the two icon subsets) and load them
  from the APK at start, before the first real screen. Still offline. Cost: one extra start-up step of a few tens of
  milliseconds, hidden behind the splash.
- Adding an icon means adding its name to the script's list and running it again. The script fails if a name does not exist in the
  codepoints file, so a typo cannot ship as an empty square.
- Only two icon styles exist (outlined and filled, weight 400). Other weights or grades need another instance from the script.
- Scale-up path: at the next planned native rebuild, switch Inter and the icon fonts to the expo-font config plugin (embedded fonts).
  The code does not change because the family names stay the same.
