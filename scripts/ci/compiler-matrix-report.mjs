// Cross-OS & framework/SDK version matrix runner and reporter (#2519 Stage 5 · C55).
//
// Provides four deterministic CLI subcommands:
//   - resolve-env: locates real workspace React 18 (previous peer) and system Chromium
//     across Linux, macOS, and Windows and writes them to GITHUB_ENV (or stdout).
//   - run-cell: runs a single real matrix cell (node-test, cargo-test, or skip/n/a)
//     and emits a structured per-cell JSON receipt with live toolchain versions.
//   - record-cell: records an explicit skipped or not-applicable cell with a required
//     non-empty reason (fail-closed if reason is empty).
//   - aggregate: merges all per-cell JSON files into one deterministic JSON report
//     and GitHub-Flavored Markdown matrix summary with Official Targets separated
//     from Probes (Flutter/Dart, Qt/C++) and explicit Skipped/N/A accounting.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPublicPackages } from '../build/public-packages.mjs';

const scriptPath = fileURLToPath(import.meta.url);
const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));

export const MATRIX_SCHEMA_VERSION = 1;
export const REQUIRED_OFFICIAL_OS = Object.freeze(['linux', 'macos', 'windows']);
export const OFFICIAL_TARGETS = Object.freeze([
  'node-ts-core',
  'react',
  'vue3',
  'vue2',
  'web-components',
  'gpui',
]);
export const PROBE_TARGETS = Object.freeze(['flutter', 'qt-cpp']);
export const VALID_CATEGORIES = Object.freeze(['official', 'probe']);
export const VALID_STATUSES = Object.freeze(['passed', 'failed', 'skipped', 'not-applicable']);

const OFFICIAL_TARGET_SET = new Set(OFFICIAL_TARGETS);
const PROBE_TARGET_SET = new Set(PROBE_TARGETS);
const VALID_STATUS_SET = new Set(VALID_STATUSES);

const OFFICIAL_WEB_CELL_DEFINITIONS = Object.freeze([
  ['node-ts-core', 'node-ts-core'],
  ['react-current', 'react'],
  ['react-previous', 'react'],
  ['vue3', 'vue3'],
  ['vue2', 'vue2'],
  ['web-components', 'web-components'],
]);

function freezeMatrixCellSpecs(entries, category) {
  return Object.freeze(
    entries.map(([cellId, os, target]) => Object.freeze({ cellId, category, os, target }))
  );
}

// Expected official cell receipts produced by .github/workflows/compiler-04-cross-os-matrix.yml
// (29 official cells: linux 10 including 1 N/A, windows 10 including 1 N/A, macos 9).
// Cancelled, timed-out, or crashed jobs upload no receipt JSON for their unfinished cells;
// admission checks against this manifest so absent receipts cannot shrink the denominator.
export const EXPECTED_OFFICIAL_MATRIX_CELLS = freezeMatrixCellSpecs(
  [
    ...REQUIRED_OFFICIAL_OS.flatMap((os) =>
      OFFICIAL_WEB_CELL_DEFINITIONS.map(([suffix, target]) => [`${os}-${suffix}`, os, target])
    ),
    ...REQUIRED_OFFICIAL_OS.flatMap((os) => [
      [`${os}-gpui-rust-hygiene`, os, 'gpui'],
      [`${os}-gpui-headless-consumer`, os, 'gpui'],
    ]),
    ['macos-gpui-workspace', 'macos', 'gpui'],
    ...['linux', 'windows'].flatMap((os) => [
      [`${os}-gpui-protocol-style`, os, 'gpui'],
      [`${os}-gpui-adapter-window`, os, 'gpui'],
    ]),
  ],
  'official'
);

// Expected non-official probe receipts (11 probe cells). Explicit skipped/N/A probe receipts
// remain valid probe outcomes; absent probe receipts are reported separately and never
// relax or block the official gate.
export const EXPECTED_PROBE_MATRIX_CELLS = freezeMatrixCellSpecs(
  [
    ...REQUIRED_OFFICIAL_OS.flatMap((os) => [
      [`${os}-probe-flutter-admission`, os, 'flutter'],
      [`${os}-probe-flutter-sdk`, os, 'flutter'],
    ]),
    ['linux-probe-qt-cpp', 'linux', 'qt-cpp'],
    ...['macos', 'windows'].flatMap((os) => [
      [`${os}-probe-qt-emit`, os, 'qt-cpp'],
      [`${os}-probe-qt-native`, os, 'qt-cpp'],
    ]),
  ],
  'probe'
);

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizeOsKey(raw) {
  const lower = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (lower === 'linux' || lower.startsWith('ubuntu')) return 'linux';
  if (lower === 'darwin' || lower === 'macos' || lower.startsWith('macos')) return 'macos';
  if (lower === 'win32' || lower === 'windows' || lower.startsWith('windows')) return 'windows';
  return lower || process.platform;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function firstLine(text) {
  return (
    String(text ?? '')
      .trim()
      .split(/\r?\n/)[0]
      ?.trim() ?? ''
  );
}

function probeCommand(executable, args, options = {}) {
  const result = spawnSync(executable, args, {
    encoding: 'utf8',
    windowsHide: true,
    ...options,
  });
  if (result.error || result.status !== 0) {
    return {
      available: false,
      executable,
      output: firstLine(result.stderr || result.stdout || result.error?.message || ''),
    };
  }
  return {
    available: true,
    executable,
    output: firstLine(result.stdout || result.stderr),
    stdout: String(result.stdout ?? ''),
  };
}

function probeCommandShellSafe(executable, args, options = {}) {
  const isBatch = process.platform === 'win32' && /\.(?:bat|cmd)$/i.test(String(executable ?? ''));
  return probeCommand(executable, args, {
    shell: isBatch,
    ...options,
  });
}

export function findChromiumExecutable(platform = process.platform, env = process.env) {
  if (isNonEmptyString(env.PUI_CHROMIUM_EXECUTABLE) && existsSync(env.PUI_CHROMIUM_EXECUTABLE)) {
    return realpathSync(env.PUI_CHROMIUM_EXECUTABLE);
  }
  const candidates = [];
  if (platform === 'linux') {
    const pathDirs = String(env.PATH ?? '')
      .split(path.delimiter)
      .filter(Boolean);
    for (const name of ['google-chrome', 'chromium', 'chromium-browser']) {
      for (const dir of pathDirs) {
        const candidate = path.join(dir, name);
        if (existsSync(candidate)) {
          candidates.push(candidate);
          break;
        }
      }
    }
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else if (platform === 'win32') {
    const programFiles = env.PROGRAMFILES || 'C:\\Program Files';
    const programFilesX86 = env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const localAppData = env.LOCALAPPDATA || '';
    candidates.push(
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ...(localAppData
        ? [path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')]
        : []),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    );
  }
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      try {
        return realpathSync(candidate);
      } catch {
        return candidate;
      }
    }
  }
  return null;
}

export function resolveWorkspaceFrameworkVersions(root = defaultRepoRoot) {
  const compilerPkg = path.join(root, 'packages/compiler/package.json');
  const wwwPkg = path.join(root, 'apps/www/package.json');
  const rootPkg = path.join(root, 'package.json');
  const compilerRequire = createRequire(compilerPkg);
  const wwwRequire = createRequire(wwwPkg);
  const rootRequire = createRequire(rootPkg);

  const safeResolvePkg = (req, specifier) => {
    try {
      const manifestPath = req.resolve(`${specifier}/package.json`);
      const data = readJson(manifestPath);
      return {
        name: data.name,
        version: data.version,
        directory: realpathSync(path.dirname(manifestPath)),
      };
    } catch {
      return null;
    }
  };

  const reactCurrent = safeResolvePkg(compilerRequire, 'react');
  const reactDomCurrent = safeResolvePkg(compilerRequire, 'react-dom');
  const reactPrevious = safeResolvePkg(wwwRequire, 'react');
  const reactDomPrevious = safeResolvePkg(wwwRequire, 'react-dom');
  const vue3 = safeResolvePkg(compilerRequire, 'vue');
  const vue2 = safeResolvePkg(compilerRequire, 'vue2');
  const typescript = safeResolvePkg(compilerRequire, 'typescript');
  const playwright = safeResolvePkg(compilerRequire, 'playwright-core');
  const esbuild = safeResolvePkg(compilerRequire, 'esbuild');
  const happyDom = safeResolvePkg(rootRequire, 'happy-dom');

  let gpuiPin = null;
  const gpuiCargo = path.join(root, 'packages/compiler/support/gpui/Cargo.toml');
  if (existsSync(gpuiCargo)) {
    const cargoText = readFileSync(gpuiCargo, 'utf8');
    const revMatch = cargoText.match(/rev\s*=\s*"([0-9a-f]{7,40})"/);
    const verMatch = cargoText.match(/gpui\s*=\s*\{[^}]*version\s*=\s*"([^"]+)"/);
    if (revMatch || verMatch) {
      gpuiPin = `${verMatch ? verMatch[1] : 'git'}@${revMatch ? revMatch[1].slice(0, 12) : 'pinned'}`;
    }
  }

  return {
    typescript: typescript?.version ?? null,
    reactCurrent: reactCurrent?.version ?? null,
    reactCurrentDir: reactCurrent?.directory ?? null,
    reactDomCurrent: reactDomCurrent?.version ?? null,
    reactPrevious: reactPrevious?.version ?? null,
    reactPreviousDir: reactPrevious?.directory ?? null,
    reactDomPrevious: reactDomPrevious?.version ?? null,
    reactDomPreviousDir: reactDomPrevious?.directory ?? null,
    vue3: vue3?.version ?? null,
    vue2: vue2?.version ?? null,
    playwright: playwright?.version ?? null,
    esbuild: esbuild?.version ?? null,
    happyDom: happyDom?.version ?? null,
    gpuiPin,
  };
}

export function collectToolchainVersions(
  root = defaultRepoRoot,
  { env = process.env, probeExternal = true, runnerOsLabel } = {}
) {
  const frameworks = resolveWorkspaceFrameworkVersions(root);
  const osKey = normalizeOsKey(runnerOsLabel || env.RUNNER_OS || process.platform);
  const info = {
    os: osKey,
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    runnerOs: runnerOsLabel || env.RUNNER_OS || process.platform,
    runnerArch: env.RUNNER_ARCH || process.arch,
    node: process.version,
    pnpm: null,
    typescript: frameworks.typescript,
    reactCurrent: frameworks.reactCurrent,
    reactPrevious: frameworks.reactPrevious,
    vue3: frameworks.vue3,
    vue2: frameworks.vue2,
    happyDom: frameworks.happyDom,
    playwright: frameworks.playwright,
    esbuild: frameworks.esbuild,
    chromium: null,
    rustc: null,
    cargo: null,
    rustfmt: null,
    gpuiPin: frameworks.gpuiPin,
    flutter: null,
    dart: null,
    qt6: null,
    cxx: null,
  };

  if (!probeExternal) return info;

  const corepackBin = process.platform === 'win32' ? 'corepack.cmd' : 'corepack';
  const pnpmProbe = probeCommandShellSafe(corepackBin, ['pnpm@10.32.1', '--version'], {
    cwd: root,
  });
  if (pnpmProbe.available) info.pnpm = pnpmProbe.output;

  const chromePath = findChromiumExecutable(process.platform, env);
  if (chromePath) {
    if (process.platform === 'win32') {
      // On Windows, chrome.exe --version often prints nothing to stdout; read file version via powershell fallback or record path.
      const ver = probeCommand('powershell', [
        '-NoProfile',
        '-Command',
        `(Get-Item -LiteralPath '${chromePath.replaceAll("'", "''")}').VersionInfo.ProductVersion`,
      ]);
      info.chromium =
        ver.available && ver.output ? `Chrome ${ver.output}` : path.basename(chromePath);
    } else {
      const ver = probeCommand(chromePath, ['--version']);
      info.chromium = ver.available && ver.output ? ver.output : path.basename(chromePath);
    }
  }

  const rustcProbe = probeCommand('rustc', ['--version']);
  if (rustcProbe.available) info.rustc = rustcProbe.output;
  const cargoProbe = probeCommand('cargo', ['--version']);
  if (cargoProbe.available) info.cargo = cargoProbe.output;
  const rustfmtProbe = probeCommand('rustfmt', ['--version']);
  if (rustfmtProbe.available) info.rustfmt = rustfmtProbe.output;

  const flutterBin = env.PUI_FLUTTER || (process.platform === 'win32' ? 'flutter.bat' : 'flutter');
  const flutterProbe = probeCommandShellSafe(flutterBin, ['--version', '--suppress-analytics']);
  if (flutterProbe.available) info.flutter = flutterProbe.output;

  const dartBin = env.PUI_FLUTTER
    ? path.join(path.dirname(env.PUI_FLUTTER), process.platform === 'win32' ? 'dart.bat' : 'dart')
    : process.platform === 'win32'
      ? 'dart.bat'
      : 'dart';
  const dartProbe = probeCommandShellSafe(dartBin, ['--version']);
  if (dartProbe.available) info.dart = dartProbe.output;

  const qtProbe = probeCommand('pkg-config', ['--modversion', 'Qt6Widgets']);
  if (qtProbe.available) info.qt6 = `Qt6Widgets ${qtProbe.output}`;
  const cxxProbe = probeCommand('g++', ['--version']);
  if (cxxProbe.available) info.cxx = cxxProbe.output;

  return info;
}

export function parseTapSummary(output) {
  const text = String(output ?? '');
  const readMetric = (name) => {
    const matches = [
      ...text.matchAll(new RegExp(`^(?:#|ℹ)\\s+${name}\\s+(\\d+(?:\\.\\d+)?)\\s*$`, 'gm')),
    ];
    if (matches.length === 0) return null;
    return Number(matches.at(-1)[1]);
  };
  const tests = readMetric('tests');
  const passed = readMetric('pass');
  const failed = readMetric('fail');
  const cancelled = readMetric('cancelled') ?? 0;
  const skipped = readMetric('skipped') ?? 0;
  const todo = readMetric('todo') ?? 0;
  if (tests === null || passed === null || failed === null) {
    return null;
  }
  return {
    tests,
    passed,
    failed: failed + cancelled,
    skipped: skipped + todo,
  };
}

export function parseCargoTestSummary(output) {
  const text = String(output ?? '');
  const matches = [
    ...text.matchAll(
      /^test result:\s+(ok|FAILED)\.\s+(\d+)\s+passed;\s+(\d+)\s+failed;\s+(\d+)\s+ignored;/gm
    ),
  ];
  if (matches.length === 0) return null;
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const match of matches) {
    passed += Number(match[2]);
    failed += Number(match[3]);
    skipped += Number(match[4]);
  }
  return {
    tests: passed + failed + skipped,
    passed,
    failed,
    skipped,
  };
}

export function validateMatrixCell(cell) {
  const errors = [];
  if (!cell || typeof cell !== 'object' || Array.isArray(cell)) {
    throw new Error('Matrix cell must be a JSON object');
  }
  if (cell.schemaVersion !== MATRIX_SCHEMA_VERSION) {
    errors.push(`unsupported cell schemaVersion ${JSON.stringify(cell.schemaVersion)}`);
  }
  for (const field of ['cellId', 'os', 'target', 'sdk']) {
    if (!isNonEmptyString(cell[field])) {
      errors.push(`cell missing non-empty "${field}"`);
    }
  }
  if (!VALID_CATEGORIES.includes(cell.category)) {
    errors.push(`cell ${cell.cellId}: invalid category ${JSON.stringify(cell.category)}`);
  } else if (cell.category === 'official' && !OFFICIAL_TARGET_SET.has(cell.target)) {
    errors.push(
      `cell ${cell.cellId}: target ${JSON.stringify(cell.target)} is not an official target (probes must use category="probe")`
    );
  } else if (cell.category === 'probe' && !PROBE_TARGET_SET.has(cell.target)) {
    errors.push(
      `cell ${cell.cellId}: target ${JSON.stringify(cell.target)} is not a known probe target`
    );
  }
  if (!VALID_STATUS_SET.has(cell.status)) {
    errors.push(`cell ${cell.cellId}: invalid status ${JSON.stringify(cell.status)}`);
  }
  if (cell.status === 'skipped' || cell.status === 'not-applicable') {
    if (!isNonEmptyString(cell.skipOrNaReason)) {
      errors.push(
        `cell ${cell.cellId}: status "${cell.status}" requires a non-empty skipOrNaReason`
      );
    }
  }
  if (cell.status === 'passed') {
    if (cell.exitCode !== 0) {
      errors.push(`cell ${cell.cellId}: status "passed" requires exitCode === 0`);
    }
    if (!cell.counts || !Number.isInteger(cell.counts.passed) || cell.counts.passed <= 0) {
      errors.push(`cell ${cell.cellId}: status "passed" requires counts.passed > 0`);
    }
    if (cell.counts && cell.counts.failed > 0) {
      errors.push(`cell ${cell.cellId}: status "passed" cannot have counts.failed > 0`);
    }
  }
  if (errors.length > 0) {
    throw new Error(`Invalid matrix cell:\n- ${errors.join('\n- ')}`);
  }
  return cell;
}

function normalizeExpectedCellSpecs(expectedCells, fallbackCategory, label) {
  if (expectedCells === null || expectedCells === false) return null;
  if (!Array.isArray(expectedCells)) {
    throw new Error(`${label} must be an array of cellId strings or cell descriptors, or null`);
  }
  const byId = new Map();
  for (const entry of expectedCells) {
    const isString = typeof entry === 'string';
    const cellId = isString ? entry : entry?.cellId;
    if (!isNonEmptyString(cellId)) {
      throw new Error(`${label} contains an entry without a non-empty cellId`);
    }
    if (byId.has(cellId)) {
      throw new Error(`${label} contains duplicate cellId: ${cellId}`);
    }
    byId.set(cellId, {
      cellId,
      category: isString ? fallbackCategory : (entry.category ?? fallbackCategory),
      os: !isString && isNonEmptyString(entry.os) ? normalizeOsKey(entry.os) : null,
      target: !isString && isNonEmptyString(entry.target) ? entry.target : null,
    });
  }
  return byId;
}

export function aggregateMatrixReport(
  cells,
  metadata = {},
  {
    requireAllOfficialOs = false,
    expectedOfficialCells = EXPECTED_OFFICIAL_MATRIX_CELLS,
    expectedProbeCells = EXPECTED_PROBE_MATRIX_CELLS,
  } = {}
) {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new Error('Cannot aggregate an empty list of matrix cells');
  }

  const seenIds = new Set();
  const validated = [];
  for (const rawCell of cells) {
    const cell = validateMatrixCell(rawCell);
    if (seenIds.has(cell.cellId)) {
      throw new Error(`Duplicate matrix cellId: ${cell.cellId}`);
    }
    seenIds.add(cell.cellId);
    validated.push(cell);
  }

  validated.sort((a, b) => {
    const categoryOrder = (c) => (c.category === 'official' ? 0 : 1);
    const osOrder = (osName) => {
      const idx = REQUIRED_OFFICIAL_OS.indexOf(normalizeOsKey(osName));
      return idx >= 0 ? idx : 99;
    };
    return (
      categoryOrder(a) - categoryOrder(b) ||
      osOrder(a.os) - osOrder(b.os) ||
      a.target.localeCompare(b.target) ||
      a.cellId.localeCompare(b.cellId)
    );
  });

  const officialCells = validated.filter((cell) => cell.category === 'official');
  const probeCells = validated.filter((cell) => cell.category === 'probe');
  const skippedOrNaCells = validated.filter(
    (cell) => cell.status === 'skipped' || cell.status === 'not-applicable'
  );

  const summarize = (list) => {
    const summary = {
      totalCells: list.length,
      passed: 0,
      failed: 0,
      skipped: 0,
      notApplicable: 0,
      executedTests: 0,
      passedTests: 0,
      failedTests: 0,
      skippedTests: 0,
    };
    for (const cell of list) {
      if (cell.status === 'passed') summary.passed++;
      else if (cell.status === 'failed') summary.failed++;
      else if (cell.status === 'skipped') summary.skipped++;
      else if (cell.status === 'not-applicable') summary.notApplicable++;
      if (cell.counts) {
        summary.executedTests += cell.counts.tests ?? 0;
        summary.passedTests += cell.counts.passed ?? 0;
        summary.failedTests += cell.counts.failed ?? 0;
        summary.skippedTests += cell.counts.skipped ?? 0;
      }
    }
    return summary;
  };

  const officialOsPresent = [
    ...new Set(officialCells.map((cell) => normalizeOsKey(cell.os))),
  ].sort();
  const missingOfficialOs = REQUIRED_OFFICIAL_OS.filter(
    (osName) => !officialOsPresent.includes(osName)
  );

  const expectedOfficialById = normalizeExpectedCellSpecs(
    expectedOfficialCells,
    'official',
    'expectedOfficialCells'
  );
  const expectedProbeById = normalizeExpectedCellSpecs(
    expectedProbeCells,
    'probe',
    'expectedProbeCells'
  );

  let admittedOfficialCells = officialCells;
  let missingOfficialCells = [];
  let unexpectedOfficialCellIds = [];
  let mismatchedOfficialCells = [];
  if (expectedOfficialById) {
    const matchedIds = new Set();
    const admitted = [];
    const unexpected = [];
    const mismatched = [];
    for (const cell of officialCells) {
      const spec = expectedOfficialById.get(cell.cellId);
      if (!spec) {
        unexpected.push(cell.cellId);
        continue;
      }
      const cellOs = normalizeOsKey(cell.os);
      if (
        (spec.os !== null && cellOs !== spec.os) ||
        (spec.target !== null && cell.target !== spec.target)
      ) {
        mismatched.push({
          cellId: cell.cellId,
          expectedOs: spec.os,
          actualOs: cellOs,
          expectedTarget: spec.target,
          actualTarget: cell.target,
        });
        continue;
      }
      matchedIds.add(cell.cellId);
      admitted.push(cell);
    }
    admittedOfficialCells = admitted;
    missingOfficialCells = [...expectedOfficialById.values()]
      .filter((spec) => !matchedIds.has(spec.cellId))
      .map((spec) => ({ cellId: spec.cellId, os: spec.os, target: spec.target }))
      .sort((a, b) => a.cellId.localeCompare(b.cellId));
    unexpectedOfficialCellIds = unexpected.sort();
    mismatchedOfficialCells = mismatched.sort((a, b) => a.cellId.localeCompare(b.cellId));
  }
  const missingOfficialCellIds = missingOfficialCells.map((cell) => cell.cellId);
  const probeCellIds = new Set(probeCells.map((cell) => cell.cellId));
  const missingProbeCellIds = expectedProbeById
    ? [...expectedProbeById.keys()].filter((id) => !probeCellIds.has(id)).sort()
    : [];

  const perOsToolchains = {};
  for (const cell of validated) {
    const osKey = normalizeOsKey(cell.os);
    const existing = perOsToolchains[osKey] ?? {};
    const incoming = cell.toolchainVersions ?? {};
    const merged = { ...existing };
    for (const [key, value] of Object.entries(incoming)) {
      if (value !== null && value !== undefined && value !== '') {
        merged[key] = value;
      } else if (!(key in merged)) {
        merged[key] = value ?? null;
      }
    }
    perOsToolchains[osKey] = merged;
  }

  // When official admission is active, totalCells is the fixed expected denominator and
  // missing receipts occupy an explicit missing bucket (never silently dropped):
  // passed + failed + skipped + notApplicable + missing === totalCells.
  const officialSummary = {
    ...summarize(admittedOfficialCells),
    totalCells: expectedOfficialById ? expectedOfficialById.size : admittedOfficialCells.length,
    expectedCells: expectedOfficialById ? expectedOfficialById.size : admittedOfficialCells.length,
    receivedCells: officialCells.length,
    matchedCells: admittedOfficialCells.length,
    missing: missingOfficialCells.length,
    unexpected: unexpectedOfficialCellIds.length,
    mismatched: mismatchedOfficialCells.length,
  };
  const probeSummary = {
    ...summarize(probeCells),
    expectedCells: expectedProbeById ? expectedProbeById.size : probeCells.length,
    missing: missingProbeCellIds.length,
  };
  const strictViolations = [];
  if (missingOfficialCellIds.length > 0) {
    strictViolations.push(
      `Missing official matrix cell receipts (${missingOfficialCellIds.length} of ${officialSummary.expectedCells} expected; denominator stays ${officialSummary.totalCells}): ${missingOfficialCellIds.join(', ')}`
    );
  }
  if (mismatchedOfficialCells.length > 0) {
    strictViolations.push(
      `Official matrix cell(s) do not match expected OS/target for their cellId: ${mismatchedOfficialCells
        .map(
          (item) =>
            `${item.cellId} (expected ${item.expectedOs ?? '*'}/${item.expectedTarget ?? '*'}, got ${item.actualOs}/${item.actualTarget})`
        )
        .join('; ')}`
    );
  }
  if (unexpectedOfficialCellIds.length > 0) {
    strictViolations.push(
      `Unexpected official matrix cell(s) outside expected manifest: ${unexpectedOfficialCellIds.join(', ')}`
    );
  }
  if (requireAllOfficialOs && missingOfficialOs.length > 0) {
    strictViolations.push(
      `Missing official OS coverage: ${missingOfficialOs.join(', ')} (one OS passing cannot substitute for another)`
    );
  }
  if (officialSummary.failed > 0) {
    strictViolations.push(`${officialSummary.failed} official matrix cell(s) failed`);
  }
  for (const osName of officialOsPresent) {
    const osOfficialPassed = officialCells.filter(
      (cell) => normalizeOsKey(cell.os) === osName && cell.status === 'passed'
    );
    if (osOfficialPassed.length === 0) {
      strictViolations.push(`Official OS "${osName}" has zero passing cells`);
    }
  }

  return {
    schemaVersion: MATRIX_SCHEMA_VERSION,
    generatedAt: metadata.generatedAt ?? new Date().toISOString(),
    sourceSha: metadata.sourceSha ?? null,
    sourceRef: metadata.sourceRef ?? null,
    runId: metadata.runId ?? null,
    officialPassed: strictViolations.length === 0,
    strictViolations,
    officialOsPresent,
    missingOfficialOs,
    missingOfficialCellIds,
    missingOfficialCells,
    unexpectedOfficialCellIds,
    mismatchedOfficialCells,
    missingProbeCellIds,
    perOsToolchains,
    summary: {
      official: officialSummary,
      probes: probeSummary,
    },
    officialCells,
    probeCells,
    skippedOrNaCells: skippedOrNaCells.map((cell) => ({
      cellId: cell.cellId,
      category: cell.category,
      os: cell.os,
      target: cell.target,
      sdk: cell.sdk,
      status: cell.status,
      reason: cell.skipOrNaReason,
    })),
  };
}

function escapeMd(value) {
  return String(value ?? '—')
    .replaceAll('|', '\\|')
    .replaceAll('\r', '')
    .replaceAll('\n', ' ');
}

function statusBadge(status) {
  if (status === 'passed') return 'PASS';
  if (status === 'failed') return 'FAIL';
  if (status === 'skipped') return 'SKIPPED';
  if (status === 'not-applicable') return 'N/A';
  return String(status);
}

export function renderMatrixMarkdown(report) {
  const lines = [];
  lines.push('# Compiler 0.4 Cross-OS & Framework/SDK Version Matrix (C55)');
  lines.push('');
  lines.push(`- **Official Matrix Verdict:** ${report.officialPassed ? 'PASS' : 'FAIL'}`);
  if (report.sourceSha) lines.push(`- **Commit SHA:** \`${report.sourceSha}\``);
  if (report.sourceRef) lines.push(`- **Ref:** \`${report.sourceRef}\``);
  if (report.runId) lines.push(`- **Run ID:** \`${report.runId}\``);
  lines.push(`- **Official OS Coverage:** ${report.officialOsPresent.join(', ') || 'none'}`);
  if (report.missingOfficialOs.length > 0) {
    lines.push(`- **Missing Official OSes:** ${report.missingOfficialOs.join(', ')}`);
  }
  if (report.missingOfficialCellIds?.length > 0) {
    lines.push(
      `- **Missing Official Cells (${report.missingOfficialCellIds.length}):** ${report.missingOfficialCellIds.join(', ')}`
    );
  }
  lines.push(
    `- **Official Cells:** ${report.summary.official.passed} passed, ${report.summary.official.failed} failed, ${report.summary.official.skipped} skipped, ${report.summary.official.notApplicable} N/A, ${report.summary.official.missing ?? 0} missing (expected ${report.summary.official.expectedCells ?? report.summary.official.totalCells}, received ${report.summary.official.receivedCells ?? report.summary.official.totalCells}; ${report.summary.official.passedTests}/${report.summary.official.executedTests} test cases passed)`
  );
  lines.push(
    `- **Probe Cells (Separated):** ${report.summary.probes.passed} passed, ${report.summary.probes.failed} failed, ${report.summary.probes.skipped} skipped, ${report.summary.probes.notApplicable} N/A, ${report.summary.probes.missing ?? 0} missing (${report.summary.probes.passedTests}/${report.summary.probes.executedTests} test cases passed)`
  );
  if (report.strictViolations.length > 0) {
    lines.push('');
    lines.push('## Strict Matrix Violations');
    for (const violation of report.strictViolations) {
      lines.push(`- ${violation}`);
    }
  }

  lines.push('');
  lines.push('## Per-OS Real Toolchain & Framework/SDK Versions');
  lines.push('');
  lines.push(
    '| OS | Arch | Node | pnpm | TypeScript | React (Current) | React (Previous) | Vue 3 | Vue 2 | Chromium | Rust / GPUI | Flutter / Dart (Probe) | Qt6 / C++ (Probe) |'
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  const osKeys = Object.keys(report.perOsToolchains).sort((a, b) => {
    const ia = REQUIRED_OFFICIAL_OS.indexOf(a);
    const ib = REQUIRED_OFFICIAL_OS.indexOf(b);
    return (ia >= 0 ? ia : 99) - (ib >= 0 ? ib : 99) || a.localeCompare(b);
  });
  for (const osKey of osKeys) {
    const tc = report.perOsToolchains[osKey] ?? {};
    const rustSummary = [tc.rustc, tc.gpuiPin ? `gpui ${tc.gpuiPin}` : null]
      .filter(Boolean)
      .join(' / ');
    const flutterSummary = [tc.flutter, tc.dart].filter(Boolean).join(' / ');
    const qtSummary = [tc.qt6, tc.cxx].filter(Boolean).join(' / ');
    lines.push(
      `| ${escapeMd(osKey)} | ${escapeMd(tc.arch)} | ${escapeMd(tc.node)} | ${escapeMd(tc.pnpm)} | ${escapeMd(tc.typescript)} | ${escapeMd(tc.reactCurrent)} | ${escapeMd(tc.reactPrevious)} | ${escapeMd(tc.vue3)} | ${escapeMd(tc.vue2)} | ${escapeMd(tc.chromium)} | ${escapeMd(rustSummary || '—')} | ${escapeMd(flutterSummary || '—')} | ${escapeMd(qtSummary || '—')} |`
    );
  }

  const renderCellsTable = (title, cells) => {
    lines.push('');
    lines.push(`## ${title}`);
    lines.push('');
    if (cells.length === 0) {
      lines.push('_No cells recorded._');
      return;
    }
    lines.push(
      '| OS | Target | SDK / Environment | SDK Version | Status | Passed / Total | Duration (ms) | Notes / Reason |'
    );
    lines.push('| --- | --- | --- | --- | --- | --- | ---: | --- |');
    for (const cell of cells) {
      const counts = cell.counts ? `${cell.counts.passed} / ${cell.counts.tests}` : '—';
      const duration = cell.counts?.durationMs ?? '—';
      const note = cell.skipOrNaReason || cell.note || (cell.command ? `\`${cell.command}\`` : '—');
      lines.push(
        `| ${escapeMd(cell.os)} | ${escapeMd(cell.target)} | ${escapeMd(cell.sdk)} | ${escapeMd(cell.sdkVersion || '—')} | ${statusBadge(cell.status)} | ${counts} | ${duration} | ${escapeMd(note)} |`
      );
    }
  };

  renderCellsTable('Official Targets Matrix (5 Official Targets + Core)', report.officialCells);
  if (report.missingOfficialCells?.length > 0) {
    lines.push('');
    lines.push('## Missing Official Cells (Absent Receipts — Job Cancelled, Crashed, or Omitted)');
    lines.push('');
    lines.push('| OS | Target | Cell ID | Status |');
    lines.push('| --- | --- | --- | --- |');
    for (const cell of report.missingOfficialCells) {
      lines.push(
        `| ${escapeMd(cell.os)} | ${escapeMd(cell.target)} | ${escapeMd(cell.cellId)} | MISSING |`
      );
    }
  }
  renderCellsTable('Probes Matrix (Non-Official — Kept Separate)', report.probeCells);

  lines.push('');
  lines.push('## Skipped & Not-Applicable Cells (Explicit Reasons)');
  lines.push('');
  if (report.skippedOrNaCells.length === 0) {
    lines.push('_None — every matrix cell executed._');
  } else {
    lines.push('| Cell ID | Category | OS | Target | Status | Reason |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const item of report.skippedOrNaCells) {
      lines.push(
        `| ${escapeMd(item.cellId)} | ${escapeMd(item.category)} | ${escapeMd(item.os)} | ${escapeMd(item.target)} | ${statusBadge(item.status)} | ${escapeMd(item.reason)} |`
      );
    }
  }
  lines.push('');
  return lines.join('\n');
}

function parseCliFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i++;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { flags, positional };
}

function cmdPrepareDeps(flags) {
  const root = path.resolve(flags.root || defaultRepoRoot);
  const packages = new Map(getPublicPackages().map((pkg) => [pkg.name, pkg]));
  const closure = new Set();
  const visit = (name) => {
    const pkg = packages.get(name);
    if (!pkg || closure.has(name)) return;
    closure.add(name);
    pkg.buildDeps.forEach(visit);
  };
  const compilerManifest = readJson(path.join(root, 'packages/compiler/package.json'));
  const seeds = [...Object.keys(compilerManifest.dependencies ?? {}), '@proto.ui/adapter-base'];
  seeds.forEach(visit);
  const ordered = [...closure].sort();
  console.log(`[c55-matrix] building compiler dependency closure (${ordered.length} packages)`);
  const result = spawnSync(
    process.execPath,
    ['scripts/build/public-packages.mjs', ...ordered.flatMap((name) => ['--package', name])],
    { cwd: root, stdio: 'inherit', windowsHide: true }
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

function cmdResolveEnv(flags) {
  const root = path.resolve(flags.root || defaultRepoRoot);
  const frameworks = resolveWorkspaceFrameworkVersions(root);
  assert.ok(frameworks.reactCurrentDir, 'Failed to resolve current React in packages/compiler');
  assert.ok(frameworks.reactPreviousDir, 'Failed to resolve previous React in apps/www');
  assert.ok(frameworks.reactDomPreviousDir, 'Failed to resolve previous ReactDOM in apps/www');
  assert.notEqual(
    frameworks.reactCurrent,
    frameworks.reactPrevious,
    `Current React (${frameworks.reactCurrent}) and previous React (${frameworks.reactPrevious}) must be distinct`
  );
  const chromium = findChromiumExecutable(process.platform, process.env);
  const exportsMap = {
    PUI_PREVIOUS_REACT_DIR: frameworks.reactPreviousDir,
    PUI_PREVIOUS_REACT_DOM_DIR: frameworks.reactDomPreviousDir,
    ...(chromium ? { PUI_CHROMIUM_EXECUTABLE: chromium } : {}),
  };
  const githubEnv =
    typeof flags['github-env'] === 'string' ? flags['github-env'] : process.env.GITHUB_ENV;
  if (githubEnv) {
    for (const [key, value] of Object.entries(exportsMap)) {
      assert.ok(!/[\r\n\0]/.test(value), `Unsafe env value for ${key}`);
      appendFileSync(githubEnv, `${key}=${value}\n`);
    }
  }
  console.log(
    JSON.stringify(
      {
        reactCurrent: frameworks.reactCurrent,
        reactPrevious: frameworks.reactPrevious,
        vue3: frameworks.vue3,
        vue2: frameworks.vue2,
        typescript: frameworks.typescript,
        chromium,
        exports: exportsMap,
      },
      null,
      2
    )
  );
}

function resolveSdkVersion(flags, toolchainVersions) {
  if (isNonEmptyString(flags['sdk-version'])) return String(flags['sdk-version']);
  if (isNonEmptyString(flags['sdk-version-from'])) {
    const parts = String(flags['sdk-version-from'])
      .split(',')
      .map((key) => key.trim())
      .filter(Boolean)
      .map((key) => {
        const value = toolchainVersions[key];
        return value ? `${key}=${value}` : null;
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join(', ');
  }
  return null;
}

function cmdRecordCell(flags) {
  const root = path.resolve(flags.root || defaultRepoRoot);
  const status = String(flags.status || '');
  assert.ok(
    status === 'skipped' || status === 'not-applicable',
    'record-cell only accepts --status skipped or --status not-applicable'
  );
  const toolchainVersions = collectToolchainVersions(root, {
    runnerOsLabel: flags['os-label'],
  });
  const osKey = normalizeOsKey(flags.os || toolchainVersions.os);
  const cell = validateMatrixCell({
    schemaVersion: MATRIX_SCHEMA_VERSION,
    cellId: String(flags['cell-id']),
    category: String(flags.category),
    os: osKey,
    arch: toolchainVersions.arch,
    runnerOs: toolchainVersions.runnerOs,
    target: String(flags.target),
    sdk: String(flags.sdk),
    sdkVersion: resolveSdkVersion(flags, toolchainVersions),
    status,
    skipOrNaReason: String(flags.reason || ''),
    note: flags.note ? String(flags.note) : null,
    command: null,
    exitCode: null,
    counts: { tests: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 },
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    toolchainVersions,
  });
  const outPath = path.resolve(String(flags.out));
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(cell, null, 2) + '\n');
  console.log(`[c55-matrix] recorded ${cell.status} cell ${cell.cellId}: ${cell.skipOrNaReason}`);
}

function cmdRunCell(flags, positional) {
  const root = path.resolve(flags.root || defaultRepoRoot);
  const cwd = path.resolve(flags.cwd || root);
  const parser = String(flags.parser || 'tap');
  const allowFail = Boolean(flags['allow-fail']);
  assert.ok(positional.length > 0, 'run-cell requires a command after --');

  const toolchainVersions = collectToolchainVersions(root, {
    runnerOsLabel: flags['os-label'],
  });
  const osKey = normalizeOsKey(flags.os || toolchainVersions.os);
  const [rawExecutable, ...args] = positional;
  const executable = rawExecutable === 'NODE' ? process.execPath : rawExecutable;
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const result = spawnSync(executable, args, {
    cwd,
    env: process.env,
    encoding: 'utf8',
    windowsHide: true,
    shell: process.platform === 'win32' && /\.(?:bat|cmd)$/i.test(executable),
  });
  const finishedMs = Date.now();
  const finishedAt = new Date(finishedMs).toISOString();
  const durationMs = Math.max(0, finishedMs - startedMs);

  const stdout = String(result.stdout ?? '');
  const stderr = String(result.stderr ?? '');
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  if (result.error) {
    console.error(`[c55-matrix] process error: ${result.error.message}`);
  }

  const combined = `${stdout}\n${stderr}`;
  let parsed = null;
  if (parser === 'tap') {
    parsed = parseTapSummary(combined);
  } else if (parser === 'cargo') {
    parsed = parseCargoTestSummary(combined);
  } else if (parser === 'exit-code') {
    parsed =
      result.status === 0 && !result.error
        ? { tests: 1, passed: 1, failed: 0, skipped: 0 }
        : { tests: 1, passed: 0, failed: 1, skipped: 0 };
  }

  const exitCode = result.error ? 1 : (result.status ?? 1);
  const counts = parsed
    ? { ...parsed, durationMs }
    : {
        tests: exitCode === 0 ? 1 : 1,
        passed: exitCode === 0 ? 1 : 0,
        failed: exitCode === 0 ? 0 : 1,
        skipped: 0,
        durationMs,
      };
  const passed = exitCode === 0 && !result.error && counts.passed > 0 && counts.failed === 0;
  const status = passed ? 'passed' : 'failed';

  const cell = validateMatrixCell({
    schemaVersion: MATRIX_SCHEMA_VERSION,
    cellId: String(flags['cell-id']),
    category: String(flags.category),
    os: osKey,
    arch: toolchainVersions.arch,
    runnerOs: toolchainVersions.runnerOs,
    target: String(flags.target),
    sdk: String(flags.sdk),
    sdkVersion: resolveSdkVersion(flags, toolchainVersions),
    status,
    skipOrNaReason: null,
    note: flags.note ? String(flags.note) : null,
    command: [rawExecutable, ...args].join(' '),
    exitCode,
    counts,
    startedAt,
    finishedAt,
    toolchainVersions,
  });

  const outPath = path.resolve(String(flags.out));
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(cell, null, 2) + '\n');
  console.log(
    `[c55-matrix] cell ${cell.cellId} (${cell.category}/${cell.os}/${cell.target}): ` +
      `${cell.status} (${cell.counts.passed}/${cell.counts.tests} passed, ${cell.counts.skipped} skipped, ${durationMs}ms)`
  );
  if (!passed && !allowFail) {
    process.exitCode = 1;
  }
}

function collectJsonFiles(directory) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.json')) files.push(full);
    }
  };
  walk(directory);
  return files.sort();
}

function cmdAggregate(flags) {
  const inputDir = path.resolve(String(flags['input-dir']));
  const files = collectJsonFiles(inputDir);
  assert.ok(files.length > 0, `No cell JSON files found under ${inputDir}`);
  const cells = files.map((file) => readJson(file));
  const strict = Boolean(flags.strict);
  const report = aggregateMatrixReport(
    cells,
    {
      sourceSha: flags['source-sha'] || process.env.GITHUB_SHA || null,
      sourceRef: flags['source-ref'] || process.env.GITHUB_REF || null,
      runId: flags['run-id'] || process.env.GITHUB_RUN_ID || null,
    },
    { requireAllOfficialOs: strict }
  );
  const markdown = renderMatrixMarkdown(report);
  if (flags['out-json']) {
    const outJson = path.resolve(String(flags['out-json']));
    mkdirSync(path.dirname(outJson), { recursive: true });
    writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n');
  }
  if (flags['out-md']) {
    const outMd = path.resolve(String(flags['out-md']));
    mkdirSync(path.dirname(outMd), { recursive: true });
    writeFileSync(outMd, markdown);
  }
  const summaryFile =
    typeof flags['summary-file'] === 'string'
      ? flags['summary-file']
      : process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    appendFileSync(summaryFile, markdown + '\n');
  }
  process.stdout.write(markdown);
  if (report.missingProbeCellIds?.length > 0) {
    console.error(
      `[c55-matrix] WARNING: missing non-official probe cell receipts (reported separately, official gate unchanged): ${report.missingProbeCellIds.join(', ')}`
    );
  }
  if (strict && !report.officialPassed) {
    console.error(`[c55-matrix] FAIL:\n- ${report.strictViolations.join('\n- ')}`);
    process.exitCode = 1;
  }
}

const commandFile = process.argv[1];
if (
  commandFile &&
  existsSync(commandFile) &&
  realpathSync(commandFile) === realpathSync(scriptPath)
) {
  const [subcommand, ...rest] = process.argv.slice(2);
  const { flags, positional } = parseCliFlags(rest);
  if (subcommand === 'prepare-deps') cmdPrepareDeps(flags);
  else if (subcommand === 'resolve-env') cmdResolveEnv(flags);
  else if (subcommand === 'run-cell') cmdRunCell(flags, positional);
  else if (subcommand === 'record-cell') cmdRecordCell(flags);
  else if (subcommand === 'aggregate') cmdAggregate(flags);
  else {
    console.error(
      `Unknown subcommand: ${subcommand ?? '(none)'}. Expected prepare-deps, resolve-env, run-cell, record-cell, or aggregate.`
    );
    process.exit(1);
  }
}
