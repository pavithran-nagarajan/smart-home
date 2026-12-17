# 003 UI design system ("Calm Night")
Date: 2026-12-15

Goal: The mobile app gets one consistent, calm look, built from a shared design system (theme tokens plus reusable
components), and every existing screen is reworked to use it. The Home screen follows the reference mockup
(dark main, light variant) supplied by the user on 2026-12-15.

Platform: the existing React Native (Expo, TypeScript) app in `smart-home-mobile-app/`. The user's original brief
was written for Jetpack Compose + Material 3; this requirement is its React Native equivalent. "sp" and "dp" below
mean React Native's density-independent units (font sizes and layout sizes).

## 1. Theme: "Calm Night"
- Two themes: **dark (default)** and **light**. The app opens in dark. The user can choose Dark, Light or
  "Use device setting" in Settings; the choice is kept on the phone across restarts.
- Dark palette: background `#0F1419`, surface `#1A2129`, surfaceRaised `#232C36`, primary `#4FA3D1`,
  textPrimary `#E8EDF2`, textSecondary `#8A97A6`, outline `#2C3640`.
- Light palette: background `#F5F7FA`, surface `#FFFFFF`, primary `#2B7FB0`, textPrimary `#1A2129`,
  textSecondary `#5F6B78`, outline `#E1E6EB`. (No surfaceRaised was given for light; the design picks one.)
- Device state colours, used **only to show a state, never for decoration**:
  lightOn `#F5B544`, cooling `#4FC3D9`, heating `#F07A4A`, secure `#4CAF7D`, alert `#E5534B`, deviceOff `#5A6573`.
- Error messages and destructive actions (for example "Delete account") use the alert colour, because they
  signal a problem state.
- Text and important icons meet WCAG AA contrast on their background in both themes; where a given colour fails
  (for example primary text on a primary button), the design states the adjustment.

## 2. Typography
- Font: **Inter only**, bundled with the app (no download at runtime, works offline).
- Sizes: display 28, title 22, cardTitle 18, body 16, label 14, caption 12. The design sets weights and line heights.
- Text respects the phone's font-size setting within a sensible maximum, so large text does not break layouts.

## 3. Spacing, shapes, icons
- Spacing scale: 4 / 8 / 16 / 24 / 32. Screen padding 16, gap between cards 12.
- Corner radius: cards 20, buttons 14, bottom sheets 28.
- Icons: Material Symbols **Rounded** style, size 24 (the design chooses the React Native icon source).

## 4. Reusable components
Existing app components are restyled to the system; new ones are added:
- **PrimaryButton**, **SecondaryButton** (plus the existing link/danger variants restyled).
- **DeviceCard**: icon, on/off toggle, name, status line; when on, it glows in its state colour.
- **SceneChip**, **RoomTabs**, **BrightnessSlider**, **ThermostatDial**: built and shown in a design preview
  (development builds only), not used on real screens yet, because devices, rooms and scenes do not exist yet.
- **BottomNavBar** with four tabs: **Home, Rooms, Automations, Settings**.
- Also needed by today's screens: text field, error/info banner, card, list row with "Soon" badge, nav card
  (Members / Account), status banner, role badge, bottom sheet, server card.

## 5. Rules for every screen
- Never hard-code colours, font sizes, spacing or radii in screens: use only theme values and the shared components.
- At most **one primary button** per screen.
- Every touch target is at least **48 × 48**.
- Screens render correctly in both dark and light themes.

## 6. Screens
- **Home (Dashboard)**, following the mockup:
  - Header: "Good morning / Good afternoon / Good evening," (by the phone's time) and the user's first name; a
    sign-out icon button at the top right (asks to confirm).
  - **Server card**: home icon, home name, a green dot with "Connected · <server address>", and "Switch".
    When the server cannot be reached it shows "Offline" in the alert colour instead.
  - **Status banner**: until cameras and sensors exist it must not claim the home is secure; it shows a neutral
    message such as "No devices yet. Add cameras and sensors to monitor your home." The green "Home is secure /
    No new alerts" state (secure colour) is used only once real devices report it, in a later stage.
  - **Your home**: Members card (owners only) and Account card, side by side, each with icon, title, one-line
    description and a chevron.
  - **Security**: Cameras, Door sensors, Recent alerts as list rows with a "Soon" badge.
  - Pull to refresh keeps working.
- **Bottom navigation** (Home, Rooms, Automations, Settings) is shown on the signed-in screens.
  - **Rooms** and **Automations**: friendly "Coming soon" screens.
  - **Settings**: the theme choice (Dark / Light / Use device setting); links to Account, Members (owners) and
    Switch server.
- **Server, Login, Register, Members, Account** keep their behaviour and wording and are restyled to the system.
  They do not show the bottom bar except where the design places it (Members and Account open on top of it).

## 6a. Fixes after the first review (added 2026-12-16)
- The "Soon" badge sits vertically centred in its row, on the right (it was stuck to the top of the row).
- Bottom bar: each tab's icon and label are centred in the tab. The selected tab shows a rounded pill centred
  behind its icon (as in the reference picture), not a square block.
- The server address on the Home server card stays on one line (shortened with "..." if it does not fit).
- Remove the "Developer > Design preview" option from Settings, and the design preview screen itself.

## 6b. Home clean-up (added 2026-12-17)
- Remove the "Your home" section (Members and Account cards) from the Home screen. Members and Account stay
  in Settings, which already links to both.

## 7. Out of scope
- Real devices, rooms, scenes, automations, thermostat or brightness control (components only, no data).
- Changing any API, server behaviour or user-facing rules from 001 and 002.
- iOS-specific polish.

## Acceptance criteria
- The app opens in the dark theme; switching to Light or "Use device setting" in Settings changes every screen at
  once and is remembered after the app restarts.
- The Home screen matches the reference mockup's layout in both themes, with the neutral status banner described
  above.
- The bottom bar has Home, Rooms, Automations and Settings; Rooms and Automations show "Coming soon"; Settings
  holds the theme choice.
- All text uses Inter, at the sizes above.
- No screen or component outside the theme files contains a hard-coded colour, font size, spacing or radius
  (checked automatically by a lint rule or test).
- No screen has more than one primary button, and every touch target is at least 48 × 48 (checked by tests).
- Server setup, login, registration, members and account features behave exactly as before; all existing unit
  tests and Maestro flows still pass (updated only for changed layout, not changed behaviour).
- "Soon" badges are vertically centred in their rows; the selected tab's pill is centred behind its icon.
- Settings has no Developer section or Design preview.
- No new native module that would force a rebuild unless the design says so and explains why.
