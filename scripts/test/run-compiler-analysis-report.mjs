// Bounded compiler-analysis report runner (distinct from `test:compiler-analysis`).
//
// Preserves the execution primitive of root `test:compiler-analysis`
// (`node --test --test-concurrency=2 packages/compiler/test/*.node-test.mjs`) while
// recording per-file results and logs. Independent of PR compiler classification
// (`scripts/ci/compiler-pr-tests.mjs`) and `check:compiler-gates`.
//
// Semantics and selection:
// - Default selection equals the non-recursive shell glob
//   `packages/compiler/test/*.node-test.mjs`, sorted, matching test:compiler-analysis.
// - Each selected file runs as `node --test --test-concurrency=2 <file>` in its own
//   child process with cwd at the repository root. A fixed-size worker pool
//   (default concurrency 2) bounds how many files run concurrently, matching the
//   file-level parallelism of `--test-concurrency=2`. Right before spawning each
//   child, the selected file is re-opened with O_NOFOLLOW and its identity
//   verified. On Linux the child receives `/proc/<runner-pid>/fd/<fd>` (kept open
//   until child close); on non-Linux the verified descriptor is inherited as child
//   fd 3 and a preloaded ESM hook reads the entry module from that descriptor with
//   --test-isolation=none instead of reopening the pathname. Replacing the
//   directory entry or an ancestor with a symlink after validation therefore
//   cannot make the child execute swapped-in outside code.
// - Node's test runner forwards a test file's own stdout and stderr into the child
//   process's stdout together with its report. This runner retains the child
//   process's stdout and stderr streams verbatim and separately per file.
// - Every selected file runs to completion (no fail-fast skipping of siblings).
//   Runner exit status is 0 only when all selected files pass; it is 1 when any
//   child fails (nonzero exit, signal, spawn/log error) or on invalid arguments or
//   an empty selection.
//
// Options (also available via `corepack pnpm@10.32.1 test:compiler-analysis:report -- ...`):
//   --only <path>       Run only this test file (repeatable). Must be an existing
//                       real regular file inside the repository (symlink files and
//                       symlink directory components are rejected). Overrides the
//                       default glob before --skip filtering. Paths are reported
//                       relative to the repository root with `/` separators.
//   --skip <path>       Exclude this test file (repeatable). Applies to both the
//                       default glob and --only lists. Skipping an absent file is a
//                       no-op; producing zero selected files is an error.
//   --output-dir <dir>  Directory for report.json and files/ artifacts. Defaults
//                       to a fresh mkdtemp directory under the system temp dir.
//   --concurrency <n>   Positive integer maximum concurrent child processes
//                       (default 2). Retains --test-concurrency=2 in each child.
//   -h, --help          Print this usage summary and exit 0.
//   Bare '--' tokens are ignored (repository convention for pnpm's '--' separator).
//
// Report schema (`schemaVersion: 1`, at `<outputDir>/report.json`):
//   kind, schemaVersion, status ("running"|"passed"|"failed"), passed (bool|null),
//   exitCode (0|1|null while running), startedAt, finishedAt, durationMs,
//   nodeVersion, executable, nodeArgs, removedEnvKeys, defaultGlob, repoRoot,
//   outputDir, options,
//   summary { selected, pending, running, completed, passed, failed }, results.
// Each entry of `results` (stable sorted selection order):
//   file, status ("pending"|"running"|"passed"|"failed"), passed (bool|null),
//   startedAt, finishedAt (ISO-8601 strings or null), durationMs (int ms or null),
//   exitCode (int|null), signal (string|null), error (string|null),
//   stdoutPath, stderrPath, resultPath (POSIX paths relative to report.json's dir).
// All JSON writes use same-directory temp write + atomic rename. report.json and
// per-file JSON are written on initialization, on every child start/finish, and at
// final completion so callers can inspect partial progress (`status: "running"`,
// `finishedAt: null`, `passed: null`) without ever reading truncated JSON.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  constants,
  closeSync,
  createWriteStream,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { finished } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_GLOB = 'packages/compiler/test/*.node-test.mjs';
export const DEFAULT_CONCURRENCY = 2;
export const REPORT_KIND = 'compiler-analysis-report';

const DEFAULT_TEST_DIR = 'packages/compiler/test';
const DEFAULT_TEST_SUFFIX = '.node-test.mjs';
const NODE_TEST_ARGS = ['--test', '--test-concurrency=2'];
// Node's test runner sets NODE_TEST_CONTEXT=child-v8 inside its test worker
// processes. If a child `node --test` inherits it (e.g. when this runner or a
// caller runs under node --test), the grandchild runs in child protocol mode,
// emits no standalone report on stdout and exits 0 even when tests fail.
// Removing it restores the standalone test:compiler-analysis semantics.
const REMOVED_ENV_KEYS = ['NODE_TEST_CONTEXT'];

export function compilerTestChildEnv(env = process.env) {
  const childEnv = { ...env };
  for (const key of REMOVED_ENV_KEYS) delete childEnv[key];
  return childEnv;
}

// Non-Linux descriptor transport: the child inherits the verified open file as
// descriptor 3 and a data: URL preload registers ESM hooks that read the entry
// module's bytes from that descriptor using positional reads (offset stays 0).
// /dev/fd/<n> is avoided because on some platforms (e.g. macOS) it resolves via a
// symlink to the file path rather than binding to the open file description.
const NON_LINUX_BOUND_FD = 3;
const BOUND_URL_ENV = 'PUI_COMPILER_REPORT_BOUND_URL';
const BOUND_FD_ENV = 'PUI_COMPILER_REPORT_BOUND_FD';
const BOUND_FORMAT_ENV = 'PUI_COMPILER_REPORT_BOUND_FORMAT';
const BOUND_HOOKS_SOURCE = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === process.env.${BOUND_URL_ENV}) {
    return { url: specifier, format: process.env.${BOUND_FORMAT_ENV}, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
export async function load(url, context, nextLoad) {
  if (url === process.env.${BOUND_URL_ENV}) {
    const fs = await import('node:fs');
    const fd = Number(process.env.${BOUND_FD_ENV});
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const n = fs.readSync(fd, buf, offset, size - offset, offset);
      if (n === 0) break;
      offset += n;
    }
    return {
      format: process.env.${BOUND_FORMAT_ENV},
      source: buf.subarray(0, offset).toString('utf8'),
      shortCircuit: true,
    };
  }
  return nextLoad(url, context);
}
`;
const toDataModuleUrl = (source) =>
  `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`;
const BOUND_PRELOAD_URL = toDataModuleUrl(
  `import { register } from 'node:module';\nregister(${JSON.stringify(toDataModuleUrl(BOUND_HOOKS_SOURCE))});\n`
);

export const USAGE = `Usage: node scripts/test/run-compiler-analysis-report.mjs [options]
   or: corepack pnpm@10.32.1 test:compiler-analysis:report -- [options]

Runs compiler test files through \`node --test --test-concurrency=2 <file>\` in a
bounded worker pool and writes an atomic JSON report plus per-file stdout/stderr
logs and per-file JSON results. Independent of PR compiler test classification
and check:compiler-gates; leaves \`test:compiler-analysis\` unchanged (self-tests
run through \`test:compiler-analysis:report-tests\`).

Immediately before spawning each child, the selected file is re-opened with
O_NOFOLLOW and verified to be a regular file whose identity did not change. On
Linux the child receives /proc/<runner-pid>/fd/<fd> (held open until child close)
rather than the swappable directory entry. On other platforms the verified
descriptor is inherited as fd 3 and a preloaded ESM hook loads the test entry from
that descriptor (--test-isolation=none), never reopening the directory entry. A
symlink replacement after validation cannot execute swapped-in outside code.

Options:
  --only <path>         Run only this test file (repeatable). Must be an existing
                        real regular file inside the repository (symlinks are
                        rejected). Without --only, the selection is
                        packages/compiler/test/*.node-test.mjs (top-level files,
                        matching test:compiler-analysis).
  --skip <path>         Exclude this test file (repeatable). Applied to the default
                        glob or the --only list. An empty result is an error.
  --output-dir <dir>    Output directory for report.json and files/* artifacts.
                        Defaults to a fresh directory in the system temp dir.
  --concurrency <n>     Maximum concurrent test files (positive integer, default 2).
  -h, --help            Show this help and exit 0.

A bare '--' separator (passed by pnpm run <script> -- <args>) is ignored.

Exit status: 0 when every selected file passes; 1 if any selected child fails or
on invalid arguments or an empty selection. Per-file exitCode and signal in
report.json are preserved verbatim from each \`node --test\` child process.
NODE_TEST_CONTEXT is removed from child env so runs nested inside another
node --test process never attach to an ancestor child protocol or fake a pass.
`;

const scriptPath = fileURLToPath(import.meta.url);
const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));

function isInsideRoot(rootAbs, rel) {
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function normalizeRepoRelative(rootAbs, raw, label) {
  if (typeof raw !== 'string' || raw === '' || raw.trim() !== raw || raw.includes('\0')) {
    throw new Error(`${label} requires a non-empty normalized path, got ${JSON.stringify(raw)}`);
  }
  const rel = path.relative(rootAbs, path.resolve(rootAbs, raw));
  if (!isInsideRoot(rootAbs, rel)) {
    throw new Error(`${label} path must stay inside the repository root: ${JSON.stringify(raw)}`);
  }
  return rel.split(path.sep).join('/');
}

function isRealPathInsideRoot(rootReal, absPath) {
  let real;
  try {
    real = realpathSync(absPath);
  } catch {
    return false;
  }
  return isInsideRoot(rootReal, path.relative(rootReal, real));
}

function assertRealDirectory(rootAbs, rootReal, relDir) {
  let current = rootAbs;
  for (const segment of relDir.split('/')) {
    current = path.join(current, segment);
    let stats;
    try {
      stats = lstatSync(current);
    } catch {
      throw new Error(`Compiler test directory does not exist: ${relDir}`);
    }
    if (stats.isSymbolicLink()) {
      throw new Error(`Compiler test directory must not traverse a symbolic link: ${relDir}`);
    }
    if (!stats.isDirectory()) {
      throw new Error(`Compiler test path is not a directory: ${relDir}`);
    }
  }
  if (!isRealPathInsideRoot(rootReal, current)) {
    throw new Error(`Compiler test directory resolves outside the repository root: ${relDir}`);
  }
}

function assertRealFileSelection(rootAbs, rootReal, file, label) {
  let current = rootAbs;
  const segments = file.split('/');
  for (let i = 0; i < segments.length; i += 1) {
    current = path.join(current, segments[i]);
    let stats;
    try {
      stats = lstatSync(current);
    } catch {
      throw new Error(`${label} does not exist or is not a regular file: ${file}`);
    }
    if (stats.isSymbolicLink()) {
      throw new Error(`${label} must not be or traverse a symbolic link: ${file}`);
    }
    if (i < segments.length - 1 ? !stats.isDirectory() : !stats.isFile()) {
      throw new Error(`${label} does not exist or is not a regular file: ${file}`);
    }
  }
  if (!isRealPathInsideRoot(rootReal, current)) {
    throw new Error(`${label} resolves outside the repository root: ${file}`);
  }
}

const DIRECTORY_OPEN_FLAGS =
  constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0);
const FILE_OPEN_FLAGS =
  constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

function sameFileIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

/**
 * Open `file` (a normalized repo-relative path) bound to its validated inode.
 * Returns `{ fd, target }`: the caller owns `fd` and must keep it open until the
 * child has closed and then close it. `target` is passed to `node --test`:
 * `/proc/<this-pid>/fd/<fd>` on Linux (kernel-bound to the open file description
 * across child and grandchild opens), or the absolute path elsewhere (whose bytes
 * runCompilerAnalysisReport supplies from inherited `fd` via its loader hook).
 */
export function openSelectedTestTarget(
  rootAbs,
  rootReal,
  file,
  label = 'Selected compiler test',
  { platform = process.platform, fstatFn = fstatSync } = {}
) {
  const segments = file.split('/');
  let dirFd = null;
  let fileFd = null;
  const openDir = (dirPath) => {
    try {
      return openSync(dirPath, DIRECTORY_OPEN_FLAGS);
    } catch (err) {
      if (err && err.code === 'ELOOP') {
        throw new Error(`${label} must not be or traverse a symbolic link: ${file}`, {
          cause: err,
        });
      }
      throw new Error(`${label} directory cannot be opened safely: ${file}`, { cause: err });
    }
  };
  try {
    if (platform === 'linux') {
      // Anchor at rootReal so even rootAbs symlink components cannot redirect
      // intermediate traversal; mirror producer-stat-inventory fd-relative walk.
      dirFd = openDir(rootReal);
      if (!fstatFn(dirFd).isDirectory()) {
        throw new Error(`${label} repository root is not a directory: ${file}`);
      }

      for (let i = 0; i < segments.length; i += 1) {
        const isLeaf = i === segments.length - 1;
        const candidate = `/proc/self/fd/${dirFd}/${segments[i]}`;
        let stats;
        try {
          stats = lstatSync(candidate);
        } catch {
          throw new Error(`${label} does not exist or is not a regular file: ${file}`);
        }
        if (stats.isSymbolicLink()) {
          throw new Error(`${label} must not be or traverse a symbolic link: ${file}`);
        }
        if (isLeaf ? !stats.isFile() : !stats.isDirectory()) {
          throw new Error(`${label} does not exist or is not a regular file: ${file}`);
        }

        if (isLeaf) {
          try {
            fileFd = openSync(candidate, FILE_OPEN_FLAGS);
          } catch (err) {
            if (err && err.code === 'ELOOP') {
              throw new Error(`${label} must not be or traverse a symbolic link: ${file}`, {
                cause: err,
              });
            }
            throw new Error(`${label} could not be opened safely: ${file}`, { cause: err });
          }
          const opened = fstatFn(fileFd);
          if (!opened.isFile() || !sameFileIdentity(stats, opened)) {
            throw new Error(`${label} changed while opening: ${file}`);
          }
          let real;
          try {
            real = realpathSync(`/proc/self/fd/${fileFd}`);
          } catch (err) {
            throw new Error(`${label} changed while opening: ${file}`, { cause: err });
          }
          if (!isInsideRoot(rootReal, path.relative(rootReal, real))) {
            throw new Error(`${label} resolves outside the repository root: ${file}`);
          }
        } else {
          const nextDirFd = openDir(candidate);
          // Transfer ownership to dirFd before fstatFn so the outer finally
          // closes nextDirFd even when fstatFn throws.
          closeSync(dirFd);
          dirFd = nextDirFd;
          const opened = fstatFn(dirFd);
          if (!opened.isDirectory() || !sameFileIdentity(stats, opened)) {
            throw new Error(`${label} directory changed while opening: ${file}`);
          }
        }
      }
      closeSync(dirFd);
      dirFd = null;
      return { fd: fileFd, target: `/proc/${process.pid}/fd/${fileFd}` };
    }

    // Non-Linux fallback: full segment lstat check + O_NOFOLLOW open identity
    // check. runCompilerAnalysisReport passes fileFd to the child and binds child
    // input to it; fileFd is kept open by the caller until child close.
    assertRealFileSelection(rootAbs, rootReal, file, label);
    const absFile = path.join(rootAbs, ...segments);
    const before = lstatSync(absFile);
    try {
      fileFd = openSync(absFile, FILE_OPEN_FLAGS);
    } catch (err) {
      if (err && err.code === 'ELOOP') {
        throw new Error(`${label} must not be or traverse a symbolic link: ${file}`, {
          cause: err,
        });
      }
      throw new Error(`${label} could not be opened safely: ${file}`, { cause: err });
    }
    const opened = fstatFn(fileFd);
    if (!opened.isFile() || !sameFileIdentity(before, opened)) {
      throw new Error(`${label} changed while opening: ${file}`);
    }
    return { fd: fileFd, target: absFile };
  } catch (err) {
    if (fileFd !== null) closeSync(fileFd);
    throw err;
  } finally {
    if (dirFd !== null) closeSync(dirFd);
  }
}

export function discoverDefaultCompilerTests(root = defaultRepoRoot) {
  const rootAbs = path.resolve(root);
  const rootReal = realpathSync(rootAbs);
  assertRealDirectory(rootAbs, rootReal, DEFAULT_TEST_DIR);
  const entries = readdirSync(path.join(rootAbs, DEFAULT_TEST_DIR), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (
      entry.isDirectory() ||
      entry.name.startsWith('.') ||
      !entry.name.endsWith(DEFAULT_TEST_SUFFIX)
    ) {
      continue;
    }
    const file = `${DEFAULT_TEST_DIR}/${entry.name}`;
    assertRealFileSelection(rootAbs, rootReal, file, 'default compiler test entry');
    files.push(file);
  }
  return files.sort();
}

export function resolveSelection(root = defaultRepoRoot, { only = [], skip = [] } = {}) {
  const rootAbs = path.resolve(root);
  const rootReal = realpathSync(rootAbs);
  const onlyNormalized = only.map((value) => normalizeRepoRelative(rootAbs, value, '--only'));
  const skipSet = new Set(skip.map((value) => normalizeRepoRelative(rootAbs, value, '--skip')));

  let candidates;
  if (onlyNormalized.length > 0) {
    candidates = [...new Set(onlyNormalized)].sort();
    for (const file of candidates) {
      assertRealFileSelection(rootAbs, rootReal, file, '--only test file');
    }
  } else {
    candidates = discoverDefaultCompilerTests(rootAbs);
  }

  const files = candidates.filter((file) => !skipSet.has(file));
  if (files.length === 0) {
    throw new Error(
      `Empty compiler test selection: no files remain after --only/--skip ` +
        `(default selection is ${DEFAULT_GLOB})`
    );
  }

  return { files, only: onlyNormalized, skip: [...skipSet].sort() };
}

export function parseArgs(argv) {
  const options = {
    only: [],
    skip: [],
    outputDir: undefined,
    concurrency: DEFAULT_CONCURRENCY,
    help: false,
  };
  const valueFlags = new Set(['--only', '--skip', '--output-dir', '--concurrency']);

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '-h' || arg === '--help') {
      options.help = true;
      continue;
    }
    if (typeof arg !== 'string' || !arg.startsWith('--')) {
      throw new Error(
        `Unknown argument: ${JSON.stringify(arg)} (use --only <path> for each file; see --help)`
      );
    }
    const eq = arg.indexOf('=');
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? undefined : arg.slice(eq + 1);
    if (!valueFlags.has(flag)) {
      throw new Error(`Unknown option: ${flag} (see --help)`);
    }

    let value;
    if (inline !== undefined) {
      value = inline;
    } else {
      value = argv[i + 1];
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new Error(`${flag} requires a non-empty value`);
      }
      i += 1;
    }
    if (value === '') {
      throw new Error(`${flag} requires a non-empty value`);
    }

    if (flag === '--only') options.only.push(value);
    else if (flag === '--skip') options.skip.push(value);
    else if (flag === '--output-dir') options.outputDir = value;
    else if (flag === '--concurrency') {
      if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new Error(`--concurrency requires a positive integer, got ${JSON.stringify(value)}`);
      }
      options.concurrency = Number(value);
    }
  }

  return options;
}

let tempWriteCounter = 0;

function atomicWriteJson(targetPath, value) {
  const dir = path.dirname(targetPath);
  tempWriteCounter += 1;
  const tmpPath = path.join(
    dir,
    `.${path.basename(targetPath)}.${process.pid}.${tempWriteCounter}.tmp`
  );
  try {
    writeFileSync(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    renameSync(tmpPath, targetPath);
  } finally {
    rmSync(tmpPath, { force: true });
  }
}

function artifactPaths(index, file) {
  const digest = createHash('sha256').update(file).digest('hex').slice(0, 12);
  const base = path.posix.basename(file).replace(/[^A-Za-z0-9._-]/g, '_');
  const stem = `${String(index + 1).padStart(4, '0')}-${digest}-${base}`;
  return {
    stdoutPath: `files/${stem}.stdout.log`,
    stderrPath: `files/${stem}.stderr.log`,
    resultPath: `files/${stem}.json`,
  };
}

export async function runCompilerAnalysisReport({
  root = defaultRepoRoot,
  only = [],
  skip = [],
  outputDir,
  concurrency = DEFAULT_CONCURRENCY,
  cwd = process.cwd(),
  env = process.env,
  execPath = process.execPath,
  spawnFn = spawn,
  log = (line) => console.log(line),
  platform = process.platform,
} = {}) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error(`concurrency must be a positive integer, got ${String(concurrency)}`);
  }

  const rootAbs = path.resolve(root);
  const rootReal = realpathSync(rootAbs);
  const childEnv = compilerTestChildEnv(env);
  // Validate selection before creating the output directory so invalid or empty
  // selections fail cleanly without leaving partial report artifacts behind.
  const selection = resolveSelection(rootAbs, { only, skip });

  const outputDirAbs = outputDir
    ? path.resolve(cwd, outputDir)
    : mkdtempSync(path.join(tmpdir(), 'pui-compiler-analysis-report-'));
  mkdirSync(path.join(outputDirAbs, 'files'), { recursive: true });

  const results = selection.files.map((file, index) => ({
    file,
    status: 'pending',
    passed: null,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    exitCode: null,
    signal: null,
    error: null,
    ...artifactPaths(index, file),
  }));

  const reportPath = path.join(outputDirAbs, 'report.json');
  const totalStartHr = performance.now();
  const report = {
    schemaVersion: 1,
    kind: REPORT_KIND,
    status: 'running',
    passed: null,
    exitCode: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    durationMs: null,
    nodeVersion: process.version,
    executable: execPath,
    nodeArgs: [...NODE_TEST_ARGS],
    removedEnvKeys: [...REMOVED_ENV_KEYS],
    defaultGlob: DEFAULT_GLOB,
    repoRoot: rootAbs,
    outputDir: outputDirAbs,
    options: {
      only: selection.only,
      skip: selection.skip,
      concurrency,
    },
    summary: {
      selected: results.length,
      pending: results.length,
      running: 0,
      completed: 0,
      passed: 0,
      failed: 0,
    },
    results,
  };

  const persistReport = () => {
    const summary = {
      selected: results.length,
      pending: 0,
      running: 0,
      completed: 0,
      passed: 0,
      failed: 0,
    };
    for (const record of results) {
      if (record.status === 'pending') summary.pending += 1;
      else if (record.status === 'running') summary.running += 1;
      else summary.completed += 1;
      if (record.status === 'passed') summary.passed += 1;
      else if (record.status === 'failed') summary.failed += 1;
    }
    report.summary = summary;
    atomicWriteJson(reportPath, report);
  };
  const persistRecord = (record) => {
    atomicWriteJson(path.join(outputDirAbs, record.resultPath), record);
  };

  const finishRecord = (record, startHr, { code, signal, errors }) => {
    record.finishedAt = new Date().toISOString();
    record.durationMs = Math.max(0, Math.round(performance.now() - startHr));
    record.exitCode = typeof code === 'number' ? code : null;
    record.signal = signal === undefined || signal === null ? null : String(signal);
    record.error = errors.length > 0 ? errors.join('; ') : null;
    record.passed = record.exitCode === 0 && record.signal === null && record.error === null;
    record.status = record.passed ? 'passed' : 'failed';
    persistReport();
    persistRecord(record);
    log(
      `[compiler-analysis-report] ${record.passed ? 'PASS' : 'FAIL'} ${record.file} ` +
        `exitCode=${record.exitCode} signal=${record.signal} durationMs=${record.durationMs} ` +
        `stdout=${record.stdoutPath} stderr=${record.stderrPath}`
    );
  };

  persistReport();
  for (const record of results) persistRecord(record);

  const runOne = async (index) => {
    const record = results[index];
    const outStream = createWriteStream(path.join(outputDirAbs, record.stdoutPath));
    const errStream = createWriteStream(path.join(outputDirAbs, record.stderrPath));
    const outDone = finished(outStream).then(
      () => null,
      (err) => err
    );
    const errDone = finished(errStream).then(
      () => null,
      (err) => err
    );

    record.status = 'running';
    record.startedAt = new Date().toISOString();
    const startHr = performance.now();
    persistReport();
    persistRecord(record);

    let bound;
    try {
      // Re-open and bind at child launch: resolveSelection validated earlier,
      // and files queued behind running siblings can change in between.
      bound = openSelectedTestTarget(rootAbs, rootReal, record.file, 'Selected compiler test', {
        platform,
      });
    } catch (err) {
      outStream.end();
      errStream.end();
      const [outErr, errErr] = await Promise.all([outDone, errDone]);
      finishRecord(record, startHr, {
        code: null,
        signal: null,
        errors: [
          err instanceof Error ? err.message : String(err),
          ...(outErr ? [outErr.message] : []),
          ...(errErr ? [errErr.message] : []),
        ],
      });
      return;
    }

    let child;
    try {
      const args = [...NODE_TEST_ARGS, bound.target];
      const options = { cwd: rootAbs, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] };
      if (platform !== 'linux') {
        // Pass the verified descriptor as child fd 3 and load its bytes through
        // an in-memory ESM hook with --test-isolation=none (tests run in this
        // process where fd 3 is open; default process isolation would spawn
        // grandchildren carrying only fds 0-2). The child never reopens
        // bound.target for source bytes. Preserve caller NODE_OPTIONS.
        const format = bound.target.endsWith('.cjs') ? 'commonjs' : 'module';
        options.env = {
          ...childEnv,
          NODE_OPTIONS: [
            childEnv.NODE_OPTIONS,
            `--import=${BOUND_PRELOAD_URL}`,
            '--test-isolation=none',
          ]
            .filter(Boolean)
            .join(' '),
          [BOUND_URL_ENV]: pathToFileURL(bound.target).href,
          [BOUND_FD_ENV]: String(NON_LINUX_BOUND_FD),
          [BOUND_FORMAT_ENV]: format,
        };
        options.stdio = ['ignore', 'pipe', 'pipe', bound.fd];
      }
      child = spawnFn(execPath, args, options);
    } catch (err) {
      closeSync(bound.fd);
      outStream.end();
      errStream.end();
      const [outErr, errErr] = await Promise.all([outDone, errDone]);
      finishRecord(record, startHr, {
        code: null,
        signal: null,
        errors: [
          `spawn failed: ${err instanceof Error ? err.message : String(err)}`,
          ...(outErr ? [outErr.message] : []),
          ...(errErr ? [errErr.message] : []),
        ],
      });
      return;
    }

    try {
      let spawnError = null;
      if (typeof child.on === 'function') {
        child.on('error', (err) => {
          spawnError = err instanceof Error ? err.message : String(err);
        });
      }

      if (child.stdout) child.stdout.pipe(outStream);
      else outStream.end();
      if (child.stderr) child.stderr.pipe(errStream);
      else errStream.end();

      const { code, signal } = await new Promise((resolve) => {
        child.once('close', (exitCode, exitSignal) =>
          resolve({ code: exitCode, signal: exitSignal })
        );
      });

      // Node's ChildProcess contract closes stdio before 'close'. End any stream a
      // broken/spawn-failed child left open so report persistence never hangs.
      if (!outStream.writableEnded) outStream.end();
      if (!errStream.writableEnded) errStream.end();

      const [outErr, errErr] = await Promise.all([outDone, errDone]);
      finishRecord(record, startHr, {
        code,
        signal,
        errors: [
          ...(spawnError ? [spawnError] : []),
          ...(outErr ? [outErr.message] : []),
          ...(errErr ? [errErr.message] : []),
        ],
      });
    } finally {
      closeSync(bound.fd);
    }
  };

  let nextIndex = 0;
  const workerCount = Math.min(concurrency, results.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < results.length) {
        const index = nextIndex;
        nextIndex += 1;
        await runOne(index);
      }
    })
  );

  report.finishedAt = new Date().toISOString();
  report.durationMs = Math.max(0, Math.round(performance.now() - totalStartHr));
  report.passed =
    report.summary.failed === 0 && report.summary.completed === report.summary.selected;
  report.status = report.passed ? 'passed' : 'failed';
  report.exitCode = report.passed ? 0 : 1;
  persistReport();

  return { report, reportPath, outputDir: outputDirAbs, exitCode: report.exitCode };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return (
      existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(scriptPath)
    );
  } catch {
    return false;
  }
}

if (isMainModule()) {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(
      `[compiler-analysis-report] ${err instanceof Error ? err.message : String(err)}\n`
    );
    process.exit(1);
  }

  if (parsed.help) {
    process.stdout.write(USAGE);
  } else {
    try {
      const result = await runCompilerAnalysisReport(parsed);
      const { summary } = result.report;
      process.stdout.write(
        `[compiler-analysis-report] ${result.report.passed ? 'PASS' : 'FAIL'} ` +
          `selected=${summary.selected} passed=${summary.passed} failed=${summary.failed} ` +
          `report=${result.reportPath}\n`
      );
      process.exitCode = result.exitCode;
    } catch (err) {
      process.stderr.write(
        `[compiler-analysis-report] ${err instanceof Error ? err.message : String(err)}\n`
      );
      process.exit(1);
    }
  }
}
