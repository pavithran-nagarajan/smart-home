module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.js'],
  setupFilesAfterEnv: ['<rootDir>/jest.setupAfterEnv.js'],
  testTimeout: 15000,
  testMatch: ['<rootDir>/__tests__/**/*.test.(ts|tsx)'],
};
