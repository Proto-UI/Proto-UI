#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const IS_WINDOWS = process.platform === 'win32';
const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;

export function parseNpmCliVersion(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  const match = SEMVER_PATTERN.exec(value);
  if (!match) {
    throw new Error(`Unable to parse npm CLI version: ${JSON.stringify(raw)}`);
  }
  return {
    raw: value,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

/**
 * npm Trusted Publishing OIDC dist-tag management requires npm >= 11.21.0 (v11)
 * or >= 12.2.0 (v12). The older >= 11.5.1 check covers direct publish only and
 * fails during dist-tag promotion.
 */
export function isSupportedNpmCliVersion(raw) {
  const { raw: normalized, major, minor, patch } = parseNpmCliVersion(raw);
  const isPrerelease = normalized.includes('-');
  if (major === 11) return minor > 21 || (minor === 21 && (patch > 0 || !isPrerelease));
  if (major === 12) return minor > 2 || (minor === 2 && (patch > 0 || !isPrerelease));
  return major >= 13;
}

export function assertSupportedNpmCliVersion(raw) {
  const parsed = parseNpmCliVersion(raw);
  if (!isSupportedNpmCliVersion(parsed.raw)) {
    throw new Error(
      `npm OIDC publish and dist-tag management require npm >= 11.21.0 (v11) or >= 12.2.0 (v12); got ${parsed.raw}`
    );
  }
  return parsed;
}

export function assertReleaseAuthEnv(env = process.env, { allowStaticToken = false } = {}) {
  if (allowStaticToken) return;
  if (env.NODE_AUTH_TOKEN || env.NPM_TOKEN) {
    throw new Error('OIDC publish and promotion must not use NODE_AUTH_TOKEN or NPM_TOKEN.');
  }
}

export function checkInstalledNpmCli({
  spawn = spawnSync,
  env = process.env,
  allowStaticToken = false,
} = {}) {
  assertReleaseAuthEnv(env, { allowStaticToken });
  const result = spawn('npm', ['--version'], {
    encoding: 'utf8',
    shell: IS_WINDOWS,
    env,
  });
  if (result.error || result.signal || result.status !== 0) {
    const detail = [
      result.stdout?.trim(),
      result.stderr?.trim(),
      result.error?.message,
      result.signal ? `terminated by signal ${result.signal}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    throw new Error(`Failed to determine installed npm CLI version${detail ? `:\n${detail}` : ''}`);
  }
  const parsed = assertSupportedNpmCliVersion(result.stdout ?? '');
  return { npmVersion: parsed.raw, parsed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { npmVersion } = checkInstalledNpmCli();
    console.log(`npm=${npmVersion}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
