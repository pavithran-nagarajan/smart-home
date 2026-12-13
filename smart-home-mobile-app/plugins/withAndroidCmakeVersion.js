// Expo config plugin: pin the CMake version used for the Android app's native build.
//
// Why: Android Gradle Plugin defaults to CMake 3.22.1, whose bundled ninja cannot open
// paths over 260 characters on Windows. React Native's codegen output paths are longer
// than that ("Filename longer than 260 characters"). CMake 4.1.2 ships ninja 1.12.1,
// which supports long paths (Windows long paths must also be enabled).
//
// The version must be installed in the Android SDK (SDK Manager > SDK Tools > CMake).
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// @generated withAndroidCmakeVersion';

/** Insert `externalNativeBuild { cmake { version "<v>" } }` at the top of the android {} block. */
function setCmakeVersion(buildGradle, version) {
  if (!/^\s*\d+\.\d+\.\d+\s*$/.test(version)) {
    throw new Error(`withAndroidCmakeVersion: invalid CMake version "${version}"`);
  }
  // Drop any block a previous run added, so changing the version replaces it.
  const cleaned = buildGradle.replace(new RegExp(`\\n[ \\t]*${MARKER}\\n[^\\n]*\\n`), '\n');
  const androidBlock = /^android\s*\{[ \t]*$/m;
  if (!androidBlock.test(cleaned)) {
    throw new Error(
      'withAndroidCmakeVersion: could not find the android {} block in app/build.gradle',
    );
  }
  return cleaned.replace(
    androidBlock,
    (line) =>
      `${line}\n    ${MARKER}\n    externalNativeBuild { cmake { version "${version.trim()}" } }`,
  );
}

const withAndroidCmakeVersion = (config, { version = '4.1.2' } = {}) =>
  withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('withAndroidCmakeVersion: only Groovy app/build.gradle is supported');
    }
    cfg.modResults.contents = setCmakeVersion(cfg.modResults.contents, version);
    return cfg;
  });

module.exports = withAndroidCmakeVersion;
module.exports.setCmakeVersion = setCmakeVersion;
