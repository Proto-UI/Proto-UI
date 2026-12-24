// Entry-tagged manifest selector around run-test-chain.mjs (built-ins + local runner only).
// Never executes shell strings and never recurses into `pnpm test`: filters the top-level array
// from `--steps-json` by `--entry`, prunes cross-entry `dependsOn`, rejects duplicate checks in
// the selected entry, writes a temporary top-level array file in the OS temp dir, spawns
// `run-test-chain.mjs --steps-json <temp file>`, and always removes the temporary directory.

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parseTestChainArgs, UsageError } from './run-test-chain.mjs';

export const ENTRY_TAGS = Object.freeze(['default', 'all', 'dev', 'pr', 'release']);

const runnerPath = fileURLToPath(new URL('./run-test-chain.mjs', import.meta.url));

export function stepHasEntry(step, entry) {
  return Array.isArray(step.entry) ? step.entry.includes(entry) : step.entry === entry;
}

function commandSignature(step) {
  return JSON.stringify([step.command, step.args ?? [], step.shell ?? false]);
}

export function selectManifestSteps(manifest, entry) {
  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new UsageError('steps manifest must be a non-empty top-level array');
  }
  if (typeof entry !== 'string' || !entry.trim()) throw new UsageError('--entry is required');
  const allIds = new Set();
  for (const step of manifest) {
    if (!step || typeof step.id !== 'string' || !step.id.trim() || allIds.has(step.id)) {
      throw new UsageError(`Invalid or duplicate manifest step id: ${step?.id}`);
    }
    if (typeof step.command !== 'string' || !step.command || step.shell !== false) {
      throw new UsageError(`Manifest step ${step.id} must set shell:false and a binary command`);
    }
    allIds.add(step.id);
  }
  for (const step of manifest) {
    for (const dep of step.dependsOn ?? []) {
      if (!allIds.has(dep)) throw new UsageError(`Unknown dependency ${dep} of ${step.id}`);
    }
  }
  const selected = manifest.filter((step) => stepHasEntry(step, entry));
  if (!selected.length) throw new UsageError(`No steps tagged for entry: ${entry}`);
  const ids = new Set(selected.map((step) => step.id));
  const signatures = new Set();
  for (const step of selected) {
    const sig = commandSignature(step);
    if (signatures.has(sig)) throw new UsageError(`Duplicate check in entry ${entry}: ${step.id}`);
    signatures.add(sig);
  }
  return selected.map((step) => ({
    ...step,
    dependsOn: (step.dependsOn ?? []).filter((dep) => ids.has(dep)),
  }));
}

export function parseManifestWrapperArgs(argv) {
  const rest = [];
  let entry;
  let stepsJson;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--entry' || arg.startsWith('--entry=')) {
      if (entry !== undefined) throw new UsageError('Duplicate --entry');
      entry = arg === '--entry' ? argv[++i] : arg.slice('--entry='.length);
      if (!entry || entry.startsWith('--')) throw new UsageError('Missing value: --entry');
    } else if (arg === '--steps-json' || arg.startsWith('--steps-json=')) {
      if (stepsJson !== undefined) throw new UsageError('Duplicate --steps-json');
      stepsJson = arg === '--steps-json' ? argv[++i] : arg.slice('--steps-json='.length);
      if (!stepsJson || stepsJson.startsWith('--'))
        throw new UsageError('Missing value: --steps-json');
    } else {
      rest.push(arg);
    }
  }
  const runnerArgs = parseTestChainArgs(rest);
  if (!runnerArgs.help && (stepsJson === undefined || entry === undefined)) {
    throw new UsageError('Both --steps-json and --entry are required');
  }
  return { entry, stepsJson, runnerArgs, rest };
}

async function cliMain() {
  const { entry, stepsJson, runnerArgs, rest } = parseManifestWrapperArgs(process.argv.slice(2));
  if (runnerArgs.help) {
    process.stdout.write(
      'Usage: run-test-manifest.mjs --steps-json <manifest.json> --entry <tag> [runner flags]\n'
    );
    return;
  }
  const manifestPath = path.resolve(process.cwd(), stepsJson);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const selected = selectManifestSteps(manifest, entry);
  const dir = mkdtempSync(path.join(tmpdir(), 'proto-ui-test-chain-'));
  const tmpSteps = path.join(dir, 'steps.json');
  writeFileSync(tmpSteps, JSON.stringify(selected, null, 2) + '\n');
  try {
    const code = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [runnerPath, '--steps-json', tmpSteps, ...rest], {
        cwd: process.cwd(),
        env: process.env,
        shell: false,
        stdio: 'inherit',
      });
      const onSignal = (sig) => child.kill(sig);
      process.once('SIGINT', onSignal);
      process.once('SIGTERM', onSignal);
      child.on('error', (err) => {
        process.removeListener('SIGINT', onSignal);
        process.removeListener('SIGTERM', onSignal);
        reject(err);
      });
      child.on('close', (exitCode, signal) => {
        process.removeListener('SIGINT', onSignal);
        process.removeListener('SIGTERM', onSignal);
        resolve(exitCode ?? (signal ? 1 : 1));
      });
    });
    process.exitCode = code;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await cliMain();
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = err?.name === 'UsageError' ? 64 : 1;
  }
}
