# 0011 Bottom tabs (JS) nested inside the signed-in native stack, with a custom tab bar

Date: 2026-12-15
Status: Proposed. 2026-12-16: the development-only `DesignPreview` screen mentioned below is removed (requirement 003, section 6a; design 003, 14.4); the rest stands.
Requirement: [003 UI design system](../requirements/003-ui-design-system.md)
Design: [003 UI design system](../design/003-ui-design-system.md)

## Context
Requirement 003 adds a bottom bar (Home, Rooms, Automations, Settings) on the signed-in screens. Members and Account
"open on top of it", and Server, Login and Register have no bar. The app already picks one of four phases
(booting, noServer, signedOut, signedIn) in `RootNavigator` (design 001, 8.4), each with its own native stack.

Installed: `@react-navigation/native` 7.5.x, `native-stack` 7.21.x, `elements` 2.9.x, `react-native-screens`, `safe-area-context`.

Options:
1. `@react-navigation/bottom-tabs` 7.x. Its default navigator is pure JavaScript; native tabs exist only behind an unstable entry point in 7.x
   and become the default only in 8.x. It needs no new native module. A custom `tabBar` gives the mockup's pill look.
2. Native bottom tabs (`react-native-bottom-tabs`, or the 8.x default). These need a rebuild and a React Navigation 8 upgrade, and the
   mockup's pill would have to fit Material's native bar. Rejected for now.
3. A hand-made bar that swaps screens without a navigator. That means no Back handling, no focus events and no deep-link structure. Rejected.

Where the bar sits:
- (a) Tabs at the root of the signed-in phase, each tab with its own stack. Members and Account would then sit under a tab and show the bar.
- (b) **The tabs are one screen (`Main`) of the existing signed-in native stack.** Members, Account, Switch server and the dev Design preview are
  pushed on that stack above the tabs, so the bar hides there.

## Decision
- Install `@react-navigation/bottom-tabs` 7.x, choosing the version whose peer range accepts the installed `@react-navigation/native`
  and which dedupes `@react-navigation/elements` to one copy.
- Layout (b). `AppStack`: `Main` (tab navigator: `Home`, `Rooms`, `Automations`, `Settings`), `SwitchServer`, `Members`, `Account`
  and, in development builds only, `DesignPreview`. The other phases are unchanged and never show the bar.
- `tabBar` renders our `BottomNavBar` component. Tab screens set `headerShown: false` and draw their own title.
  `backBehavior: 'firstRoute'`: Back on Rooms, Automations or Settings goes to Home, and Back on Home leaves the app.

## Consequences
- JavaScript only, so no rebuild. The phase logic and "screens never navigate between phases" stay as they are.
- Existing navigation calls `navigate('Members' | 'Account' | 'SwitchServer')` still work from a tab screen, because they bubble up to the parent stack.
  Screen prop types become `CompositeScreenProps`.
- Focus events reach the focused tab when a pushed screen is popped, so the Home screen's refetch-on-return keeps working.
- Scale-up path: when React Navigation 8 is adopted (with a rebuild), the bar can move to native tabs. The `BottomNavBar` look would then be
  approximated by the native Material bar.
