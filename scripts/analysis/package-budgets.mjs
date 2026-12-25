#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

import { build, version as esbuildVersion } from 'esbuild';
import {
  collectBudgetReport,
  measureBuildOutput,
  parseBudgetArguments,
  resolveBudgetPolicy,
} from './package-budget-policy.mjs';
import {
  assertBudgetCandidate,
  assertStableBudgetSource,
  captureBudgetSource,
  describeBudgetClosure,
} from './package-budget-evidence.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { json, developmentBudgetException, requireClean, expectedSha } = parseBudgetArguments(
  process.argv.slice(2)
);
const sourceBefore = captureBudgetSource(ROOT_DIR);
const policy = resolveBudgetPolicy({ developmentBudgetException, root: ROOT_DIR });
// Provenance makes a ceiling change reviewable per the #654 policy: a number
// is only comparable with the Node/zlib/esbuild/platform environment and the
// minified artifact hash that produced it.
const environment = {
  node: process.version,
  zlib: process.versions.zlib,
  esbuild: esbuildVersion,
  platform: process.platform,
  arch: process.arch,
};
// Whole-entry gzip ceilings (bytes); see internal/governance/development-budget-exception.md.
const cases = [
  ['lucide/icons/x', 'packages/prototypes/lucide/src/icons/x.ts', 24_200],
  ['lucide root', 'packages/prototypes/lucide/src/index.ts', 700_000],
  ['core root', 'packages/core/src/index.ts', 15_200],
  ['runtime root', 'packages/runtime/src/index.ts', 107_400],
  ['adapter-react root', 'packages/adapters/react/src/index.ts', 198_400],
  ['adapter-vue root', 'packages/adapters/vue/src/index.ts', 197_400],
  ['adapter-web-component root', 'packages/adapters/web-component/src/index.ts', 235_300],
  ['prototypes-base/button', 'packages/prototypes/base/src/button/index.ts', 24_600],
  ['prototypes-shadcn/button', 'packages/prototypes/shadcn/src/button/index.ts', 27_100],
];

// Second, diagnostic-only measurement layer per the #654 direction: fixed
// representative consumer profiles (Light DOM and direct Shadow, one shipped
// primitive each) measured with the same bundling settings. These supplement
// the whole-entry anti-regression gate; they never fail it. A split-profile
// fixture lands with the capability that introduces it (PR #652).
const diagnostics = [
  ['consumer light-dom button', 'scripts/analysis/fixtures/consumer-light-button.ts'],
  ['consumer direct-shadow button', 'scripts/analysis/fixtures/consumer-shadow-button.ts'],
];

const workspaceNames = new Set();
const externalNames = new Set();
const manifestPaths = [];
for (const scope of ['core', 'hooks', 'runtime', 'types', 'cli']) {
  manifestPaths.push(`packages/${scope}/package.json`);
}
for (const scope of ['adapters', 'modules', 'prototypes']) {
  for (const entry of readdirSync(join(ROOT_DIR, 'packages', scope), { withFileTypes: true })) {
    const path = `packages/${scope}/${entry.name}/package.json`;
    if (entry.isDirectory() && existsSync(join(ROOT_DIR, path))) manifestPaths.push(path);
  }
}
const manifests = manifestPaths.map((path) =>
  JSON.parse(readFileSync(join(ROOT_DIR, path), 'utf8'))
);
manifests.forEach((manifest) => workspaceNames.add(manifest.name));
for (const manifest of manifests) {
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (!workspaceNames.has(name)) externalNames.add(name);
    }
  }
}
const external = [...externalNames].flatMap((name) => [name, `${name}/*`]);
external.push('node:*');

const measure = async (entry) => {
  const result = await build({
    absWorkingDir: ROOT_DIR,
    entryPoints: [entry],
    bundle: true,
    write: false,
    minify: true,
    treeShaking: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2020'],
    external,
    metafile: true,
    logLevel: 'silent',
  });
  return {
    ...measureBuildOutput(result),
    closure: describeBudgetClosure({
      metafile: result.metafile,
      root: ROOT_DIR,
      source: sourceBefore,
    }),
  };
};

const report = await collectBudgetReport({ cases, diagnostics, measure, environment, policy });
const sourceAfter = captureBudgetSource(ROOT_DIR);
assertStableBudgetSource(sourceBefore, sourceAfter);
assertBudgetCandidate(sourceAfter, { requireClean, expectedSha });
report.schemaVersion = 2;
report.source = {
  ...sourceAfter.receipt,
  stableDuringMeasurement: true,
  requireClean,
  expectedSha: expectedSha ?? null,
};
report.measurement.external = external;
report.measurement.externalSha256 = createHash('sha256')
  .update(JSON.stringify(external))
  .digest('hex');
const { results, diagnostics: diagnosticResults } = report;

if (json) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`[package-budgets] ${JSON.stringify(environment)}`);
  console.log(`[package-budgets] policy=${JSON.stringify(policy)}`);
  console.log(`[package-budgets] source=${JSON.stringify(report.source)}`);
  for (const result of results) {
    console.log(
      `${result.pass ? 'PASS' : result.blocking ? 'FAIL' : 'ADVISORY'} ${result.name}: ${result.gzipBytes} / ${result.budget} gzip bytes; overBudget=${result.overBudgetBytes}; minified=${result.minifiedBytes} sha256=${result.minifiedSha256}`
    );
  }
  for (const result of diagnosticResults) {
    console.log(
      `DIAGNOSTIC ${result.name}: ${result.gzipBytes} gzip bytes; minified=${result.minifiedBytes} sha256=${result.minifiedSha256}`
    );
  }
}
process.exitCode = report.exitCode;
