import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'Smart Home', // placeholder, see design Q11
  slug: 'smart-home-mobile-app',
  scheme: 'smarthome',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  plugins: [
    'expo-dev-client',
    // Only sets the iOS Face ID text; Android's USE_BIOMETRIC and USE_FINGERPRINT come from the
    // library manifest.
    'expo-local-authentication',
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
    // expo-screen-capture's manifest asks for the two storage permissions only for its old
    // screenshot listener, which the app never uses (design 004, 4.1): keep them out.
    // DETECT_SCREEN_CAPTURE must stay: on Android 14+ the module registers its screenshot observer
    // when it loads, and without the permission that throws and the app never starts. It is a
    // normal install-time permission that only reports that a screenshot was taken.
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.READ_MEDIA_IMAGES',
    ],
  },
};

export default config;
