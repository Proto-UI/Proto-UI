// Auditable, fail-closed focused PR compiler test runner.
//
// Enumerates packages/compiler/test/**/*.node-test.mjs and verifies that every
// compiler test file is explicitly classified in scripts/ci/compiler-pr-tests.json
// as either selected for focused PR execution, covered by PR compiler gates, or
// explicitly full-only with a non-empty reason. Selected files that exist are
// executed in one `node --test` invocation (or separate invocations only when
// an entry declares `namePattern`).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_MANIFEST_PATH = 'scripts/ci/compiler-pr-tests.json';

const SKIP_DIRS = new Set(['node_modules', '.git', 'target', '.dart_tool', 'build']);
const ALLOWED_TOP_KEYS = new Set([
  'schemaVersion',
  'testDir',
  'testSuffix',
  'selected',
  'prGates',
  'fullOnly',
]);
const ALLOWED_SELECTED_KEYS = new Set(['file', 'required', 'reason', 'namePattern']);
const ALLOWED_PR_GATE_KEYS = new Set(['file', 'runner', 'reason']);
const ALLOWED_FULL_ONLY_KEYS = new Set(['file', 'reason']);

const scriptPath = fileURLToPath(import.meta.url);
const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function assertAllowedKeys(obj, allowed, label, errors) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      errors.push(`${label}: unknown field ${JSON.stringify(key)}`);
    }
  }
}

function validateRelativeTestFile(file, testDir, testSuffix, label, errors) {
  if (!isNonEmptyString(file)) {
    errors.push(`${label}: missing non-empty "file" path`);
    return false;
  }
  const prefix = `${testDir}/`;
  if (
    file.includes('\\') ||
    file.includes('//') ||
    file.startsWith('/') ||
    file.split('/').some((segment) => segment === '.' || segment === '..') ||
    !file.startsWith(prefix) ||
    !file.endsWith(testSuffix)
  ) {
    errors.push(
      `${label}: invalid test file ${JSON.stringify(file)} ` +
        `(must be normalized under ${prefix}*${testSuffix})`
    );
    return false;
  }
  return true;
}

export function discoverCompilerTests(
  root = defaultRepoRoot,
  { testDir = 'packages/compiler/test', testSuffix = '.node-test.mjs' } = {}
) {
  const baseDir = path.join(root, testDir);
  if (!existsSync(baseDir) || !statSync(baseDir).isDirectory()) {
    throw new Error(`Compiler test directory not found: ${testDir}`);
  }
  const found = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!entry.name.endsWith(testSuffix)) continue;
      found.push(path.relative(root, fullPath).replaceAll('\\', '/'));
    }
  };
  walk(baseDir);
  return found.sort();
}

export function loadCompilerPrTestManifest(
  root = defaultRepoRoot,
  manifestPath = DEFAULT_MANIFEST_PATH
) {
  const fullPath = path.isAbsolute(manifestPath) ? manifestPath : path.join(root, manifestPath);
  return JSON.parse(readFileSync(fullPath, 'utf8'));
}

function validateManifestHeader(manifest) {
  const errors = [];
  if (!isPlainObject(manifest)) {
    throw new Error('Compiler PR test manifest must be a JSON object');
  }
  assertAllowedKeys(manifest, ALLOWED_TOP_KEYS, 'manifest', errors);
  if (manifest.schemaVersion !== 1) {
    errors.push(`manifest: unsupported schemaVersion ${JSON.stringify(manifest.schemaVersion)}`);
  }
  const testDir = manifest.testDir;
  if (
    !isNonEmptyString(testDir) ||
    testDir.includes('\\') ||
    testDir.startsWith('/') ||
    testDir.endsWith('/') ||
    testDir.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    errors.push(`manifest: invalid testDir ${JSON.stringify(testDir)}`);
  }
  const testSuffix = manifest.testSuffix;
  if (!isNonEmptyString(testSuffix) || !testSuffix.startsWith('.')) {
    errors.push(`manifest: invalid testSuffix ${JSON.stringify(testSuffix)}`);
  }
  for (const field of ['selected', 'prGates', 'fullOnly']) {
    if (!Array.isArray(manifest[field])) {
      errors.push(`manifest: "${field}" must be an array`);
    }
  }
  if (errors.length > 0) {
    throw new Error(`Invalid compiler PR test manifest:\n- ${errors.join('\n- ')}`);
  }
  return { testDir, testSuffix };
}

export function auditCompilerPrTestManifest(manifest, discoveredFiles) {
  const { testDir, testSuffix } = validateManifestHeader(manifest);
  const errors = [];

  const seen = new Map();
  const register = (file, section, label) => {
    if (seen.has(file)) {
      errors.push(`${label}: duplicate classification for ${file} (already in ${seen.get(file)})`);
      return false;
    }
    seen.set(file, section);
    return true;
  };

  const selected = [];
  manifest.selected.forEach((entry, index) => {
    const label = `selected[${index}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${label}: entry must be an object`);
      return;
    }
    assertAllowedKeys(entry, ALLOWED_SELECTED_KEYS, label, errors);
    const validFile = validateRelativeTestFile(entry.file, testDir, testSuffix, label, errors);
    if (typeof entry.required !== 'boolean') {
      errors.push(`${label}: "required" must be a boolean`);
    }
    if (!isNonEmptyString(entry.reason)) {
      errors.push(`${label}: missing non-empty "reason"`);
    }
    if (entry.namePattern !== undefined && !isNonEmptyString(entry.namePattern)) {
      errors.push(`${label}: "namePattern" must be a non-empty string when specified`);
    }
    if (validFile && register(entry.file, 'selected', label)) {
      selected.push(entry);
    }
  });

  const prGates = [];
  manifest.prGates.forEach((entry, index) => {
    const label = `prGates[${index}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${label}: entry must be an object`);
      return;
    }
    assertAllowedKeys(entry, ALLOWED_PR_GATE_KEYS, label, errors);
    const validFile = validateRelativeTestFile(entry.file, testDir, testSuffix, label, errors);
    if (!isNonEmptyString(entry.runner)) {
      errors.push(`${label}: missing non-empty "runner"`);
    }
    if (!isNonEmptyString(entry.reason)) {
      errors.push(`${label}: missing non-empty "reason"`);
    }
    if (validFile && register(entry.file, 'prGates', label)) {
      prGates.push(entry);
    }
  });

  const fullOnly = [];
  manifest.fullOnly.forEach((entry, index) => {
    const label = `fullOnly[${index}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${label}: entry must be an object`);
      return;
    }
    assertAllowedKeys(entry, ALLOWED_FULL_ONLY_KEYS, label, errors);
    const validFile = validateRelativeTestFile(entry.file, testDir, testSuffix, label, errors);
    if (!isNonEmptyString(entry.reason)) {
      errors.push(`${label}: missing non-empty "reason"`);
    }
    if (validFile && register(entry.file, 'fullOnly', label)) {
      fullOnly.push(entry);
    }
  });

  const discovered = [...discoveredFiles].sort();
  if (discovered.length === 0) {
    errors.push(`No compiler test files discovered under ${testDir}`);
  }
  const discoveredSet = new Set(discovered);

  const unclassified = discovered.filter((file) => !seen.has(file));
  if (unclassified.length > 0) {
    errors.push(
      `Unclassified compiler test file(s) ` +
        `(classify each in ${DEFAULT_MANIFEST_PATH} as selected, prGates, or fullOnly with a reason):\n` +
        `  - ${unclassified.join('\n  - ')}`
    );
  }

  const selectedPresent = [];
  const selectedAbsentOptional = [];
  for (const entry of selected) {
    if (discoveredSet.has(entry.file)) {
      selectedPresent.push(entry);
    } else if (entry.required) {
      errors.push(`Missing required focused PR compiler test: ${entry.file}`);
    } else {
      selectedAbsentOptional.push(entry);
    }
  }

  for (const entry of prGates) {
    if (!discoveredSet.has(entry.file)) {
      errors.push(`Missing PR-gate compiler test: ${entry.file}`);
    }
  }

  for (const entry of fullOnly) {
    if (!discoveredSet.has(entry.file)) {
      errors.push(`Missing full-only compiler test (stale manifest entry): ${entry.file}`);
    }
  }

  if (selectedPresent.length === 0) {
    errors.push('Zero focused PR compiler tests are present to execute');
  }

  if (errors.length > 0) {
    throw new Error(`Compiler PR test audit failed:\n- ${errors.join('\n- ')}`);
  }

  const plainFiles = selectedPresent
    .filter((entry) => entry.namePattern === undefined)
    .map((entry) => entry.file);
  const patterned = selectedPresent.filter((entry) => entry.namePattern !== undefined);

  const invocations = [];
  if (plainFiles.length > 0) {
    invocations.push({
      args: ['--test', ...plainFiles],
      files: plainFiles,
      namePattern: null,
    });
  }
  for (const entry of patterned) {
    invocations.push({
      args: ['--test', `--test-name-pattern=${entry.namePattern}`, entry.file],
      files: [entry.file],
      namePattern: entry.namePattern,
    });
  }

  return {
    discoveredCount: discovered.length,
    selectedPresent,
    selectedAbsentOptional,
    prGates,
    fullOnly,
    invocations,
  };
}

export function runCompilerPrTests({
  root = defaultRepoRoot,
  manifestPath = DEFAULT_MANIFEST_PATH,
  checkOnly = false,
  env = process.env,
  spawnFn = spawnSync,
  log = console.log,
  errorLog = console.error,
} = {}) {
  const manifest = loadCompilerPrTestManifest(root, manifestPath);
  const { testDir, testSuffix } = validateManifestHeader(manifest);
  const discovered = discoverCompilerTests(root, { testDir, testSuffix });
  const plan = auditCompilerPrTestManifest(manifest, discovered);

  log(
    `[compiler-pr-tests] audited ${plan.discoveredCount} compiler test files: ` +
      `${plan.selectedPresent.length} selected ` +
      `(${plan.selectedAbsentOptional.length} optional absent), ` +
      `${plan.prGates.length} pr-gate, ${plan.fullOnly.length} full-only`
  );
  for (const entry of plan.selectedAbsentOptional) {
    log(`[compiler-pr-tests] optional registered test absent (not executed): ${entry.file}`);
  }
  if (checkOnly) {
    return { status: 0, plan };
  }

  for (const invocation of plan.invocations) {
    const result = spawnFn(process.execPath, invocation.args, {
      cwd: root,
      env,
      stdio: 'inherit',
    });
    if (result.error) {
      errorLog(`[compiler-pr-tests] failed to start node --test: ${result.error.message}`);
      return { status: 1, plan };
    }
    if (result.signal) {
      errorLog(`[compiler-pr-tests] node --test terminated by signal ${result.signal}`);
      return { status: 1, plan };
    }
    if (result.status !== 0) {
      return { status: result.status ?? 1, plan };
    }
  }
  return { status: 0, plan };
}

const commandFile = process.argv[1];
if (
  commandFile &&
  existsSync(commandFile) &&
  realpathSync(commandFile) === realpathSync(scriptPath)
) {
  const args = process.argv.slice(2);
  let checkOnly = false;
  for (const arg of args) {
    if (arg === '--check') {
      checkOnly = true;
    } else {
      console.error(`[compiler-pr-tests] unknown argument: ${arg}`);
      process.exit(1);
    }
  }
  try {
    const { status } = runCompilerPrTests({ checkOnly });
    process.exit(status);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
