import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeProtoProgram, createProtoProgram } from '../../src/frontend.ts';
import { produceComponentIR } from '../../src/producer.ts';
import { emitReact } from '../../src/targets/react.ts';
import { emitGpui } from '../../src/targets/gpui.ts';
import { emitVue2 } from '../../src/targets/vue2.ts';
import { emitVue3 } from '../../src/targets/vue3.ts';
import { emitWebComponents } from '../../src/targets/web-components.ts';

const require = createRequire(import.meta.url);
require('tsx/cjs');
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

const families = [];
for (const directory of readdirSync(library, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .sort((a, b) => a.name.localeCompare(b.name))) {
  const folder = path.join(library, directory.name);
  const manifestPath = path.join(folder, 'package.json');
  if (!existsSync(manifestPath)) continue;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!manifest.name?.startsWith('@proto.ui/prototypes-')) continue;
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
  const identities = new Map();
  const uniqueValues = new Set();
  for (const { subpath, file } of sourceEntries) {
    for (const [name, value] of Object.entries(require(file))) {
      uniqueValues.add(value);
      if (
        !value ||
        typeof value !== 'object' ||
        typeof value.name !== 'string' ||
        typeof value.setup !== 'function'
      )
        continue;
      const existing = identities.get(value);
      const exportIdentity = `${subpath}:${name}`;
      if (existing) existing.exports.push(exportIdentity);
      else identities.set(value, { name: value.name, exports: [exportIdentity] });
    }
  }
  const values = [...uniqueValues];
  const prototypes = [...identities.values()].sort((a, b) => a.name.localeCompare(b.name));
  const sourceDigests = sourceFiles.map((file) => [
    file,
    sha256(readFileSync(path.join(source, file))),
  ]);
  families.push({
    family: directory.name,
    package: manifest.name,
    sourceEntry: relative(entry),
    expandedExportEntries: sourceEntries.length,
    sourceDigest: sha256(JSON.stringify(sourceDigests)),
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
  });
}

const probes = [];
for (const family of families) {
  const suffix = family.family === 'lucide' ? 'icons/activity.ts' : 'button/button.proto.ts';
  const fileName = path.join(library, family.family, 'src', suffix);
  if (!existsSync(fileName)) {
    probes.push({
      family: family.family,
      entry: relative(fileName),
      status: 'missing-probe-entry',
    });
    continue;
  }
  const program = createProtoProgram({ rootNames: [fileName], currentDirectory: root });
  const analysis = analyzeProtoProgram(program);
  const result = produceComponentIR(program, {
    fileName,
    exportName: 'default',
    publicName: 'OfficialProbe',
  });
  const targets = {};
  for (const [target, emit] of Object.entries(emitters)) {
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
        nativeBuildVerified: false,
        independentTraceVerified: false,
      };
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error)) throw error;
      targets[target] = {
        sourceGenerated: false,
        code: error.code,
        message: error.message,
        nativeBuildVerified: false,
        independentTraceVerified: false,
      };
    }
  }
  probes.push({
    family: family.family,
    entry: relative(fileName),
    exportName: 'default',
    entrySha256: sha256(readFileSync(fileName)),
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
    targets,
  });
}

const report = {
  schemaVersion: 1,
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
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
  families,
  probes,
  acceptance: {
    officialLibraryComplete: false,
    applicationConsumersAccepted: false,
    note: 'Inventory is not migration or target conformance. Unprobed exports remain in the denominator. No application pin, common source, host build or acceptance trace is changed by this command.',
  },
};
const outIndex = process.argv.indexOf('--out');
if (outIndex >= 0) {
  const output = process.argv[outIndex + 1];
  if (!output) throw new Error('--out requires a JSON path.');
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
}
console.log(
  JSON.stringify(
    {
      totals: report.totals,
      families: families.map(({ prototypes, ...family }) => family),
      probes: probes.map(({ firstDiagnostics, targets, ...probe }) => ({ ...probe, targets })),
    },
    null,
    2
  )
);
