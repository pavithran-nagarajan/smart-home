/* global jest */
// react-native-keychain is native; this in-memory fake is used by every Jest test.
let stored = null;

module.exports = {
  setGenericPassword: jest.fn(async (username, password, options) => {
    stored = { username, password, service: options && options.service };
    return { service: (options && options.service) || '', storage: 'mock' };
  }),
  getGenericPassword: jest.fn(async () => (stored ? { ...stored, storage: 'mock' } : false)),
  resetGenericPassword: jest.fn(async () => {
    stored = null;
    return true;
  }),
  __reset: () => {
    stored = null;
  },
};
