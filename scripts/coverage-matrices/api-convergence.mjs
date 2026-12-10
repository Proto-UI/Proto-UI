#!/usr/bin/env node
/** Incremental API-convergence S0a inventory, resolution census and fixed-sample receipts. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import prettier from 'prettier';
import ts from 'typescript';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  createProtoProgram,
} from '../../packages/compiler/src/frontend.ts';
import { produceComponentIR } from '../../packages/compiler/src/producer.ts';
import { validateComponent } from '../../packages/compiler/src/targets/validate.ts';
import { emitReact } from '../../packages/compiler/src/targets/react.ts';
import { emitGpui } from '../../packages/compiler/src/targets/gpui.ts';
import { emitVue2 } from '../../packages/compiler/src/targets/vue2.ts';
import { emitVue3 } from '../../packages/compiler/src/targets/vue3.ts';
import { emitWebComponents } from '../../packages/compiler/src/targets/web-components.ts';
import { emitFlutter } from '../../packages/compiler/src/targets/flutter.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BASELINE = path.join(ROOT, 'scripts/coverage-matrices/api-convergence-baseline.json');
const SHARD_DIR = path.join(ROOT, 'scripts/coverage-matrices/api-convergence-baseline');
const FAMILIES = ['base', 'shadcn', 'brutalist', 'duostrap', 'liquid-glass', 'lucide'];
const GROUPS = ['nonLucide', 'lucide', 'total'];
const TARGETS = ['react', 'gpui', 'vue2', 'vue3', 'web-components', 'flutter'];
const EMITTERS = {
  react: emitReact,
  gpui: emitGpui,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
  flutter: emitFlutter,
};
const SAMPLE_LIMIT_MS = 30_000;
const REGISTERED_D2 = Object.freeze({ nonLucide: 1382, lucide: 1696, total: 3078 });
const FIXED_SAMPLES = Object.freeze([
  {
    id: 'fixture-badge',
    family: 'fixture',
    group: 'nonLucide',
    file: 'internal/compiler/examples/readonly-badge.proto.ts.txt',
    exportName: 'default',
    publicName: 'AuthoringBadge',
    project: 'internal/compiler/examples/tsconfig.json',
  },
  ...FAMILIES.filter((family) => family !== 'lucide').map((family) => ({
    id: `${family}-button`,
    family,
    group: 'nonLucide',
    file: `packages/prototypes/${family}/src/button/button.proto.ts`,
    exportName: 'default',
    publicName: 'Button',
    project: 'tsconfig.json',
  })),
  {
    id: 'lucide-icon',
    family: 'lucide',
    group: 'lucide',
    file: 'packages/prototypes/lucide/src/icon/icon.proto.ts',
    exportName: 'default',
    publicName: 'LucideIcon',
    project: 'tsconfig.json',
  },
  {
    id: 'lucide-activity',
    family: 'lucide',
    group: 'lucide',
    file: 'packages/prototypes/lucide/src/icons/activity.ts',
    exportName: 'lucideActivityIcon',
    publicName: 'LucideActivityIcon',
    project: 'tsconfig.json',
  },
]);

const relative = (file) => path.relative(ROOT, file).split(path.sep).join('/');
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (items) => [...items].sort(compareText);
const sha256 = (value) =>
  import('node:crypto').then(({ createHash }) => createHash('sha256').update(value).digest('hex'));

function walk(directory, suffix) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory()
      ? walk(file, suffix)
      : entry.isFile() && file.endsWith(suffix)
        ? [file]
        : [];
  });
}

function command(args) {
  const result = spawnSync(args[0], args.slice(1), { cwd: ROOT, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : 'unknown';
}

function refEnvelope() {
  return {
    commit: command(['git', 'rev-parse', 'HEAD']),
    dirty: command(['git', 'status', '--porcelain']).length > 0,
    node: process.version,
    pnpm: command(['corepack', 'pnpm@10.32.1', '--version']),
    typescript: ts.version,
  };
}

async function inventory() {
  const rows = [];
  for (const family of FAMILIES) {
    const entry = path.join(ROOT, `packages/prototypes/${family}/src/index.ts`);
    const module = await import(pathToFileURL(entry).href);
    const seen = new Set();
    for (const [exportName, value] of Object.entries(module)) {
      if (
        !value ||
        typeof value !== 'object' ||
        typeof value.name !== 'string' ||
        typeof value.setup !== 'function' ||
        seen.has(value)
      )
        continue;
      seen.add(value);
      rows.push({
        family,
        group: family === 'lucide' ? 'lucide' : 'nonLucide',
        exportName,
        prototypeName: value.name,
      });
    }
  }
  rows.sort((a, b) => compareText(`${a.family}\0${a.exportName}`, `${b.family}\0${b.exportName}`));
  const d2 = Object.fromEntries(
    GROUPS.map((group) => [
      group,
      group === 'total' ? rows.length : rows.filter((row) => row.group === group).length,
    ])
  );
  for (const group of GROUPS)
    if (d2[group] !== REGISTERED_D2[group])
      throw new Error(`D2 ${group}: expected ${REGISTERED_D2[group]}, got ${d2[group]}`);
  return { rows, d2 };
}

export function resolutionCategory(resolvedPath) {
  if (!resolvedPath) return 'unresolved';
  const file = relative(resolvedPath);
  if (file === relative(AUTHORING_DECLARATIONS)) return 'authoring-dts';
  if (
    /^packages\/(?:core|hooks)\/src\//.test(file) ||
    /^packages\/(?:modules|prototypes)\/[^/]+\/src\//.test(file)
  )
    return 'core-src';
  if (
    /^packages\/(?:core|hooks)\/dist\//.test(file) ||
    /^packages\/(?:modules|prototypes)\/[^/]+\/dist\//.test(file)
  )
    return 'core-dist';
  return 'unresolved';
}

function resolutionRows(closure) {
  return closure.resolutions
    .flatMap((resolution) => {
      const match = /^@proto\.ui\/(core|hooks|module-[^/]+|prototypes-[^/]+)(?:\/|$)/.exec(
        resolution.specifier
      );
      if (!match) return [];
      return [
        {
          from: relative(resolution.from),
          specifier: resolution.specifier,
          package: `@proto.ui/${match[1]}`,
          resolvedPath: resolution.resolvedPath ? relative(resolution.resolvedPath) : null,
          category: resolutionCategory(resolution.resolvedPath),
        },
      ];
    })
    .sort((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)));
}

function censusFamily(family, protoFiles) {
  const program = createProtoProgram({
    rootNames: protoFiles,
    currentDirectory: ROOT,
    project: path.join(ROOT, 'tsconfig.json'),
  });
  const analysis = analyzeProtoProgram(program);
  const rows = resolutionRows(analysis.sourceClosure);
  const unresolved = rows.filter((row) => row.category === 'unresolved');
  if (unresolved.length > 0)
    throw new Error(`${family}: ${unresolved.length} unresolved governed imports`);
  const categories = Object.fromEntries(
    ['authoring-dts', 'core-src', 'core-dist', 'unresolved'].map((category) => [
      category,
      rows.filter((row) => row.category === category).length,
    ])
  );
  return {
    family,
    protoFiles: protoFiles.length,
    sourceFiles: analysis.sourceClosure.files.length,
    categories,
    resolutionCount: rows.length,
    rows,
    diagnostics: analysis.diagnostics,
  };
}

function census(protoFiles) {
  const run = (family) => {
    const result = censusFamily(
      family,
      protoFiles.filter((file) => file.includes(`/packages/prototypes/${family}/`))
    );
    globalThis.gc?.();
    return result;
  };
  const first = FAMILIES.map(run);
  for (let index = 0; index < first.length; index += 1) {
    const second = run(first[index].family);
    if (JSON.stringify(first[index].rows) !== JSON.stringify(second.rows))
      throw new Error(`${first[index].family}: resolution set is not deterministic`);
  }
  return first;
}

function diagnosticSummary(censuses, samples) {
  const codes = new Map();
  const add = (diagnostic, owner) => {
    const key = diagnostic.code;
    const current = codes.get(key) ?? {
      code: key,
      ruleId: diagnostic.ruleId ?? 'proto/sample',
      category: diagnostic.category,
      criterion: diagnostic.criterion ?? [],
      capabilityKeys: [],
      count: 0,
      evidence: [],
    };
    current.count += 1;
    if (diagnostic.capabilityKey && !current.capabilityKeys.includes(diagnostic.capabilityKey))
      current.capabilityKeys.push(diagnostic.capabilityKey);
    if (diagnostic.location && current.evidence.length < 3)
      current.evidence.push({
        owner,
        file: relative(diagnostic.location.file),
        line: diagnostic.location.line,
        column: diagnostic.location.column,
      });
    codes.set(key, current);
  };
  for (const family of censuses)
    for (const diagnostic of family.diagnostics) add(diagnostic, `census:${family.family}`);
  for (const sample of samples)
    for (const target of sample.targets)
      for (const diagnostic of target.diagnostics)
        add(diagnostic, `sample:${sample.id}:${target.target}`);
  return [...codes.values()]
    .sort((a, b) => compareText(a.code, b.code))
    .map(({ capabilityKeys, ...row }) => ({ ...row, capabilityKeys: sorted(capabilityKeys) }));
}

/** One target is compiled only after real lowering, validation and non-empty emission. */
export function classifyTarget(receipt) {
  if (receipt.productionStatus !== 'produced' || receipt.validationError || !receipt.emittedBytes)
    return 'blocked';
  return 'compiled';
}

/** An entry is partial only when real target receipts disagree. */
export function classifyEntry(receipts) {
  const states = new Set(receipts.map(classifyTarget));
  if (states.size === 1) return [...states][0];
  return states.has('compiled') ? 'partial' : 'blocked';
}

function compileSamples() {
  const started = performance.now();
  const samples = FIXED_SAMPLES.map((sample) => {
    const file = path.join(ROOT, sample.file);
    if (!fs.existsSync(file)) throw new Error(`Fixed sample does not exist: ${sample.file}`);
    const program = createProtoProgram({
      rootNames: [file],
      currentDirectory: ROOT,
      project: path.join(ROOT, sample.project),
    });
    const produced = produceComponentIR(program, {
      fileName: file,
      publicName: sample.publicName,
      exportName: sample.exportName,
    });
    const targets = TARGETS.map((target) => {
      const receipt = {
        target,
        group: sample.group,
        productionStatus: produced.status,
        diagnosticCount: produced.diagnostics.length,
        diagnostics: produced.diagnostics.slice(0, 5).map(({ code, category, location }) => ({
          code,
          category,
          ...(location
            ? {
                location: {
                  file: relative(location.file),
                  line: location.line,
                  column: location.column,
                  length: location.length,
                },
              }
            : {}),
        })),
        validationError: null,
        emittedBytes: 0,
      };
      if (produced.status === 'produced') {
        try {
          validateComponent(produced.component);
          receipt.emittedBytes = Buffer.byteLength(EMITTERS[target](produced.component));
        } catch (error) {
          receipt.validationError = {
            code: error.code ?? error.name,
            category: error.category ?? 'backend-missing',
            message: error.message.replaceAll(ROOT, '<root>'),
          };
        }
      }
      return { ...receipt, state: classifyTarget(receipt) };
    });
    return { ...sample, targets, state: classifyEntry(targets) };
  });
  const wallClockMs = Math.round(performance.now() - started);
  if (wallClockMs > SAMPLE_LIMIT_MS)
    throw new Error(`Fixed samples took ${wallClockMs}ms; limit is ${SAMPLE_LIMIT_MS}ms`);
  if (samples[0].state !== 'compiled')
    throw new Error('The validated 0.4 fixture positive must remain compiled');
  for (const family of FAMILIES)
    if (!samples.some((sample) => sample.family === family))
      throw new Error(`Missing fixed sample for ${family}`);
  return { samples, wallClockMs, limitMs: SAMPLE_LIMIT_MS };
}

function threeColumnCounts(rows, value) {
  return Object.fromEntries(
    GROUPS.map((group) => [
      group,
      rows.filter((row) => (group === 'total' ? true : row.group === group) && value(row)).length,
    ])
  );
}

function summarizeSamples(samples) {
  return {
    scope: 'sample',
    targetCount: TARGETS.length,
    entries: threeColumnCounts(samples, () => true),
    states: Object.fromEntries(
      ['compiled', 'partial', 'blocked'].map((state) => [
        state,
        threeColumnCounts(samples, (row) => row.state === state),
      ])
    ),
    targets: Object.fromEntries(
      TARGETS.map((target) => {
        const receipts = samples.flatMap((sample) =>
          sample.targets.filter((row) => row.target === target)
        );
        const states = Object.fromEntries(
          ['compiled', 'partial', 'blocked'].map((state) => [
            state,
            threeColumnCounts(receipts, (row) => row.state === state),
          ])
        );
        return [target, states];
      })
    ),
  };
}

let persistShards = false;
let formattingOptions;

async function formatJson(value, filepath) {
  formattingOptions ??= await prettier.resolveConfig(filepath);
  return prettier.format(JSON.stringify(value), { ...formattingOptions, filepath });
}

function jsonDifference(expected, actual, location = '$') {
  if (Object.is(expected, actual)) return null;
  if (
    expected === null ||
    actual === null ||
    typeof expected !== 'object' ||
    typeof actual !== 'object' ||
    Array.isArray(expected) !== Array.isArray(actual)
  )
    return { path: location, expected, actual };
  if (Array.isArray(expected)) {
    for (let index = 0; index < Math.max(expected.length, actual.length); index += 1) {
      const difference = jsonDifference(expected[index], actual[index], `${location}[${index}]`);
      if (difference) return difference;
    }
    return null;
  }
  for (const key of sorted(new Set([...Object.keys(expected), ...Object.keys(actual)]))) {
    if (!Object.hasOwn(expected, key) || !Object.hasOwn(actual, key))
      return {
        path: `${location}.${key}`,
        expected: expected[key],
        actual: actual[key],
      };
    const difference = jsonDifference(expected[key], actual[key], `${location}.${key}`);
    if (difference) return difference;
  }
  return null;
}

export function assertShardContent(file, value, committedText) {
  let committed;
  try {
    committed = JSON.parse(committedText);
  } catch (error) {
    throw new Error(`API convergence shard ${file} is not valid JSON: ${error.message}`);
  }
  const generated = JSON.parse(JSON.stringify(value));
  const difference = jsonDifference(generated, committed);
  if (difference)
    throw new Error(
      `API convergence shard ${file} differs at ${difference.path}: expected ${JSON.stringify(difference.expected)}, got ${JSON.stringify(difference.actual)}`
    );
}

async function shard(name, value) {
  const file = `${name}.json`;
  const filepath = path.join(SHARD_DIR, file);
  const text = await formatJson(value, filepath);
  const bytes = Buffer.byteLength(text);
  if (bytes > 200 * 1024) throw new Error(`${file} exceeds 200 KiB`);
  if (persistShards) {
    fs.mkdirSync(SHARD_DIR, { recursive: true });
    fs.writeFileSync(path.join(SHARD_DIR, file), text);
  } else {
    let committedText;
    try {
      committedText = fs.readFileSync(path.join(SHARD_DIR, file), 'utf8');
    } catch (error) {
      throw new Error(`API convergence shard ${file} is missing or unreadable: ${error.message}`);
    }
    assertShardContent(file, value, committedText);
  }
  return { path: `api-convergence-baseline/${file}`, bytes };
}

async function shardRows(name, rows, size = 300) {
  const shards = [];
  for (let offset = 0; offset < rows.length; offset += size)
    shards.push(
      await shard(`${name}-${String(shards.length).padStart(3, '0')}`, {
        schemaVersion: 1,
        rows: rows.slice(offset, offset + size),
      })
    );
  return shards;
}

async function generate() {
  const protoFiles = sorted(walk(path.join(ROOT, 'packages/prototypes'), '.proto.ts'));
  if (protoFiles.length !== 1033)
    throw new Error(`D1: expected 1033 *.proto.ts files, got ${protoFiles.length}`);
  const censusStarted = performance.now();
  const censuses = census(protoFiles);
  const censusWallClockMs = Math.round(performance.now() - censusStarted);
  const { rows: exports, d2 } = await inventory();
  const compiled = compileSamples();
  const diagnostics = diagnosticSummary(censuses, compiled.samples);
  const baseline = {
    schemaVersion: 1,
    stage: 'S0a',
    scope: 'incremental-enumeration-resolution-census-fixed-sample',
    ref: refEnvelope(),
    tools: {
      command: 'node --expose-gc --import tsx scripts/coverage-matrices/api-convergence.mjs',
      typescript: ts.version,
    },
    d1: { denominator: 1033, files: protoFiles.map(relative) },
    d2: { ...d2, registered: REGISTERED_D2 },
    d3: {
      denominator: null,
      codes: diagnostics.length,
      note: 'Observed diagnostic checklist, not a coverage percentage.',
    },
    d4: {
      ...summarizeSamples(compiled.samples),
      wallClockMs: compiled.wallClockMs,
      limitMs: compiled.limitMs,
    },
    census: {
      deterministic: true,
      unresolved: 0,
      wallClockMs: censusWallClockMs,
      inputs: {
        lockfileSha256: await sha256(fs.readFileSync(path.join(ROOT, 'pnpm-lock.yaml'))),
        tsconfigSha256: await sha256(fs.readFileSync(path.join(ROOT, 'tsconfig.json'))),
      },
      families: censuses.map(({ rows, diagnostics, ...summary }) => summary),
    },
    sampleContract: {
      positive: 'fixture-badge',
      families: FAMILIES,
      entries: FIXED_SAMPLES.map(({ id, family, file, exportName }) => ({
        id,
        family,
        file,
        exportName,
      })),
      wallClockLimitMs: SAMPLE_LIMIT_MS,
    },
    shards: {
      d2: {
        nonLucide: await shardRows(
          'exports-non-lucide',
          exports.filter((row) => row.group === 'nonLucide')
        ),
        lucide: await shardRows(
          'exports-lucide',
          exports.filter((row) => row.group === 'lucide')
        ),
      },
      resolutions: Object.fromEntries(
        await Promise.all(
          censuses.map(async (family) => [
            family.family,
            await shardRows(`resolutions-${family.family}`, family.rows),
          ])
        )
      ),
      diagnostics: await shard('diagnostics', { schemaVersion: 1, rows: diagnostics }),
      samples: await shard('samples', { schemaVersion: 1, rows: compiled.samples }),
    },
  };
  return {
    baseline,
    digest: await sha256(
      JSON.stringify({
        d1: baseline.d1,
        d2,
        census: { inputs: baseline.census.inputs, families: baseline.census.families },
        resolutions: censuses.map(({ family, rows }) => ({ family, rows })),
        diagnostics,
        exports,
        samples: compiled.samples,
      })
    ),
  };
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !['ref', 'digest', 'wallClockMs'].includes(key))
        .map(([key, item]) => [key, stable(item)])
    );
  return value;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] && !['--check', '--write-baseline'].includes(args[0])))
    throw new Error('Usage: api-convergence.mjs [--check|--write-baseline]');
  persistShards = args[0] === '--write-baseline';
  const generated = await generate();
  if (args[0] === '--write-baseline') {
    generated.baseline.digest = generated.digest;
    fs.writeFileSync(BASELINE, await formatJson(generated.baseline, BASELINE));
  } else {
    const committed = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
    if (JSON.stringify(stable(committed)) !== JSON.stringify(stable(generated.baseline)))
      throw new Error('API convergence baseline is stale; run --write-baseline');
    if (committed.digest !== generated.digest)
      throw new Error('API convergence semantic digest changed');
  }
  const { d2, d4, census } = generated.baseline;
  console.log(
    `[api-convergence] D1 ${generated.baseline.d1.denominator}; D2 nonLucide ${d2.nonLucide} / lucide ${d2.lucide} / total ${d2.total}`
  );
  console.log(
    `[api-convergence] resolution census deterministic; unresolved 0; ${census.wallClockMs}ms`
  );
  const stateColumns = (state) => {
    const counts = d4.states[state];
    return `${state} ${counts.nonLucide}/${counts.lucide}/${counts.total}`;
  };
  console.log(
    `[api-convergence] fixed samples ${d4.wallClockMs}/${d4.limitMs}ms; entries (nonLucide/lucide/total) ${stateColumns('compiled')}, ${stateColumns('partial')}, ${stateColumns('blocked')}`
  );
  console.log(
    `[api-convergence] ${args[0] === '--write-baseline' ? 'baseline written' : 'baseline OK'}`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  await main();
