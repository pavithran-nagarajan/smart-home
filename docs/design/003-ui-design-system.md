# Design 003: UI design system "Calm Night" and rework of every screen

Requirement: [docs/requirements/003-ui-design-system.md](../requirements/003-ui-design-system.md)
Also reads: [000 Product goals](../requirements/000-product-goals.md), [001](../requirements/001-user-registration.md), [002](../requirements/002-user-management.md), [requirements README](../requirements/README.md), [design 001](001-user-registration.md) (screens, strings, testIDs), [design 002](002-user-management.md) (Members, Account, strings in 8.10)
ADRs: [0009 Theme tokens and preference storage](../adr/0009-theme-tokens-and-preference-storage.md) (new), [0010 Bundled Inter and Material Symbols font](../adr/0010-bundled-inter-and-material-symbols-font.md) (new), [0011 Bottom tabs inside the signed-in stack](../adr/0011-bottom-tabs-inside-the-signed-in-stack.md) (new)
Status: Draft for review. Date: 2026-12-15. Built on HEAD 2e4919b (design 002 tasks U1 to U17 done).
Updated 2026-12-16 for requirement section 6a (fixes after the first review): see **section 14** and tasks **V16 to V19**. The design preview is removed; text about it is marked **Superseded (2026-12-16)**.
Updated 2026-12-17 for requirement section 6b (Home clean-up): see **section 15** and task **V20** (scheduled in [design 004](004-fingerprint-unlock-and-lasting-sign-in.md) section 10). The "Your home" cards on Home are removed; text about them is marked **Superseded (2026-12-17)**.

Mobile only. No API, server, database, WebSocket or MQTT change. Nothing here goes beyond SQLite.

---

## 1. Goal and scope

### 1.1 Goal
- Give the app one calm look, built from shared theme tokens and components.
- Add bottom navigation (Home, Rooms, Automations, Settings).
- Rebuild the Home screen to the user's mockup, with a neutral status banner.
- Restyle every existing screen without changing its behaviour or wording (design 001 and 002 strings stay word for word unless section 7 says otherwise).

### 1.2 Facts checked in the code (they shape the decisions)
| Fact | Where |
| --- | --- |
| No theme exists. Every screen and component hard-codes hex colours, sizes and `fontWeight` | `src/screens/*`, `src/components/*` |
| The dev client already contains expo-font (58.0.12), expo-asset, expo-file-system (58.0.18), expo-status-bar and edge-to-edge. They come in as dependencies of `expo` and are not yet direct dependencies | `node_modules/expo/android/build/generated/.../ExpoModulesPackageList.kt` |
| Not installed: AsyncStorage, expo-secure-store, expo-splash-screen, expo-system-ui, expo-navigation-bar, react-native-svg, gesture-handler, reanimated, bottom-tabs | `package.json`, `node_modules` |
| New Architecture is on; RN 0.88; minSdk 24; edge-to-edge on | `android/gradle.properties`, RN `libs.versions.toml` |
| `AppTheme` is `Theme.AppCompat.DayNight`; activity handles `uiMode` | `android/app/src/main/res/values/styles.xml`, `AndroidManifest.xml` |
| Native splash window is white (`splashscreen_background #FFFFFF`) | `res/values/colors.xml` (changing it needs a rebuild) |
| Tests render screens without any provider; Maestro uses `Welcome, .*` as the Dashboard marker in 13 places | `__tests__/*`, `e2e/*` |

### 1.3 Decisions in one place
| Topic | Decision | Why (details) |
| --- | --- | --- |
| Theme code | Tokens in `src/theme/`, `ThemeProvider` plus `useTheme()`, and `makeStyles(theme => …)` memoised per theme | ADR 0009, section 2 |
| Theme choice storage | `preferences.json` through **expo-file-system** (native module already in the dev client) | ADR 0009, 3.2 |
| Device setting | `useColorScheme()`, plus `Appearance.setColorScheme('dark' \| 'light' \| 'auto')` so native Alerts follow | 3.3 |
| Font | **Inter** from `@expo-google-fonts/inter`, four weights, loaded with `useFonts` at start-up; no config plugin | ADR 0010, 2.3 |
| Icons | **Material Symbols Rounded** as two static subset TTFs (outlined and filled) made by a script from Google's variable font, loaded by expo-font | ADR 0010, 4.2 |
| Navigation | `@react-navigation/bottom-tabs` 7.x (JS-only) as screen `Main` of the signed-in native stack; custom tab bar | ADR 0011, section 5 |
| DeviceCard glow | `boxShadow` (New Architecture; Android 9+), plus a 1 dp state-colour border and a tinted icon tile that also work below Android 9 | 4.4 |
| Slider and dial | RN core `PanResponder` and `View`s only. No SVG, gesture-handler or reanimated | 4.4 |
| Rule enforcement | ESLint `no-restricted-syntax` and `no-restricted-imports` scoped to screens, components and navigation; Jest design-rule tests | section 6 |
| Native rebuild | **None needed.** Two optional native polish items are under Later (12) | |

New npm dependencies (none adds a native module the dev client lacks):
- `@react-navigation/bottom-tabs` 7.x (JS).
- `@expo-google-fonts/inter` (JS plus TTF assets).
- `expo-font` **exactly** `58.0.12` and `expo-file-system` **exactly** `58.0.18`. These are the versions already compiled into the dev client; pinning them exactly means npm dedupes to the same code.

---

## 2. Theme tokens

All hex values live in `src/theme/palette.ts` and nowhere else. Every other module reads them through `Theme`.

### 2.1 Colours

| Token | Dark | Light | Used for |
| --- | --- | --- | --- |
| `background` | `#0F1419` | `#F5F7FA` | Screen background, stack header background |
| `surface` | `#1A2129` | `#FFFFFF` | Cards, list groups, inputs, tab bar, sheets, dialogs panel |
| `surfaceRaised` | `#232C36` | **`#EEF2F6`** (chosen) | Icon tiles, pills, pressed rows and cards, skeleton bars. **Only ever placed on `surface`** |
| `outline` | `#2C3640` | `#E1E6EB` | Card borders, dividers, tab bar top border (decorative) |
| `outlineStrong` | `#6B7785` (new) | `#7D8896` (new) | Input borders, off track of non-device toggles, sheet handle (needs 3:1) |
| `textPrimary` | `#E8EDF2` | `#1A2129` | Titles and body text |
| `textSecondary` | `#8A97A6` | `#5F6B78` | Captions, descriptions, inactive tab, placeholder |
| `primary` | `#4FA3D1` | `#2B7FB0` | Brand accents that are not text: focus border, switch on-track, slider fill, refresh spinner |
| `primaryText` | `#4FA3D1` | **`#22709E`** (adjusted) | Links, active tab icon and label, icons in primary |
| `primaryFill` | `#4FA3D1` | **`#22709E`** (adjusted) | Filled primary button background |
| `primaryFillPressed` | `#6AB3DC` | `#1B5F87` | Pressed primary button |
| `onPrimaryFill` | **`#0F1419`** (adjusted) | `#FFFFFF` | Text and spinner on the primary button |
| `primaryContainer` | `#223644` | `#E6F0F6` | Active tab pill, selected chip or row, Owner badge, info banner |
| `alertText` | **`#F26B63`** (adjusted) | **`#C23A33`** (adjusted) | Error text, `dangerLink`, "Offline", alert icons |
| `alertFill` | `#E5534B` | **`#C23A33`** (adjusted) | Danger (filled) button background |
| `alertFillPressed` | `#EC6A63` | `#A8302A` | Pressed danger button |
| `onAlertFill` | **`#0F1419`** (adjusted) | `#FFFFFF` | Text on the danger button |
| `alertContainer` | `#36282E` | `#FCEEED` | Error banner background |
| `secureContainer` | `#213535` | `#EDF7F2` | Secure status banner background (later stage) |
| `soonText` / `soonContainer` | `#E2C28A` / `#33302A` | `#7A5A1E` / `#F6EEDD` | "Soon" pill (see Q1) |
| `thumb` | `#E8EDF2` | `#FFFFFF` | Switch thumb, slider thumb |
| `scrim` | `rgba(0, 0, 0, 0.6)` | `rgba(15, 20, 25, 0.4)` | Modal backdrop |

**State colours** (requirement section 1), used only to show a state:

| State | `state.*` (glow, track, fill, tinted tile; same in both themes) | `stateText.*` dark (icons, dots, status text) | `stateText.*` light |
| --- | --- | --- | --- |
| `lightOn` | `#F5B544` | `#F5B544` | `#8A5A00` |
| `cooling` | `#4FC3D9` | `#4FC3D9` | `#1B7286` |
| `heating` | `#F07A4A` | `#F07A4A` | `#B4461C` |
| `secure` | `#4CAF7D` | `#4CAF7D` | `#287A52` |
| `alert` | `#E5534B` | `#F26B63` | `#C23A33` |
| `deviceOff` | `#5A6573` | `#8A97A6` | `#5F6B78` |

- `stateContainer.*` is computed in `theme.ts` with the helper `mix(state, surface, a)` (a = 0.16 dark, 0.14 light) and rounded to hex. It is the on-state icon tile background.
- `glow.*` is a `boxShadow` string per state:
  - dark: `0px 0px 24px 0px rgba(R, G, B, 0.35)`
  - light: `0px 4px 16px 0px rgba(R, G, B, 0.30)`
  
  R, G and B are the `state.*` value. The strings are built in `theme.ts`.
- `elevation.card`: dark `undefined` (tonal surfaces only); light `0px 1px 3px 0px rgba(15, 20, 25, 0.08)`. `elevation.sheet`: dark `undefined`; light `0px -4px 24px 0px rgba(15, 20, 25, 0.16)`.
- Errors and destructive actions use `alertText`, `alertFill` and `alertContainer` (requirement section 1).

**Why light `surfaceRaised` is `#EEF2F6`.** In dark, raised is one step lighter than surface. In light, surface is already white, so raised is a cool tint one step *darker* than white, on the same blue-grey axis as `background`.
- It keeps `textSecondary` at 4.84:1 and `textPrimary` at 14.4:1.
- Against `background` it is nearly invisible (1.05:1), which is why the rule says raised sits only on surface.

### 2.2 Typography (Inter only)
`fontWeight` is never set anywhere (Android picks faces by family name, ADR 0010).

| Variant | Family | Size | Line height | Letter spacing | `maxFontSizeMultiplier` | Use |
| --- | --- | --- | --- | --- | --- | --- |
| `display` | `Inter_700Bold` | 28 | 34 | -0.3 | 1.3 | Screen titles, first name on Home, dial value |
| `title` | `Inter_600SemiBold` | 22 | 28 | -0.2 | 1.3 | Sheet titles, empty-state headings |
| `cardTitle` | `Inter_600SemiBold` | 18 | 24 | 0 | 1.4 | Card titles, section headings, stack header title |
| `body` | `Inter_400Regular` | 16 | 24 | 0 | 1.5 | Body text, inputs |
| `bodyStrong` | `Inter_600SemiBold` | 16 | 24 | 0 | 1.5 | Buttons, links, list row titles |
| `label` | `Inter_500Medium` | 14 | 20 | 0 | 1.5 | Field labels, hints, errors, descriptions, status lines |
| `caption` | `Inter_500Medium` | 12 | 16 | 0.2 | 1.3 | Tab labels |
| `captionStrong` | `Inter_600SemiBold` | 12 | 16 | 0.2 | 1.3 | Pills and badges |

Every variant also sets `includeFontPadding: false` (Android), so the line heights are exact.

**Font scaling policy.**
- All text goes through `AppText`, which sets `maxFontSizeMultiplier` from the variant, so text follows the phone's font size up to the cap. Inputs (`TextField`) use 1.5.
- Icons never scale (`allowFontScaling={false}`).
- Layout rules:
  - Containers use `minHeight`, never a fixed `height`.
  - Titles never use `numberOfLines`.
  - At `PixelRatio.getFontScale() > 1.3` the two Home nav cards stack vertically.

### 2.3 Fonts loaded at start-up (`src/theme/fonts.ts`)
```
FONT_MAP = {
  Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,   // @expo-google-fonts/inter/<weight> subpath imports
  MaterialSymbolsRounded: require('../../assets/fonts/MaterialSymbolsRounded-Outline.ttf'),
  MaterialSymbolsRoundedFilled: require('../../assets/fonts/MaterialSymbolsRounded-Filled.ttf'),
}
```
- `App.tsx` calls `useFonts(FONT_MAP)`. `fontsReady = loaded || error != null`. An error is logged in development, and the app goes on with the system font rather than hanging.
- Release builds pack these files into the APK and load them from there, offline.

### 2.4 Spacing, radii, sizes, opacity (`src/theme/tokens.ts`)
| Group | Tokens |
| --- | --- |
| `space` | `xs 4`, `sm 8`, `md 16`, `lg 24`, `xl 32`, `screen 16` (screen padding), `cardGap 12`; pill-only: `hair 2`, `pillX 12` |
| `radius` | `card 20`, `button 14`, `input 14`, `sheet 28`, `tile 12`, `pill 999` |
| `size` | `touch 48`, `icon 24`, `iconTile 40`, `iconTileLarge 56`, `dot 8`, `input 52`, `tabBar 64`, `tabPillWidth 64`, `tabPillHeight 32`, `sheetHandleWidth 32`, `sheetHandleHeight 4`, `sliderTrack 8`, `sliderThumb 28`, `dial 240`, `dialTickWidth 4`, `dialTickLength 14`, `navCardMin 132`, `deviceCardMin 148`, `listRowMin 72`, `row 56` (Home header row, Settings radio rows, Account detail rows), `splashLogo 96`, `textColumnMax 320` (ComingSoonView) |
| `border` | `hairline 1`, `focus 2` |
| `opacity` | `disabled 0.5` |

Skeleton bars take their height from the `lineHeight` of the text they stand for, and their width as a percentage string. That needs no extra tokens.

### 2.5 Theme object
```
type Scheme = 'dark' | 'light'
type ThemePreference = 'dark' | 'light' | 'system'
type StateKey = 'lightOn' | 'cooling' | 'heating' | 'secure' | 'alert' | 'deviceOff'
interface Theme {
  scheme: Scheme
  colors: Record<ColorToken, string>            // section 2.1 table
  state, stateText, stateContainer: Record<StateKey, string>
  glow: Record<StateKey, string>                 // boxShadow strings
  elevation: { card?: string; sheet?: string }
  type: Record<TypeVariant, TextStyle & { maxFontSizeMultiplier: number }>
  space, radius, size, border, opacity           // section 2.4, same object in both themes
}
```

### 2.6 Contrast check (WCAG 2.2 AA)
Ratios were computed from the hex values with the WCAG relative-luminance formula. Text needs 4.5:1. Large text, icons and component boundaries need 3:1.

`src/theme/contrast.ts` holds `contrastRatio(a, b)` and the list `CONTRAST_PAIRS` below. `__tests__/theme/contrast.test.ts` checks every pair in both themes, so a later palette change cannot quietly break one.

| Foreground on background | Dark | Light | Need | Result |
| --- | --- | --- | --- | --- |
| textPrimary on background / surface / surfaceRaised | 15.71 / 13.78 / 12.00 | 15.13 / 16.24 / 14.43 | 4.5 | pass |
| textSecondary on background / surface / surfaceRaised | 6.22 / 5.46 / 4.75 | 5.07 / 5.44 / 4.84 | 4.5 | pass |
| **primary (as given) as text** on surface | 5.79 | **4.41** | 4.5 | light fails, so text uses `primaryText` |
| primaryText on background / surface / surfaceRaised | 6.60 / 5.79 / 5.05 | 5.04 / 5.41 / 4.81 | 4.5 | pass |
| primaryText on primaryContainer (active tab, Owner badge) | 5.06 | 4.68 | 4.5 | pass |
| **white on primary (as given)** | 2.47 | **4.41** | 4.5 | fails in both, so the button is adjusted |
| onPrimaryFill on primaryFill (button) | `#0F1419` on `#4FA3D1`: **7.49** | white on `#22709E`: **5.41** | 4.5 | pass |
| onPrimaryFill on primaryFillPressed | 8.02 | 6.92 | 4.5 | pass |
| **alert (as given) as text** on surface | 4.38 | 3.70 | 4.5 | fails, so text uses `alertText` |
| alertText on background / surface / surfaceRaised | 6.22 / 5.46 / 4.75 | 4.96 / 5.32 / 4.73 | 4.5 | pass |
| onAlertFill on alertFill (danger button) | `#0F1419` on `#E5534B`: 5.00 | white on `#C23A33`: 5.32 | 4.5 | pass |
| onAlertFill on alertFillPressed | 6.00 | 6.73 | 4.5 | pass |
| textPrimary / alertText on alertContainer (error banner) | 11.89 / 4.71 | 14.37 / 4.71 | 4.5 | pass |
| textPrimary on primaryContainer (info banner) | 10.62 | 14.04 | 4.5 | pass |
| secure stateText on secureContainer (later banner) | 4.76 | 4.80 | 4.5 | pass |
| soonText on soonContainer | 7.71 | 5.50 | 4.5 | pass |
| stateText lightOn / cooling / heating / secure / alert on surfaceRaised (worst case) | 7.80 / 6.83 / 5.11 / 5.21 / 4.75 | 5.27 / 4.92 / 4.87 / 4.67 / 4.73 | 4.5 | pass |
| **deviceOff (as given) as icon** on surface | 2.74 | 5.93 | 3 | dark fails, so the foreground uses `stateText.deviceOff` (= textSecondary) |
| stateText.* on stateContainer.* (DeviceCard tile) | each at least 4.5 (lightOn dark 6.35, lightOn light 5.48) | | 3 (icons) | pass; test checks all twelve |
| outlineStrong (input border) on background / surface | 4.06 / 3.56 | 3.35 / 3.60 | 3 | pass (the given `outline` is 1.32 / 1.27, so it is decorative only) |
| primary (focus border, switch track, slider fill) on surface | 5.79 | 4.41 | 3 | pass |
| thumb on surface | 13.78 | n/a (light thumb shows by its own shadow and the track) | 3 | pass |

Adjustments in short:
- Dark primary and danger buttons use dark text.
- Light primary text and button fill use `#22709E`.
- Alert text is lighter in dark (`#F26B63`) and darker in light (`#C23A33`).
- State foregrounds in light use darker variants.
- `deviceOff` foregrounds use `textSecondary`.

The requirement's palette values are unchanged and still used for fills, tracks, glows and dots.

---

## 3. Theme runtime

### 3.1 Files
```
src/theme/
  palette.ts            hex values per scheme (the only file with colour literals besides theme.ts helpers)
  tokens.ts             space, radius, size, border, opacity, type
  theme.ts              buildTheme(scheme): Theme; mix(); rgba(); DARK_THEME, LIGHT_THEME (built once)
  fonts.ts              FONT_MAP
  iconGlyphs.ts         GENERATED by scripts/build-icon-font.py: ICON_GLYPHS, type IconName
  ThemeProvider.tsx     ThemeContext (default DARK_THEME), ThemeProvider, useTheme(), useThemePreference()
  makeStyles.ts         makeStyles(factory) -> hook returning memoised StyleSheet for the current theme
  navigationTheme.ts    toNavigationTheme(theme), stackScreenOptions(theme)
  contrast.ts           contrastRatio(), CONTRAST_PAIRS
  themePreferenceStorage.ts  readThemePreference(), writeThemePreference()
src/store/preferencesStore.ts  zustand: status, theme, saveFailed, bootstrap(), setTheme()
```

### 3.2 Preference storage and store
- `themePreferenceStorage.ts`:
  - File `new File(Paths.document, 'preferences.json')`.
  - Content `{ "v": 1, "theme": "dark" | "light" | "system" }`.
  - `readThemePreference(): Promise<ThemePreference>`: if the file does not exist, return `'dark'`. Otherwise `await file.text()` and validate with zod. Bad JSON, a wrong shape or a thrown error gives `'dark'`, plus a dev-only `console.warn`.
  - `writeThemePreference(pref): Promise<void>`: `if (!file.exists) file.create()`, then `await file.write(JSON.stringify({ v: 1, theme: pref }))`. Errors are rethrown.
- `preferencesStore` (zustand):
  - State: `status: 'booting' | 'ready'`, `theme: ThemePreference` (initial `'dark'`), `saveFailed: boolean`.
  - `bootstrap()`: `theme = await readThemePreference()`, then `status = 'ready'`. It never throws.
  - `setTheme(pref)`: set `theme` **at once** (every screen changes in the same render), then write. On failure set `saveFailed = true`; the choice still applies until the app closes. A later successful write clears it.
  - Not cleared on sign-out or server switch: it belongs to the phone, not the account.
- `bootstrapApp()` (existing) becomes `await Promise.all([usePreferencesStore.getState().bootstrap(), serversThenAuth()])`, where `serversThenAuth` is today's two steps in the same order. The existing keychain-order test is unchanged.

### 3.3 ThemeProvider
```
<ThemeProvider scheme?: Scheme>   // `scheme` forces a theme: tests, DesignPreview side-by-side
```
- `preference = usePreferencesStore(s => s.theme)`, `system = useColorScheme()`.
- `resolved = props.scheme ?? (preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference)`. Anything that is not `'light'` (null, `'unspecified'`) resolves to dark, the default.
- Effect, only in the root provider (no `scheme` prop): `Appearance.setColorScheme(preference === 'system' ? 'auto' : preference)`, guarded by `typeof Appearance.setColorScheme === 'function'`. Android then switches AppCompat night mode, so native `Alert` dialogs, the keyboard theme where supported, and the window background follow the app's theme. With `'auto'` the override is removed, and `useColorScheme()` reports the phone's setting again.
- Value: `useMemo(() => resolved === 'dark' ? DARK_THEME : LIGHT_THEME)`. The two theme objects are built once at module load, so switching never recreates styles beyond `makeStyles`' memo.
- `useTheme(): Theme`. `useThemePreference(): { preference, setPreference, saveFailed }`.

`makeStyles`:
```
export const makeStyles = <T extends StyleSheet.NamedStyles<T>>(factory: (t: Theme) => T) =>
  () => { const t = useTheme(); return useMemo(() => StyleSheet.create(factory(t)), [t]); };
```
Every component and screen declares `const useStyles = makeStyles(t => ({ ... }))` at module level, and `const styles = useStyles()` in the body.

### 3.4 App shell (`src/App.tsx`)
```
<SafeAreaProvider>
  <ThemeProvider>
    <QueryClientProvider>
      {ready
        ? <NavigationContainer theme={toNavigationTheme(theme)}><RootNavigator/></NavigationContainer>
        : <SplashScreen/>}
      <ThemedStatusBar/>          // expo-status-bar: style = scheme === 'dark' ? 'light' : 'dark'
    </QueryClientProvider>
  </ThemeProvider>
</SafeAreaProvider>
```
- `ready = fontsReady && preferencesStatus === 'ready'`. Until then `SplashScreen` shows (it uses no text, section 7.1). `RootNavigator` still shows the same splash during its own `booting` phase, so the user sees a single splash.
- The `AppState` foreground refetch and the `bootstrapApp()` call stay as they are.
- `toNavigationTheme(theme)` returns `{ dark, colors: { primary: primaryText, background, card: surface, text: textPrimary, border: outline, notification: alertText }, fonts: { regular: Inter_400Regular, medium: Inter_500Medium, bold: Inter_600SemiBold, heavy: Inter_700Bold } }`. In each font entry `fontWeight` is `'normal'`, because the family name already picks the weight.
- `stackScreenOptions(theme)` goes to every native stack's `screenOptions`:
  - `headerStyle: { backgroundColor: background }`
  - `headerTintColor: textPrimary`
  - `headerTitleStyle: { fontFamily: type.cardTitle.fontFamily, fontSize: type.cardTitle.fontSize }`
  - `headerShadowVisible: false`
  - `contentStyle: { backgroundColor: background }`
- **Status bar:** transparent (edge-to-edge); icon style follows the scheme.
- **Navigation bar:** transparent (edge-to-edge). The tab bar paints `surface` under it with `paddingBottom = insets.bottom`. Screens without the bar paint `background`. The button icons follow AppCompat night mode, which `Appearance.setColorScheme` sets. If a phone with 3-button navigation shows the wrong icon colour, that is a manual-check finding for V15. The fix (expo-navigation-bar) needs a rebuild and is under Later.

---

## 4. Components

Common rules for every component:
- Styles only from `makeStyles` and tokens. Text only through `AppText`, icons only through `Icon`.
- Every pressable has `minHeight` and `minWidth` of at least `size.touch` (48). `hitSlop` is not used.
- Pressed feedback: rows and cards change their background to `surfaceRaised` (on surface). Filled buttons use their `*Pressed` colour. Links get 0.7 opacity on their text.
- Disabled: `opacity.disabled` on the whole control, `accessibilityState.disabled`.
- All existing testIDs, accessibility labels, roles and hints stay unless the table says otherwise.

### 4.1 Primitives (new)
| Component | Props | Notes |
| --- | --- | --- |
| `AppText` (`src/components/AppText.tsx`) | `variant: TypeVariant = 'body'`, `color: TextColor = 'textPrimary'` (`textPrimary \| textSecondary \| primaryText \| alertText \| onPrimaryFill \| onAlertFill \| soonText` or `` `state.${StateKey}` `` mapped to `stateText`), plus `TextProps` without `style` font keys | Applies `type[variant]` and the colour, and sets `maxFontSizeMultiplier`. Accepts `style` for layout only (margins and alignment). The only file allowed to import `Text` from react-native besides `Icon` |
| `Icon` | `name: IconName`, `filled?: boolean`, `color?: TextColor \| 'state.*'` (default `textPrimary`) | Renders `<Text>` with family `MaterialSymbolsRounded` or `…Filled`, `fontSize: size.icon`, `lineHeight: size.icon`, `allowFontScaling={false}`, `accessible={false}`, `importantForAccessibility="no"`. Always 24 |
| `IconButton` | `icon`, `onPress`, `accessibilityLabel` (required), `variant: 'plain' \| 'tonal' = 'plain'`, `loading?`, `disabled?`, `testID?`, `filled?` | 48 × 48, `radius.pill`; tonal has a `surface` background (with `outline` border). Role `button`. Loading shows an `ActivityIndicator` in `primaryText` |
| `Toggle` | `value`, `onValueChange`, `accessibilityLabel`, `tone: 'primary' \| StateKey = 'primary'`, `disabled?`, `testID?` | Core `Switch` inside a 48 × 48 centred `View`. Track: on = `primary` (tone primary) or `stateText[tone]` (device tones; same as `state[tone]` in dark, a darker shade in light so it is 3:1 on the surface); off = `outlineStrong` (all tones). Exported `toggleTrackColors(theme, tone)` gives both. Thumb `thumb`. Role `switch`, `accessibilityState { checked, disabled }`. The only file allowed to import `Switch` |
| `Card` | `children`, `padded = true`, `style?` (layout only), `testID?`, `glow?: StateKey` | `surface`, `radius.card`, `border.hairline` `outline` border, `padding space.md`, `boxShadow elevation.card`. With `glow`, the border becomes `state[glow]` and `boxShadow` becomes `glow[glow]` |
| `SectionHeader` | `title` | `AppText cardTitle`, role `header`, `marginTop space.lg`, `marginBottom space.sm` |
| `IconTile` | `icon`, `tone: 'neutral' \| 'primary' \| StateKey`, `filled?`, `large?` | 40 × 40 (`large`: 56), `radius.tile`. Neutral: `surfaceRaised` with a `textSecondary` icon. Primary: `surfaceRaised` with a `primaryText` icon. State: `stateContainer` with a `stateText` icon. Decorative (not accessible) |
| `Pill` | `text`, `tone: 'soon' \| 'primary' \| 'neutral' \| 'outline'`, `testID?` | `captionStrong`, `radius.pill`, `paddingHorizontal space.pillX` (12), `paddingVertical space.hair` (2). Soon: soonText on soonContainer. Primary: primaryText on primaryContainer. Neutral: textSecondary on surfaceRaised. Outline: textPrimary, transparent, `outlineStrong` border. Not a focus stop |
| `Divider` | `inset?: number` (token) | `border.hairline` in `outline` |
| `Skeleton` | `variant: TypeVariant`, `width: \`${number}%\`` | `surfaceRaised` bar, `radius.tile`, height = that variant's `lineHeight` |

(`space.hair = 2` and `space.pillX = 12` are the only spacing tokens outside the requirement's 4/8/16/24/32 scale, and they are used only inside `Pill`.)

### 4.2 Icons used (exact Material Symbols names; the script fails if one is missing)
`home, meeting_room, auto_mode, settings, logout, group, person, chevron_right, videocam, sensor_door, notifications, info, error, verified_user, cloud_off, visibility, visibility_off, expand_more, check, dark_mode, light_mode, contrast, radio_button_checked, radio_button_unchecked, swap_horiz, dns, palette, lightbulb, ac_unit, local_fire_department, thermostat, add, remove, movie, bedtime, wb_sunny`

If one of these is missing from the codepoints file, these fallbacks are fixed in advance, so the developer does not need to choose: `auto_mode` → `schedule`, `contrast` → `brightness_medium`, `sensor_door` → `door_front`, `meeting_room` → `chair`.

**Icon font script** `scripts/build-icon-font.py` (Python 3, `fontTools` installed in a throwaway venv; the README section explains how):
1. Download, from a **pinned commit** of `google/material-design-icons`, `variablefont/MaterialSymbolsRounded[FILL,GRAD,opsz,wght].ttf` and its `.codepoints` file. The commit SHA is a constant in the script.
2. For FILL in (0, 1): `instancer.instantiateVariableFont(font, {"FILL": f, "wght": 400, "GRAD": 0, "opsz": 24})`, then subset to the listed codepoints with layout features dropped (no ligatures; the app uses codepoints).
3. Write `assets/fonts/MaterialSymbolsRounded-Outline.ttf` and `-Filled.ttf`, and `src/theme/iconGlyphs.ts`:
   ```
   // GENERATED by scripts/build-icon-font.py from google/material-design-icons@<sha>. Do not edit.
   export const ICON_GLYPHS = { home: 0xe88a, ... } as const;   // values come from the codepoints file
   export type IconName = keyof typeof ICON_GLYPHS;
   ```
4. Copy the Apache 2.0 licence text to `assets/fonts/LICENSE-material-symbols.txt`.
- The generated files are committed. The app does not need Python to build.

### 4.3 Existing components restyled (behaviour, testIDs and labels unchanged)
| Component | New look | Changes to props |
| --- | --- | --- |
| `PrimaryButton` | `variant='primary'`: `primaryFill` background, `onPrimaryFill` text (`bodyStrong`), `radius.button`, `minHeight 48`, `paddingHorizontal space.lg`, `alignSelf: 'stretch'`. `danger`: `alertFill` / `onAlertFill`. `link`: no fill, `primaryText`, `alignSelf: 'flex-start'`, `minHeight 48`, `minWidth 48`. `dangerLink`: as link in `alertText`. Spinner in the text colour | None. testID derivation unchanged |
| `SecondaryButton` (new) | Transparent, `border.hairline` `outlineStrong`, `radius.button`, `primaryText` `bodyStrong`, `minHeight 48`, stretch | Same props as `PrimaryButton` minus `variant`; same testID derivation (`button-<kebab title>`) |
| `TextField` | Label `label`/`textPrimary` above. Row: `surface` fill, `border.hairline` `outlineStrong`, `radius.input`, `minHeight size.input`. Focused: `border.focus` in `primary`. Error: `border.focus` in `alertText`. Input text `body`, placeholder `textSecondary`, `selectionColor`/`cursorColor` `primary`, `maxFontSizeMultiplier 1.5`. Hint or error below in `label` (textSecondary or alertText). Show/hide becomes an `IconButton` (`visibility` / `visibility_off`), with the labels unchanged ("Show {label}" / "Hide {label}") | Adds `onBlur` passthrough handling for the focus state; nothing else |
| `ErrorBanner` | `radius.tile`, `padding space.md`, row with an `Icon` (`error` in `alertText` for tone error, `info` in `primaryText` for tone info) then the message (`label`/`textPrimary`). Background `alertContainer` or `primaryContainer`, no border. The action is a `link` `PrimaryButton` below the message | None; roles and live regions unchanged |
| `CountryCodeSelect` | Closed: `body` text and an `expand_more` icon, right border `outlineStrong`, `minHeight 48`. Modal: `scrim` backdrop; panel `surface`, `radius.card`. Rows: `minHeight 48`, `body`; selected row `primaryContainer` with a `check` icon in `primaryText` | None |
| `BottomSheet` | Sheet `surface`, `radius.sheet` top corners, `boxShadow elevation.sheet`. Handle `outlineStrong` 32 × 4. Title `title`. Content padding `space.lg`, bottom `space.lg + insets.bottom`. Backdrop `scrim` | None |
| `RoleBadge` | `Pill`: owner `primary`, member `neutral`, you `outline` | None |
| `NavCard` | `Card` (pressable), `minHeight size.navCardMin`, `flex: 1`. Top row: `IconTile` (tone primary) on the left, `chevron_right` (textSecondary) on the right. Then title (`cardTitle`, `marginTop space.md`) and caption (`label`, textSecondary). Pressed: `surfaceRaised` background | **Adds** `icon: IconName` (required) |
| `RegistrationCard` | `Card`. Heading `cardTitle`. Row "Allow new accounts" (`body`) with `Toggle tone="primary"` (same testID, label and role). Description `label` textSecondary. Error banner inside | None |
| `FormScrollView` | Background `background`; `contentContainerStyle` gets `paddingBottom: insets.bottom + space.lg` | None |
| `ComingSoonCard` | **Removed.** It is replaced by `ListRow` + `Pill tone="soon"` on Home. Its test is replaced by a `ListRow` test | |

### 4.4 New components for today's screens
| Component | Props | Look and behaviour |
| --- | --- | --- |
| `ListGroup` | `children` | A `Card` with `padded={false}`; children separated by `Divider inset={size.iconTile + space.md * 2}` |
| `ListRow` | `title`, `subtitle?`, `icon?`, `iconTone?`, `trailing?: 'chevron' \| 'soon' \| ReactNode`, `onPress?`, `accessibilityLabel?`, `accessibilityHint?`, `testID?`, `disabled?` | `minHeight size.listRowMin`, `paddingHorizontal space.md`, `gap space.md`. `IconTile`, then a text column (`bodyStrong` title, `label` textSecondary subtitle), then the trailing part. Without `onPress` it is an accessible group (`accessible`, label `"{title}, {subtitle}[, coming soon]"`), and the 48 rule does not apply because it is not interactive. With `onPress`: role `button` |
| `StatusBanner` | `tone: 'neutral' \| 'secure' \| 'alert'`, `title`, `message`, `testID='status-banner'` | Neutral: `Card` with `IconTile` (`info`, neutral), `cardTitle` title, `label` textSecondary message. Secure: `secureContainer` background, `IconTile` (`verified_user`, secure, filled). Alert: `alertContainer`, `error`. `accessible`, label `"{title}. {message}"`; role `summary` for neutral and secure, `alert` for alert. **Only `neutral` is used in this stage** |
| `ServerCard` | `title`, `address`, `status: 'checking' \| 'connected' \| 'offline'`, `onSwitch`, `switchDisabled?` | `Card`, row: `IconTile` (`home`, primary), a text column, then the "Switch" link (`PrimaryButton variant="link"`, title "Switch", `accessibilityLabel="Switch server"`, **testID `button-switch-server`**). Column: title `cardTitle`; status line `label`: an 8 dp dot (`stateText.secure` connected, `stateText.alert` offline, `stateText.deviceOff` checking) followed by one `AppText` containing the text. Connected: "Connected · {address}" in textSecondary. Offline: "Offline" (alertText, nested span) + " · {address}" (textSecondary). Checking: "Checking · {address}". Status line `accessibilityLabel`: "Connected to server {address}" / "Offline. Can't reach server {address}" / "Checking server {address}". `testID="server-card"` |
| `ComingSoonView` | `icon`, `title`, `message`, `testID` | Centred column: `IconTile large` (tone primary), `title` heading (role header), `body` textSecondary message, max width 320 via `alignSelf: 'center'` and padding |
| `BottomNavBar` | `items: { key, label, icon, testID }[]`, `activeKey`, `onSelect(key)` | Container `surface`, top border `outline`, `minHeight size.tabBar`, `paddingBottom insets.bottom`, row of equal items, role `tablist`. Item: `Pressable` `flex 1`, `minHeight 48`, role `tab`, `accessibilityState { selected }`, label = item label. Inside: a 64 × 32 pill (`primaryContainer` when active, transparent otherwise) holding `Icon` (active: `filled`, primaryText; inactive: outlined, textSecondary), then the label (`caption`, primaryText when active, textSecondary otherwise, `marginTop space.xs`). `MainTabBar` adapts `BottomTabBarProps` to it (emits `tabPress`, then navigates) |

### 4.5 Device components (built now, shown only in the design preview)
| Component | Props | Look, behaviour, accessibility |
| --- | --- | --- |
| `DeviceCard` | `name`, `icon`, `kind: 'lightOn' \| 'cooling' \| 'heating' \| 'secure' \| 'alert'`, `on`, `status` (for example "On · 60%"), `onToggle(next)`, `disabled?`, `testID?` | `Card` with `glow={on ? kind : undefined}`, `minHeight size.deviceCardMin`, `flex: 1`. Top row: `IconTile tone={on ? kind : 'neutral'} filled={on}` and, on the right, `Toggle tone={kind}` (label = `name`, testID `${testID}-toggle`). Then `name` (`cardTitle`, `numberOfLines 2`) and `status` (`label`; on: `stateText[kind]`, off: textSecondary). **Glow:** `boxShadow: glow[kind]` plus a 1 dp `state[kind]` border. `boxShadow` needs the New Architecture (on) and Android 9+. On Android 7 and 8 (minSdk 24) the border and tinted tile still show the on state, so the state never depends on the glow alone. Coloured `elevation`/`shadowColor` was rejected: Android draws it as an offset drop shadow, not a halo, and it too is API 28+ only. The card body is not a button (the toggle is the control) |
| `SceneChip` | `label`, `icon`, `selected`, `onPress`, `testID?` | `minHeight 48`, `radius.pill`, `paddingHorizontal space.md`, `gap space.sm`. Selected: `primaryContainer`, icon filled primaryText, label `bodyStrong` primaryText. Unselected: `surface`, `outline` border, textPrimary. Role `button`, `accessibilityState { selected }` |
| `RoomTabs` | `rooms: { id, label }[]`, `selectedId`, `onSelect(id)` | Horizontal `ScrollView`, `gap space.sm`. Each tab is like `SceneChip` without an icon. Role `tab`, `selected` state; container role `tablist` |
| `BrightnessSlider` | `value: number` (0 to 100), `onChange(v)`, `onChangeEnd?(v)`, `accessibilityLabel` (for example "Brightness"), `disabled?` | Row: `light_mode` icon, track, value text (`label`, "60%"). Container `minHeight 48`. Track `size.sliderTrack`, `radius.pill`, `surfaceRaised`. Fill `state.lightOn`. Thumb `size.sliderThumb` circle in `thumb` with a 2 dp `state.lightOn` border. Gesture: `PanResponder` on the container; `value = round(clamp((x - trackX) / trackWidth) * 100)`; `onChangeEnd` on release. Accessibility: role `adjustable`, `accessibilityValue { min 0, max 100, now, text: "{v} percent" }`, `accessibilityActions` increment and decrement (step 10) |
| `ThermostatDial` | `value` (°C), `min = 10`, `max = 32`, `step = 0.5`, `mode: 'heating' \| 'cooling' \| 'off'`, `onChange(v)`, `accessibilityLabel` | A `size.dial` square. A ring of 45 ticks, each a `View` of `dialTickWidth × dialTickLength`, rotated by `-135° + i × 6°` about the centre (270° sweep). Ticks at or below the value are `state.heating`, `state.cooling` or `state.deviceOff`; the rest are `outline`. Centre: value "21.5°" (`display`), mode text ("Heating", "Cooling", "Off") in `stateText`. Under the dial: `IconButton` `remove` ("Lower temperature") and `add` ("Raise temperature"). Drag: `PanResponder` angle → value, snapped to `step`. Accessibility: role `adjustable`, value text "{v} degrees, {mode}", increment and decrement actions |

No new native modules: `PanResponder`, `View` transforms and core `Switch` only. SVG arcs and reanimated were rejected because they need native modules (rebuild), and 45 views and a pan responder are smooth enough for a control that is not on a real screen yet.

---

## 5. Navigation

### 5.1 Structure (ADR 0011)
| Phase | Stack | Screens |
| --- | --- | --- |
| booting | none | `SplashScreen` |
| noServer | ServerSetupStack (unchanged) | `ServerSetup` |
| signedOut | AuthStack (unchanged) | `Login`, `Register`, `ChangeServer` |
| signedIn | AppStack | **`Main`** (tabs, `headerShown: false`), `SwitchServer`, `Members`, `Account`. ~~`DesignPreview` (only when `__DEV__`)~~ **Superseded (2026-12-16):** removed, section 14.4 |

`MainTabs` (`createBottomTabNavigator<MainTabParamList>()`):
- `tabBar={props => <MainTabBar {...props}/>}`
- `screenOptions={{ headerShown: false }}`
- `backBehavior="firstRoute"`

| Tab route | Component | Label | Icon | testID |
| --- | --- | --- | --- | --- |
| `Home` | `DashboardScreen` (file name kept) | Home | `home` | `tab-home` |
| `Rooms` | `RoomsScreen` | Rooms | `meeting_room` | `tab-rooms` |
| `Automations` | `AutomationsScreen` | Automations | `auto_mode` | `tab-automations` |
| `Settings` | `SettingsScreen` | Settings | `settings` | `tab-settings` |

`src/navigation/types.ts`:
```
MainTabParamList = { Home: undefined; Rooms: undefined; Automations: undefined; Settings: undefined }
AppStackParamList = { Main: NavigatorScreenParams<MainTabParamList>; SwitchServer: undefined; Members: undefined;
                      Account: undefined; DesignPreview: undefined }
HomeTabProps<T> = CompositeScreenProps<BottomTabScreenProps<MainTabParamList, T>, NativeStackScreenProps<AppStackParamList>>
```
- `Dashboard` disappears as a route name.
- Every native stack uses `stackScreenOptions(theme)`. The existing titles stay: "Sign in", "Create account", "Change server", "Switch server", "Members", "Account". The new one is "Design preview".
- **Superseded (2026-12-16):** ~~`DesignPreview` is registered as `__DEV__ ? require('../screens/DesignPreviewScreen').default : null`, and the screen is added only when that is not null. Production Metro constant-folds `__DEV__`, so the module is not bundled.~~ There is no DesignPreview route (section 14.4).

### 5.2 Where screens open
| From | Action | Opens |
| --- | --- | --- |
| Home server card "Switch" | `navigation.navigate('SwitchServer')` | SwitchServer over the tabs |
| ~~Home "Members" / "Account" cards~~ (Superseded 2026-12-17: removed, section 15) | ~~`navigate('Members' / 'Account')`~~ | ~~Over the tabs; Back returns to Home~~ |
| Settings rows Account, Members, Switch server (~~Design preview~~, removed 2026-12-16) | same navigate calls | Over the tabs; Back returns to Settings |
| Account "Go to Members" | `navigate('Members')` | Unchanged |
| Login "Change server" | unchanged | ChangeServer |

### 5.3 Selectors that must stay stable
Kept exactly: `button-switch-server` (now on the server card), ~~`card-members`, `card-account`~~ (Superseded 2026-12-17: removed with the cards; use `tab-settings` then `settings-members` / `settings-account`, section 15), `button-change-server`, `button-register-my-server`, `input-*` (derived from labels), `button-sign-in`, `button-create-account`, `switch-registration`, `member-*`, `button-make-owner-*`, `button-step-down-*`, `button-delete-account-*`, `button-delete-my-account`, `button-confirm-delete-account`, `button-go-to-members`, `screen-members`, `screen-account`, `dashboard-scroll`, `server-row-*`, `register-closed`, `registration-card`.

Also kept: the accessibility label **"Logout"** (now the icon button's label, testID `button-logout`), the alert texts "Log out?" and "Log out", "Loading Smart Home", "Loading your home", "Loading members", "Country code, …", and "Server: {address}" on **Login**.

What changes for Maestro and tests (section 10, task V15):
- The Home marker `Welcome, .*` becomes `Good (morning|afternoon|evening).*`.
- The Dashboard line "Server: {address}" becomes "Connected · {address}".
- "Coming soon" ×3 becomes "Soon" ×3.

---

## 6. Enforcing the rules

### 6.1 ESLint (`eslint.config.js`, one new block)
`files: ['src/screens/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}', 'src/navigation/**/*.{ts,tsx}', 'src/App.tsx']`. `src/theme/**` is outside the block.

`no-restricted-syntax` (error), with these selectors and messages:
1. `Literal[value=/^#[0-9a-fA-F]{3,8}$/]`: "Use a theme colour (theme.colors / state), not a hex literal."
2. `Literal[value=/^(rgb|rgba|hsl|hsla)\(/i]` and `TemplateElement[value.raw=/(#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\()/i]`: same message.
3. `Property[key.name=/[cC]olor$/] > Literal[raw=/^['"]/]:not([value='transparent'])`: "Colours come from the theme."
4. `JSXAttribute[name.name=/([cC]olor|^colors)$/] Literal[raw=/^['"]/]:not([value='transparent'])`: same. This covers `color="…"`, `trackColor={{…}}` and `colors={[…]}`.
5. `Property[key.name=/^(fontSize|lineHeight|letterSpacing|margin(Top|Bottom|Left|Right|Start|End|Horizontal|Vertical)?|padding(Top|Bottom|Left|Right|Start|End|Horizontal|Vertical)?|gap|rowGap|columnGap|border(Top|Bottom|Left|Right)?Width|border(TopLeft|TopRight|BottomLeft|BottomRight)?Radius|width|height|min(Width|Height)|max(Width|Height)|top|bottom|left|right|start|end|elevation|opacity)$/] > Literal[raw=/^[0-9.]/]:not([value=0])`: "Use a token from theme.space / radius / size / type." Also the same property list `> UnaryExpression[operator='-'] > Literal`.
6. `Property[key.name=/^(fontWeight|fontFamily)$/]`: "Use AppText variants; Inter weights are separate families."
7. `JSXAttribute[name.name='hitSlop']`: "Make the target 48 × 48 instead of using hitSlop."

`no-restricted-imports` (error): `react-native` import names `Text`, `TextInput`, `Switch`, `StatusBar`, with the message "Use AppText / TextField / Toggle / ThemedStatusBar."
Per-file exceptions in a later block:
- `AppText.tsx`, `Icon.tsx`: `Text`
- `TextField.tsx`, `FormScrollView.tsx`: `TextInput`
- `Toggle.tsx`: `Switch`
- `App.tsx`: none needed (it uses expo-status-bar)

Percent strings (`'70%'`), `flex`, `aspectRatio`, `zIndex`, `0` and token references are allowed.

**Migration switch.** V4 adds the block with an `ignores` list naming every not-yet-restyled file. Each later task removes its files from the list. V14 asserts the list is empty and deletes it.

### 6.2 Jest design-rule tests
- `__tests__/designRules/eslintRules.test.ts`: runs ESLint programmatically (`new ESLint({ cwd })`, `lintText(code, { filePath: 'src/screens/__fixture__.tsx' })`). Each forbidden pattern (one snippet per selector above) gives an error; a token-only snippet gives none. This protects the rule itself.
- `__tests__/theme/contrast.test.ts`: every `CONTRAST_PAIRS` entry in both themes meets its minimum. Typography tokens equal section 2.2 (sizes 28/22/18/16/14/12 exactly).
- `__tests__/designRules/screens.test.tsx`: renders each screen state below, inside `ThemeProvider scheme="dark"` and again with `scheme="light"`, with fixture data and mocked APIs. Three helpers run on each render (in `__tests__/designRules/helpers.ts`):
  - `assertTouchTargets(root)`: covers every host node whose `accessibilityRole`/`role` is in {button, link, tab, radio, switch, checkbox, adjustable, togglebutton, menuitem}, or that has an `onClick` handler (Pressable's host view), or that is a `TextInput`. Its flattened style must have (`minHeight` or `height`) ≥ 48 and (`minWidth` or `width`) ≥ 48, or `flex ≥ 1`, or `alignSelf: 'stretch'`, or be an absolute-fill backdrop. A core `Switch` host is checked through its parent (the `Toggle` wrapper).
  - `assertAtMostOnePrimary(root, theme)`: counts host nodes with role `button` whose flattened `backgroundColor` is `primaryFill` or `alertFill`. At most 1 outside modals, and at most 1 inside each visible `Modal` subtree. A danger filled button counts as the primary action of its surface.
  - `assertInterOnly(root)`: every host `Text` has a `fontFamily` from the four Inter families or the two icon families.
  
  Screen states covered: Server (firstRun; switch with two saved servers), Login (with notice), Register (form; closed), Home (owner connected; member; offline with banner; loading), Rooms, Automations, Settings (owner, dev), Members (list with actions), Account (member; last owner; sheet open), Splash. **DesignPreview is exempt** (it is a catalogue).

---

## 7. Screens
Common: screens use `background`. Tab screens use `SafeAreaView edges={['top']}` and `padding space.screen`. Stack screens sit under the themed native header, with bottom padding `insets.bottom + space.lg`. Vertical rhythm: `gap space.cardGap` between cards, `SectionHeader` before groups.

### 7.1 Splash (`SplashScreen.tsx`)
- `background` fill, centred: `Image` `assets/splash-icon.png` at `size.splashLogo` square, then `ActivityIndicator` (large, `primary`) `marginTop space.lg`.
- Container `accessible`, `accessibilityLabel="Loading Smart Home"` (unchanged).
- No visible text: the splash also shows before Inter is loaded.

### 7.2 Home (Dashboard), per the mockup
`ScrollView testID="dashboard-scroll"`, `RefreshControl` (`colors={[primary]}`, `progressBackgroundColor={surface}`, label "Pull to refresh") refetching `['me']` (unchanged). The focus refetch is unchanged and still reacts to the tab screen's `focus` event. Content, top to bottom:

1. **Header row** (`minHeight 56`, row, `alignItems: 'flex-start'`):
   - Left, a `View` with `accessible`, `accessibilityRole="header"`, and label `"{greeting}, {firstName}"` (or `"{greeting}"` without a name):
     - `AppText body textSecondary`: "Good morning," / "Good afternoon," / "Good evening,"
     - `AppText display`: first name = `user.name.trim().split(/\s+/)[0]`
     - While `me` is pending without data: the greeting line plus `Skeleton display 40%`, wrapped with `accessibilityLabel="Loading your home"` and `busy` (label unchanged).
     - If `me` failed without data: the greeting line only, without the comma ("Good evening").
   - Right: `IconButton variant="tonal" icon="logout" accessibilityLabel="Logout" testID="button-logout"`, `loading` while logging out. It opens the same Alert as today: "Log out?" / "You will need to sign in again." / Cancel / Log out (destructive). The flow is unchanged (best-effort `/auth/logout`, then `signOut()`).
   - `greetingFor(date)` in `src/home/greeting.ts`: hours 05:00 to 11:59 morning, 12:00 to 16:59 afternoon, otherwise evening (phone local time). It is computed on every render, so it updates on refocus and refresh.
2. **ServerCard** (section 4.4):
   - Title: `me.home.name ?? activeServer.homeName ?? 'Your home server'`. Address: `displayAddress(activeServer.baseUrl)`.
   - Status:
     - `offline` when the `['me']` query's latest error is a `NetworkError` (`isError && error instanceof NetworkError`, even if cached data exists).
     - `connected` when it has data and its last fetch succeeded (`isSuccess`), or when the last error was an `ApiError` (the server answered).
     - `checking` while it is pending without data.
   - `onSwitch` navigates to `SwitchServer`.
3. **Offline ErrorBanner** (unchanged behaviour): when `isError && !data`, "Can't reach your home server" (network) or the generic message, with Retry.
4. **StatusBanner tone="neutral"**: title "No devices yet", message "Add cameras and sensors to monitor your home." Accessibility label "No devices yet. Add cameras and sensors to monitor your home." The secure state ("Home is secure" / "No new alerts", `secure` colours) is **not** shown in this stage.
5. **Superseded (2026-12-17, requirement 6b): this section is removed from Home (section 15). Members and Account open from Settings.** ~~**SectionHeader "Your home"** and a row (`gap space.cardGap`) with these cards, shown when `data || isError` (unchanged rule):~~
   - `NavCard` **Members** (owners only): icon `group`, caption "Manage people and registration", hint "Opens the list of people in this home", testID `card-members`.
   - `NavCard` **Account**: icon `person`, caption "Your details and account", testID `card-account`.
   - A single card (member) takes the full width. At font scale > 1.3 the row becomes a column.
6. **SectionHeader "Security"** and a `ListGroup` with three non-pressable `ListRow`s, each with `trailing="soon"` (Pill "Soon") and a neutral `IconTile`:
   - Cameras / "Live view and recordings" / `videocam`
   - Door sensors / "Open and close status" / `sensor_door`
   - Recent alerts / "Activity from your devices" / `notifications`
   - Row accessibility label: "Cameras, Live view and recordings, coming soon" (and so on).
7. Bottom spacing `space.lg`. The tab bar is drawn by the navigator.

Strings that change from design 001/002 on this screen, as the requirement and mockup ask:
- "Welcome, {name}" becomes the greeting and first name.
- "Server: {address}" becomes "Connected · {address}" (the accessibility label "Connected to server {address}" is kept).
- The "Logout" link becomes the icon button with the same label.
- "Switch server" link text becomes "Switch" (same label and testID).
- "Coming soon" becomes the "Soon" pill plus descriptions.

Everything else is unchanged.

### 7.3 Rooms and Automations
- `SafeAreaView`. Title `AppText display` (role header): "Rooms" / "Automations".
- Then `ComingSoonView`, centred in the remaining space:
  - Rooms: icon `meeting_room`, title "Rooms are coming soon", message "Soon you'll be able to group cameras and sensors by room." testID `screen-rooms`.
  - Automations: icon `auto_mode`, title "Automations are coming soon", message "Soon you'll be able to choose what happens when a camera or sensor notices something." testID `screen-automations`.
- No buttons.

### 7.4 Settings (`SettingsScreen.tsx`, testID `screen-settings`)
`ScrollView`, title "Settings" (`display`, header). Then:
1. `SectionHeader "Appearance"`. A `ListGroup` with `accessibilityRole="radiogroup"`, label "Theme". Three rows (`minHeight 56`, pressable, role `radio`, `accessibilityState { checked }`):

   | Row | Icon | testID |
   | --- | --- | --- |
   | Dark | `dark_mode` | `theme-option-dark` |
   | Light | `light_mode` | `theme-option-light` |
   | Use device setting | `contrast` | `theme-option-system` |

   - Trailing: `radio_button_checked` (filled, primaryText) or `radio_button_unchecked` (textSecondary).
   - Tap: `setPreference(value)`. The whole app re-themes at once.
   - Under the group, `label` textSecondary: "Use device setting follows your phone's dark mode."
   - If `saveFailed`: `label` alertText: "Couldn't save your choice on this phone. It applies until you close the app."
2. `SectionHeader "Your home"`. A `ListGroup` of pressable `ListRow`s with a `chevron`:

   | Row | Subtitle | Icon | Shown | testID | Opens |
   | --- | --- | --- | --- | --- | --- |
   | Account | "Your details and account" | `person` | always | `settings-account` | Account |
   | Members | "Manage people and registration" | `group` | `me.home.role === 'owner'` | `settings-members` | Members |
   | Switch server | `displayAddress(activeServer.baseUrl)` | `swap_horiz` | always | `settings-switch-server` | SwitchServer |
3. **Superseded (2026-12-16, requirement 6a):** ~~Development builds only (`__DEV__`): `SectionHeader "Developer"`, row "Design preview" / "Components in both themes", icon `palette`, testID `settings-design-preview`.~~ Settings has no Developer section (section 14.4).

No primary button on this screen.

### 7.5 Server (`ServerScreen.tsx`, all three modes)
Behaviour, strings, errors and testIDs are unchanged (design 001, 8.5). Layout:
- `FormScrollView`, padding `space.screen`.
- Heading `display` ("Connect your Smart Home server" / "Choose a server"). Intro `body` textSecondary.
- **Saved servers**: a `SectionHeader` (`cardTitle`). Then a `ListGroup` of pressable `ListRow`s:
  - icon `dns`
  - title = name, subtitle = address, `testID server-row-{id}`, labels unchanged
  - trailing: `Pill tone="primary"` "Current" for the active server, or a small `ActivityIndicator` (primaryText) with `label` "Checking..." while that row is being checked
- List error: `AppText label alertText` with the alert role and live region (unchanged).
- `TextField` "Server address". `PrimaryButton` "Register my server" (the only primary button).

### 7.6 Login
- `FormScrollView`, padding `space.screen`, centred vertically (unchanged).
- "Welcome back" `display`.
- The server line keeps the **text "Server: {address}"** (`label` textSecondary) and the link "Change server" (`button-change-server`).
- Banners: `ErrorBanner` (notice tone unchanged).
- Email and Password `TextField`s.
- `PrimaryButton` "Sign in", then **`SecondaryButton`** "Create an account". The testID is unchanged (`button-create-an-account`), and e2e taps the text.

### 7.7 Register
- Form: "Create your account" `display`. Fields unchanged, with the `CountryCodeSelect` restyled. `PrimaryButton` "Create account" (`button-create-account`). The link "I already have an account" is unchanged.
- Closed panel (`register-closed`): heading `display`, text `body` textSecondary, `PrimaryButton` "Try again", `SecondaryButton` "Back to sign in".

### 7.8 Members (`screen-members`)
Behaviour and strings unchanged (design 002, 8.6 and 8.10). Layout:
- `ScrollView` padding `space.screen`, bottom inset.
- `RegistrationCard`.
- `SectionHeader` "People in this home ({n})".
- One `Card` per person (`member-{id}`), `gap space.cardGap`:
  - Name row: `cardTitle` name, `RoleBadge you`, spacer, `RoleBadge role` (`member-role-{id}`). The accessible label is unchanged.
  - Email `label` textSecondary.
  - Actions: a wrapping row of `link` / `dangerLink` `PrimaryButton`s (`columnGap space.lg`).
  - Caption `label` textSecondary.
  - Working spinner `primaryText`.
- Skeleton: three `Card`s with `Skeleton cardTitle 55%` and `Skeleton label 40%` (label "Loading members" unchanged).
- Only-you hint `label` textSecondary.

### 7.9 Account (`screen-account`)
Behaviour and strings unchanged (design 002, 8.8). Layout:
- **Details**: a `ListGroup` with `Detail` rows (`minHeight 56`, `paddingHorizontal space.md`). Each row: label (`label` textSecondary) over value (`body`), separated by `Divider`. Accessible labels unchanged.
- **Delete my account** section: `SectionHeader` and body text (`body` textSecondary).
  - `PrimaryButton variant="danger"` "Delete my account" (the only filled button on the screen), or
  - for the last owner, the explanation text and the "Go to Members" link.
- **Sheet**: `BottomSheet` with its text, `ErrorBanner`, `TextField` "Password", `PrimaryButton danger` "Delete my account" and link "Cancel". Unchanged testIDs.

### 7.10 Design preview (development only, `DesignPreviewScreen.tsx`, testID `screen-design-preview`)
**Superseded (2026-12-16, requirement 6a): the screen is deleted (section 14.4). Kept below only for the history of V13.**
- At the top, a `RoomTabs`-style switcher "Dark" / "Light" (local state). The content below is wrapped in `<ThemeProvider scheme={chosen}>`, so the preview can show either theme without changing the saved choice.
- Sections (each a `SectionHeader`):
  1. Colours: swatches of every colour token, with name and hex.
  2. Type: one line per variant with its size.
  3. Buttons: one primary, then secondary, link, danger, dangerLink, disabled and loading.
  4. IconButton plain and tonal.
  5. TextField: empty, with hint, with error, focused, secure.
  6. ErrorBanner error and info.
  7. StatusBanner neutral, secure and alert.
  8. ServerCard: checking, connected and offline.
  9. NavCard pair.
  10. ListGroup with a Soon row and a chevron row.
  11. Pills and RoleBadges.
  12. DeviceCard grid (2 columns): Ceiling light (lightOn, on, "On · 60%"), Bedroom AC (cooling, on, "Cooling to 22°"), Heater (heating, off, "Off"), Front door (secure, on, "Locked"), Back door (alert, on, "Open").
  13. SceneChip row: Movie / `movie`, Good night / `bedtime`, Morning / `wb_sunny`.
  14. RoomTabs: All, Living room, Bedroom, Kitchen.
  15. BrightnessSlider ("Brightness").
  16. ThermostatDial (21.5, heating).
  17. A button that opens a demo `BottomSheet`.
  18. BottomNavBar (static, Home active).
- All demo state is local. No API calls.

### 7.11 New strings (in `src/ui/messages.ts`; the existing message modules are unchanged)
Greeting `Good morning` / `Good afternoon` / `Good evening`; `Your home server`; `Connected` / `Offline` / `Checking`; labels `Connected to server {a}` / `Offline. Can't reach server {a}` / `Checking server {a}`; `Switch` (label `Switch server`); `No devices yet`; `Add cameras and sensors to monitor your home.`; `Security`; row titles and subtitles from 7.2; `Soon`; `{title}, {subtitle}, coming soon`; tab labels; the 7.3 texts; the Settings texts in 7.4; `Design preview` / `Components in both themes` / `Developer`.

---

## 8. Security notes
- No API, token, server URL or credential handling changes. The theme file holds only `{ v, theme }`: no personal data, not in the keychain (ADR 0009).
- Fonts and icons are bundled. The app never fetches fonts or icons from the network, so it works offline, and Google Fonts never sees the household's IP address.
- ~~The design preview is not registered (and not bundled) in release builds (`__DEV__` is constant-folded).~~ Superseded (2026-12-16): the design preview no longer exists (section 14.4).
- The server card shows `displayAddress`, which keeps `http://` visible (design 001 decision: the user can see an unencrypted connection). See Q2.
- "Offline" is shown only from the app's own `/me` attempts. No new endpoint is called and the home is not probed.
- The neutral status banner never claims the home is secure without sensors (requirement 6, and the user's explicit choice).
- The icon-font script downloads from a pinned commit over HTTPS. It is a developer tool only, not part of the app.

---

## 9. Failure cases
| Case | Behaviour |
| --- | --- |
| `preferences.json` missing (first run) | Dark theme |
| `preferences.json` corrupt or unreadable | Dark theme. Dev warning. The next choice overwrites the file |
| Writing the preference fails | The choice applies at once and stays until the app closes. Settings shows the save-failed text. Nothing else is affected |
| A font fails to load (`useFonts` error) | Dev log. The app continues with the system font rather than hanging on the splash. Icons would show as missing glyphs, so it is reported to the developer and covered by the font task's manual check |
| Phone dark mode changes while "Use device setting" is chosen | `useColorScheme` updates; every screen re-themes live (the activity handles `uiMode` without restarting) |
| Phone dark mode changes while Dark or Light is chosen | Nothing changes (app-level override) |
| Android 7 or 8 (API 24 to 27) | No `boxShadow` glow and no light-theme card shadow. The DeviceCard border and tinted tile still show the state. Cards keep their outline border |
| Large font size (up to 200%) | Text grows up to each variant's cap. Nav cards stack at > 1.3. Tab labels are capped at 1.3 so the bar keeps its shape |
| Server unreachable on Home | Server card "Offline" in alertText. If there is no cached data, the offline banner with Retry. Cards still render (unchanged rule) |
| `/me` returns 500 | Server card "Connected" (the server answered). Generic banner if there is no data (unchanged) |
| Back pressed on Rooms, Automations or Settings | Goes to Home. Back on Home leaves the app (`backBehavior: 'firstRoute'`) |
| Signed out while on Settings (a 401 from any request) | The phase changes to signedOut, Login shows (unchanged). The theme stays |
| White native window at cold start in dark mode | Known. It is the native splash colour; fixing it needs a rebuild (Later, Q3) |
| Icon name missing from the codepoints file | The script fails at build time; fallbacks are listed in 4.2 |

---

## 10. Test plan headings

### Unit and component (Jest)
1. **Theme tokens**: palette values equal the requirement; typography sizes and line heights (2.2); `mix()` and `rgba()` helpers; `buildTheme` gives distinct dark and light objects; every `CONTRAST_PAIRS` entry passes (2.6).
2. **Preference storage and store** (`__mocks__/expo-file-system.js`, an in-memory `File`): missing file gives dark; corrupt JSON gives dark; round trip of each value; `setTheme` updates state before the write resolves; write failure sets `saveFailed` and keeps the choice; `bootstrap` never throws.
3. **ThemeProvider**: default context is dark without a provider; preference `light` resolves light; `system` follows a mocked `useColorScheme` (`light`, `dark`, `null` gives dark); `scheme` prop overrides; `Appearance.setColorScheme` is called with `dark`, `light` or `auto` in the root provider only.
4. **App shell** (`__mocks__/expo-font.js`: `useFonts` returns a controllable tuple): splash until fonts are loaded and the preferences are ready; continues when `useFonts` returns an error; StatusBar style follows the scheme; existing AppState tests still pass.
5. **Primitives**: `AppText` applies the variant, colour and `maxFontSizeMultiplier`; `Icon` renders the codepoint with `allowFontScaling={false}` and is hidden from accessibility; `IconButton` is 48 × 48 with its label; `Toggle` role, state and tone colours; `Pill`, `Skeleton`.
6. **Restyled components**: the existing tests stay, with colour assertions changed to tokens (for example the danger button uses `alertFill`/`onAlertFill`, the info banner uses `primaryContainer`, the Owner badge uses `primaryText`). New: `SecondaryButton` derived testID; `TextField` focus border, error border, show/hide icon button with the same labels; `NavCard` renders its icon.
7. **New components**: `ListRow` (pressable and static labels, Soon trailing); `StatusBanner` tones and label; `ServerCard` three states, labels, Switch testID and label; `BottomNavBar` roles, selected state, `onSelect`; `ComingSoonView`.
8. **Device components**: `DeviceCard` glow style present only when on, border colour per kind, toggle label and state; `SceneChip` selected state; `RoomTabs` roles; `BrightnessSlider` accessibility value and increment/decrement actions (clamped 0 to 100), pan math (pure function `valueFromX` unit-tested); `ThermostatDial` step snapping, min/max clamp, `valueFromAngle` unit-tested, +/- buttons, accessibility value text.
9. **Greeting**: `greetingFor` boundaries 04:59, 05:00, 11:59, 12:00, 16:59, 17:00, 23:59.
10. **Home (DashboardScreen)**: the header label "Good …, Asha" for "Asha Rao"; loading skeleton label; failed-without-data header; server card status from the query (connected seeded, offline on NetworkError with cached data, checking); `button-switch-server` opens SwitchServer; neutral banner text; Members card only for owners; Account card always; three Soon rows with the labels; Logout icon button flow (the existing four logout tests, with `getByRole('button', { name: 'Logout' })` unchanged); pull to refresh; refetch on focus.
11. **Navigation**: the four phases as before; signed-in shows the tab bar with four tabs and Home selected; each tab press shows its screen; Members and Account open over the tabs and the tab bar is absent there; Back from Settings goes to Home; DesignPreview is registered only when `__DEV__`.
12. **Settings**: three radio options with checked state; tapping changes the theme (rendered colours change at once); save-failed text; Members row only for owners; rows navigate; dev row present in dev.
13. **Rooms and Automations**: texts and testIDs.
14. **Restyled screens** (Server, Login, Register, Members, Account): every existing test passes. Updates only for removed text ("Welcome, …", "Server: …" on Dashboard, "Coming soon") and colour assertions.
15. **Design rules** (6.2): ESLint rule fixtures; touch targets, one primary and Inter-only across all listed screen states in both themes.

### E2E (Maestro), task V15
Selector updates (exact):

| File | Line(s) | Old | New |
| --- | --- | --- | --- |
| `subflows/open-app-raw.yaml` | 10, 18 | `Welcome, .*` (inside the alternation) | `Good (morning\|afternoon\|evening).*` |
| `subflows/open-app.yaml` | 8 | `Welcome back\|Welcome, .*` | `Welcome back\|Good (morning\|afternoon\|evening).*` |
| `subflows/launch-clean.yaml` | 11 | `Welcome, .*` | `Good (morning\|afternoon\|evening).*` |
| `subflows/sign-in.yaml` | 15 | `Welcome, .*` | `Good (morning\|afternoon\|evening).*` |
| `subflows/register.yaml` | 17 | `Welcome, ${NAME}` | `Good (morning\|afternoon\|evening), ${NAME.split(' ')[0]}` |
| `register.yaml`, `relaunch.yaml`, `register-phone.yaml`, `switch-server.yaml` (26, 67) | 15 / 17 / 65 / 26, 67 | `Welcome, E2E Tester` | `Good (morning\|afternoon\|evening), E2E` |
| `logout.yaml`, `login-wrong-password.yaml` | 18 / 28 | assertNotVisible `Welcome, E2E Tester` | assertNotVisible `Good (morning\|afternoon\|evening).*` |
| `members-promote.yaml`, `members-delete.yaml`, `registration-toggle.yaml` | 43 / 49 / 38, 65 | `Welcome, .*` | `Good (morning\|afternoon\|evening).*` |
| `switch-server.yaml` | 20, 47 | `Server: http://localhost:8000` / `…8002` (Dashboard) | `Connected . http://localhost:8000` / `…8002` (the `.` wildcard avoids depending on the `·` character) |
| `subflows/logout.yaml` | 4 | `tapOn: 'Logout'` | unchanged (the icon button's label) |

Login-screen lines `Server: http://…` (first-run-server, server-bad-address, switch-server 39 and 56, use-server) are unchanged.

New flow `e2e/theme-and-tabs.yaml` (port 8000 API, no `clearState`; added to `config.yaml` after `register-phone`):
1. `launch-clean`, register a new user, land on Home.
2. Tap `tab-rooms`, see "Rooms are coming soon". Tap `tab-automations`, see "Automations are coming soon". Tap `tab-settings`.
3. Tap `theme-option-light`, then `assertVisible: { id: 'theme-option-light', checked: true }`.
4. `stopApp`, `open-app`, tap `tab-settings`, and `theme-option-light` is still checked.
5. Tap `theme-option-dark` and check it. Tap `tab-home` and see the Home marker.

README: update the flow table (Dashboard text), add the new flow, and add `tab-*`, `theme-option-*`, `button-logout` and `server-card` to the Selectors section.

Manual checks (on the phone, by the developer, in V15):
- Both themes on every screen.
- "Use device setting" follows the phone's dark-mode toggle live.
- The Alert dialog follows the app theme.
- Navigation bar icons are readable in both themes (3-button and gesture navigation).
- The glow is visible on Android 9+.
- Font size at maximum.
- TalkBack reads the tabs, theme radios, slider and dial.

---

## 11. Open questions (each has a default the design uses)
| # | Question | Default in this design |
| --- | --- | --- |
| Q1 | The mockup's "Soon" pills are amber, but the requirement says state colours (amber is `lightOn`) are only for states. | A separate, non-state **muted sand** token (`soonText`/`soonContainer`), close to the mockup but not the `lightOn` value. Alternative: neutral grey pills. |
| Q2 | The mockup shows "Connected · 127.0.0.1:8000" without `http://`. Design 001 keeps `http://` visible so users can see an unencrypted connection. | Keep `displayAddress` (so "Connected · http://127.0.0.1:8000"; https addresses show without a scheme). |
| Q3 | Cold start shows the white native splash window for a moment in dark mode. Fixing it (dark splash background, expo-splash-screen) needs a native rebuild. | Not done now; done at the next planned rebuild (Later). |
| Q4 | Should Settings also have "Log out"? | No. Sign-out stays only on Home, as in the mockup and requirement. |
| Q5 | Server card title when the home has no name yet. | "Your home server". |
| Q6 | Greeting boundaries. | 05:00 morning, 12:00 afternoon, 17:00 evening (until 04:59). |
| Q7 | Tab icons for Rooms and Automations. | `meeting_room` and `auto_mode` (Material Symbols Rounded). |
| Q8 | Nav card descriptions: the mockup's wording or design 002's captions? | Design 002's: "Manage people and registration" / "Your details and account". |
| Q9 | Large text: when do the two nav cards stack? | When font scale is above 1.3. |
| Q10 | "Offline" detection uses the app's own `/me` attempts (on open, focus, foreground, pull to refresh). No background polling. | Yes. Periodic health checks come with the WebSocket hub (Later). |

---

## 12. Later (noticed, not built now)
- At the next planned native rebuild:
  - a dark native splash background (expo-splash-screen or app config `splash`), removing the white flash (Q3);
  - expo-navigation-bar, if V15 finds a phone whose navigation-bar icons do not follow the theme;
  - embedding the fonts with the expo-font config plugin (ADR 0010).
- The secure and alert states of the status banner, once cameras and sensors report (stage after Frigate and sensors).
- Real Rooms, Automations, scenes, thermostat and brightness data, using the components from 4.5.
- Live server status through the WebSocket hub instead of `/me` results (Q10).
- Native bottom tabs with React Navigation 8 (ADR 0011).
- Per-user (server-side) theme sync across phones. Not asked for; the choice is per phone.
- iOS polish: `keyboardAppearance`, SF fallback checks, safe areas.

---

## 13. Task list (developer: one task at a time, in order)
Each task ends with `npx tsc --noEmit && npx eslint . && npx prettier --check . && npx jest` green. None adds a native module the dev client lacks: **no `npx expo run:android`**. Manual checks run on the installed dev client through Metro.

**V1. Dependencies, font assets and test mocks**
- Files:
  - `package.json` / `package-lock.json`: `@react-navigation/bottom-tabs` 7.x (choose the latest 7.x whose peer range accepts the installed `@react-navigation/native`), `@expo-google-fonts/inter`, `expo-font` **58.0.12** exact, `expo-file-system` **58.0.18** exact.
  - `scripts/build-icon-font.py` (4.2), `assets/fonts/MaterialSymbolsRounded-Outline.ttf`, `assets/fonts/MaterialSymbolsRounded-Filled.ttf`, `assets/fonts/LICENSE-material-symbols.txt`, `src/theme/iconGlyphs.ts` (generated).
  - `__mocks__/expo-font.js` (`useFonts` returns `[true, null]` by default, settable), `__mocks__/expo-file-system.js` (in-memory `File`, `Paths.document`).
  - README "Icon font" section (how to run the script in a throwaway venv).
- Done when:
  - `npm ls expo-font expo-file-system @react-navigation/elements` shows one version each (58.0.12, 58.0.18, the existing elements).
  - The script runs again with no diff in the generated files, and fails with a clear message for an unknown icon name (developer reports both).
  - The app still starts on the installed dev client unchanged (manual).
  - All checks green.

**V2. Tokens, theme builder and contrast test**
- Files: `src/theme/{palette,tokens,theme,fonts,contrast}.ts`, `__tests__/theme/contrast.test.ts`, `__tests__/theme/theme.test.ts`.
- Done when:
  - Every value in sections 2.1 to 2.5 exists with the exact hex and number.
  - Test plan item 1 passes, including every contrast pair in 2.6 at or above its minimum in both themes.
  - No component uses the tokens yet.

**V3. Preference storage, ThemeProvider and app shell**
- Files: `src/theme/{themePreferenceStorage,ThemeProvider,makeStyles,navigationTheme}.ts(x)`, `src/store/preferencesStore.ts`, `src/store/bootstrap.ts` (parallel preferences bootstrap), `src/App.tsx` (3.4: fonts gate, ThemeProvider, navigation theme, themed StatusBar), `src/navigation/RootNavigator.tsx` (`stackScreenOptions` on the three stacks), `src/screens/SplashScreen.tsx` (7.1), tests for items 2, 3 and 4.
- Done when:
  - Those test items pass. The existing App, RootNavigator and bootstrap tests pass unchanged except for the splash text (it never had visible-text assertions).
  - Manual: the app opens in dark; headers and the status bar are dark.

**V4. Primitives and the lint rules**
- Files: `src/components/{AppText,Icon,IconButton,Toggle,Card,SectionHeader,IconTile,Pill,Divider,Skeleton}.tsx`, `eslint.config.js` (section 6.1, with the `ignores` list naming every current screen and component file), `__tests__/designRules/eslintRules.test.ts`, `__tests__/components/primitives.test.tsx`.
- Done when:
  - Test plan item 5 and the ESLint fixture tests pass.
  - `npx eslint .` is green with the ignores list.
  - The new primitives themselves are not in the ignores list.

**V5. Restyle buttons, fields, banners, select and sheet**
- Files: `PrimaryButton.tsx`, `SecondaryButton.tsx` (new), `TextField.tsx`, `ErrorBanner.tsx`, `CountryCodeSelect.tsx`, `BottomSheet.tsx`, `FormScrollView.tsx`, `__tests__/components.test.tsx`, `__tests__/FormScrollView.test.tsx`. Remove these files from the lint ignores list.
- Done when:
  - Section 4.3 is implemented for these components and test plan item 6 passes for them.
  - Every existing component test passes; only colour assertions change, to tokens.
  - testIDs, labels and roles are unchanged.

**V6. Cards, rows and the remaining shared components**
- Files: `NavCard.tsx` (+`icon`), `RoleBadge.tsx`, `RegistrationCard.tsx`, new `ListGroup.tsx`, `ListRow.tsx`, `StatusBanner.tsx`, `ServerCard.tsx`, `ComingSoonView.tsx`, `BottomNavBar.tsx`; delete `ComingSoonCard.tsx` and its test case; `src/ui/messages.ts` (7.11); tests for item 7 and `__tests__/screens/RegistrationCard.test.tsx` updates. Remove these from the ignores list.
- Done when: test plan item 7 passes, and the RegistrationCard tests pass (switch testID and label unchanged).

**V7. Bottom tabs and navigation types**
- Files: `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx` (`Main` tabs, `DesignPreview` placeholder registration only in dev), `src/navigation/MainTabBar.tsx`, `src/screens/RoomsScreen.tsx`, `src/screens/AutomationsScreen.tsx`, `src/screens/SettingsScreen.tsx` (placeholder title only), the `DashboardScreen` props type (`HomeTabProps<'Home'>`), `__tests__/navigation/RootNavigator.test.tsx`.
- Done when:
  - Test plan items 11 and 13 pass, and the existing RootNavigator tests pass (the Dashboard is still found by "Cameras").
  - No screen navigates between phases.
  - Manual: tabs switch, Back from Settings goes to Home, and Members and Account open without the bar.

**V8. Home screen per the mockup**
- Files: `src/home/greeting.ts`, `src/screens/DashboardScreen.tsx` (7.2), `__tests__/home/greeting.test.ts`, `__tests__/screens/DashboardScreen.test.tsx`. Remove `DashboardScreen.tsx` from the ignores list.
- Done when:
  - Test plan items 9 and 10 pass. The existing Dashboard tests are kept, with only the "Welcome, …", "Server: …" and "Coming soon" assertions updated as listed.
  - Manual, against a local API: the layout matches the mockup in both themes; "Offline" shows with the API stopped, and pull to refresh brings back "Connected".

**V9. Settings screen and the theme choice**
- Files: `src/screens/SettingsScreen.tsx` (7.4), `__tests__/screens/SettingsScreen.test.tsx`.
- Done when:
  - Test plan item 12 passes.
  - Manual: choosing Light re-themes every screen at once, including the stack headers, the tab bar and an Alert; after killing and reopening, the app opens in Light; "Use device setting" follows the phone's toggle live.

**V10. Restyle Server, Login and Register**
- Files: `ServerScreen.tsx`, `LoginScreen.tsx`, `RegisterScreen.tsx` (7.5 to 7.7), and their existing tests (`ServerScreen*.test.tsx`, `LoginScreen.test.tsx`, `RegisterScreen*.test.tsx`, only if a colour or role assertion needs it). Remove them from the ignores list.
- Done when all existing tests for these screens pass and all strings, testIDs and behaviour are unchanged (diff review in the developer's report).

**V11. Restyle Members and Account**
- Files: `MembersScreen.tsx`, `AccountScreen.tsx` (7.8, 7.9), and their tests if a colour assertion needs it. Remove them from the ignores list.
- Done when `MembersScreen`, `AccountScreen` and `UserManagementAdversarial` tests pass unchanged apart from colour assertions.

**V12. Device components**
- Files: `src/components/{DeviceCard,SceneChip,RoomTabs,BrightnessSlider,ThermostatDial}.tsx`, `src/components/sliderMath.ts` (`valueFromX`, `valueFromAngle`, `snap`), `__tests__/components/deviceComponents.test.tsx`.
- Done when:
  - Section 4.5 and test plan item 8 pass.
  - No new dependency.
  - No component uses a state colour except through `state`, `stateText`, `stateContainer` or `glow`.

**V13. Design preview (development only)**
- Files: `src/screens/DesignPreviewScreen.tsx` (7.10), the `RootNavigator` registration, the Settings developer row, `__tests__/screens/DesignPreviewScreen.test.tsx` (renders in both schemes without crashing; not registered when `__DEV__` is false, by mocking `__DEV__` in the navigator test).
- Done when:
  - The tests pass.
  - Manual: every component shows in both themes, the slider and dial respond to drag and to TalkBack, and the DeviceCard glow is visible on the phone.
  - `npx expo export --platform android` (production bundle) does not contain the string `screen-design-preview` (developer reports the grep).

**V14. Design-rule screen tests and closing the lint migration**
- Files: `__tests__/designRules/helpers.ts`, `__tests__/designRules/screens.test.tsx` (6.2), `eslint.config.js` (delete the ignores list).
- Done when:
  - Every screen state in 6.2 passes the touch-target, one-primary and Inter-only checks in both themes.
  - `npx eslint .` is green with **no** ignores for `src/screens`, `src/components` or `src/navigation`.
  - `grep -rnE "#[0-9a-fA-F]{6}" src --include=*.tsx` finds nothing outside `src/theme/` (developer reports it).

**V15. Maestro flows, README and the manual pass**
- Files: the e2e files in the section 10 table, `e2e/theme-and-tabs.yaml` (new), `e2e/config.yaml` (add it after `register-phone`), `smart-home-mobile-app/README.md` (flow table, selectors, icon font section from V1).
- Done when:
  - All 16 flows pass on `emulator-5554` against the three test APIs, and the six members flows pass a second run.
  - The manual checks in section 10 are done on the phone and reported, including the navigation-bar icon check (if it fails, report it; the fix waits for a rebuild, section 12).

---

## 14. Fixes after the first review (requirement section 6a, added 2026-12-16)

Mobile only, JavaScript only: no dependency, no native change, no rebuild. Behaviour, strings and testIDs stay as
they are except where this section says so.

### 14.1 "Soon" badge vertically centred
- **Cause (found in the code).** `Pill` sets `alignSelf: 'flex-start'` (so a pill never stretches in a column). Inside
  `ListRow`, whose row uses `alignItems: 'center'`, that `alignSelf` overrides the row's centring and pins the pill to
  the top of the 72 dp row. The same happens to the "Current" pill on the server page.
- **Fix.** `ListRow` wraps every trailing element (chevron, Soon pill, custom node) in one `View` with
  `alignSelf: 'center'`, `justifyContent: 'center'`, `alignItems: 'flex-end'`, and `testID={testID ? \`${testID}-trailing\` : undefined}`.
  `Pill` is unchanged, because the Members name row relies on its `flex-start`.
- Home's three Security rows get testIDs `security-cameras`, `security-door-sensors`, `security-recent-alerts` (so the
  trailing wrapper is testable); their accessibility labels are unchanged.

### 14.2 Bottom bar: centred icon and label, rounded pill centred behind the selected icon
Target geometry (all from tokens):
| Element | Style |
| --- | --- |
| Bar | `flexDirection: 'row'`, `alignItems: 'stretch'`, `minHeight size.tabBar`, `paddingBottom insets.bottom`, `surface`, top hairline `outline` (unchanged) |
| Item (`Pressable`, role `tab`) | `flex: 1`, `minHeight size.touch`, `paddingVertical space.sm`, `alignItems: 'center'`, `justifyContent: 'center'` |
| Pill (`View`, testID `tab-pill-{key}` e.g. `tab-pill-home`) | `width size.tabPillWidth` (64), `height size.tabPillHeight` (32), **`borderRadius radius.tabPill` (new token, 16 = half the pill height)**, `alignSelf: 'center'`, `alignItems: 'center'`, `justifyContent: 'center'`; `primaryContainer` when selected, transparent otherwise |
| Icon | unchanged (24 dp, filled when selected) |
| Label | `caption`, `marginTop space.xs`, `textAlign: 'center'`, `alignSelf: 'center'`, `numberOfLines={1}` |
- `radius.pill` (999) is replaced **only here** by an exact half-height radius, so the shape does not depend on how
  Android clamps an oversized radius.
- **Diagnose before fixing.** The code already centres the item, so the developer first reproduces the "square block
  at the left/top" on `emulator-5554` (dark and light), takes a screenshot and an `adb shell uiautomator dump`, notes the
  bounds of `tab-home` and its pill, and writes the actual cause in the task report (for example a style overridden by
  the tab navigator's wrapper, the radius clamp, or a stale bundle). The fix above is applied either way, and the report
  says which part removed the defect.

### 14.3 Server address on one line on the Home server card
- The status `AppText` in `ServerCard` (both the connected/checking form and the offline form with its nested
  "Offline" span) gets `numberOfLines={1}` and `ellipsizeMode="tail"`, and testID `server-card-status`. The text keeps
  `flexShrink: 1` inside the status row; the title above it still wraps (the "titles never use `numberOfLines`" rule is
  about titles, not this status line).
- The status row's `accessibilityLabel` keeps the **full** address ("Connected to server {address}"), so TalkBack reads
  what the ellipsis hides.

### 14.4 Remove the design preview
- Delete `src/screens/DesignPreviewScreen.tsx` and `__tests__/screens/DesignPreviewScreen.test.tsx`.
- `RootNavigator`: remove the conditional `require` and the `DesignPreview` screen. `navigation/types.ts`: remove
  `DesignPreview` from `AppStackParamList`.
- `SettingsScreen`: remove the Developer section and its imports. `ui/messages.ts`: remove `DEVELOPER`,
  `DESIGN_PREVIEW`, `DESIGN_PREVIEW_SUBTITLE`.
- Tests: Settings asserts there is no "Developer" heading and no `settings-design-preview`; RootNavigator asserts no
  `DesignPreview` route exists (replacing the "registered only when `__DEV__`" test); the design-rule screen test drops the
  "DesignPreview is exempt" entry.
- **Kept:** `DeviceCard`, `SceneChip`, `RoomTabs`, `BrightnessSlider`, `ThermostatDial`, `sliderMath` and their unit
  tests. Requirement section 4 asked for them; they are simply not rendered on any screen until devices exist (requirement
  section 7). The icon font is not regenerated (the unused glyphs cost a few kilobytes). `ThemeProvider`'s `scheme` prop
  stays (tests use it).
- `e2e/theme-and-tabs.yaml`: on Settings add `assertNotVisible: 'Developer'`.

### 14.5 Test plan additions
1. `ListRow`: the trailing wrapper exists for chevron, Soon and custom trailing, with `alignSelf: 'center'`; the row keeps `alignItems: 'center'`; the Soon pill renders inside the wrapper.
2. `BottomNavBar`: each item has `alignItems`/`justifyContent: 'center'`; each pill has width 64, height 32, `borderRadius` 16 and `alignSelf: 'center'`; only the selected pill has `primaryContainer`; labels have `numberOfLines` 1.
3. `ServerCard`: `server-card-status` has `numberOfLines` 1 and `ellipsizeMode` `'tail'` in all three states; the accessibility label still holds the full address.
4. Settings, RootNavigator and design rules as in 14.4. `grep -rn "DesignPreview\|design-preview\|Design preview" src __tests__ e2e` finds nothing.
5. Manual (with the tester run): Home in both themes, Soon pills centred; tab pills rounded and centred under each icon in both themes and at font scale 1.3; a long address (for example `https://homeserver.tailnet-abcdef.ts.net/smarthome`) on one line with "..." at font scale 1.0 and 1.3; Settings has no Developer section.

### 14.6 Tasks (after V15; then rerun the tester on the whole of 003)

**V16. Centre trailing elements in `ListRow`**
- Files: `src/components/ListRow.tsx`, `src/screens/DashboardScreen.tsx` (row testIDs), `__tests__/components/sharedComponents.test.tsx` (or the existing ListRow test file).
- Done when 14.5 item 1 passes and every existing ListRow, Dashboard, Settings and Server screen test passes unchanged.

**V17. Bottom bar geometry**
- Files: `src/theme/tokens.ts` (`radius.tabPill: 16`), `src/components/BottomNavBar.tsx`, `__tests__/components/sharedComponents.test.tsx` (BottomNavBar cases), `__tests__/theme/theme.test.ts` (new token).
- Done when 14.5 item 2 passes, the existing navigation tests pass, and the developer's report contains the before and after screenshots (both themes) and the diagnosed cause (14.2).

**V18. One-line address on the server card**
- Files: `src/components/ServerCard.tsx`, its tests.
- Done when 14.5 item 3 passes and the manual long-address check is reported.

**V19. Remove the design preview**
- Files: as listed in 14.4.
- Done when 14.5 item 4 passes, `npx expo export --platform android` still builds, and `theme-and-tabs.yaml` passes with the new assertion.

---

## 15. Home clean-up (requirement section 6b, added 2026-12-17)

Mobile only, JavaScript only: no dependency, no native change, no rebuild. Scheduled as task V20 in
[design 004](004-fingerprint-unlock-and-lasting-sign-in.md) section 10 (after the backend tasks, before the rebuild).

### 15.1 Change
- `DashboardScreen`: delete item 5 of 7.2 (the "Your home" `SectionHeader`, both `NavCard`s, the `data || isError`
  wrapper, `STACK_FONT_SCALE`, `useWindowDimensions`/`fontScale`, and the styles `cardsRow`, `cardsColumn`,
  `stackedCard`), and the imports that become unused. Order on Home is now: header, server card, offline banner,
  status banner, "Security" list.
- Settings is unchanged: it already has Account (always), Members (owners only, from `me.home.role`) and Switch server
  (7.4). Its focus refetch of `['me']` already keeps the Members row in step with role changes.
- `NavCard` has no user left. Deleting it (with its tests and `size.navCardMin`) is part of design 004's clean-up
  task X13, so V20 stays a pure screen change.
- Strings: `YOUR_HOME` stays (Settings uses it). `MEMBERS_CAPTION`, `ACCOUNT_CAPTION`, `MEMBERS_HINT` are checked in
  X13.

### 15.2 Tests (Jest)
- `__tests__/screens/DashboardScreen.test.tsx`: the describe "Your home" cards and the layout tests on
  `card-members`/`card-account` (row/column at large font) are replaced by one test: for an owner and for a member,
  Home shows no "Your home" header and no `card-members` / `card-account`. Role-change tests that watched
  `card-members` appear and disappear move to `SettingsScreen.test.tsx` and watch `settings-members` (skip any case
  that file already covers; say which in the report).
- `__tests__/navigation/RootNavigator.test.tsx`: presses on `card-members` / `card-account` become
  `tab-settings` then `settings-members` / `settings-account`; "Back returns to Home" becomes "Back returns to
  Settings".
- `__tests__/designRules/screens.test.tsx`: the Home states' `ready()` waits for `security-cameras` instead of the
  cards; add a Settings state if the Members/Account rows are not already covered.

### 15.3 Maestro
New subflows: `subflows/open-members.yaml` (tap `tab-settings`, tap `settings-members`, wait for
`People in this home.*`) and `subflows/open-account.yaml` (tap `tab-settings`, tap `settings-account`, wait for
`screen-account`). After Back from Members or Account the app is on the Settings tab, so a flow that then expects Home
taps `tab-home` first.

| Flow | Change |
| --- | --- |
| `members-promote.yaml` | line 25: `open-members`; after Back (41): tap `tab-home` before the Home marker; line 53: wait for `settings-members` after tapping `tab-settings` |
| `members-delete.yaml` | line 25: `open-members`; after Back (47): tap `tab-home` |
| `registration-toggle.yaml` | lines 26 and 54: `open-members`; after each Back (36, 63): tap `tab-home` |
| `member-no-members.yaml` | lines 27 to 32: tap `tab-settings`; `settings-account` visible; `settings-members` not visible; open Account through `settings-account` |
| `members-last-owner.yaml` | line 25: `open-account` |
| `account-delete-self.yaml` | line 26: `open-account` |
| `edit-details.yaml` | lines 29 and 53: `open-account`; after Back (50): tap `tab-home` before asserting the greeting; after Back (172): tap `tab-home` before `logout` |
| `rename-home.yaml` | lines 28 and 57: `open-account`; after Back (45): tap `tab-home` before checking the server card and `logout` |
| `theme-and-tabs.yaml` | add on Home: `assertNotVisible: 'Your home'` |

Line numbers are from commit bd8b57d; the developer follows the intent if they moved. `README.md` (Selectors): replace
`card-members`, `card-account` with `settings-members`, `settings-account`, and list the two new subflows.

### 15.4 Task

**V20. Remove "Your home" from Home**
- Files: `src/screens/DashboardScreen.tsx`, the tests in 15.2, the e2e files in 15.3, `e2e/subflows/open-members.yaml`
  and `e2e/subflows/open-account.yaml` (new), `smart-home-mobile-app/README.md`.
- Done when: Home shows no "Your home" section for owners and members (both themes, manual); the Jest changes in 15.2
  pass and `grep -rn "card-members\|card-account" src __tests__ e2e README.md` finds nothing; every flow in 15.3 passes
  on `emulator-5554`; mobile checks green.
