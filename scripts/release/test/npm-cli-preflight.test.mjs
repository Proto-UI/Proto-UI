import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertReleaseAuthEnv,
  assertSupportedNpmCliVersion,
  checkInstalledNpmCli,
  isSupportedNpmCliVersion,
  parseNpmCliVersion,
} from '../npm-cli-preflight.mjs';

test('parseNpmCliVersion parses strict semver and trims whitespace', () => {
  assert.deepEqual(parseNpmCliVersion(' 11.21.3\n'), {
    raw: '11.21.3',
    major: 11,
    minor: 21,
    patch: 3,
  });
  assert.deepEqual(parseNpmCliVersion('12.2.0-rc.1'), {
    raw: '12.2.0-rc.1',
    major: 12,
    minor: 2,
    patch: 0,
  });
  for (const invalid of ['', 'not-a-version', '11.21', null, undefined]) {
    assert.throws(() => parseNpmCliVersion(invalid), /Unable to parse npm CLI version/);
  }
});

test('isSupportedNpmCliVersion enforces OIDC dist-tag minimums (>=11.21.0 v11, >=12.2.0 v12)', () => {
  for (const unsupported of [
    '10.9.11',
    '11.5.1',
    '11.14.1',
    '11.20.9',
    '11.21.0-alpha.0',
    '11.21.0-rc.1',
    '12.0.0',
    '12.1.9',
    '12.2.0-alpha.0',
    '12.2.0-rc.1',
  ]) {
    assert.equal(isSupportedNpmCliVersion(unsupported), false, unsupported);
    assert.throws(
      () => assertSupportedNpmCliVersion(unsupported),
      /require npm >= 11\.21\.0 \(v11\) or >= 12\.2\.0 \(v12\)/
    );
  }
  for (const supported of [
    '11.21.0',
    '11.21.1-rc.1',
    '11.21.3',
    '11.22.0-alpha.0',
    '11.22.0',
    '12.2.0',
    '12.2.1-rc.1',
    '12.2.3',
    '13.0.0-alpha.0',
    '13.0.0',
  ]) {
    assert.equal(isSupportedNpmCliVersion(supported), true, supported);
    assert.equal(assertSupportedNpmCliVersion(supported).raw, supported);
  }
});

test('assertReleaseAuthEnv rejects static npm auth tokens in OIDC mode', () => {
  assert.doesNotThrow(() => assertReleaseAuthEnv({}));
  assert.throws(() => assertReleaseAuthEnv({ NODE_AUTH_TOKEN: 'secret' }), /NODE_AUTH_TOKEN/);
  assert.throws(() => assertReleaseAuthEnv({ NPM_TOKEN: 'secret' }), /NPM_TOKEN/);
  assert.doesNotThrow(() =>
    assertReleaseAuthEnv({ NODE_AUTH_TOKEN: 'secret' }, { allowStaticToken: true })
  );
});

test('checkInstalledNpmCli rejects insufficient CLI versions, signals, and spawn errors', () => {
  assert.throws(
    () =>
      checkInstalledNpmCli({
        env: {},
        spawn: () => ({ status: 0, stdout: '11.14.1\n', stderr: '' }),
      }),
    /got 11\.14\.1/
  );
  assert.throws(
    () =>
      checkInstalledNpmCli({
        env: {},
        spawn: () => ({ status: null, signal: 'SIGKILL', stdout: '', stderr: '' }),
      }),
    /SIGKILL/
  );
  assert.throws(
    () =>
      checkInstalledNpmCli({
        env: {},
        spawn: () => ({ status: 1, stdout: '', stderr: 'npm missing' }),
      }),
    /npm missing/
  );
  const ok = checkInstalledNpmCli({
    env: {},
    spawn: () => ({ status: 0, stdout: '11.21.3\n', stderr: '' }),
  });
  assert.equal(ok.npmVersion, '11.21.3');
});
