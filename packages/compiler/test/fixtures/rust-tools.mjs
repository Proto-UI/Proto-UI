// Shared Rust tool lookup for compiler Node tests.
//
// In controlled CI lanes, set PROTO_UI_REQUIRE_RUST_TOOLS=1 so missing rustc or
// rustfmt fails closed with the tool name instead of skipping. Locally, when the
// flag is unset, missing tools emit an explicit diagnostic that the skip is not
// verification evidence before calling t.skip().
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

export const REQUIRE_RUST_TOOLS_ENV = 'PROTO_UI_REQUIRE_RUST_TOOLS';

const OVERRIDE_ENV = {
  rustc: 'PUI_RUSTC',
  rustfmt: 'PUI_RUSTFMT',
};

export function isRustToolsRequired(env = process.env) {
  const raw = env[REQUIRE_RUST_TOOLS_ENV];
  if (raw === undefined || raw === '') return false;
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  throw new Error(
    `Invalid ${REQUIRE_RUST_TOOLS_ENV} value ${JSON.stringify(raw)}; expected "1" or "0".`
  );
}

export function rustToolCandidates(name, { env = process.env, homedir = os.homedir() } = {}) {
  const overrideKey = OVERRIDE_ENV[name];
  const override = overrideKey ? env[overrideKey]?.trim() : '';
  if (override) return [override];
  const candidates = [name];
  const cargoHome = env.CARGO_HOME?.trim();
  if (cargoHome) {
    candidates.push(path.join(cargoHome, 'bin', name));
  }
  const home = env.HOME?.trim() || homedir;
  if (home) {
    candidates.push(path.join(home, '.cargo', 'bin', name));
  }
  return [...new Set(candidates)];
}

function summarizeProbeFailure(bin, result) {
  if (result.error) {
    return `${bin}: ${result.error.code ?? result.error.message}`;
  }
  const status = result.signal ? `signal ${result.signal}` : `exit ${result.status}`;
  const detail = (result.stderr || result.stdout || '').trim().split(/\r?\n/)[0];
  return detail ? `${bin}: ${status} (${detail})` : `${bin}: ${status}`;
}

export function findRustTool(name, { env = process.env, homedir = os.homedir(), probe } = {}) {
  const runProbe = probe ?? ((bin) => spawnSync(bin, ['--version'], { env, encoding: 'utf8' }));
  const attempts = [];
  for (const bin of rustToolCandidates(name, { env, homedir })) {
    const result = runProbe(bin, name);
    if (!result.error && result.status === 0) {
      return { found: true, name, bin };
    }
    attempts.push(summarizeProbeFailure(bin, result));
  }
  return { found: false, name, attempts };
}

export function resolveRustTools(t, names, detail = '', options = {}) {
  const env = options.env ?? process.env;
  const required = isRustToolsRequired(env);
  const resolved = {};
  const missing = [];
  for (const name of names) {
    const probe = findRustTool(name, options);
    if (probe.found) {
      resolved[name] = probe.bin;
    } else {
      missing.push(probe);
    }
  }
  if (missing.length === 0) return resolved;

  const toolNames = missing.map((item) => item.name).join(', ');
  const contextSuffix = detail ? ` (${detail})` : '';
  const probeSummary = missing.flatMap((item) => item.attempts).join('; ');

  if (required) {
    assert.fail(
      `Missing required Rust tool(s): ${toolNames}${contextSuffix}. ` +
        `Probes: ${probeSummary || 'none'}. ` +
        `${REQUIRE_RUST_TOOLS_ENV}=${env[REQUIRE_RUST_TOOLS_ENV]} ` +
        `forbids skipping Rust verification.`
    );
  }

  const diagnostic =
    `Rust tool(s) unavailable: ${toolNames}${contextSuffix}. ` +
    `Skipping locally; this skip is not verification evidence ` +
    `(set ${REQUIRE_RUST_TOOLS_ENV}=1 to fail closed).`;
  t.diagnostic(diagnostic);
  t.skip(diagnostic);
  return null;
}
