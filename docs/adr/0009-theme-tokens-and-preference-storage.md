# 0009 Theme tokens in code, a React context for the theme, and the theme choice stored in a file

Date: 2026-12-15
Status: Proposed
Requirement: [003 UI design system](../requirements/003-ui-design-system.md)
Design: [003 UI design system](../design/003-ui-design-system.md)

## Context
Requirement 003 asks for a dark (default) and a light theme, a Dark / Light / "Use device setting" choice kept
on the phone across restarts, and no hard-coded colours or sizes outside the theme files.

The installed dev client (HEAD 2e4919b) was checked for native modules (`node_modules/expo/android/build/generated/.../ExpoModulesPackageList.kt`):
- Present: `FontLoaderModule` (expo-font), `AssetModule`, `FileSystemModule` (expo-file-system 58.0.18),
  `StatusBarPackage`, `EdgeToEdgePackage`, `react-native-keychain`. These come in as dependencies of `expo` and are already compiled in.
- Absent: AsyncStorage, expo-secure-store, expo-sqlite, expo-system-ui, expo-navigation-bar, expo-splash-screen,
  react-native-svg, gesture-handler, reanimated.
- `AppTheme` in `styles.xml` is `Theme.AppCompat.DayNight.NoActionBar` and the activity handles `uiMode`, so
  React Native's `Appearance` and `useColorScheme` follow the phone, and `Appearance.setColorScheme` can override it in the app.

Options for keeping the choice:
1. `react-native-keychain`. It is already used for the token and servers, but it is meant for secrets. Every read goes through the
   Android Keystore, it can fail after a lock-screen change, and the theme is not secret. Rejected.
2. AsyncStorage or expo-sqlite kv-store. Both need a new native module and a dev-client rebuild. Rejected for this stage.
3. **expo-file-system** (`File` in `Paths.document`). The native module is already in the dev client. Adding the package as a
   direct dependency at the same version (58.0.18) changes no native code.

Options for the theme code:
- A styling library (Restyle, Tamagui, Unistyles, NativeWind). These add babel or native setup and their own idioms for a dozen screens. Rejected.
- **Plain TypeScript tokens, a React context and a `makeStyles` helper** built on `StyleSheet.create`, memoised per theme.

## Decision
- Tokens live only in `src/theme/` (`palette.ts` holds every hex value; `tokens.ts` holds sizes, spacing, radii and type).
  `buildTheme(scheme)` returns one `Theme` object. `ThemeProvider` supplies it and `useTheme()` reads it.
  The context default is the dark theme, so a component rendered without the provider (existing tests) still works.
- The choice (`'dark' | 'light' | 'system'`, default `'dark'`) is kept in `preferences.json` in the app's document
  directory, written with expo-file-system and validated with zod on read. If the file is missing or unreadable, the choice is `'dark'`.
- The resolved scheme drives the React Navigation theme, the native-stack header options, `expo-status-bar`, and
  `Appearance.setColorScheme('dark' | 'light' | 'auto')`. Native Alerts and dialogs then match the app theme rather than the phone's.

## Consequences
- The theme choice is remembered without a native rebuild, and switching updates every screen at once (a context change).
- Two exact-version pins (`expo-file-system@58.0.18`, `expo-font@58.0.12`) must move together with the Expo SDK.
  A later SDK upgrade rebuilds the dev client anyway.
- The file is in the app sandbox and is included in Android Auto Backup. That is harmless because it contains no personal data.
- Hex values exist in one file, so the contrast test (design section 2.6) can check every pair automatically.
- Scale-up path: if many more preferences appear, move them to expo-sqlite (one rebuild) behind the same store API.
