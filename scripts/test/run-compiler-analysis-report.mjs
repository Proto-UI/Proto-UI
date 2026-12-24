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
//   child, the selected file is walked and opened via /proc/self/fd directory
//   descriptors with O_NOFOLLOW and its inode identity verified. The child inherits
//   that descriptor as fd 3 plus a pre-launch in-root snapshot as unlinked read-only
//   fd 4, and a preloaded sync hook serves the entry from fd 3 and relative imports
//   from snapshot bytes (--test-isolation=none) instead of reopening paths. Snapshot
//   .node addons are materialized from fd 4 into a private directory outside root
//   before native dlopen. Host runtime support is Linux only; real non-Linux runtime
//   platforms fail closed with ERR_COMPILER_ANALYSIS_REPORT_UNSUPPORTED_PLATFORM
//   rather than falling back to path-based reopen (TOCTOU).
// - With --test-isolation=none (keeping fd 3 and fd 4 bound in the test process),
//   this runner retains the child process's own stdout and stderr streams verbatim
//   and separately per file.
// - Every selected file runs to completion for ordinary test failures (no
//   fail-fast skipping of siblings). Per-file timeoutMs (default 300000 ms) kills
//   a hung child's whole process group and fails that file with timedOut: true.
//   Fatal runner-internal errors (e.g. log/persist failure) or SIGINT/SIGTERM/SIGHUP
//   stop launching new files, terminate all active child process groups (SIGTERM
//   grace then SIGKILL), await every child 'close' before closing entry/snapshot
//   fds or removing addonDir, and never leave report.json at status "running".
//   Runner exit status is 0 only when all selected files pass; it is 1 when any
//   child fails or on invalid arguments/internal failure, and 128 + signal number
//   (129 SIGHUP, 130 SIGINT, 143 SIGTERM) with report status "aborted" on signal.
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
//   --timeout-ms <ms>   Positive integer per-file timeout in ms (default 300000).
//                       Timed-out child process groups are terminated and that
//                       file fails with timedOut: true.
//   -h, --help          Print this usage summary and exit 0.
//   Bare '--' tokens are ignored (repository convention for pnpm's '--' separator).
//
// Report schema (`schemaVersion: 1`, at `<outputDir>/report.json`):
//   kind, schemaVersion, status ("running"|"passed"|"failed"|"aborted"),
//   passed (bool|null), exitCode (0|1|128+signum|null while running), startedAt,
//   finishedAt, durationMs,
//   nodeVersion, executable, nodeArgs, removedEnvKeys, defaultGlob, repoRoot,
//   outputDir, options,
//   summary { selected, pending, running, completed, passed, failed }, results.
// Each entry of `results` (stable sorted selection order):
//   file, status ("pending"|"running"|"passed"|"failed"), passed (bool|null),
//   startedAt, finishedAt (ISO-8601 strings or null), durationMs (int ms or null),
//   exitCode (int|null), signal (string|null), timedOut (bool), error (string|null),
//   stdoutPath, stderrPath, resultPath (POSIX paths relative to report.json's dir).
// All JSON writes use same-directory temp write + atomic rename. report.json and
// per-file JSON are written on initialization, on every child start/finish, and at
// final completion so callers can inspect partial progress (`status: "running"`,
// `finishedAt: null`, `passed: null`) without ever reading truncated JSON.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  constants,
  chmodSync,
  closeSync,
  createWriteStream,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { finished } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_GLOB = 'packages/compiler/test/*.node-test.mjs';
export const DEFAULT_CONCURRENCY = 2;
export const DEFAULT_TIMEOUT_MS = 300_000;
export const REPORT_KIND = 'compiler-analysis-report';
export const UNSUPPORTED_PLATFORM_CODE = 'ERR_COMPILER_ANALYSIS_REPORT_UNSUPPORTED_PLATFORM';

const DEFAULT_TEST_DIR = 'packages/compiler/test';
const DEFAULT_TEST_SUFFIX = '.node-test.mjs';
const NODE_TEST_ARGS = ['--test', '--test-concurrency=2'];
// Node's test runner sets NODE_TEST_CONTEXT=child-v8 inside its test worker
// processes. If a child `node --test` inherits it (e.g. when this runner or a
// caller runs under node --test), the grandchild runs in child protocol mode,
// emits no standalone report on stdout and exits 0 even when tests fail.
// Removing it restores the standalone test:compiler-analysis semantics.
const REMOVED_ENV_KEYS = ['NODE_TEST_CONTEXT'];
const SIGNAL_EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
const BOUNDED_SNAPSHOT_EXCLUDED_NAMES = new Set(['node_modules', '.git']);

export function compilerTestChildEnv(env = process.env) {
  const childEnv = { ...env };
  for (const key of REMOVED_ENV_KEYS) delete childEnv[key];
  return childEnv;
}

// Descriptor-bound snapshot transport: every child inherits the verified open
// entry file as fd 3 and an unlinked read-only pre-launch module snapshot as fd 4.
// A data: URL preload registers sync hooks that serve the entry from fd 3 and all
// relative imports (and in-root file URLs) of bound modules from snapshot bytes
// via positional pread. Directory anchoring uses /proc/self/fd only (never
// /dev/fd), and relative imports never fall back to path-based nextResolve/nextLoad.
// Real non-Linux runtime OSes are unsupported and fail closed via
// assertRunnerRuntimePlatformSupported before touching fds or spawning children.
const NON_LINUX_BOUND_FD = 3;
const NON_LINUX_SNAPSHOT_FD = 4;
const BOUND_URL_ENV = 'PUI_COMPILER_REPORT_BOUND_URL';
const BOUND_FD_ENV = 'PUI_COMPILER_REPORT_BOUND_FD';
const BOUND_KIND_ENV = 'PUI_COMPILER_REPORT_BOUND_KIND';
const BOUND_ROOT_ENV = 'PUI_COMPILER_REPORT_BOUND_ROOT';
const BOUND_CALLER_OPTIONS_ENV = 'PUI_COMPILER_REPORT_BOUND_CALLER_OPTIONS';
const BOUND_WIN32_ENV = 'PUI_COMPILER_REPORT_BOUND_WIN32';
const BOUND_ADDON_DIR_ENV = 'PUI_COMPILER_REPORT_BOUND_ADDON_DIR';
const BOUND_ENTRY_REL_ENV = 'PUI_COMPILER_REPORT_BOUND_ENTRY_REL';
const BOUND_CASE_INSENSITIVE_ENV = 'PUI_COMPILER_REPORT_BOUND_CASE_INSENSITIVE';

// Format kinds shared by the snapshot writer and the child loader hook.
const KIND_MODULE = 0;
const KIND_COMMONJS = 1;
const KIND_JSON = 2;
const KIND_TS_MODULE = 3;
const KIND_TS_COMMONJS = 4;
const KIND_UNKNOWN = 5;

const { containsModuleSyntax } = process.binding('contextify');

// Single preload module running synchronously on the immediate child's main
// thread. registerHooks (sync hooks, not module.register worker hooks) keeps CJS
// on Node's native CJS loader contract (require.cache, require.resolve.paths,
// native require conditions and native .node process.dlopen) while sourcing bound
// code from fds 3 and 4.
const BOUND_PRELOAD_SOURCE = String.raw`
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const cfg = {
  entryUrl: process.env.${BOUND_URL_ENV},
  entryFd: Number(process.env.${BOUND_FD_ENV}),
  snapshotFd: ${NON_LINUX_SNAPSHOT_FD},
  entryKind: Number(process.env.${BOUND_KIND_ENV}),
  root: process.env.${BOUND_ROOT_ENV},
  addonDir: process.env.${BOUND_ADDON_DIR_ENV},
  entryRel: process.env.${BOUND_ENTRY_REL_ENV},
  isWindows: process.env.${BOUND_WIN32_ENV} === '1',
  caseInsensitiveFs: process.env.${BOUND_CASE_INSENSITIVE_ENV} === '1',
};
const callerOptions = process.env.${BOUND_CALLER_OPTIONS_ENV} || '';
cfg.canonicalEntryUrl = pathToFileURL(path.join(cfg.root, ...cfg.entryRel.split('/'))).href;
const ENTRY_URLS = new Set([
  cfg.entryUrl,
  cfg.canonicalEntryUrl,
  pathToFileURL('/proc/self/fd/' + cfg.entryFd).href,
  pathToFileURL('/proc/' + process.pid + '/fd/' + cfg.entryFd).href,
]);

function preadExact(fd, position, length) {
  const out = Buffer.allocUnsafe(length);
  let done = 0;
  while (done < length) {
    const n = fs.readSync(fd, out, done, length - done, position + done);
    if (n === 0) throw new Error('bound module snapshot read reached unexpected EOF');
    done += n;
  }
  return out;
}

function moduleResult(bytes, kind) {
  let source = bytes.toString('utf8');
  if (kind === ${KIND_TS_MODULE} || kind === ${KIND_TS_COMMONJS}) {
    source = stripTypeScriptTypes(source, { mode: 'strip' });
    return {
      format: kind === ${KIND_TS_MODULE} ? 'module' : 'commonjs',
      source,
      shortCircuit: true,
    };
  }
  if (kind === ${KIND_JSON}) return { format: 'json', source, shortCircuit: true };
  return {
    format: kind === ${KIND_COMMONJS} ? 'commonjs' : 'module',
    source,
    shortCircuit: true,
  };
}

let indexMap = null;
function getIndex() {
  if (indexMap !== null) return indexMap;
  const head = preadExact(cfg.snapshotFd, 0, 8);
  const count = head.readUInt32LE(0);
  const tableLen = head.readUInt32LE(4);
  const table = preadExact(cfg.snapshotFd, 8, tableLen);
  const map = new Map();
  let pos = 0;
  for (let i = 0; i < count; i += 1) {
    const keyLen = table.readUInt32LE(pos);
    const key = table.toString('utf8', pos + 4, pos + 4 + keyLen);
    const offset = table.readUInt32LE(pos + 4 + keyLen);
    const length = table.readUInt32LE(pos + 8 + keyLen);
    const kind = table.readUInt32LE(pos + 12 + keyLen);
    pos += 16 + keyLen;
    map.set(key, { offset, length, kind });
  }
  indexMap = map;
  return map;
}

function insideRelKey(absPath) {
  const rel = path.relative(cfg.root, absPath);
  if (rel === '' || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    return null;
  }
  return rel.split(path.sep).join('/');
}

function fileUrlRelKey(url) {
  if (typeof url !== 'string' || !url.startsWith('file:')) return null;
  try {
    return insideRelKey(fileURLToPath(url));
  } catch {
    return null;
  }
}

function canonicalUrl(relKey) {
  return pathToFileURL(path.join(cfg.root, ...relKey.split('/'))).href;
}

function resolveRelKey(dirRel, ...parts) {
  return path.posix.resolve('/', dirRel, ...parts).replace(/^\/+/, '');
}

let dirSetCache = null;
function getDirSet() {
  if (dirSetCache !== null) return dirSetCache;
  const set = new Set(['']);
  for (const key of getIndex().keys()) {
    let slash = key.indexOf('/');
    while (slash !== -1) {
      set.add(key.slice(0, slash));
      slash = key.indexOf('/', slash + 1);
    }
  }
  dirSetCache = set;
  return set;
}

let lowerFileMapCache = null;
function getLowerFileMap() {
  if (lowerFileMapCache !== null) return lowerFileMapCache;
  const m = new Map();
  for (const key of getIndex().keys()) {
    const lc = key.toLowerCase();
    const list = m.get(lc);
    if (list === undefined) m.set(lc, [key]);
    else list.push(key);
  }
  lowerFileMapCache = m;
  return m;
}

// Cross-platform filesystem case behavior:
// - Case-sensitive model (linux flavor): exact snapshot key only.
// - Case-insensitive model (darwin APFS/HFS and win32 NTFS default flavors):
//   a request matches when exactly one snapshot file key equals it under
//   Unicode lower-case folding, returning that snapshot key's real casing.
//   Collision rule: if a lowercase bucket holds more than one distinct snapshot
//   file key, every lookup into that bucket fails closed (returns null, never
//   picking one side and never executing either candidate), because case-fold
//   sibling collisions are inconsistent with case-insensitive filesystem state.
function lookupSnapshotFileKey(relKey) {
  if (!cfg.caseInsensitiveFs) return getIndex().has(relKey) ? relKey : null;
  const bucket = getLowerFileMap().get(relKey.toLowerCase());
  if (bucket === undefined || bucket.length !== 1) return null;
  return bucket[0];
}

let lowerDirMapCache = null;
function lookupSnapshotDirExists(relKey) {
  if (!cfg.caseInsensitiveFs) return getDirSet().has(relKey);
  if (lowerDirMapCache === null) {
    const m = new Map();
    for (const d of getDirSet()) {
      const lc = d.toLowerCase();
      const list = m.get(lc);
      if (list === undefined) m.set(lc, [d]);
      else if (!list.includes(d)) list.push(d);
    }
    lowerDirMapCache = m;
  }
  const bucket = lowerDirMapCache.get(relKey.toLowerCase());
  return bucket !== undefined && bucket.length === 1;
}

function statSnapshotRel(relKey) {
  if (lookupSnapshotFileKey(relKey) !== null) return 0;
  if (lookupSnapshotDirExists(relKey)) return 1;
  return -1;
}

// Object.keys(Module._extensions) order in Node 24: .js, .json, .node (not .cjs).
const CJS_EXTENSIONS = ['.js', '.json', '.node'];

function tryFileRel(relKey) {
  return lookupSnapshotFileKey(relKey) || false;
}

function tryExtensionsRel(baseRel, exts) {
  for (const ext of exts) {
    const found = tryFileRel(baseRel + ext);
    if (found) return found;
  }
  return false;
}

const pkgMainCache = new Map();
function packageConfigErrorChild(pkgKey) {
  const err = new Error('Invalid package config ' + pkgKey);
  err.code = 'ERR_INVALID_PACKAGE_CONFIG';
  return err;
}

function parseValidatedPackageJson(text) {
  const noBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const parsed = JSON.parse(noBom);
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    (parsed.name !== undefined && typeof parsed.name !== 'string') ||
    (parsed.type !== undefined && typeof parsed.type !== 'string')
  ) {
    throw new Error('invalid package config shape');
  }
  return parsed;
}

function readMainField(relDir) {
  if (pkgMainCache.has(relDir)) return pkgMainCache.get(relDir);
  const pkgKey = relDir === '' ? 'package.json' : relDir + '/package.json';
  const pkgLookupKey = lookupSnapshotFileKey(pkgKey);
  const entry = pkgLookupKey === null ? undefined : getIndex().get(pkgLookupKey);
  let main = null;
  if (entry !== undefined) {
    const text = preadExact(cfg.snapshotFd, entry.offset, entry.length).toString('utf8');
    let parsed;
    try {
      parsed = parseValidatedPackageJson(text);
    } catch {
      throw packageConfigErrorChild(pkgKey);
    }
    if (typeof parsed.main === 'string') {
      main = parsed.main;
    }
  }
  pkgMainCache.set(relDir, main);
  return main;
}

// Resolve package.json main using host path semantics (win32 or posix), contained to root.
function mainTargetRel(requestRel, main) {
  const api = cfg.isWindows ? path.win32 : path.posix;
  const rootApi = api.resolve(cfg.root.split('/').join(api.sep));
  const pkgApi = api.resolve(rootApi, requestRel.split('/').join(api.sep));
  const targetApi = api.resolve(pkgApi, main);
  const relApi = api.relative(rootApi, targetApi);
  if (relApi !== '') {
    if (
      relApi === '..' ||
      relApi.startsWith('..' + api.sep) ||
      api.isAbsolute(relApi) ||
      (cfg.isWindows && /^[A-Za-z]:/.test(relApi))
    ) {
      return null;
    }
  }
  return relApi === '' ? '' : relApi.split(api.sep).join('/');
}

// Mirrors Node 24 tryPackage over snapshot files and package.json main fields.
function tryPackageRel(requestRel, exts) {
  const main = readMainField(requestRel);
  if (!main) return tryExtensionsRel(resolveRelKey(requestRel, 'index'), exts);
  const targetRel = mainTargetRel(requestRel, main);
  let actual =
    targetRel === null
      ? false
      : tryFileRel(targetRel) ||
        tryExtensionsRel(targetRel, exts) ||
        tryExtensionsRel(resolveRelKey(targetRel, 'index'), exts);
  if (!actual) {
    actual = tryExtensionsRel(resolveRelKey(requestRel, 'index'), exts) || false;
  }
  return actual;
}

function trailingSlashRequest(request) {
  return (
    request.length > 0 &&
    (request.charCodeAt(request.length - 1) === 47 ||
      (request.charCodeAt(request.length - 1) === 46 &&
        (request.length === 1 ||
          request.charCodeAt(request.length - 2) === 47 ||
          (request.charCodeAt(request.length - 2) === 46 &&
            (request.length === 2 || request.charCodeAt(request.length - 3) === 47)))))
  );
}

// Mirrors Module._findPath on one resolved base path, over snapshot only.
function findCjsInSnapshot(baseRel, request) {
  const trailing = trailingSlashRequest(request);
  const rc = statSnapshotRel(baseRel);
  let filename = false;
  if (!trailing) {
    if (rc === 0) filename = lookupSnapshotFileKey(baseRel);
    if (!filename) filename = tryExtensionsRel(baseRel, CJS_EXTENSIONS);
  }
  if (!filename && rc === 1) filename = tryPackageRel(baseRel, CJS_EXTENSIONS);
  return filename || null;
}

const BS = String.fromCharCode(92);

function isRelativeCjs(spec) {
  if (spec.length === 0 || spec.charCodeAt(0) !== 46) return false;
  return (
    spec.length === 1 ||
    spec === '..' ||
    spec.startsWith('./') ||
    spec.startsWith('../') ||
    (cfg.isWindows && spec.startsWith('.' + BS)) ||
    spec.startsWith('..' + BS)
  );
}

// Resolve a CJS relative/absolute request anchored and contained to repository root.
function cjsRequestBaseRel(parentRelDir, spec, isAbs) {
  if (cfg.isWindows) {
    const rootWin = path.win32.resolve(cfg.root.split('/').join('\\'));
    const parentWin = path.win32.resolve(rootWin, parentRelDir.split('/').join('\\'));
    const targetWin = isAbs ? path.win32.resolve(spec) : path.win32.resolve(parentWin, spec);
    const relWin = path.win32.relative(rootWin, targetWin);
    if (
      relWin === '..' ||
      relWin.startsWith('..' + path.win32.sep) ||
      path.win32.isAbsolute(relWin) ||
      /^[A-Za-z]:/.test(relWin)
    ) {
      return null;
    }
    return relWin === '' ? '' : relWin.split('\\').join('/');
  }
  const rootAbs = cfg.root;
  const parentDirHost = path.join(rootAbs, ...parentRelDir.split('/'));
  const baseAbs = isAbs ? path.resolve(spec) : path.resolve(parentDirHost, spec);
  const rel = path.relative(rootAbs, baseAbs);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return null;
  return rel === '' ? '' : rel.split(path.sep).join('/');
}

let addonCopyCounter = 0;
const addonCopyCache = new Map();
function materializeAddonFromSnapshot(relKey) {
  if (addonCopyCache.has(relKey)) return addonCopyCache.get(relKey);
  const entry = getIndex().get(relKey);
  if (entry === undefined) throw new Error('Bound addon missing from snapshot: ' + relKey);
  const bytes = preadExact(cfg.snapshotFd, entry.offset, entry.length);
  const hash = createHash('sha256').update(bytes).digest('hex');
  fs.mkdirSync(cfg.addonDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(cfg.addonDir, 0o700);
  const targetDir = path.join(cfg.addonDir, hash);
  fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(targetDir, 0o700);
  const filename = path.basename(relKey);
  const target = path.join(targetDir, filename);
  addonCopyCounter += 1;
  const tmp = path.join(
    targetDir,
    '.' + filename + '.tmp-' + process.pid + '-' + addonCopyCounter
  );
  try {
    fs.writeFileSync(tmp, bytes, { mode: 0o400, flag: 'wx' });
    fs.chmodSync(tmp, 0o400);
    // Content-addressed path <hash>/<filename> holds immutable bytes for this
    // snapshot. Writing a unique 0o400 temp file in a writable 0o700 directory and
    // atomically renaming over target makes concurrent processes safe: readers
    // never see partial bytes and no writer opens a 0o400 target for writing.
    fs.renameSync(tmp, target);
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {}
  }
  addonCopyCache.set(relKey, target);
  return target;
}

function snapshotAddonResolution(relKey) {
  return {
    url: pathToFileURL(materializeAddonFromSnapshot(relKey)).href,
    format: 'addon',
    shortCircuit: true,
  };
}

function isSnapshotAddonCopyPath(filePath) {
  const rel = path.relative(cfg.addonDir, filePath);
  return (
    rel !== '' &&
    rel !== '..' &&
    !rel.startsWith('..' + path.sep) &&
    !path.isAbsolute(rel) &&
    path.posix.extname(rel) === '.node'
  );
}

function moduleNotFoundError(spec) {
  const err = new Error("Cannot find module '" + spec + "'");
  err.code = 'MODULE_NOT_FOUND';
  return err;
}

function invalidModuleSpecifierError(spec) {
  const err = new Error('Invalid module specifier "' + spec + '": encoded path separator is not allowed.');
  err.code = 'ERR_INVALID_MODULE_SPECIFIER';
  return err;
}

function unknownExtensionError(spec) {
  const err = new Error('Unknown file extension: ' + spec);
  err.code = 'ERR_UNKNOWN_FILE_EXTENSION';
  return err;
}

function importAttributeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// Mirrors Node 24 internal/modules/esm/assert validateAttributes for defaultLoad.
const SUPPORTED_TYPE_ATTRIBUTES = ['json'];
if (
  (process.execArgv.join(' ') + ' ' + (process.env.NODE_OPTIONS || '') + ' ' + callerOptions).includes(
    '--experimental-import-text'
  )
) {
  SUPPORTED_TYPE_ATTRIBUTES.push('text');
}

function validateBoundImportAttributes(url, format, importAttributes) {
  const attrs = importAttributes == null ? {} : importAttributes;
  const keys = Object.keys(attrs);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (k !== 'type') {
      throw importAttributeError(
        'ERR_IMPORT_ATTRIBUTE_UNSUPPORTED',
        'Import attribute "' + k + '" with value "' + String(attrs[k]) + '" is not supported in ' + url
      );
    }
  }
  const validType =
    format === 'json'
      ? 'json'
      : format === 'builtin' ||
          format === 'commonjs' ||
          format === 'module' ||
          format === 'wasm'
        ? 'javascript'
        : undefined;
  if (validType === undefined) return;
  const hasType = Object.prototype.hasOwnProperty.call(attrs, 'type');
  if (validType === 'javascript' && !hasType) return;
  if (validType !== 'javascript' && hasType && attrs.type === validType) return;
  if (!hasType) {
    throw importAttributeError(
      'ERR_IMPORT_ATTRIBUTE_MISSING',
      'Module "' + url + '" needs an import attribute of "type: ' + validType + '"'
    );
  }
  const type = attrs.type;
  if (typeof type !== 'string') {
    throw importAttributeError(
      'ERR_INVALID_ARG_TYPE',
      'The "type" argument must be of type string. Received type ' +
        typeof type +
        ' (' +
        String(type) +
        ')'
    );
  }
  if (!SUPPORTED_TYPE_ATTRIBUTES.includes(type)) {
    throw importAttributeError(
      'ERR_IMPORT_ATTRIBUTE_UNSUPPORTED',
      'Import attribute "type" with value "' + type + '" is not supported in ' + url
    );
  }
  throw importAttributeError(
    'ERR_IMPORT_ATTRIBUTE_TYPE_INCOMPATIBLE',
    'Module "' + url + '" is not of type "' + type + '"'
  );
}

function formatForModuleKind(kind) {
  if (kind === ${KIND_JSON}) return 'json';
  if (kind === ${KIND_MODULE} || kind === ${KIND_TS_MODULE}) return 'module';
  if (kind === ${KIND_COMMONJS} || kind === ${KIND_TS_COMMONJS}) return 'commonjs';
  return undefined;
}

// Native CJS Module._extensions['.js'] suffix rules for require() kinds.
function cjsKindFor(relKey, baseKind) {
  const ext = path.posix.extname(relKey);
  if (ext === '.mjs') return ${KIND_MODULE};
  if (ext === '.cjs') return ${KIND_COMMONJS};
  if (ext === '.json') return ${KIND_JSON};
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') return baseKind;
  if (ext === '.js') {
    return baseKind === ${KIND_MODULE} || baseKind === ${KIND_COMMONJS} ? baseKind : ${KIND_COMMONJS};
  }
  return ${KIND_COMMONJS};
}

function serveKind(bytes, kind, isRequire) {
  if (kind === ${KIND_UNKNOWN}) {
    if (isRequire) return { format: 'commonjs', source: bytes.toString('utf8'), shortCircuit: true };
    throw unknownExtensionError('bound entry');
  }
  return moduleResult(bytes, kind);
}

function resolve(specifier, context, nextResolve) {
  const spec = typeof specifier === 'string' ? specifier : String(specifier);
  const isRequire =
    Array.isArray(context.conditions) && context.conditions.includes('require');
  const parentRel = fileUrlRelKey(context.parentURL);
  const parentIsBound =
    context.parentURL === cfg.entryUrl ||
    context.parentURL === cfg.canonicalEntryUrl ||
    (parentRel !== null && getIndex().has(parentRel));

  if (!isRequire) {
    let entryCandidateUrl = null;
    try {
      entryCandidateUrl = spec.startsWith('file:')
        ? pathToFileURL(fileURLToPath(new URL(spec))).href
        : path.isAbsolute(spec)
          ? pathToFileURL(spec).href
          : null;
    } catch {
      entryCandidateUrl = null;
    }
    if (entryCandidateUrl !== null && ENTRY_URLS.has(entryCandidateUrl)) {
      return { url: cfg.canonicalEntryUrl, shortCircuit: true };
    }
  }

  if (isRequire) {
    const relSpec = isRelativeCjs(spec);
    const absSpec = cfg.isWindows
      ? path.win32.isAbsolute(spec) || spec.startsWith('/')
      : path.posix.isAbsolute(spec);
    if ((relSpec || absSpec) && parentIsBound) {
      const parentRelDirRaw = parentRel === null ? '' : path.posix.dirname(parentRel);
      const parentRelDir = parentRelDirRaw === '.' ? '' : parentRelDirRaw;
      const baseRel = cjsRequestBaseRel(parentRelDir, spec, absSpec);
      if (baseRel === null) throw moduleNotFoundError(spec);
      const found = findCjsInSnapshot(baseRel, spec);
      if (found === null) throw moduleNotFoundError(spec);
      if (path.posix.extname(found) === '.node') return snapshotAddonResolution(found);
      return { url: pathToFileURL(path.join(cfg.root, ...found.split('/'))).href, shortCircuit: true };
    }
    // Unbound CJS modules, bare packages and file: requests use native CJS resolution
    // (file: specifiers are never bound to snapshot and fail MODULE_NOT_FOUND).
    return nextResolve(spec, context);
  }

  // ESM import resolution from bound modules: exact snapshot key only.
  const isRelative =
    spec.startsWith('./') || spec.startsWith('../') || spec === '.' || spec === '..';
  let relKey = null;
  let suffix = '';
  let mustBind = false;

  if (isRelative && parentIsBound) {
    const resolved = new URL(spec, context.parentURL);
    if (/%2f|%5c/i.test(resolved.pathname)) throw invalidModuleSpecifierError(spec);
    relKey = insideRelKey(fileURLToPath(resolved));
    suffix = resolved.search + resolved.hash;
    mustBind = true;
  } else if (spec.startsWith('file:')) {
    const resolved = new URL(spec);
    if (/%2f|%5c/i.test(resolved.pathname)) throw invalidModuleSpecifierError(spec);
    relKey = insideRelKey(fileURLToPath(resolved));
    suffix = resolved.search + resolved.hash;
    mustBind = relKey !== null;
  } else if (path.isAbsolute(spec) && parentIsBound) {
    relKey = insideRelKey(path.resolve(spec));
    mustBind = true;
  }

  if (mustBind) {
    if (relKey === null) {
      throw new Error('Bound relative import escapes repository root: ' + spec);
    }
    const foundKey = lookupSnapshotFileKey(relKey);
    if (foundKey === null) {
      if (lookupSnapshotDirExists(relKey)) {
        const err = new Error('Directory import "' + spec + '" is not supported.');
        err.code = 'ERR_UNSUPPORTED_DIR_IMPORT';
        throw err;
      }
      const err = new Error('Bound module missing from pre-launch snapshot: ' + spec);
      err.code = 'ERR_MODULE_NOT_FOUND';
      throw err;
    }
    if (path.posix.extname(foundKey) === '.node') return snapshotAddonResolution(foundKey);
    return { url: canonicalUrl(foundKey) + suffix, shortCircuit: true };
  }
  return nextResolve(spec, context);
}

function load(url, context, nextLoad) {
  const isRequire =
    Array.isArray(context.conditions) && context.conditions.includes('require');
  const isFileUrl = typeof url === 'string' && url.startsWith('file:');
  const urlExt = isFileUrl ? path.posix.extname(fileURLToPath(url).split(path.sep).join('/')) : '';
  if (urlExt === '.node') {
    // Never pass addon bytes to a JS parser and never return source:null for a
    // mutable repository path. Snapshot addons only ever load from our private
    // snapshot-materialized copy path (format addon, source null -> native dlopen).
    const filePath = fileURLToPath(url);
    if (isSnapshotAddonCopyPath(filePath)) {
      validateBoundImportAttributes(url, 'addon', context.importAttributes);
      return { format: 'addon', source: null, shortCircuit: true };
    }
    const boundRel = fileUrlRelKey(url);
    if (boundRel !== null && getIndex().has(boundRel)) {
      throw new Error('Bound addon not routed through snapshot materialization: ' + boundRel);
    }
    return nextLoad(url, context);
  }

  if (url === cfg.entryUrl || url === cfg.canonicalEntryUrl) {
    const size = fs.fstatSync(cfg.entryFd).size;
    const relKey = fileUrlRelKey(url) || '';
    const kind = isRequire ? cjsKindFor(relKey, cfg.entryKind) : cfg.entryKind;
    if (!isRequire && kind !== ${KIND_UNKNOWN}) {
      validateBoundImportAttributes(url, formatForModuleKind(kind), context.importAttributes);
    }
    return serveKind(preadExact(cfg.entryFd, 0, size), kind, isRequire);
  }
  const relKey = fileUrlRelKey(url);
  if (relKey !== null) {
    const entryKey = getIndex().has(relKey) ? relKey : lookupSnapshotFileKey(relKey);
    const entry = entryKey === null ? undefined : getIndex().get(entryKey);
    if (entry !== undefined) {
      const keyForKind = entryKey || relKey;
      const kind = isRequire ? cjsKindFor(keyForKind, entry.kind) : entry.kind;
      if (!isRequire && kind !== ${KIND_UNKNOWN}) {
        validateBoundImportAttributes(url, formatForModuleKind(kind), context.importAttributes);
      }
      return serveKind(preadExact(cfg.snapshotFd, entry.offset, entry.length), kind, isRequire);
    }
  }
  return nextLoad(url, context);
}

registerHooks({ resolve, load });

// Immediate child keeps its already-parsed startup flags, but nested node
// processes spawned by tests must see only the caller's original environment.
for (const key of Object.keys(process.env)) {
  if (key.startsWith('PUI_COMPILER_REPORT_BOUND_')) delete process.env[key];
}
if (callerOptions) process.env.NODE_OPTIONS = callerOptions; else delete process.env.NODE_OPTIONS;
`;

const BOUND_PRELOAD_URL =
  'data:text/javascript;base64,' + Buffer.from(BOUND_PRELOAD_SOURCE, 'utf8').toString('base64');

let boundSnapshotCounter = 0;

// Fixed kinds (.mjs/.cjs/.json/.mts/.cts) and unknown extensions do not consult
// package scope type; only .js/.ts/extensionless query packageTypeForDir (which
// throws ERR_INVALID_PACKAGE_CONFIG on malformed package.json, never syntax fallback).
function moduleKindFor(key, data, packageTypeForDir, rootAbs) {
  const ext = path.posix.extname(key);
  if (ext === '.mjs') return KIND_MODULE;
  if (ext === '.cjs') return KIND_COMMONJS;
  if (ext === '.json') return KIND_JSON;
  if (ext === '.mts') return KIND_TS_MODULE;
  if (ext === '.cts') return KIND_TS_COMMONJS;
  if (ext !== '' && ext !== '.js' && ext !== '.ts') return KIND_UNKNOWN;

  const dirRaw = path.posix.dirname(key);
  const dir = dirRaw === '.' ? '' : dirRaw;
  const pkgType = packageTypeForDir(dir);
  const absPath = path.join(rootAbs, ...key.split('/'));
  const url = pathToFileURL(absPath);
  if (ext === '.ts') {
    if (pkgType !== null) return pkgType === 'module' ? KIND_TS_MODULE : KIND_TS_COMMONJS;
    const stripped = stripTypeScriptTypes(data.toString('utf8'), { mode: 'strip' });
    return containsModuleSyntax(stripped, absPath, url) ? KIND_TS_MODULE : KIND_TS_COMMONJS;
  }
  if (pkgType !== null) return pkgType === 'module' ? KIND_MODULE : KIND_COMMONJS;
  return containsModuleSyntax(data.toString('utf8'), absPath, url) ? KIND_MODULE : KIND_COMMONJS;
}

/**
 * Capture non-symlink regular files via depth-first open directory descriptor
 * traversal. Peak open directory descriptors are bounded by directory depth plus
 * O(1) (never breadth or total entry count): each child directory fd is opened
 * relative to its parent's /proc/self/fd anchor with O_DIRECTORY|O_NOFOLLOW,
 * identity-checked against pre-open lstat, recursed into, and closed in finally
 * before returning to the parent loop. Only documented exclusions (node_modules,
 * .git, .bound-modules-*) and symlinks/special non-regular file types are skipped
 * by explicit policy; open/fstat/readdir/lstat/read errors or inode swap races
 * fail closed by throwing (never silently omitted).
 * ioHooks optionally overrides traversal fs primitives for fault-injection tests.
 * The result fd is O_RDONLY and unlinked (nlink 0), owned by the caller.
 */
export function createBoundModuleSnapshotFd(rootAbs, rootReal, outputDirAbs, ioHooks = {}) {
  assertProcSelfFdRoot('/proc/self/fd');
  const openFn = ioHooks.openSyncFn || openSync;
  const closeFn = ioHooks.closeSyncFn || closeSync;
  const fstatFn = ioHooks.fstatSyncFn || fstatSync;
  const lstatFn = ioHooks.lstatSyncFn || lstatSync;
  const readdirFn = ioHooks.readdirSyncFn || readdirSync;
  const readFileFn = ioHooks.readFileSyncFn || readFileSync;

  const collected = [];
  const openDirFds = new Set();
  const closeDirFd = (fd) => {
    if (!openDirFds.has(fd)) return;
    openDirFds.delete(fd);
    closeFn(fd);
  };

  const walkDirectory = (dirFd, relPrefix) => {
    const anchor = fdAnchorPath(dirFd);
    let dirents;
    try {
      dirents = readdirFn(anchor, { withFileTypes: true });
    } catch (err) {
      throw new Error('Descriptor-bound snapshot readdir failed on ' + (relPrefix || '.'), {
        cause: err,
      });
    }
    dirents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const ent of dirents) {
      const name = ent.name;
      if (BOUNDED_SNAPSHOT_EXCLUDED_NAMES.has(name) || name.startsWith('.bound-modules-')) {
        continue;
      }
      const key = relPrefix === '' ? name : relPrefix + '/' + name;
      const candidate = anchor + '/' + name;
      let before;
      try {
        before = lstatFn(candidate);
      } catch (err) {
        throw new Error('Descriptor-bound snapshot lstat failed on ' + key, { cause: err });
      }
      if (before.isSymbolicLink()) continue;

      if (before.isDirectory()) {
        let childFd = null;
        try {
          childFd = openFn(candidate, DIRECTORY_OPEN_FLAGS);
          openDirFds.add(childFd);
        } catch (err) {
          if (err && err.code === 'ELOOP') {
            throw new Error(
              'Descriptor-bound snapshot directory became a symlink while opening: ' + key,
              { cause: err }
            );
          }
          throw new Error('Descriptor-bound snapshot directory open failed on ' + key, {
            cause: err,
          });
        }
        try {
          const st = fstatFn(childFd);
          if (!st.isDirectory() || !sameFileIdentity(before, st)) {
            throw new Error('Descriptor-bound snapshot directory changed while opening: ' + key);
          }
          walkDirectory(childFd, key);
        } finally {
          if (childFd !== null) closeDirFd(childFd);
        }
        continue;
      }

      if (!before.isFile()) continue;

      let fileFd = null;
      try {
        fileFd = openFn(candidate, FILE_OPEN_FLAGS);
        const opened = fstatFn(fileFd);
        if (!opened.isFile() || !sameFileIdentity(before, opened)) {
          throw new Error('Descriptor-bound snapshot file changed while opening: ' + key);
        }
        collected.push({ key, data: readFileFn(fileFd) });
      } catch (err) {
        throw new Error('Descriptor-bound snapshot file open/read failed on ' + key, {
          cause: err,
        });
      } finally {
        if (fileFd !== null) closeFn(fileFd);
      }
    }
  };

  let rootDirFd = null;
  try {
    rootDirFd = openFn(rootReal, DIRECTORY_OPEN_FLAGS);
    openDirFds.add(rootDirFd);
    if (!fstatFn(rootDirFd).isDirectory()) {
      throw new Error('Descriptor-bound snapshot root is not a directory');
    }
    walkDirectory(rootDirFd, '');
  } finally {
    if (rootDirFd !== null) closeDirFd(rootDirFd);
    for (const fd of [...openDirFds]) {
      openDirFds.delete(fd);
      try {
        closeFn(fd);
      } catch {}
    }
  }

  collected.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const pkgRawByDir = new Map();
  for (const item of collected) {
    if (item.key === 'package.json' || item.key.endsWith('/package.json')) {
      const rawDir = path.posix.dirname(item.key);
      pkgRawByDir.set(rawDir === '.' ? '' : rawDir, item.data);
    }
  }
  const packageTypeCache = new Map();
  const packageTypeForDir = (dir) => {
    let cur = dir === '.' || dir === '' ? '' : dir;
    while (true) {
      if (pkgRawByDir.has(cur)) {
        if (packageTypeCache.has(cur)) return packageTypeCache.get(cur);
        const parts = cur === '' ? [] : cur.split('/');
        const pjsonPath = path.join(rootAbs, ...parts, 'package.json');
        let parsed;
        try {
          parsed = parseValidatedPackageJson(pkgRawByDir.get(cur).toString('utf8'));
        } catch {
          throw packageConfigError(pjsonPath);
        }
        const type = parsed.type === 'module' || parsed.type === 'commonjs' ? parsed.type : null;
        packageTypeCache.set(cur, type);
        return type;
      }
      if (cur === '') return null;
      cur = path.posix.dirname(cur);
      if (cur === '.') cur = '';
    }
  };

  const kindByIndex = collected.map((item) =>
    moduleKindFor(item.key, item.data, packageTypeForDir, rootAbs)
  );

  const keyBuffers = collected.map((item) => Buffer.from(item.key, 'utf8'));
  let tableLen = 0;
  let dataTotal = 0;
  for (let i = 0; i < collected.length; i += 1) {
    tableLen += 16 + keyBuffers[i].length;
    dataTotal += collected[i].data.length;
  }
  const dataStart = 8 + tableLen;
  const image = Buffer.allocUnsafe(dataStart + dataTotal);
  image.writeUInt32LE(collected.length, 0);
  image.writeUInt32LE(tableLen, 4);
  let tablePos = 8;
  let dataOffset = dataStart;
  for (let i = 0; i < collected.length; i += 1) {
    const keyLen = keyBuffers[i].length;
    const { data } = collected[i];
    image.writeUInt32LE(keyLen, tablePos);
    keyBuffers[i].copy(image, tablePos + 4);
    image.writeUInt32LE(dataOffset, tablePos + 4 + keyLen);
    image.writeUInt32LE(data.length, tablePos + 8 + keyLen);
    image.writeUInt32LE(kindByIndex[i], tablePos + 12 + keyLen);
    data.copy(image, dataOffset);
    tablePos += 16 + keyLen;
    dataOffset += data.length;
  }

  boundSnapshotCounter += 1;
  const tmpPath = path.join(
    outputDirAbs,
    `.bound-modules-${process.pid}-${boundSnapshotCounter}.bin`
  );
  let writeFd = null;
  let readFd = null;
  try {
    writeFd = openSync(tmpPath, 'w', 0o600);
    writeFileSync(writeFd, image);
    closeSync(writeFd);
    writeFd = null;
    readFd = openSync(tmpPath, constants.O_RDONLY);
    unlinkSync(tmpPath);
    return { fd: readFd, packageTypeForDir, keys: collected.map((item) => item.key) };
  } catch (err) {
    if (writeFd !== null) closeSync(writeFd);
    if (readFd !== null) closeSync(readFd);
    rmSync(tmpPath, { force: true });
    throw err;
  }
}

export const USAGE = `Usage: node scripts/test/run-compiler-analysis-report.mjs [options]
   or: corepack pnpm@10.32.1 test:compiler-analysis:report -- [options]

Runs compiler test files through \`node --test --test-concurrency=2 <file>\` in a
bounded worker pool and writes an atomic JSON report plus per-file stdout/stderr
logs and per-file JSON results. Independent of PR compiler test classification
and check:compiler-gates; leaves \`test:compiler-analysis\` unchanged (self-tests
run through \`test:compiler-analysis:report-tests\`).

Immediately before spawning each child, the selected file is walked and opened
relative to open directory descriptors via /proc/self/fd with O_NOFOLLOW and its
identity verified. Every child inherits the verified descriptor as fd 3 and an
unlinked read-only pre-launch snapshot of in-root files as fd 4; a preloaded sync
hook loads the entry from fd 3 and serves its relative import graph from snapshot
bytes (--test-isolation=none) without reopening directory paths. Snapshot .node
addons are materialized from fd 4 bytes into a private runner-owned directory
outside the repository before native process.dlopen, never dlopened from mutable
repository pathnames. Relative imports outside root or absent from the snapshot
fail closed; exact snapshot directory ESM imports fail with ERR_UNSUPPORTED_DIR_IMPORT
like native; bare package specifiers still use Node's package resolver.

Supported host runtime platform: Linux only (process.platform === 'linux', which
provides kernel fd-anchored /proc/self/fd traversal). Real non-Linux runtime
platforms (macOS/Windows) fail closed before any selection, output directory, or
child spawn with ERR_COMPILER_ANALYSIS_REPORT_UNSUPPORTED_PLATFORM rather than
falling back to path-based reopen (TOCTOU). Cross-platform snapshot transport and
win32 path-resolution self-tests run on Linux procfs and do not claim real macOS
or Windows execution coverage.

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
  --timeout-ms <ms>     Per-file timeout in milliseconds (positive integer, default
                        300000). A timed-out child's process group is terminated
                        (SIGTERM then SIGKILL) and that file is reported failed
                        with timedOut: true while remaining files still run.
  -h, --help            Show this help and exit 0.

A bare '--' separator (passed by pnpm run <script> -- <args>) is ignored.

Lifecycle and failure semantics:
- Spawned test children run in their own Linux process groups (detached: true) and
  are tracked from spawn until 'close'. Fatal internal runner errors (such as a
  throwing log callback or report persist failure) stop launching new files,
  SIGTERM (then SIGKILL after grace) all active process groups, await every child
  'close' before closing entry/snapshot descriptors or deleting addonDir, and
  reject only after report.json is written with a non-running final status.
- SIGINT, SIGTERM and SIGHUP during an active run abort scheduling, terminate all
  active child process groups, clean up fds and addonDir, write report.json with
  status "aborted", finishedAt set and exitCode 128 + signal number, and remove
  the temporary signal listeners. CLI exits with that 128 + signum code.
- Snapshot creation completes before the initial "running" report.json is
  written. A setup failure after outputDir creation writes a final "failed"
  report.json (never left at "running") and rejects with the original error.
- report.json is never left at status "running" / finishedAt null once the run
  settles or CLI exits after outputDir creation (if atomic temp+rename fails on
  a non-writable directory, an already-existing report.json is retried in place
  and any rejecting run writes failed/non-passed status with non-zero exitCode);
  selected file failure records
  keep their real per-file child exitCode and signal.

Exit status: 0 when every selected file passes; 1 if any selected child fails or
on invalid arguments or an empty selection; 128 + signal number (129 SIGHUP,
130 SIGINT, 143 SIGTERM) on signal abort. Per-file exitCode and signal in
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

function assertProcSelfFdRoot(procSelfFdDir) {
  let ok = false;
  try {
    ok = statSync(procSelfFdDir).isDirectory();
  } catch {
    ok = false;
  }
  if (!ok) {
    const err = new Error(
      'Descriptor-bound directory traversal requires a traversable procfs fd directory (missing: ' +
        procSelfFdDir +
        '); refusing /dev/fd and path-based TOCTOU fallbacks.'
    );
    err.code = UNSUPPORTED_PLATFORM_CODE;
    throw err;
  }
  return procSelfFdDir;
}

function fdAnchorPath(fd, procSelfFdDir = '/proc/self/fd') {
  return assertProcSelfFdRoot(procSelfFdDir) + '/' + fd;
}

/**
 * Host runtime support gate. Real non-Linux OS runtimes (macOS/Windows) lack
 * fd-relative open/directory traversal in Node public APIs; fail closed before
 * selection, output artifacts or child spawn rather than reopening paths (TOCTOU).
 */
export function assertRunnerRuntimePlatformSupported(runtimePlatform = process.platform) {
  if (runtimePlatform !== 'linux') {
    const err = new Error(
      'Unsupported runtime platform "' +
        runtimePlatform +
        '" for compiler-analysis-report: descriptor-bound traversal requires Linux /proc/self/fd ' +
        '(Node fs has no openat on ' +
        runtimePlatform +
        ', macOS /dev/fd cannot resolve child paths, Windows has no fd path namespace). ' +
        'Refusing path-based TOCTOU fallback; no tests were executed.'
    );
    err.code = UNSUPPORTED_PLATFORM_CODE;
    throw err;
  }
  return true;
}

function packageConfigError(pjsonPath) {
  const err = new Error('Invalid package config ' + pjsonPath + '.');
  err.code = 'ERR_INVALID_PACKAGE_CONFIG';
  return err;
}

// Native Node 24 package parser: strip UTF-8 BOM; root must be a non-null, non-array
// object; present name and type fields must be strings.
function parseValidatedPackageJson(text) {
  const noBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const parsed = JSON.parse(noBom);
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    (parsed.name !== undefined && typeof parsed.name !== 'string') ||
    (parsed.type !== undefined && typeof parsed.type !== 'string')
  ) {
    throw new Error('invalid package config shape');
  }
  return parsed;
}

/**
 * Open `file` (a normalized repo-relative path) bound to its validated inode via
 * /proc/self/fd directory-descriptor traversal with O_NOFOLLOW. Returns `{ fd, target }`:
 * caller owns `fd` and must keep it open until the child has closed, then close it.
 * Child code is always served from inherited fd 3 (with snapshot fd 4 for imports);
 * `target` is `/proc/<this-pid>/fd/<fd>` on `platform === 'linux'` and the canonical
 * root-joined path for snapshot transport tests of other resolution flavors.
 */
export function openSelectedTestTarget(
  rootAbs,
  rootReal,
  file,
  label = 'Selected compiler test',
  {
    platform = process.platform,
    fstatFn = fstatSync,
    expectedIdentity,
    procSelfFdDir = '/proc/self/fd',
  } = {}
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
    assertProcSelfFdRoot(procSelfFdDir);
    // Anchor every segment at an open directory descriptor via /proc/self/fd so
    // ancestor or leaf swaps after selection cannot redirect fd 3 to outside inodes.
    // No /dev/fd fallback and no path-based reopen fallback is ever used.
    dirFd = openDir(rootReal);
    if (!fstatFn(dirFd).isDirectory()) {
      throw new Error(`${label} repository root is not a directory: ${file}`);
    }
    for (let i = 0; i < segments.length; i += 1) {
      const isLeaf = i === segments.length - 1;
      const candidate = `${fdAnchorPath(dirFd, procSelfFdDir)}/${segments[i]}`;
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
        const after = lstatSync(candidate);
        if (
          !opened.isFile() ||
          !sameFileIdentity(stats, opened) ||
          after.isSymbolicLink() ||
          !sameFileIdentity(opened, after) ||
          (expectedIdentity && !sameFileIdentity(expectedIdentity, opened))
        ) {
          throw new Error(`${label} changed while opening: ${file}`);
        }
        let real;
        try {
          real = realpathSync(fdAnchorPath(fileFd, procSelfFdDir));
        } catch (err) {
          throw new Error(`${label} changed while opening: ${file}`, { cause: err });
        }
        if (!isInsideRoot(rootReal, path.relative(rootReal, real))) {
          throw new Error(`${label} resolves outside the repository root: ${file}`);
        }
        closeSync(dirFd);
        dirFd = null;
        return {
          fd: fileFd,
          target:
            platform === 'linux'
              ? `/proc/${process.pid}/fd/${fileFd}`
              : path.join(rootAbs, ...segments),
        };
      }

      const nextDirFd = openDir(candidate);
      // Transfer ownership to dirFd before fstatFn so the outer finally closes
      // nextDirFd even when fstatFn throws.
      closeSync(dirFd);
      dirFd = nextDirFd;
      const openedDir = fstatFn(dirFd);
      if (!openedDir.isDirectory() || !sameFileIdentity(stats, openedDir)) {
        throw new Error(`${label} directory changed while opening: ${file}`);
      }
    }
    throw new Error(`${label} could not be opened: ${file}`);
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
    timeoutMs: DEFAULT_TIMEOUT_MS,
    help: false,
  };
  const valueFlags = new Set(['--only', '--skip', '--output-dir', '--concurrency', '--timeout-ms']);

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
    } else if (flag === '--timeout-ms') {
      if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new Error(`--timeout-ms requires a positive integer, got ${JSON.stringify(value)}`);
      }
      options.timeoutMs = Number(value);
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

// Non-atomic in-place overwrite of an ALREADY existing JSON file (no O_CREAT, so
// never creates files in a missing or unwritable directory). Used only as the
// fallback when atomic temp+rename persistence fails (e.g. directory became 0o500
// while the existing report.json file itself remains owner-writable).
function writeExistingJsonInPlace(targetPath, value) {
  const bytes = Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf8');
  const fd = openSync(targetPath, constants.O_WRONLY | constants.O_TRUNC);
  try {
    let written = 0;
    while (written < bytes.length) {
      written += writeSync(fd, bytes, written, bytes.length - written);
    }
  } finally {
    closeSync(fd);
  }
}

function persistJsonWithInPlaceFallback(targetPath, value) {
  try {
    atomicWriteJson(targetPath, value);
    return true;
  } catch {}
  try {
    writeExistingJsonInPlace(targetPath, value);
    return true;
  } catch {}
  return false;
}

// Restore owner rwx on real directories inside runner-owned addonDir so EACCES
// from test-created 0o000 subdirectories cannot block rmSync. Uses lstat only and
// never chmods or descends into symbolic links (so symlink targets outside
// addonDir are never touched). Bounded to depth 64 and only ever called on
// runner-created addonDir paths (never on repository root paths).
function makeAddonTreeOwnerWritable(rootDir) {
  const stack = [{ dirPath: rootDir, depth: 0 }];
  while (stack.length > 0) {
    const { dirPath, depth } = stack.pop();
    const st = lstatSync(dirPath);
    if (st.isSymbolicLink() || !st.isDirectory()) continue;
    if ((st.mode & 0o700) !== 0o700) chmodSync(dirPath, 0o700);
    if (depth >= 64) continue;
    for (const name of readdirSync(dirPath)) {
      stack.push({ dirPath: path.join(dirPath, name), depth: depth + 1 });
    }
  }
}

// Removes runner-owned addonDir, recovering from test-planted non-writable
// subdirectories. Retries a bounded number of times; throws only if removal
// still fails after retries so callers record a cleanup failure (and retry).
function removeAddonDirSafely(dir) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 25 });
      return;
    } catch {}
    try {
      makeAddonTreeOwnerWritable(dir);
    } catch {}
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 25 });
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
  timeoutMs = DEFAULT_TIMEOUT_MS,
  cwd = process.cwd(),
  env = process.env,
  execPath = process.execPath,
  spawnFn = spawn,
  log = (line) => console.log(line),
  platform = process.platform,
  runtimePlatform = process.platform,
} = {}) {
  assertRunnerRuntimePlatformSupported(runtimePlatform);
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error(`concurrency must be a positive integer, got ${String(concurrency)}`);
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error(`timeoutMs must be a positive integer, got ${String(timeoutMs)}`);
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
    timedOut: false,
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
      timeoutMs,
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

  const updateSummary = () => {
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
  };
  const persistReport = () => {
    updateSummary();
    atomicWriteJson(reportPath, report);
  };
  const safePersistReport = () => {
    updateSummary();
    return persistJsonWithInPlaceFallback(reportPath, report);
  };
  const persistRecord = (record) => {
    atomicWriteJson(path.join(outputDirAbs, record.resultPath), record);
  };
  const safePersistRecord = (record) =>
    persistJsonWithInPlaceFallback(path.join(outputDirAbs, record.resultPath), record);

  const finishRecord = (record, startHr, { code, signal, errors, timedOut }) => {
    record.finishedAt = new Date().toISOString();
    record.durationMs = Math.max(0, Math.round(performance.now() - startHr));
    record.exitCode = typeof code === 'number' ? code : null;
    record.signal = signal === undefined || signal === null ? null : String(signal);
    record.timedOut = Boolean(timedOut);
    record.error = errors.length > 0 ? errors.join('; ') : null;
    record.passed =
      !record.timedOut && record.exitCode === 0 && record.signal === null && record.error === null;
    record.status = record.passed ? 'passed' : 'failed';
    persistReport();
    persistRecord(record);
    log(
      `[compiler-analysis-report] ${record.passed ? 'PASS' : 'FAIL'} ${record.file} ` +
        `exitCode=${record.exitCode} signal=${record.signal} durationMs=${record.durationMs} ` +
        `stdout=${record.stdoutPath} stderr=${record.stderrPath}`
    );
  };

  // Runner-owned tracking of every spawned child from spawn until 'close'.
  const activeChildren = new Map();
  // Process groups (PGIDs) signaled by this runner during timeout/abort cleanup.
  // Their leader may exit before the group becomes empty; track PGIDs so SIGKILL
  // escalation still reaches surviving grandchildren.
  const terminatingPgids = new Set();
  let abortState = null; // { type: 'signal' | 'fatal', signal, exitCode }
  let fatalError = null;
  let signalEscalationTimer = null;
  let fatalEscalationTimer = null;
  let snapshotFd = null;
  let snapshotClosed = false;
  let addonDir = null;
  let boundSnapshot = null;
  let finalizedReport = false;

  const closeSnapshotOnce = () => {
    if (snapshotFd === null || snapshotClosed) return;
    snapshotClosed = true;
    const fd = snapshotFd;
    snapshotFd = null;
    closeSync(fd);
  };

  const signalPgidGroup = (pgid, sig) => {
    if (pgid === null || pgid === undefined || process.platform !== 'linux') return false;
    try {
      process.kill(-pgid, sig);
      return true;
    } catch {
      return false;
    }
  };

  const terminateChildProcess = (child, sig, { trackGroup = false } = {}) => {
    const pid = typeof child?.pid === 'number' && child.pid > 0 ? child.pid : null;
    if (trackGroup && pid !== null) terminatingPgids.add(pid);
    if (pid !== null && process.platform === 'linux') {
      try {
        process.kill(-pid, sig);
        return;
      } catch {}
    }
    try {
      if (typeof child?.kill === 'function') child.kill(sig);
    } catch {}
  };

  const killAllActiveChildren = (sig) => {
    for (const entry of [...activeChildren.values()]) {
      terminateChildProcess(entry.child, sig, { trackGroup: true });
    }
    if (sig === 'SIGKILL') {
      // Sweep PGIDs whose leader already closed after SIGTERM so grandchildren
      // ignoring SIGTERM are still terminated by group SIGKILL.
      for (const pgid of terminatingPgids) signalPgidGroup(pgid, 'SIGKILL');
    }
  };

  const terminateAllActiveChildren = async (graceMs = 1000) => {
    if (activeChildren.size === 0) return;
    killAllActiveChildren('SIGTERM');
    const deadline = Date.now() + graceMs;
    while (activeChildren.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    if (activeChildren.size > 0) {
      killAllActiveChildren('SIGKILL');
      await Promise.allSettled([...activeChildren.values()].map((entry) => entry.done));
    } else if (terminatingPgids.size > 0) {
      for (const pgid of terminatingPgids) signalPgidGroup(pgid, 'SIGKILL');
    }
  };

  const triggerFatal = (err) => {
    if (fatalError === null) {
      fatalError = err instanceof Error ? err : new Error(String(err));
    }
    if (abortState === null) {
      abortState = { type: 'fatal', signal: null, exitCode: 1 };
      killAllActiveChildren('SIGTERM');
      fatalEscalationTimer = setTimeout(() => killAllActiveChildren('SIGKILL'), 1000);
      fatalEscalationTimer.unref?.();
    }
  };

  const signalHandlers = new Map();
  for (const sig of Object.keys(SIGNAL_EXIT_CODES)) {
    const handler = () => {
      if (abortState !== null) return;
      abortState = {
        type: 'signal',
        signal: sig,
        exitCode: SIGNAL_EXIT_CODES[sig],
      };
      killAllActiveChildren('SIGTERM');
      signalEscalationTimer = setTimeout(() => killAllActiveChildren('SIGKILL'), 1000);
      signalEscalationTimer.unref?.();
    };
    signalHandlers.set(sig, handler);
    process.on(sig, handler);
  }

  const spawnAndAwaitChild = async (record, bound, outStream, errStream, childResult) => {
    const args = [...NODE_TEST_ARGS, bound.target];
    // Pass verified entry as child fd 3 and the unlinked read-only snapshot as
    // child fd 4, with --test-isolation=none so tests run in this process where
    // fds 3 and 4 are open. Preload restores caller NODE_OPTIONS and strips all
    // PUI_COMPILER_REPORT_BOUND_* keys for nested child processes.
    const entrySize = fstatSync(bound.fd).size;
    const entryBytes = Buffer.allocUnsafe(entrySize);
    let entryRead = 0;
    while (entryRead < entrySize) {
      const n = readSync(bound.fd, entryBytes, entryRead, entrySize - entryRead, entryRead);
      if (n === 0) break;
      entryRead += n;
    }
    const entryKind = moduleKindFor(
      record.file,
      entryBytes.subarray(0, entryRead),
      boundSnapshot.packageTypeForDir,
      rootAbs
    );
    const options = {
      cwd: rootAbs,
      env: {
        ...childEnv,
        NODE_OPTIONS: [
          childEnv.NODE_OPTIONS,
          '--import=' + BOUND_PRELOAD_URL,
          '--test-isolation=none',
        ]
          .filter(Boolean)
          .join(' '),
        [BOUND_URL_ENV]: pathToFileURL(bound.target).href,
        [BOUND_FD_ENV]: String(NON_LINUX_BOUND_FD),
        [BOUND_KIND_ENV]: String(entryKind),
        [BOUND_ROOT_ENV]: rootAbs,
        [BOUND_CALLER_OPTIONS_ENV]: childEnv.NODE_OPTIONS || '',
        [BOUND_WIN32_ENV]: platform === 'win32' ? '1' : '0',
        [BOUND_ADDON_DIR_ENV]: addonDir,
        [BOUND_ENTRY_REL_ENV]: record.file,
        [BOUND_CASE_INSENSITIVE_ENV]: platform === 'linux' ? '0' : '1',
      },
      stdio: ['ignore', 'pipe', 'pipe', bound.fd, snapshotFd],
      // Linux process-group isolation lets timeout/abort kill grandchildren too.
      detached: true,
    };

    let child;
    try {
      child = spawnFn(execPath, args, options);
    } catch (err) {
      childResult.errors.push(`spawn failed: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    if (!child || typeof child.once !== 'function') {
      childResult.errors.push('spawn failed: spawnFn did not return a ChildProcess');
      return;
    }

    let spawnError = null;
    let settled = false;
    let resolveDone;
    const done = new Promise((resolve) => {
      resolveDone = resolve;
    });
    const entry = {
      child,
      pid: typeof child.pid === 'number' && child.pid > 0 ? child.pid : null,
      done,
    };
    const onClose = (code, sig) => {
      if (settled) return;
      settled = true;
      activeChildren.delete(child);
      resolveDone({
        code: typeof code === 'number' ? code : null,
        signal: sig === undefined || sig === null ? null : String(sig),
      });
    };
    child.once('close', onClose);
    if (typeof child.on === 'function') {
      child.on('error', (err) => {
        spawnError = err instanceof Error ? err.message : String(err);
        if (entry.pid === null) onClose(null, null);
      });
    }
    activeChildren.set(child, entry);
    if (abortState !== null) {
      terminateChildProcess(child, 'SIGTERM', { trackGroup: true });
    }

    let timeoutTimer = null;
    let timeoutKillTimer = null;
    let timeoutKillPromise = null;
    let timedOut = false;
    const pgid = entry.pid;
    timeoutTimer = setTimeout(() => {
      if (!activeChildren.has(child) || abortState !== null) return;
      timedOut = true;
      terminateChildProcess(child, 'SIGTERM', { trackGroup: true });
      // Do not cancel this escalation when the leader exits after SIGTERM: a
      // leader exiting (even normally via test runner signal handling) does not
      // imply its process group is empty. Always sweep PGID with SIGKILL after grace.
      timeoutKillPromise = new Promise((resolve) => {
        // Keep this timer ref'd: it is explicitly awaited after child 'close'
        // and must keep the event loop alive until the SIGKILL sweep resolves.
        timeoutKillTimer = setTimeout(
          () => {
            signalPgidGroup(pgid, 'SIGKILL');
            resolve();
          },
          Math.min(500, Math.max(50, Math.floor(timeoutMs / 4)))
        );
      });
    }, timeoutMs);
    timeoutTimer.unref?.();

    try {
      if (child.stdout) child.stdout.pipe(outStream);
      else if (!outStream.writableEnded) outStream.end();
      if (child.stderr) child.stderr.pipe(errStream);
      else if (!errStream.writableEnded) errStream.end();

      const closed = await done;
      childResult.code = closed.code;
      childResult.signal = closed.signal;
      if (spawnError !== null) childResult.errors.push(spawnError);
      if (timedOut) {
        childResult.timedOut = true;
        childResult.errors.push(`child timed out after ${timeoutMs}ms`);
      }
    } finally {
      if (timeoutTimer !== null) clearTimeout(timeoutTimer);
      if (timedOut && timeoutKillPromise !== null) {
        // Await the scheduled group SIGKILL sweep (bounded <=500ms grace) so
        // surviving grandchildren die before record finalize and cleanup.
        await timeoutKillPromise;
      } else if (timeoutKillTimer !== null) {
        clearTimeout(timeoutKillTimer);
      }
      if (!settled) {
        terminateChildProcess(child, 'SIGKILL', { trackGroup: true });
        await done;
      }
    }
  };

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
    const startHr = performance.now();
    let bound = null;
    const childResult = { code: null, signal: null, errors: [], timedOut: false };

    try {
      record.status = 'running';
      record.startedAt = new Date().toISOString();
      persistReport();
      persistRecord(record);

      if (abortState === null) {
        try {
          // Re-open and bind at child launch: resolveSelection validated earlier,
          // and files queued behind running siblings can change in between.
          bound = openSelectedTestTarget(rootAbs, rootReal, record.file, 'Selected compiler test', {
            platform,
            expectedIdentity: selectionIdentities.get(record.file),
          });
        } catch (err) {
          childResult.errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      if (bound !== null && abortState === null) {
        await spawnAndAwaitChild(record, bound, outStream, errStream, childResult);
      }
    } finally {
      // Streams and entry fd are always released even if open/spawn/persist throws.
      if (bound !== null) {
        const fdToClose = bound.fd;
        bound = null;
        closeSync(fdToClose);
      }
      if (!outStream.writableEnded) outStream.end();
      if (!errStream.writableEnded) errStream.end();
      const [outErr, errErr] = await Promise.all([outDone, errDone]);
      if (outErr) childResult.errors.push(outErr.message || String(outErr));
      if (errErr) childResult.errors.push(errErr.message || String(errErr));
    }

    if (
      abortState !== null &&
      childResult.code === null &&
      childResult.signal === null &&
      childResult.errors.length === 0
    ) {
      childResult.errors.push(
        abortState.type === 'signal'
          ? `Run aborted by signal ${abortState.signal}`
          : 'Run aborted due to runner internal failure'
      );
    }
    finishRecord(record, startHr, childResult);
  };

  const finalizeIncompleteRecords = (reason, swallowErrors) => {
    for (const record of results) {
      if (record.status !== 'pending' && record.status !== 'running') continue;
      record.status = 'failed';
      record.passed = false;
      record.finishedAt = new Date().toISOString();
      const startMs = record.startedAt === null ? NaN : Date.parse(record.startedAt);
      record.durationMs = Number.isFinite(startMs) ? Math.max(0, Date.now() - startMs) : 0;
      if (record.exitCode === null && record.signal === null) record.exitCode = 1;
      record.timedOut = Boolean(record.timedOut);
      if (record.error === null) record.error = reason;
      if (swallowErrors) safePersistRecord(record);
      else persistRecord(record);
    }
  };

  const applyFinalReportState = () => {
    if (abortState !== null && abortState.type === 'signal') {
      report.status = 'aborted';
      report.passed = false;
      report.exitCode = abortState.exitCode;
    } else if (fatalError !== null) {
      report.status = 'failed';
      report.passed = false;
      report.exitCode = 1;
    } else {
      updateSummary();
      report.passed =
        report.summary.failed === 0 && report.summary.completed === report.summary.selected;
      report.status = report.passed ? 'passed' : 'failed';
      report.exitCode = report.passed ? 0 : 1;
    }
    report.finishedAt = new Date().toISOString();
    report.durationMs = Math.max(0, Math.round(performance.now() - totalStartHr));
  };

  let nextIndex = 0;
  let selectionIdentities = null;

  try {
    // Snapshot and addonDir are created BEFORE the initial "running" report write.
    boundSnapshot = createBoundModuleSnapshotFd(rootAbs, rootReal, outputDirAbs);
    snapshotFd = boundSnapshot.fd;
    addonDir = mkdtempSync(path.join(tmpdir(), 'pui-bound-addons-'));
    selectionIdentities = new Map(
      selection.files.map((file) => {
        const st = lstatSync(path.join(rootReal, ...file.split('/')));
        return [file, { dev: st.dev, ino: st.ino }];
      })
    );

    persistReport();
    for (const record of results) persistRecord(record);

    const worker = async () => {
      while (nextIndex < results.length && abortState === null) {
        const index = nextIndex;
        nextIndex += 1;
        try {
          await runOne(index);
        } catch (err) {
          triggerFatal(err);
        }
      }
    };
    const workerCount = Math.min(concurrency, results.length);
    const settled = await Promise.allSettled(Array.from({ length: workerCount }, () => worker()));
    for (const item of settled) {
      if (item.status === 'rejected') triggerFatal(item.reason);
    }

    await terminateAllActiveChildren(abortState !== null ? 1000 : 250);

    // Clean snapshot fd and addonDir BEFORE computing and persisting the final
    // report status. Cleanup failures are recorded in fatalError so final
    // report.json never claims passed:true / exitCode:0 when the run rejects.
    try {
      closeSnapshotOnce();
    } catch (cleanupErr) {
      if (fatalError === null) fatalError = cleanupErr;
    }
    if (addonDir !== null) {
      try {
        removeAddonDirSafely(addonDir);
        // Only clear the pointer after removal actually succeeded so failure
        // paths below and finally can retry with the real path.
        addonDir = null;
      } catch (cleanupErr) {
        if (fatalError === null) fatalError = cleanupErr;
      }
    }

    if (abortState !== null && abortState.type === 'signal') {
      finalizeIncompleteRecords('Run aborted by signal ' + abortState.signal, true);
    } else if (fatalError !== null) {
      finalizeIncompleteRecords(
        (fatalError && fatalError.message) || 'Runner internal failure',
        true
      );
    }
    applyFinalReportState();
    persistReport();
    // Only mark finalized after final report.json persist actually succeeded.
    finalizedReport = true;

    if (fatalError !== null) throw fatalError;
    return { report, reportPath, outputDir: outputDirAbs, exitCode: report.exitCode };
  } catch (err) {
    // First action in failure handling: record fatalError so applyFinalReportState
    // can never recompute passed:true / exitCode:0 for a rejecting run.
    if (fatalError === null) fatalError = err;
    try {
      await terminateAllActiveChildren(1000);
    } catch {}
    try {
      closeSnapshotOnce();
    } catch {}
    if (addonDir !== null) {
      try {
        removeAddonDirSafely(addonDir);
        addonDir = null;
      } catch {}
    }
    if (!finalizedReport) {
      const reason =
        abortState !== null && abortState.type === 'signal'
          ? 'Run aborted by signal ' + abortState.signal
          : fatalError && fatalError.message
            ? String(fatalError.message)
            : err instanceof Error
              ? err.message
              : String(err);
      try {
        finalizeIncompleteRecords(reason, true);
      } catch {}
      applyFinalReportState();
      finalizedReport = safePersistReport();
    }
    throw err;
  } finally {
    if (terminatingPgids.size > 0) {
      for (const pgid of terminatingPgids) signalPgidGroup(pgid, 'SIGKILL');
      terminatingPgids.clear();
    }
    if (signalEscalationTimer !== null) clearTimeout(signalEscalationTimer);
    if (fatalEscalationTimer !== null) clearTimeout(fatalEscalationTimer);
    for (const [sig, handler] of signalHandlers) process.off(sig, handler);
    signalHandlers.clear();
    if (snapshotFd !== null && !snapshotClosed) {
      snapshotClosed = true;
      try {
        closeSync(snapshotFd);
      } catch {}
    }
    snapshotFd = null;
    // Final best-effort cleanup retry for any residual addonDir; release the
    // pointer unconditionally after retry so no runner reference lingers.
    if (addonDir !== null) {
      try {
        removeAddonDirSafely(addonDir);
      } catch {}
    }
    addonDir = null;
  }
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
      // runCompilerAnalysisReport already terminated/reaped children and cleaned
      // fds/temp dirs before rejecting; exit naturally once stdio flushes.
      process.exitCode = 1;
    }
  }
}
