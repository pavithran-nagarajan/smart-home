// The library's own Jest mock: zero insets and a provider that just renders its children, so
// components that read insets can render in tests without a SafeAreaProvider.
module.exports = require('react-native-safe-area-context/jest/mock').default;
