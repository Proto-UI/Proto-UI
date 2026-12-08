import { spawn as defaultSpawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReleaseRegistryReader } from './registry-readback.mjs';

const IS_WINDOWS = process.platform === 'win32';
const PACKAGE_NAME = /^@proto\.ui\/[a-z0-9][a-z0-9.-]*$/;
const EXACT_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const STAGE_TAG = /^proto-stage-[0-9A-Za-z.-]+$/;
const STAGE_OR_PROBE_TAG = /^proto-(?:stage|promote)-[0-9A-Za-z.-]+$/;
const WRITABLE_DIST_TAG = /^(?:latest|next|proto-promote-[0-9A-Za-z.-]+)$/;

function collectNonEmptyLines(value) {
  return String(value ?? '')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);
}

function isRateLimitedError(lines) {
  const text = lines.join('\n');
  return /\b429\b/i.test(text) || /too many requests/i.test(text) || /rate limit/i.test(text);
}

function defaultSleepMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, Math.floor(ms)));
}

function runSubprocess(spawnImpl, command, args, options) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnImpl(command, args, {
        ...options,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({ status: null, signal: null, stdout: '', stderr: '', error });
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      finish({ status: null, signal: null, stdout, stderr, error });
    });
    child.on('close', (status, signal) => {
      finish({ status, signal, stdout, stderr, error: null });
    });
  });
}

/**
 * Registry adapter bridging stageReleaseTarballs and promoteReleaseTags onto
 * authorized `npm publish <tarball> --tag proto-stage-*` and `npm dist-tag`
 * operations, paired with unauthenticated fresh HTTP readback.
 */
export function createNpmRegistryAdapter({
  registry = 'https://registry.npmjs.org/',
  access = 'public',
  otp,
  npmCacheDir = join(tmpdir(), 'proto-ui-npm-cache'),
  userConfigPath,
  publishDelayMs = 0,
  maxPublishRetries = 2,
  retryDelayMs = 15_000,
  timeoutMs = 10_000,
  spawn = defaultSpawn,
  sleep = defaultSleepMs,
  env = process.env,
} = {}) {
  const reader = createReleaseRegistryReader({ registry, timeoutMs });
  let uploadCount = 0;

  function buildEnv() {
    mkdirSync(npmCacheDir, { recursive: true });
    const next = {
      ...env,
      npm_config_cache: npmCacheDir,
    };
    if (userConfigPath) {
      next.npm_config_userconfig = userConfigPath;
    }
    return next;
  }

  async function runNpmWithRetry(npmArgs, label, { delayBefore = false } = {}) {
    if (delayBefore && publishDelayMs > 0) {
      await sleep(publishDelayMs);
    }
    const maxAttempts = Math.max(1, Number(maxPublishRetries) + 1);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const result = await runSubprocess(spawn, 'npm', npmArgs, {
        shell: IS_WINDOWS,
        env: buildEnv(),
      });
      const errors = collectNonEmptyLines(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
      if (result.error || result.signal || result.status === null) {
        if (result.error) errors.push(result.error.message);
        if (result.signal) errors.push(`Process terminated by signal ${result.signal}`);
        throw new Error(`${label} did not exit normally\n${errors.join('\n')}`);
      }
      if (result.status === 0) {
        return {
          code: 0,
          stdout: result.stdout ?? '',
          stderr: result.stderr ?? '',
          attempt,
          maxAttempts,
        };
      }
      if (!isRateLimitedError(errors) || attempt >= maxAttempts) {
        throw new Error(`${label} failed\n${errors.join('\n')}`);
      }
      if (retryDelayMs > 0) {
        await sleep(retryDelayMs * attempt);
      }
    }
    throw new Error(`${label} exhausted retry attempts`);
  }

  async function upload({ name, version, bytes, tag }) {
    if (typeof name !== 'string' || !PACKAGE_NAME.test(name)) {
      throw new Error(`Invalid package name for upload: ${String(name)}`);
    }
    if (typeof version !== 'string' || !EXACT_VERSION.test(version)) {
      throw new Error(`Invalid exact version for upload: ${String(version)}`);
    }
    if (typeof tag !== 'string' || !STAGE_TAG.test(tag)) {
      throw new Error(`Upload must use a staging dist-tag (proto-stage-*), got: ${String(tag)}`);
    }
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
      throw new Error(`Expected packed tarball bytes for ${name}`);
    }

    const tempDir = mkdtempSync(join(tmpdir(), 'proto-ui-upload-tgz-'));
    try {
      const tarballPath = join(tempDir, 'package.tgz');
      writeFileSync(tarballPath, bytes);
      const args = [
        'publish',
        tarballPath,
        '--access',
        access,
        '--tag',
        tag,
        '--registry',
        registry,
      ];
      if (otp) args.push('--otp', otp);
      const delayBefore = uploadCount > 0;
      uploadCount += 1;
      return await runNpmWithRetry(args, `npm publish ${name}@${version} --tag ${tag}`, {
        delayBefore,
      });
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }

  async function setTag(name, version, tag) {
    if (typeof name !== 'string' || !PACKAGE_NAME.test(name)) {
      throw new Error(`Invalid package name for dist-tag add: ${String(name)}`);
    }
    if (typeof version !== 'string' || !EXACT_VERSION.test(version)) {
      throw new Error(`Invalid exact version for dist-tag add: ${String(version)}`);
    }
    if (typeof tag !== 'string' || !WRITABLE_DIST_TAG.test(tag)) {
      throw new Error(`Invalid dist-tag target: ${String(tag)}`);
    }
    const args = ['dist-tag', 'add', `${name}@${version}`, tag, '--registry', registry];
    if (otp) args.push('--otp', otp);
    return await runNpmWithRetry(args, `npm dist-tag add ${name}@${version} ${tag}`);
  }

  async function removeTag(name, tag) {
    if (typeof name !== 'string' || !PACKAGE_NAME.test(name)) {
      throw new Error(`Invalid package name for dist-tag rm: ${String(name)}`);
    }
    if (typeof tag !== 'string' || !STAGE_OR_PROBE_TAG.test(tag)) {
      throw new Error(`Refusing to remove non-staging dist-tag: ${String(tag)}`);
    }
    const args = ['dist-tag', 'rm', name, tag, '--registry', registry];
    if (otp) args.push('--otp', otp);
    return await runNpmWithRetry(args, `npm dist-tag rm ${name} ${tag}`);
  }

  /**
   * Probe dist-tag write authorization for every package in the release BOM
   * using a non-consumer probe tag (`proto-promote-<version>`) before touching
   * any consumer channel (`latest`/`next`).
   *
   * Must NOT probe `proto-stage-<version>` because npm `dist-tag add` exits 0
   * client-side without hitting the dist-tags write endpoint when the tag
   * already points at the same version.
   */
  async function verifyDistTagAuthorization({ entries, version }) {
    if (typeof version !== 'string' || !EXACT_VERSION.test(version)) {
      throw new Error(`Invalid release version for dist-tag probe: ${String(version)}`);
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new Error('Cannot probe dist-tag authorization for an empty release BOM');
    }
    const probeTag = `proto-promote-${version}`;
    for (const entry of entries) {
      if (entry?.version !== version) {
        throw new Error(`Dist-tag probe entry version mismatch for ${entry?.name}`);
      }
      // Clear any leftover probe tag from an earlier aborted run so npm cannot short-circuit.
      if ((await reader.readStageTag(entry.name, probeTag)) === version) {
        await removeTag(entry.name, probeTag);
      }
      await setTag(entry.name, version, probeTag);
      const observed = await reader.readStageTag(entry.name, probeTag);
      if (observed !== version) {
        throw new Error(
          `Dist-tag authorization probe readback mismatch for ${entry.name} (${probeTag}=${observed})`
        );
      }
      await removeTag(entry.name, probeTag);
    }
    return { probeTag, verifiedCount: entries.length };
  }

  return {
    readIntegrity: reader.readIntegrity,
    readTag: reader.readTag,
    readStageTag: reader.readStageTag,
    upload,
    setTag,
    removeTag,
    verifyDistTagAuthorization,
  };
}
