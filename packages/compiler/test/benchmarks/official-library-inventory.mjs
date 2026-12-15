import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { analyzeProtoProgram, createProtoProgram } from '../../src/frontend.ts';
import { produceComponentIR } from '../../src/producer.ts';
import { ComponentIRDiagnostic } from '../../src/targets/validate.ts';
import { emitReact } from '../../src/targets/react.ts';
import { emitGpui } from '../../src/targets/gpui.ts';
import { emitVue2 } from '../../src/targets/vue2.ts';
import { emitVue3 } from '../../src/targets/vue3.ts';
import { emitWebComponents } from '../../src/targets/web-components.ts';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const library = path.join(root, 'packages/prototypes');
const emitters = {
  react: emitReact,
  gpui: emitGpui,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
};
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const relative = (value) => path.relative(root, value);
const count = (values) =>
  values.reduce((counts, value) => ((counts[value] = (counts[value] ?? 0) + 1), counts), {});

export function discoverFamilies() {
  require('tsx/cjs');
  const sources = new Map();
  const families = readdirSync(library, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((directory) => discoverFamily(directory, sources))
    .filter(Boolean);
  return { families, sources };
}

function discoverFamily(directory, sources) {
  const folder = path.join(library, directory.name);
  const manifestPath = path.join(folder, 'package.json');
  if (!existsSync(manifestPath)) return;
  const manifestBytes = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  if (!manifest.name?.startsWith('@proto.ui/prototypes-')) return;
  const source = path.join(folder, 'src');
  const entry = path.join(source, 'index.ts');
  const sourceFiles = readdirSync(source, { recursive: true })
    .filter((file) => /\.(?:ts|tsx)$/.test(file))
    .sort();
  const sourceEntries = [];
  for (const [subpath, conditions] of Object.entries(manifest.exports ?? {})) {
    const target =
      typeof conditions === 'string'
        ? conditions
        : (conditions.proto ?? conditions.import ?? conditions.default);
    if (typeof target !== 'string')
      throw new Error(`${manifest.name}${subpath}: no runtime source mapping`);
    const mapped = target.replace(/^\.\/dist\//, './src/').replace(/\.js$/, '.ts');
    if (mapped.includes('*')) {
      const [prefix, suffix, extra] = mapped.split('*');
      if (extra !== undefined)
        throw new Error(`Unsupported multi-wildcard source target: ${mapped}`);
      for (const file of sourceFiles.map((file) => `./src/${file}`)) {
        if (file.startsWith(prefix) && file.endsWith(suffix)) {
          const wildcard = file.slice(prefix.length, file.length - suffix.length);
          sourceEntries.push({
            subpath: subpath.replace('*', wildcard),
            file: path.join(folder, file),
          });
        }
      }
    } else {
      const file = path.join(folder, mapped);
      if (!existsSync(file)) throw new Error(`Missing public source target: ${relative(file)}`);
      sourceEntries.push({ subpath, file });
    }
  }
  // Count root and every public subpath, including Lucide's expanded wildcard.
  // Source imports share object identity, so aliases cannot inflate the count.
  const sourceDigests = sourceFiles.map((file) => {
    const absolute = path.join(source, file);
    const digest = sha256(readFileSync(absolute));
    sources.set(absolute, digest);
    return [file, digest];
  });
  const identities = new Map();
  const uniqueValues = new Set();
  for (const { subpath, file } of sourceEntries) {
    const entrySha256 = sources.get(file);
    if (!entrySha256) throw new Error(`Unindexed public source: ${relative(file)}`);
    const members = new Map();
    for (const [name, value] of Object.entries(require(file))) {
      uniqueValues.add(value);
      if (
        !value ||
        typeof value !== 'object' ||
        typeof value.name !== 'string' ||
        typeof value.setup !== 'function'
      )
        continue;
      if (!members.has(value)) members.set(value, []);
      members.get(value).push(name);
    }
    for (const [value, names] of members) {
      if (!identities.has(value)) identities.set(value, { name: value.name, bindings: [] });
      const { bindings } = identities.get(value);
      for (const exportName of names) {
        bindings.push({
          subpath,
          entry: relative(file),
          exportName,
          entrySha256,
          width: members.size,
        });
      }
    }
  }
  const values = [...uniqueValues];
  const prototypes = [...identities.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    family: directory.name,
    package: manifest.name,
    sourceEntry: relative(entry),
    expandedExportEntries: sourceEntries.length,
    sourceDigest: sha256(JSON.stringify([sha256(manifestBytes), sourceDigests])),
    sourceDirectories: readdirSync(source, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory()
    ).length,
    exportKeys: Object.keys(manifest.exports ?? {}).length,
    prototypeFiles: sourceFiles.filter((file) => file.endsWith('.proto.ts')).length,
    prototypeCount: prototypes.length,
    asHooks: values.filter((value) => typeof value === 'function' && value.kind === 'asHook')
      .length,
    hooks: values.filter((value) => typeof value === 'function' && value.kind === 'hook').length,
    prototypes,
  };
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byPreference = (a, b) =>
  a.width - b.width ||
  Number(b.exportName === 'default') - Number(a.exportName === 'default') ||
  compare(a.subpath, b.subpath) ||
  compare(a.exportName, b.exportName) ||
  compare(a.entry, b.entry);

// One row per exported value. Shard the stable public selectors, never display names.
export function planEntries(families, { shard = 1, shards = 1 } = {}) {
  if (!Number.isSafeInteger(shard) || !Number.isSafeInteger(shards) || shard < 1 || shard > shards)
    throw new RangeError('Expected 1 <= shard <= shards.');
  const all = [];
  for (const { family, package: packageName, sourceDigest, prototypes } of families) {
    for (const { name, bindings } of prototypes) {
      const [selected, ...aliases] = bindings.toSorted(byPreference);
      const id = `${packageName}${selected.subpath.slice(1)}:${selected.exportName}`;
      all.push({ id, family, package: packageName, sourceDigest, name, ...selected, aliases });
    }
  }
  all.sort((a, b) => compare(a.id, b.id));
  if (shards > all.length || all.some((v, i) => i > 0 && v.id === all[i - 1].id))
    throw new RangeError('An inventory shard must contain distinct public exports.');
  return {
    inventorySha256: sha256(JSON.stringify(all)),
    totalEntries: all.length,
    shard,
    shards,
    entries: shards === 1 ? all : all.filter((_, index) => index % shards === shard - 1),
  };
}

function inspectSource(fileName, exportName, publicName, project, sources) {
  const program = createProtoProgram({ rootNames: [fileName], currentDirectory: root, project });
  const analysis = analyzeProtoProgram(program);
  const result = produceComponentIR(program, { fileName, exportName, publicName });
  // A theme can reach a Base helper without changing its own public entry.
  // Check the bytes the producer actually loaded, including cross-family imports.
  if (sources) {
    for (const file of result.sourceClosure.files) {
      if (!file.path.startsWith(library + path.sep)) continue;
      const parts = path.relative(library, file.path).split(path.sep);
      if (parts[1] !== 'src') continue;
      if (file.sourceKind !== 'disk' || sources.get(file.path) !== file.sha256)
        throw new Error(`Source changed since planning: ${relative(file.path)}`);
    }
  }
  return { analysis, result };
}

function emitTargets(result, selected, detailed) {
  const targets = {};
  for (const [target, emit] of Object.entries(selected)) {
    if (result.status !== 'produced') {
      targets[target] = {
        sourceGenerated: false,
        reason: 'source-production-unavailable',
        nativeBuildVerified: false,
        independentTraceVerified: false,
      };
      continue;
    }
    try {
      const output = emit(result.component);
      targets[target] = {
        sourceGenerated: true,
        bytes: Buffer.byteLength(output),
        ...(detailed ? { outputSha256: sha256(output) } : {}),
        nativeBuildVerified: false,
        independentTraceVerified: false,
      };
    } catch (error) {
      if (!(error instanceof ComponentIRDiagnostic)) throw error;
      targets[target] = {
        sourceGenerated: false,
        code: error.code,
        message: error.message,
        ...(detailed
          ? { category: error.category, source: error.source, bindings: error.bindings }
          : {}),
        nativeBuildVerified: false,
        independentTraceVerified: false,
      };
    }
  }
  return targets;
}

function representativeProbe({ family }, sources) {
  const suffix = family === 'lucide' ? 'icons/activity.ts' : 'button/button.proto.ts';
  const fileName = path.join(library, family, 'src', suffix);
  if (!existsSync(fileName))
    return { family, entry: relative(fileName), status: 'missing-probe-entry' };
  const { analysis, result } = inspectSource(
    fileName,
    'default',
    'OfficialProbe',
    undefined,
    sources
  );
  return {
    family,
    entry: relative(fileName),
    exportName: 'default',
    entrySha256: sources.get(fileName),
    status: result.status,
    closureComplete: result.sourceClosure.complete,
    closureDigest: result.sourceClosure.digest,
    configurationHash: result.sourceClosure.configurationHash,
    sourceValid: analysis.sourceValid,
    analysisComplete: analysis.analysisComplete,
    diagnosticsByCategory: count(analysis.diagnostics.map((diagnostic) => diagnostic.category)),
    producerDiagnosticsByCategory: count(
      result.diagnostics.map((diagnostic) => diagnostic.category)
    ),
    firstDiagnostics: analysis.diagnostics.slice(0, 5).map((diagnostic) => ({
      ...diagnostic,
      ...(diagnostic.location
        ? { location: { ...diagnostic.location, file: relative(diagnostic.location.file) } }
        : {}),
    })),
    targets: emitTargets(result, emitters, false),
  };
}

function findings(diagnostics) {
  const diagnosticsByCategory = {};
  const firstByCategory = {};
  for (const diagnostic of diagnostics) {
    const { category } = diagnostic;
    diagnosticsByCategory[category] = (diagnosticsByCategory[category] ?? 0) + 1;
    firstByCategory[category] ??= diagnostic;
  }
  const categories = Object.keys(diagnosticsByCategory);
  return {
    classification: categories.length > 1 ? 'mixed' : (categories[0] ?? null),
    diagnosticsByCategory,
    firstByCategory,
    capabilities: [...new Set(diagnostics.flatMap((d) => d.capabilityKey ?? []))].sort(),
  };
}

export async function measureEntry(entry, inventory) {
  const { emitFlutter } = await import('../../src/targets/flutter.ts');
  const fileName = path.resolve(root, entry.entry);
  if (fileName.startsWith(library + path.sep) || entry.sourceDigest !== undefined) {
    const family = inventory?.families.find((f) => f.family === entry.family);
    if (
      !family ||
      family.sourceDigest !== entry.sourceDigest ||
      family.package !== entry.package ||
      inventory.sources.get(fileName) !== entry.entrySha256
    )
      throw new Error(`Source changed since planning: ${entry.id}`);
  }
  const { analysis, result } = inspectSource(
    fileName,
    entry.exportName,
    entry.publicName,
    entry.project,
    inventory?.sources
  );
  const closure = result.sourceClosure;
  const snapshot = closure.files.find((file) => file.path === fileName);
  if (
    snapshot?.sourceKind !== 'disk' ||
    snapshot.sha256 !== entry.entrySha256 ||
    analysis.sourceClosure.digest !== closure.digest
  )
    throw new Error(`Source changed since planning or during analysis: ${entry.id}`);
  const row = {
    ...entry,
    closureComplete: closure.complete,
    closureDigest: closure.digest,
    configurationHash: closure.configurationHash,
    files: closure.files.map((file) => [relative(file.path), file.sha256]),
    languageVersion: analysis.languageVersion,
    ruleSetVersion: analysis.ruleSetVersion,
    compilerVersion: analysis.compilerVersion,
    frontend: {
      sourceValid: analysis.sourceValid,
      analysisComplete: analysis.analysisComplete,
      ...findings(analysis.diagnostics),
    },
    producer: { status: result.status, ...findings(result.diagnostics) },
    targets: emitTargets(result, emitters, true),
    experimentalTargets: emitTargets(result, { flutter: emitFlutter }, true),
  };
  return { ...row, resultSha256: sha256(JSON.stringify(row)) };
}

const representativeReport = (families, probes, revision) => ({
  schemaVersion: 1,
  revision,
  scope:
    'Official root and public-subpath source exports, including wildcard expansion, deduplicated by value identity; one unchanged source-production probe per family on the five required targets.',
  totals: {
    families: families.length,
    prototypes: families.reduce((total, family) => total + family.prototypeCount, 0),
    exportKeys: families.reduce((total, family) => total + family.exportKeys, 0),
    prototypeFiles: families.reduce((total, family) => total + family.prototypeFiles, 0),
    testedSourceEntrypoints: probes.length,
    generatedSourceEntrypoints: probes.filter((probe) =>
      Object.values(probe.targets ?? {}).some((target) => target.sourceGenerated)
    ).length,
    nativeBuildsVerified: 0,
    independentTracesVerified: 0,
  },
  families: families.map(({ prototypes, ...family }) => ({
    ...family,
    prototypes: prototypes.map(({ name, bindings }) => ({
      name,
      exports: bindings.map(({ subpath, exportName }) => `${subpath}:${exportName}`),
    })),
  })),
  probes,
  acceptance: {
    officialLibraryComplete: false,
    applicationConsumersAccepted: false,
    note: 'Inventory is not migration or target conformance. Unprobed exports remain in the denominator. No application pin, common source, host build or acceptance trace is changed by this command.',
  },
});

async function main() {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      plan: { type: 'boolean' },
      measure: { type: 'boolean' },
      shard: { type: 'string' },
    },
  });
  if (values.out === '') throw new Error('--out requires a JSON path.');
  if (values.plan && values.measure) throw new Error('Choose --plan or --measure.');
  if (values.shard !== undefined && !values.plan) values.measure = true;
  const partition = /^(\d+)\/(\d+)$/.exec(values.shard ?? '1/1');
  if (!partition) throw new Error('--shard requires an index/count pair.');
  const readRevision = () =>
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const revision = readRevision();
  const inventory = discoverFamilies();
  const { families } = inventory;
  let report;
  let summary;
  if (values.plan || values.measure) {
    const plan = planEntries(families, {
      shard: Number(partition[1]),
      shards: Number(partition[2]),
    });
    if (values.measure) {
      for (const [index, entry] of plan.entries.entries())
        plan.entries[index] = await measureEntry(entry, inventory);
    }
    report = { schemaVersion: 2, revision, mode: values.measure ? 'measure' : 'plan', ...plan };
    summary = values.out
      ? { ...report, entries: undefined, selected: report.entries.length }
      : report;
  } else {
    const probes = families.map((family) => representativeProbe(family, inventory.sources));
    report = representativeReport(families, probes, revision);
    summary = {
      totals: report.totals,
      families: families.map(({ prototypes, ...family }) => family),
      probes: probes.map(({ firstDiagnostics, ...probe }) => probe),
    };
  }
  // Recheck public bindings, manifests and complete membership once per report.
  // A helper added or removed outside the selected shard also changes the plan.
  if (
    JSON.stringify(families) !== JSON.stringify(discoverFamilies().families) ||
    readRevision() !== revision
  )
    throw new Error('Library inventory changed before publication');
  const json = JSON.stringify(summary, null, 2);
  if (values.out) writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(json);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
