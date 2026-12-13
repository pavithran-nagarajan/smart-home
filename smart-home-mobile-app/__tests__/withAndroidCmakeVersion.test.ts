// eslint-disable-next-line @typescript-eslint/no-require-imports
const { setCmakeVersion } = require('../plugins/withAndroidCmakeVersion') as {
  setCmakeVersion: (contents: string, version: string) => string;
};

const GRADLE = [
  'apply plugin: "com.android.application"',
  '',
  'android {',
  '    ndkVersion rootProject.ext.ndkVersion',
  '}',
  '',
].join('\n');

describe('setCmakeVersion', () => {
  it('adds the cmake version at the top of the android block', () => {
    const out = setCmakeVersion(GRADLE, '4.1.2');
    expect(out).toContain(
      'android {\n    // @generated withAndroidCmakeVersion\n    externalNativeBuild { cmake { version "4.1.2" } }\n    ndkVersion',
    );
  });

  it('is idempotent and replaces an earlier version', () => {
    const once = setCmakeVersion(GRADLE, '4.1.2');
    expect(setCmakeVersion(once, '4.1.2')).toBe(once);
    const changed = setCmakeVersion(once, '4.2.0');
    expect(changed).toContain('version "4.2.0"');
    expect(changed).not.toContain('version "4.1.2"');
    expect(changed.match(/@generated withAndroidCmakeVersion/g)).toHaveLength(1);
  });

  it('rejects an invalid version', () => {
    expect(() => setCmakeVersion(GRADLE, '4.1')).toThrow('invalid CMake version');
  });

  it('fails loudly when there is no android block', () => {
    expect(() => setCmakeVersion('apply plugin: "x"\n', '4.1.2')).toThrow('android {} block');
  });
});
