/* global jest */
// expo-font is native; tests use this fake. `useFonts` returns [loaded, error], settable per test.
let result = [true, null];

module.exports = {
  useFonts: jest.fn(() => result),
  loadAsync: jest.fn(async () => undefined),
  isLoaded: jest.fn(() => true),
  __setUseFontsResult(next) {
    result = next;
  },
  __resetUseFontsResult() {
    result = [true, null];
  },
};
