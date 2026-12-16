/* global jest */
// react-native-keychain is native; this in-memory fake is used by every Jest test.
// Like the real module, it keeps one entry per `service`.
let stored = {};

function serviceOf(options) {
  return (options && options.service) || '';
}

module.exports = {
  setGenericPassword: jest.fn(async (username, password, options) => {
    const service = serviceOf(options);
    stored[service] = { username, password, service };
    return { service, storage: 'mock' };
  }),
  getGenericPassword: jest.fn(async (options) => {
    const entry = stored[serviceOf(options)];
    return entry ? { ...entry, storage: 'mock' } : false;
  }),
  resetGenericPassword: jest.fn(async (options) => {
    delete stored[serviceOf(options)];
    return true;
  }),
  getAllGenericPasswordServices: jest.fn(async () => Object.keys(stored)),
  __reset: () => {
    stored = {};
  },
};
