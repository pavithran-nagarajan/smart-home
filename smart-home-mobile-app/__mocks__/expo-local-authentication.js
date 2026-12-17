/* global jest */
// expo-local-authentication is native; this fake is used by every Jest test. Tests set what the
// phone reports through the __ helpers and read the calls through the jest.fn()s.
const SecurityLevel = { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 };

const state = {
  hasHardware: true,
  level: SecurityLevel.BIOMETRIC_STRONG,
  result: { success: true },
};

const hasHardwareAsync = jest.fn(async () => {
  if (state.hasHardware instanceof Error) throw state.hasHardware;
  return state.hasHardware;
});
const getEnrolledLevelAsync = jest.fn(async () => {
  if (state.level instanceof Error) throw state.level;
  return state.level;
});
const authenticateAsync = jest.fn(async () => {
  if (state.result instanceof Error) throw state.result;
  return state.result;
});

function __reset() {
  state.hasHardware = true;
  state.level = SecurityLevel.BIOMETRIC_STRONG;
  state.result = { success: true };
  hasHardwareAsync.mockClear();
  getEnrolledLevelAsync.mockClear();
  authenticateAsync.mockClear();
}

module.exports = {
  SecurityLevel,
  hasHardwareAsync,
  getEnrolledLevelAsync,
  authenticateAsync,
  /** Set what hasHardwareAsync resolves to (or an Error to make it reject). */
  __setHasHardware: (value) => {
    state.hasHardware = value;
  },
  /** Set what getEnrolledLevelAsync resolves to (or an Error to make it reject). */
  __setLevel: (value) => {
    state.level = value;
  },
  /** Set what authenticateAsync resolves to, for example { success: false, error: 'user_cancel' }. */
  __setResult: (value) => {
    state.result = value;
  },
  __reset,
};
