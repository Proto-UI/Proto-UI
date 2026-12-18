import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzeProtoProgram, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const feedbackDir = path.join(repoRoot, 'packages/compiler/test/fixtures/authoring-feedback');
const feedbackFile = path.join(feedbackDir, 'feedback.proto.ts.txt');
const feedbackProject = path.join(feedbackDir, 'tsconfig.json');
const examplesDir = path.join(repoRoot, 'internal/compiler/examples');
const badgeFile = path.join(examplesDir, 'readonly-badge.proto.ts.txt');
const tabsFile = path.join(examplesDir, 'context-owned-async-tabs.proto.ts.txt');
const examplesProject = path.join(examplesDir, 'tsconfig.json');

const emitters = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};
const targets = Object.keys(emitters);

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

function createProgram(file, project) {
  return createProtoProgram({ rootNames: [file], currentDirectory: repoRoot, project });
}

function produce(program, file, options = {}) {
  const production = produceComponentIR(program, { fileName: file, ...options });
  assert.equal(production.status, 'produced', JSON.stringify(production.diagnostics));
  return production;
}

function freshOutput(program, file, entry, target, emitOptions = {}) {
  return emitters[target](produce(program, file, entry).component, emitOptions);
}

function createUnitCache(program, file) {
  const analyses = new Map();
  const units = new Map();
  const outputs = new Map();
  const stats = { irHits: 0, irMisses: 0, outputHits: 0, outputMisses: 0 };
  const compile = (entry, target, emitOptions = {}) => {
    let analysis = analyses.get(target);
    if (analysis === undefined) {
      analysis = analyzeProtoProgram(program, { target });
      analyses.set(target, analysis);
    }
    const irKey = JSON.stringify([
      analysis.sourceClosure.digest,
      entry.exportName ?? 'default',
      entry.publicName ?? null,
    ]);
    let production = units.get(irKey);
    const irHit = production !== undefined;
    if (irHit) stats.irHits++;
    else {
      stats.irMisses++;
      production = produce(program, file, entry);
      units.set(irKey, production);
    }
    const outputKey = sha256(
      JSON.stringify([
        sha256(JSON.stringify(production.component)),
        target,
        emitOptions.trustedHostTypes ?? false,
        emitOptions.minimumReact ?? null,
        emitOptions.componentName ?? null,
        canonical(emitOptions.bindings ?? null),
      ])
    );
    let output = outputs.get(outputKey);
    const outputHit = output !== undefined;
    if (outputHit) stats.outputHits++;
    else {
      stats.outputMisses++;
      output = emitters[target](production.component, emitOptions);
      outputs.set(outputKey, output);
    }
    return { analysis, production, output, irHit, outputHit };
  };
  return { stats, compile };
}

test('entry and public name change artifacts while closure and target analysis identity stay shared', () => {
  const program = createProgram(feedbackFile, feedbackProject);
  const entries = [
    { exportName: 'Dynamic', publicName: 'CacheDynamicA' },
    { exportName: 'Dynamic', publicName: 'CacheDynamicB' },
    { exportName: 'Wrapper', publicName: 'CacheWrapper' },
    { exportName: 'default', publicName: 'CacheFeedback' },
  ];
  const analyses = Object.fromEntries(
    targets.map((target) => [target, analyzeProtoProgram(program, { target })])
  );
  const closureDigest = analyses.react.sourceClosure.digest;
  const targetHashes = targets.map((target) => analyses[target].analysisConfigurationHash);
  assert.equal(new Set(targetHashes).size, targets.length);
  for (const target of targets) {
    assert.equal(analyses[target].sourceClosure.digest, closureDigest);
  }

  const results = entries.map((entry) => produce(program, feedbackFile, entry));
  for (const [index, result] of results.entries()) {
    assert.equal(result.sourceClosure.digest, closureDigest);
    assert.equal(result.component.id, entries[index].publicName);
    assert.equal(result.component.name, entries[index].publicName);
  }
  assert.equal(
    new Set(results.map((result) => JSON.stringify(result.component))).size,
    entries.length
  );

  const cleanProgram = createProgram(feedbackFile, feedbackProject);
  const reverseProgram = createProgram(feedbackFile, feedbackProject);
  const clean = entries.map((entry) => produce(cleanProgram, feedbackFile, entry));
  const reversed = [...entries]
    .reverse()
    .map((entry) => produce(reverseProgram, feedbackFile, entry))
    .reverse();
  for (const [index, result] of results.entries()) {
    assert.equal(JSON.stringify(clean[index].component), JSON.stringify(result.component));
    assert.equal(JSON.stringify(reversed[index].component), JSON.stringify(result.component));
  }

  for (const target of targets) {
    const outputs = results.map((result) => emitters[target](result.component));
    assert.equal(new Set(outputs).size, entries.length, `${target}: entry artifacts must differ`);
    for (const [index, output] of outputs.entries()) {
      assert.ok(
        output.includes(entries[index].publicName),
        `${target}: ${entries[index].publicName}`
      );
      assert.equal(output, emitters[target](clean[index].component), `${target}: clean rebuild`);
      assert.equal(
        output,
        emitters[target](reversed[index].component),
        `${target}: build order must not change output`
      );
    }
  }
});

test('emission options change artifacts for one ComponentIR without changing closure identity', () => {
  const badgeProgram = createProgram(badgeFile, examplesProject);
  const badge = produce(badgeProgram, badgeFile, { publicName: 'CacheBadge' });
  const badgeAnalysis = analyzeProtoProgram(badgeProgram, { target: 'react' });
  assert.equal(badge.sourceClosure.digest, badgeAnalysis.sourceClosure.digest);
  const baseline = Object.fromEntries(
    targets.map((target) => [target, emitters[target](badge.component)])
  );
  for (const target of targets) {
    const trusted = emitters[target](badge.component, { trustedHostTypes: true });
    assert.notEqual(trusted, baseline[target], `${target}: trustedHostTypes must change output`);
    assert.equal(emitters[target](badge.component, { trustedHostTypes: true }), trusted);
    assert.equal(emitters[target](badge.component), baseline[target]);
  }

  const earlier = emitReact(badge.component, { minimumReact: '18.3' });
  const later = emitReact(badge.component, { minimumReact: '19.2' });
  assert.notEqual(earlier, later);
  assert.match(earlier, /support\/react\/earlier/);
  assert.doesNotMatch(later, /support\/react\/earlier/);
  assert.equal(emitReact(badge.component, { minimumReact: '18.3' }), earlier);
  assert.equal(emitReact(badge.component, { minimumReact: '19.2' }), later);
  assert.equal(badge.sourceClosure.digest, badgeAnalysis.sourceClosure.digest);

  const tabsProgram = createProgram(tabsFile, examplesProject);
  const panel = produce(tabsProgram, tabsFile, {
    exportName: 'AsyncTabPanel',
    publicName: 'CachePanel',
  });
  const bindingA = { 'authoring.load-tab': { module: './cache-loader-a', export: 'loadA' } };
  const bindingB = { 'authoring.load-tab': { module: './cache-loader-b', export: 'loadB' } };
  for (const target of targets) {
    const withA = emitters[target](panel.component, { bindings: bindingA });
    const withB = emitters[target](panel.component, { bindings: bindingB });
    assert.notEqual(withA, withB, `${target}: bindings must change output`);
    assert.ok(withA.includes('./cache-loader-a'), target);
    assert.ok(withA.includes('loadA'), target);
    assert.ok(withB.includes('./cache-loader-b'), target);
    assert.ok(withB.includes('loadB'), target);
    assert.equal(emitters[target](panel.component, { bindings: bindingA }), withA);
    assert.equal(emitters[target](panel.component, { bindings: bindingB }), withB);
  }
});

test('a complete cache key separates unit entry and emission options where program identity collides', () => {
  const program = createProgram(feedbackFile, feedbackProject);
  const analysis = analyzeProtoProgram(program, { target: 'react' });
  const entryA = { exportName: 'Dynamic', publicName: 'CacheDynamicA' };
  const entryB = { exportName: 'Dynamic', publicName: 'CacheDynamicB' };
  const entryC = { exportName: 'Wrapper', publicName: 'CacheWrapper' };
  const legacyKeys = [entryA, entryB, entryC].map((entry) =>
    JSON.stringify([
      analysis.sourceClosure.digest,
      analysis.analysisConfigurationHash,
      'react',
      entry.exportName ?? 'default',
    ])
  );
  assert.equal(legacyKeys[0], legacyKeys[1], 'publicName is absent from program identity');
  assert.notEqual(legacyKeys[0], legacyKeys[2]);
  const freshA = emitReact(produce(program, feedbackFile, entryA).component);
  const freshB = emitReact(produce(program, feedbackFile, entryB).component);
  assert.notEqual(freshA, freshB);
  // Negative control: a map keyed only by program identity and export serves stale bytes.
  const naive = new Map([[legacyKeys[0], freshA]]);
  assert.equal(naive.get(legacyKeys[1]), freshA);
  assert.notEqual(naive.get(legacyKeys[1]), freshB);

  const cache = createUnitCache(program, feedbackFile);
  const first = cache.compile(entryA, 'react');
  assert.deepEqual([first.irHit, first.outputHit], [false, false]);
  assert.equal(first.output, freshA);
  const repeat = cache.compile(entryA, 'react');
  assert.deepEqual([repeat.irHit, repeat.outputHit], [true, true]);
  assert.equal(repeat.output, freshA);
  const renamed = cache.compile(entryB, 'react');
  assert.deepEqual([renamed.irHit, renamed.outputHit], [false, false]);
  assert.equal(renamed.output, freshB);
  const otherExport = cache.compile(entryC, 'react');
  assert.deepEqual([otherExport.irHit, otherExport.outputHit], [false, false]);
  assert.notEqual(otherExport.output, freshA);
  const otherTarget = cache.compile(entryA, 'vue3');
  assert.deepEqual([otherTarget.irHit, otherTarget.outputHit], [true, false]);
  assert.notEqual(
    otherTarget.analysis.analysisConfigurationHash,
    first.analysis.analysisConfigurationHash
  );
  assert.notEqual(otherTarget.output, first.output);
  assert.deepEqual(cache.stats, { irHits: 2, irMisses: 3, outputHits: 1, outputMisses: 4 });

  const badgeProgram = createProgram(badgeFile, examplesProject);
  const badgeEntry = { publicName: 'CacheBadge' };
  const badgeCache = createUnitCache(badgeProgram, badgeFile);
  const defaultBadge = badgeCache.compile(badgeEntry, 'react');
  assert.deepEqual([defaultBadge.irHit, defaultBadge.outputHit], [false, false]);
  const trustedBadge = badgeCache.compile(badgeEntry, 'react', { trustedHostTypes: true });
  assert.deepEqual([trustedBadge.irHit, trustedBadge.outputHit], [true, false]);
  assert.notEqual(trustedBadge.output, defaultBadge.output);
  assert.equal(
    trustedBadge.output,
    freshOutput(badgeProgram, badgeFile, badgeEntry, 'react', { trustedHostTypes: true })
  );
  const trustedAgain = badgeCache.compile(badgeEntry, 'react', { trustedHostTypes: true });
  assert.deepEqual([trustedAgain.irHit, trustedAgain.outputHit], [true, true]);
  assert.equal(trustedAgain.output, trustedBadge.output);
  const earlierBadge = badgeCache.compile(badgeEntry, 'react', { minimumReact: '18.3' });
  const laterBadge = badgeCache.compile(badgeEntry, 'react', { minimumReact: '19.2' });
  assert.deepEqual([earlierBadge.irHit, laterBadge.irHit], [true, true]);
  assert.deepEqual([earlierBadge.outputHit, laterBadge.outputHit], [false, false]);
  assert.notEqual(earlierBadge.output, laterBadge.output);
  assert.match(earlierBadge.output, /support\/react\/earlier/);
  assert.doesNotMatch(laterBadge.output, /support\/react\/earlier/);
  assert.equal(
    laterBadge.output,
    freshOutput(badgeProgram, badgeFile, badgeEntry, 'react', { minimumReact: '19.2' })
  );

  const tabsProgram = createProgram(tabsFile, examplesProject);
  const tabsEntry = { exportName: 'AsyncTabPanel', publicName: 'CachePanel' };
  const tabsCache = createUnitCache(tabsProgram, tabsFile);
  const bindingA = { 'authoring.load-tab': { module: './cache-loader-a', export: 'loadA' } };
  const bindingB = { 'authoring.load-tab': { module: './cache-loader-b', export: 'loadB' } };
  const bundledA = tabsCache.compile(tabsEntry, 'react', { bindings: bindingA });
  const bundledB = tabsCache.compile(tabsEntry, 'react', { bindings: bindingB });
  assert.deepEqual([bundledA.irHit, bundledB.irHit], [false, true]);
  assert.deepEqual([bundledA.outputHit, bundledB.outputHit], [false, false]);
  assert.notEqual(bundledB.output, bundledA.output);
  assert.ok(bundledA.output.includes('./cache-loader-a'));
  assert.ok(bundledB.output.includes('./cache-loader-b'));
  assert.equal(
    bundledB.output,
    freshOutput(tabsProgram, tabsFile, tabsEntry, 'react', { bindings: bindingB })
  );
  const componentDigestA = sha256(JSON.stringify(bundledA.production.component));
  const componentDigestB = sha256(JSON.stringify(bundledB.production.component));
  assert.equal(componentDigestA, componentDigestB);
  // Negative control: component and target alone collide across binding configurations.
  assert.equal(
    JSON.stringify([componentDigestA, 'react']),
    JSON.stringify([componentDigestB, 'react'])
  );
  assert.notEqual(bundledA.output, bundledB.output);
});
