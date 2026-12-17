/* global jest */
// expo-screen-capture is native; every call here is a recorded no-op.
module.exports = {
  preventScreenCaptureAsync: jest.fn(async () => undefined),
  allowScreenCaptureAsync: jest.fn(async () => undefined),
};
