import type { ExpoConfig } from 'expo/config';

// EXPO_PUBLIC_API_BASE_URL is read at runtime by src/config.ts (Expo inlines
// EXPO_PUBLIC_* values into the bundle). It is not a secret.
const config: ExpoConfig = {
  name: 'Smart Home', // placeholder, see design Q11
  slug: 'smart-home-mobile-app',
  scheme: 'smarthome',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  plugins: [
    'expo-dev-client',
    // Pin CMake so Windows builds avoid ninja's 260-character path limit.
    ['./plugins/withAndroidCmakeVersion', { version: '4.1.2' }],
  ],
  android: {
    package: 'com.smarthome.app', // placeholder, see design Q11
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
};

export default config;
