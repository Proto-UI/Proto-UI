import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const toggleFixture = path.join(
  repoRoot,
  'internal/compiler/examples/controlled-toggle.proto.ts.txt'
);
const badgeFixture = path.join(repoRoot, 'internal/compiler/examples/readonly-badge.proto.ts.txt');
const authoringImport = "import { definePrototype, tw } from '@proto.ui/core/authoring';";
const emitters = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};
const entries = {
  'toggle.proto.ts': { publicName: 'ControlledToggle', exportName: 'default' },
  'badge.proto.ts': { publicName: 'AuthoringBadge', exportName: 'default' },
};

const toggleSource = readFileSync(toggleFixture, 'utf8');
const badgeSource = readFileSync(badgeFixture, 'utf8');
const toggleLabel = "renderer.get(active) ? 'On' : 'Off'";
const toggleStyle = "tw('authoring-toggle')";
const badgeRead = 'renderer.get(props.label)';
assert.ok(toggleSource.includes(authoringImport));
assert.ok(toggleSource.includes(toggleLabel));
assert.equal(toggleSource.split(toggleStyle).length, 2);
assert.ok(badgeSource.includes(authoringImport));
assert.equal(badgeSource.split(badgeRead).length, 2);

const toggleEntry = toggleSource
  .replace(authoringImport, `${authoringImport}\nimport { offLabel, onLabel } from '@shared';`)
  .replace(toggleLabel, 'renderer.get(active) ? onLabel() : offLabel()');
const badgeEntry = badgeSource
  .replace(authoringImport, `${authoringImport}\nimport { badgeLabel } from '@shared';`)
  .replace(badgeRead, 'badgeLabel(renderer.get(props.label))');

function sharedSource({ on, off, prefix }) {
  return `export function onLabel(): string { return ${JSON.stringify(on)}; }
export function offLabel(): string { return ${JSON.stringify(off)}; }
export function badgeLabel(label: string): string { return ${JSON.stringify(prefix)} + label; }
`;
}

function configSource(sharedFile) {
  return JSON.stringify(
    {
      compilerOptions: {
        paths: {
          '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS],
          '@shared': [sharedFile],
        },
      },
      files: ['toggle.proto.ts', 'badge.proto.ts'],
    },
    null,
    2
  );
}

function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-incremental-cache-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const write = (name, contents) => writeFileSync(path.join(directory, name), contents);
  const remove = (name) => rmSync(path.join(directory, name), { force: true });
  write('toggle.proto.ts', toggleEntry);
  write('badge.proto.ts', badgeEntry);
  write('shared-active.ts', sharedSource({ on: 'On', off: 'Off', prefix: '[' }));
  write('shared-other.ts', sharedSource({ on: 'AltOn', off: 'AltOff', prefix: 'Alt:' }));
  write('tsconfig.json', configSource('shared-active.ts'));
  return { directory, write, remove };
}

function compileEntry(directory, entryName, target) {
  const entry = path.join(directory, entryName);
  const meta = entries[entryName];
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: directory,
    project: path.join(directory, 'tsconfig.json'),
  });
  const analysis = analyzeProtoProgram(program, { target });
  const produced = produceComponentIR(program, {
    fileName: entry,
    exportName: meta.exportName,
    publicName: meta.publicName,
  });
  return { analysis, produced };
}

function compileFresh(directory, entryName, target) {
  const result = compileEntry(directory, entryName, target);
  const output =
    result.produced.status === 'produced' ? emitters[target](result.produced.component) : undefined;
  return { ...result, output };
}

function createIncrementalCache() {
  const entriesByDigest = new Map();
  const stats = { irHits: 0, irMisses: 0, outputHits: 0, outputMisses: 0 };
  const compile = (directory, entryName, target) => {
    const compiled = compileEntry(directory, entryName, target);
    const digest = compiled.analysis.sourceClosure.digest;
    let record = entriesByDigest.get(digest);
    const irHit = Boolean(record);
    if (record) stats.irHits++;
    else {
      stats.irMisses++;
      record = { produced: compiled.produced, outputs: new Map() };
      entriesByDigest.set(digest, record);
    }
    if (record.produced.status !== 'produced')
      return {
        ...compiled,
        produced: record.produced,
        output: undefined,
        irHit,
        outputHit: false,
      };
    const outputKey = `${compiled.analysis.analysisConfigurationHash}\0${target}`;
    let output = record.outputs.get(outputKey);
    let outputHit = false;
    if (output === undefined) {
      stats.outputMisses++;
      output = emitters[target](record.produced.component);
      record.outputs.set(outputKey, output);
    } else {
      stats.outputHits++;
      outputHit = true;
    }
    return {
      ...compiled,
      produced: record.produced,
      output,
      irHit,
      outputHit,
    };
  };
  return { stats, compile };
}

function assertSameBuild(incremental, fresh) {
  assert.equal(incremental.analysis.sourceClosure.digest, fresh.analysis.sourceClosure.digest);
  assert.equal(incremental.produced.status, fresh.produced.status);
  if (fresh.produced.status === 'produced') {
    assert.equal(incremental.output, fresh.output);
    assert.equal(
      JSON.stringify(incremental.produced.component),
      JSON.stringify(fresh.produced.component)
    );
  } else {
    assert.equal(incremental.output, undefined);
    assert.equal(incremental.analysis.sourceClosure.complete, false);
  }
}

test('incremental cache invalidates on shared dependency, entry, config and deletion while matching clean builds', (t) => {
  const { directory, write, remove } = fixture(t);
  const cache = createIncrementalCache();
  const build = (entryName, target = 'react') => {
    const incremental = cache.compile(directory, entryName, target);
    const fresh = compileFresh(directory, entryName, target);
    assertSameBuild(incremental, fresh);
    return incremental;
  };

  const initialToggle = build('toggle.proto.ts');
  const initialBadge = build('badge.proto.ts');
  for (const result of [initialToggle, initialBadge]) {
    assert.equal(result.produced.status, 'produced');
    assert.equal(result.analysis.sourceClosure.complete, true);
    assert.match(result.analysis.sourceClosure.digest, /^[0-9a-f]{64}$/);
    assert.equal(result.analysis.sourceClosure.digest, result.produced.sourceClosure.digest);
  }
  assert.equal(
    initialToggle.analysis.sourceClosure.files.some(
      (file) => file.path === path.join(directory, 'shared-active.ts')
    ),
    true
  );
  assert.deepEqual(cache.stats, { irHits: 0, irMisses: 2, outputHits: 0, outputMisses: 2 });

  write('shared-active.ts', sharedSource({ on: 'Yes', off: 'No', prefix: '(' }));
  const editedToggle = build('toggle.proto.ts');
  const editedBadge = build('badge.proto.ts');
  assert.notEqual(
    editedToggle.analysis.sourceClosure.digest,
    initialToggle.analysis.sourceClosure.digest
  );
  assert.notEqual(
    editedBadge.analysis.sourceClosure.digest,
    initialBadge.analysis.sourceClosure.digest
  );
  assert.notEqual(editedToggle.output, initialToggle.output);
  assert.notEqual(editedBadge.output, initialBadge.output);
  // Reusing the old entries here would return stale artifacts and fail assertSameBuild.
  assert.deepEqual(cache.stats, { irHits: 0, irMisses: 4, outputHits: 0, outputMisses: 4 });

  const beforeEntryEdit = { ...cache.stats };
  write('toggle.proto.ts', toggleEntry.replace(toggleStyle, "tw('authoring-toggle-v2')"));
  const entryToggle = build('toggle.proto.ts');
  const unchangedBadge = build('badge.proto.ts');
  assert.deepEqual(
    {
      irHits: cache.stats.irHits - beforeEntryEdit.irHits,
      irMisses: cache.stats.irMisses - beforeEntryEdit.irMisses,
      outputHits: cache.stats.outputHits - beforeEntryEdit.outputHits,
      outputMisses: cache.stats.outputMisses - beforeEntryEdit.outputMisses,
    },
    { irHits: 1, irMisses: 1, outputHits: 1, outputMisses: 1 }
  );
  assert.notEqual(
    entryToggle.analysis.sourceClosure.digest,
    editedToggle.analysis.sourceClosure.digest
  );
  assert.equal(
    unchangedBadge.analysis.sourceClosure.digest,
    editedBadge.analysis.sourceClosure.digest
  );
  assert.notEqual(entryToggle.output, editedToggle.output);
  assert.equal(unchangedBadge.output, editedBadge.output);
  assert.equal(unchangedBadge.irHit, true);
  assert.equal(unchangedBadge.outputHit, true);

  const beforeConfigHash = unchangedBadge.analysis.sourceClosure.configurationHash;
  write('tsconfig.json', configSource('shared-other.ts'));
  const configuredToggle = build('toggle.proto.ts');
  const configuredBadge = build('badge.proto.ts');
  assert.notEqual(configuredToggle.analysis.sourceClosure.configurationHash, beforeConfigHash);
  assert.notEqual(
    configuredToggle.analysis.sourceClosure.digest,
    entryToggle.analysis.sourceClosure.digest
  );
  assert.notEqual(
    configuredBadge.analysis.sourceClosure.digest,
    unchangedBadge.analysis.sourceClosure.digest
  );
  assert.notEqual(configuredToggle.output, entryToggle.output);
  assert.notEqual(configuredBadge.output, unchangedBadge.output);
  const sharedResolution = (closure) =>
    closure.resolutions.find((edge) => edge.specifier === '@shared')?.resolvedPath;
  assert.equal(
    sharedResolution(configuredToggle.analysis.sourceClosure),
    path.join(directory, 'shared-other.ts')
  );
  assert.equal(
    sharedResolution(configuredBadge.analysis.sourceClosure),
    path.join(directory, 'shared-other.ts')
  );
  assert.equal(
    configuredToggle.analysis.sourceClosure.files.some(
      (file) => file.path === path.join(directory, 'shared-active.ts')
    ),
    false,
    'the previous helper is outside the new closure'
  );

  const beforeTargets = { ...cache.stats };
  const reactReuse = build('toggle.proto.ts');
  const vue3 = build('toggle.proto.ts', 'vue3');
  const web = build('toggle.proto.ts', 'web-components');
  assert.equal(reactReuse.irHit, true);
  assert.equal(reactReuse.outputHit, true);
  assert.equal(vue3.irHit, true);
  assert.equal(vue3.outputHit, false);
  assert.equal(web.irHit, true);
  assert.equal(web.outputHit, false);
  assert.deepEqual(
    {
      irHits: cache.stats.irHits - beforeTargets.irHits,
      irMisses: cache.stats.irMisses - beforeTargets.irMisses,
      outputHits: cache.stats.outputHits - beforeTargets.outputHits,
      outputMisses: cache.stats.outputMisses - beforeTargets.outputMisses,
    },
    { irHits: 3, irMisses: 0, outputHits: 1, outputMisses: 2 }
  );
  assert.equal(vue3.analysis.sourceClosure.digest, reactReuse.analysis.sourceClosure.digest);
  assert.notEqual(
    vue3.analysis.analysisConfigurationHash,
    reactReuse.analysis.analysisConfigurationHash
  );
  assert.notEqual(vue3.output, reactReuse.output);
  assert.notEqual(web.output, reactReuse.output);

  remove('shared-other.ts');
  const missingToggle = build('toggle.proto.ts');
  const missingBadge = build('badge.proto.ts');
  assert.equal(missingToggle.produced.status, 'unavailable');
  assert.equal(missingBadge.produced.status, 'unavailable');
  assert.notEqual(
    missingToggle.analysis.sourceClosure.digest,
    configuredToggle.analysis.sourceClosure.digest
  );
  assert.notEqual(
    missingBadge.analysis.sourceClosure.digest,
    configuredBadge.analysis.sourceClosure.digest
  );
  for (const result of [missingToggle, missingBadge]) {
    assert.equal(result.analysis.sourceClosure.complete, false);
    assert.ok(result.analysis.sourceClosure.missing.some((item) => item.specifier === '@shared'));
    assert.equal(result.output, undefined);
  }
});

test('cached ComponentIR and target artifacts stay byte-identical across target order, reuse and checkout paths', (t) => {
  const firstFixture = fixture(t);
  const secondFixture = fixture(t);
  const fresh = compileFresh(firstFixture.directory, 'toggle.proto.ts', 'react');
  assert.equal(fresh.produced.status, 'produced');
  const component = fresh.produced.component;
  const snapshot = JSON.stringify(component);
  const order = ['react', 'vue3', 'vue2', 'web-components'];
  const outputs = Object.fromEntries(order.map((target) => [target, emitters[target](component)]));
  assert.equal(
    JSON.stringify(component),
    snapshot,
    'target emission must not mutate cached ComponentIR'
  );
  assert.equal(
    new Set(Object.values(outputs)).size,
    order.length,
    'each target emits its own artifact'
  );
  for (const target of [...order].reverse())
    assert.equal(emitters[target](component), outputs[target]);
  const otherCheckout = compileFresh(secondFixture.directory, 'toggle.proto.ts', 'react');
  assert.equal(otherCheckout.produced.status, 'produced');
  for (const target of order)
    assert.equal(
      emitters[target](otherCheckout.produced.component),
      outputs[target],
      `${target}: artifact must not depend on the checkout directory`
    );

  const cache = createIncrementalCache();
  const initial = cache.compile(firstFixture.directory, 'toggle.proto.ts', 'react');
  const cachedVue = cache.compile(firstFixture.directory, 'toggle.proto.ts', 'vue3');
  const cachedVueAgain = cache.compile(firstFixture.directory, 'toggle.proto.ts', 'vue3');
  assert.equal(initial.output, outputs.react);
  assert.equal(cachedVue.output, outputs.vue3);
  assert.equal(cachedVueAgain.output, outputs.vue3);
  assert.deepEqual(cache.stats, { irHits: 2, irMisses: 1, outputHits: 1, outputMisses: 2 });
  const rebuilt = compileFresh(firstFixture.directory, 'toggle.proto.ts', 'vue3');
  assertSameBuild(cachedVueAgain, rebuilt);
});

const sharedEntry = path.join(repoRoot, 'shared-declarations.proto.ts');
const sharedText = `${authoringImport}
export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'shared', setup: () => (view) => view.el('div', {}, []) });`;
const openShared = ({ files = {}, options = {} } = {}) =>
  createProtoProgram({
    rootNames: [
      sharedEntry,
      ...Object.keys(files).filter((file) => file !== AUTHORING_DECLARATIONS),
    ],
    currentDirectory: repoRoot,
    sourceOverrides: { [sharedEntry]: sharedText, ...files },
    compilerOptions: {
      paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] },
      ...options,
    },
  });
const declarations = (program) => program.getSourceFile(AUTHORING_DECLARATIONS);
const codes = (program) => analyzeProtoProgram(program).diagnostics.map((d) => d.code);

test('one target cannot mutate the diagnostics, closure or eligibility of another', () => {
  const invalid = path.join(repoRoot, 'invalid-condition.ts');
  const program = openShared({ files: { [invalid]: 'export {}; if (1) {}' } });
  const react = analyzeProtoProgram(program, { target: 'react' });
  const diagnostic = react.diagnostics.find((d) => d.code === 'PUI_BOOL_CONDITION');
  assert.ok(diagnostic?.location);
  assert.throws(() => {
    diagnostic.location.line = 99;
  }, TypeError);
  assert.throws(() => {
    react.sourceClosure.rootNames.pop();
  }, TypeError);
  assert.throws(() => {
    react.targets.gpui.compilable = true;
  }, TypeError);

  const gpui = analyzeProtoProgram(program, { target: 'gpui' });
  assert.equal(gpui.diagnostics.find((d) => d.code === 'PUI_BOOL_CONDITION').location.line, 1);
  assert.deepEqual(gpui.sourceClosure.rootNames, [invalid, sharedEntry].sort());
  assert.deepEqual(gpui.targets.gpui, { compilable: false, reason: 'source-invalid' });
  assert.notEqual(gpui.analysisConfigurationHash, react.analysisConfigurationHash);
});

test('Programs share a parsed compiler declaration only for the same text and parse options', () => {
  const first = openShared();
  assert.deepEqual(codes(first), []);
  assert.equal(declarations(openShared()), declarations(first), 'one parse serves both');

  const text = readFileSync(AUTHORING_DECLARATIONS, 'utf8');
  const edited = openShared({
    files: { [AUTHORING_DECLARATIONS]: `${text}\nexport declare const broken: MissingType;\n` },
  });
  assert.match(declarations(edited).text, /broken: MissingType/);
  assert.notDeepEqual(codes(edited), [], 'the edited declaration is checked');
  const restored = openShared();
  assert.equal(declarations(restored).text, text);
  assert.deepEqual(codes(restored), []);

  const older = openShared({ options: { target: ts.ScriptTarget.ES2020 } });
  assert.notEqual(declarations(older), declarations(first), 'another target parses again');

  // Seventeen other option sets push the first parse out of the bounded cache.
  const targets = [2, 3, 4, 5, 6, 8, 9, 10, 11];
  for (const target of targets)
    for (const moduleDetection of [ts.ModuleDetectionKind.Force, ts.ModuleDetectionKind.Legacy])
      openShared({ options: { target, moduleDetection } });
  assert.notEqual(declarations(openShared()), declarations(first), 'the cache is bounded');
});

test('a source that reaches into the compiler declarations has them checked again', () => {
  const duplicate = 'type Awaited<T> = T;';
  for (const [name, text] of [
    ['module', `export {}; declare global { ${duplicate} }`],
    ['script', duplicate],
  ]) {
    const file = path.join(repoRoot, `ambient-${name}.ts`);
    const found = analyzeProtoProgram(openShared({ files: { [file]: text } })).diagnostics;
    assert.ok(
      found.some((d) => /proto\.d\.ts/.test(JSON.stringify(d)) && /Awaited/.test(d.message)),
      `${name}: ${JSON.stringify(found)}`
    );
  }
});

test('the compiler declarations are clean on their own under every target and module kind', () => {
  const dirty = (options, files) => {
    const program = openShared({ options, files });
    return program
      .getSourceFiles()
      .filter((file) => file.fileName.includes('/compiler/prelude/'))
      .flatMap((file) => program.getSemanticDiagnostics(file).map((d) => d.code));
  };
  const values = (kind) => Object.values(kind).filter((value) => typeof value === 'number');
  const { Classic, ...resolutions } = ts.ModuleResolutionKind;
  const sets = [
    ...values(ts.ScriptTarget)
      .filter((t) => t !== ts.ScriptTarget.JSON)
      .map((target) => ({ target })),
    ...values(ts.ModuleKind).map((module) => ({ module })),
    ...values(resolutions).map((moduleResolution) => ({ moduleResolution })),
  ];
  for (const options of sets) assert.deepEqual(dirty(options), [], JSON.stringify(options));
  const text = readFileSync(AUTHORING_DECLARATIONS, 'utf8');
  const broken = `${text}\nexport declare const broken: MissingType;\n`;
  assert.notDeepEqual(dirty({}, { [AUTHORING_DECLARATIONS]: broken }), [], 'control');
});

// --- Program setup cache equivalence & invalidation tests ---

const multiLeafName = 'helper-leaf.ts';
const multiMidName = 'helper-mid.ts';
const multiEntryName = 'entry.proto.ts';

function multiLeafText(marker) {
  return `export function leafTag(value: string): string { return value + ${JSON.stringify(marker)}; }\n`;
}
function multiMidText() {
  return `import { leafTag } from './helper-leaf';\nexport function midTag(value: string): string { return leafTag(value); }\n`;
}
function multiEntryText() {
  return badgeSource
    .replace(authoringImport, `${authoringImport}\nimport { midTag } from './helper-mid';`)
    .replace(badgeRead, 'midTag(renderer.get(props.label))');
}

function multiFixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-setup-cache-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const write = (name, contents) => writeFileSync(path.join(directory, name), contents);
  write(multiEntryName, multiEntryText());
  write(multiMidName, multiMidText());
  write(multiLeafName, multiLeafText('leaf-marker-one'));
  write('tsconfig.json', JSON.stringify({ files: [multiEntryName] }, null, 2));
  return { directory, write };
}

function runMultiProgram(directory, extra = {}) {
  const entry = path.join(directory, multiEntryName);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: directory,
    project: path.join(directory, 'tsconfig.json'),
    ...extra,
  });
  const analysis = analyzeProtoProgram(program, { target: 'react' });
  const produced = produceComponentIR(program, {
    fileName: entry,
    exportName: 'default',
    publicName: 'AuthoringBadge',
  });
  return {
    closure: analysis.sourceClosure,
    diagnostics: analysis.diagnostics,
    sourceValid: analysis.sourceValid,
    producedStatus: produced.status,
    componentJson: produced.status === 'produced' ? JSON.stringify(produced.component) : null,
    output: produced.status === 'produced' ? emitReact(produced.component) : undefined,
  };
}

function churnOtherPrograms(t) {
  // Unrelated programs with varying targets and path maps exercise shared caches between calls.
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-setup-churn-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const entry = path.join(directory, 'other.proto.ts');
  writeFileSync(entry, badgeSource);
  writeFileSync(
    path.join(directory, 'tsconfig.json'),
    JSON.stringify({ files: ['other.proto.ts'] })
  );
  for (const target of [ts.ScriptTarget.ES2020, ts.ScriptTarget.ES2021, ts.ScriptTarget.ESNext]) {
    createProtoProgram({
      rootNames: [entry],
      currentDirectory: directory,
      compilerOptions: {
        target,
        paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] },
        pathsBasePath: directory,
      },
    });
  }
}

test('repeated program setup keeps full closure, probes, resolutions and diagnostics deep-equal', (t) => {
  const { directory } = multiFixture(t);
  const first = runMultiProgram(directory);
  assert.equal(first.producedStatus, 'produced');
  assert.equal(first.closure.complete, true);
  assert.deepEqual(first.closure.missing, []);
  assert.ok(first.closure.resolutionProbes.length > 0);
  assert.ok(first.closure.resolutions.length > 0);
  for (const name of [multiEntryName, multiMidName, multiLeafName]) {
    assert.ok(
      first.closure.files.some((file) => file.path === path.join(directory, name)),
      name
    );
  }

  for (let round = 0; round < 5; round++) {
    churnOtherPrograms(t);
    const next = runMultiProgram(directory);
    assert.deepEqual(next.closure, first.closure, `closure mismatch on round ${round}`);
    assert.deepEqual(next.diagnostics, first.diagnostics, `diagnostics mismatch on round ${round}`);
    assert.equal(next.sourceValid, first.sourceValid);
    assert.equal(next.producedStatus, first.producedStatus);
    assert.equal(next.componentJson, first.componentJson);
    assert.equal(next.output, first.output);
  }
});

test('editing a transitive helper or overriding it updates closure hashes and never leaks stale data', (t) => {
  const { directory, write } = multiFixture(t);
  const leafPath = path.join(directory, multiLeafName);
  const leafEntry = (closure) => closure.files.find((file) => file.path === leafPath);
  const sha256Hex = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

  const initial = runMultiProgram(directory);
  assert.equal(initial.closure.complete, true);
  assert.equal(leafEntry(initial.closure).sha256, sha256Hex(multiLeafText('leaf-marker-one')));

  const editedText = multiLeafText('leaf-marker-two-longer');
  write(multiLeafName, editedText);
  const edited = runMultiProgram(directory);
  assert.equal(edited.producedStatus, 'produced');
  assert.equal(leafEntry(edited.closure).sha256, sha256Hex(editedText));
  assert.equal(leafEntry(edited.closure).byteLength, Buffer.byteLength(editedText));
  assert.equal(leafEntry(edited.closure).sourceKind, 'disk');
  assert.notEqual(leafEntry(edited.closure).byteLength, leafEntry(initial.closure).byteLength);
  assert.notEqual(edited.closure.digest, initial.closure.digest);

  const overrideText = multiLeafText('override-marker-distinct');
  const overridden = runMultiProgram(directory, {
    sourceOverrides: { [leafPath]: overrideText },
  });
  assert.equal(leafEntry(overridden.closure).sha256, sha256Hex(overrideText));
  assert.equal(leafEntry(overridden.closure).byteLength, Buffer.byteLength(overrideText));
  assert.equal(leafEntry(overridden.closure).sourceKind, 'override');
  assert.notEqual(overridden.closure.digest, edited.closure.digest);

  const restored = runMultiProgram(directory);
  assert.equal(leafEntry(restored.closure).sourceKind, 'disk');
  assert.equal(leafEntry(restored.closure).sha256, sha256Hex(editedText));
  assert.deepEqual(restored.closure, edited.closure);
  assert.equal(restored.output, edited.output);
});

test('different paths mappings for @proto.ui/core/authoring never cross-contaminate programs', (t) => {
  const dirA = multiFixture(t);
  const dirB = multiFixture(t);
  const brokenDeclaration = 'export declare const tw: (value: string) => string;\n';
  writeFileSync(path.join(dirA.directory, 'broken-authoring.d.ts'), brokenDeclaration);
  writeFileSync(path.join(dirB.directory, 'broken-authoring.d.ts'), brokenDeclaration);

  const optionsFor = (directory, mode) =>
    mode === 'clean'
      ? {
          paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] },
          pathsBasePath: directory,
        }
      : {
          paths: { '@proto.ui/core/authoring': ['./broken-authoring.d.ts'] },
          pathsBasePath: directory,
        };

  const runMode = (directory, mode) => {
    const result = runMultiProgram(directory, { compilerOptions: optionsFor(directory, mode) });
    if (mode === 'clean') {
      assert.equal(result.closure.complete, true);
      assert.equal(result.sourceValid, true, JSON.stringify(result.diagnostics));
      assert.equal(result.producedStatus, 'produced');
      assert.ok(result.output.length > 0);
      assert.ok(
        result.closure.files.some(
          (file) => path.resolve(file.path) === path.resolve(AUTHORING_DECLARATIONS)
        )
      );
      assert.ok(!result.closure.files.some((file) => file.path.endsWith('broken-authoring.d.ts')));
    } else {
      assert.equal(result.closure.complete, true, JSON.stringify(result.closure.missing));
      assert.equal(result.sourceValid, false, JSON.stringify(result.diagnostics));
      assert.equal(result.producedStatus, 'unavailable');
      assert.ok(
        result.diagnostics.some(
          (d) => d.category === 'source-invalid' && d.message.includes('definePrototype')
        ),
        JSON.stringify(result.diagnostics)
      );
      assert.ok(
        result.closure.files.some((file) => file.path.endsWith(`${path.sep}broken-authoring.d.ts`))
      );
      assert.ok(
        !result.closure.files.some(
          (file) => path.resolve(file.path) === path.resolve(AUTHORING_DECLARATIONS)
        )
      );
    }
    return result;
  };

  const sequenceA = ['clean', 'broken', 'clean', 'broken'].map((mode) => ({
    mode,
    result: runMode(dirA.directory, mode),
  }));
  const sequenceB = ['broken', 'clean', 'broken', 'clean'].map((mode) => ({
    mode,
    result: runMode(dirB.directory, mode),
  }));

  const normalize = (value, directory) =>
    JSON.parse(JSON.stringify(value).split(directory).join('<FIXTURE>'));

  for (const mode of ['clean', 'broken']) {
    const fromA = sequenceA.filter((item) => item.mode === mode).map((item) => item.result);
    const fromB = sequenceB.filter((item) => item.mode === mode).map((item) => item.result);
    // Normalize directory-specific paths and pathsBasePath before comparing across checkouts.
    const refA = fromA[0];
    const refClosureA = normalize(refA.closure, dirA.directory);
    const refDiagA = normalize(refA.diagnostics, dirA.directory);
    for (const result of fromA) {
      assert.deepEqual(normalize(result.closure, dirA.directory), refClosureA);
      assert.deepEqual(normalize(result.diagnostics, dirA.directory), refDiagA);
      assert.equal(result.output, refA.output);
    }
    for (const result of fromB) {
      const closureB = normalize(result.closure, dirB.directory);
      // Hashes bind configuration (which embeds currentDirectory/pathsBasePath); compare fields directly.
      assert.deepEqual(
        {
          algorithm: closureB.algorithm,
          complete: closureB.complete,
          rootNames: closureB.rootNames,
          projectFile: closureB.projectFile,
          files: closureB.files,
          resolutionFiles: closureB.resolutionFiles,
          resolutions: closureB.resolutions,
          resolutionProbes: closureB.resolutionProbes,
          missing: closureB.missing,
        },
        {
          algorithm: refClosureA.algorithm,
          complete: refClosureA.complete,
          rootNames: refClosureA.rootNames,
          projectFile: refClosureA.projectFile,
          files: refClosureA.files,
          resolutionFiles: refClosureA.resolutionFiles,
          resolutions: refClosureA.resolutions,
          resolutionProbes: refClosureA.resolutionProbes,
          missing: refClosureA.missing,
        }
      );
      assert.deepEqual(normalize(result.diagnostics, dirB.directory), refDiagA);
      assert.equal(result.output, refA.output);
    }
  }
});

test('five program setups on a multi-module component emit byte-identical output to single-pass emission', (t) => {
  const { directory } = multiFixture(t);
  const direct = runMultiProgram(directory);
  assert.equal(direct.producedStatus, 'produced');
  for (let iteration = 0; iteration < 5; iteration++) {
    churnOtherPrograms(t);
    const current = runMultiProgram(directory);
    assert.equal(current.producedStatus, 'produced');
    assert.equal(current.output, direct.output, `iteration ${iteration} emitted bytes differ`);
    assert.equal(current.componentJson, direct.componentJson);
    assert.equal(current.closure.digest, direct.closure.digest);
    assert.deepEqual(current.diagnostics, direct.diagnostics);
  }
});

test('missing relative import reports identical missing entries, probes and diagnostics repeatedly', (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-missing-probe-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const entry = path.join(directory, 'entry.proto.ts');
  writeFileSync(
    entry,
    badgeSource.replace(
      authoringImport,
      `${authoringImport}\nimport { absent } from './does-not-exist';\nvoid absent;`
    )
  );
  writeFileSync(
    path.join(directory, 'tsconfig.json'),
    JSON.stringify({ files: ['entry.proto.ts'] })
  );

  const runOnce = () => {
    const program = createProtoProgram({
      rootNames: [entry],
      currentDirectory: directory,
      project: path.join(directory, 'tsconfig.json'),
    });
    const analysis = analyzeProtoProgram(program, { target: 'react' });
    const produced = produceComponentIR(program, {
      fileName: entry,
      exportName: 'default',
      publicName: 'AuthoringBadge',
    });
    return {
      closure: analysis.sourceClosure,
      diagnostics: analysis.diagnostics,
      producedStatus: produced.status,
    };
  };

  const first = runOnce();
  assert.equal(first.closure.complete, false);
  assert.ok(
    first.closure.missing.some(
      (item) => item.specifier === './does-not-exist' && item.reason === 'Unresolved module.'
    ),
    JSON.stringify(first.closure.missing)
  );
  assert.ok(
    first.closure.resolutions.some(
      (edge) =>
        edge.specifier === './does-not-exist' &&
        edge.resolvedPath === null &&
        edge.resolutionMode === 'import'
    )
  );
  assert.ok(
    first.closure.resolutionProbes.some(
      (probe) => probe.exists === false && path.basename(probe.path).startsWith('does-not-exist')
    ),
    JSON.stringify(first.closure.resolutionProbes)
  );
  assert.ok(
    first.diagnostics.some(
      (d) => d.category === 'compiler-missing' && d.message.includes('does-not-exist')
    ),
    JSON.stringify(first.diagnostics)
  );

  for (let round = 0; round < 3; round++) {
    churnOtherPrograms(t);
    const next = runOnce();
    assert.deepEqual(next.closure, first.closure);
    assert.deepEqual(next.diagnostics, first.diagnostics);
    assert.equal(next.producedStatus, first.producedStatus);
  }
});

function runPrototypeAt(directory, entryName, publicName, extra = {}) {
  const entry = path.join(directory, entryName);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: directory,
    project: path.join(directory, 'tsconfig.json'),
    ...extra,
  });
  const analysis = analyzeProtoProgram(program, { target: 'react' });
  const produced = produceComponentIR(program, {
    fileName: entry,
    exportName: 'default',
    publicName,
  });
  const output = produced.status === 'produced' ? emitReact(produced.component) : undefined;
  return {
    closureDigest: analysis.sourceClosure.digest,
    analysisDiagnosticsJson: JSON.stringify(analysis.diagnostics),
    producedStatus: produced.status,
    producedDiagnosticsJson: JSON.stringify(produced.diagnostics),
    componentJson: produced.status === 'produced' ? JSON.stringify(produced.component) : null,
    output,
    outputSha256: output === undefined ? null : sha256HexLocal(output),
  };
}

const sha256HexLocal = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

test('on-demand setup modules emit byte-identical warm output and isolate alternating components', (t) => {
  const { directory, write } = multiFixture(t);
  write(
    'labels-a.ts',
    `import { innerTag } from './inner-a';\nexport function labelOf(value: string): string { return innerTag(value) + 'A'; }\n`
  );
  write(
    'inner-a.ts',
    `export function innerTag(value: string): string { return 'alpha:' + value; }\n`
  );
  write(
    'labels-b.ts',
    `import { innerTag } from './inner-b';\nexport function labelOf(value: string): string { return innerTag(value) + 'B'; }\n`
  );
  write(
    'inner-b.ts',
    `export function innerTag(value: string): string { return 'beta:' + value; }\n`
  );
  write(
    'stateful.ts',
    `export function makePrefix(text: string): (value: string) => string {\n  return (value: string) => text + ':' + value;\n}\nconst labelPrefix = makePrefix('shared');\nexport function addTokens(value: string): string { return labelPrefix(value); }\n`
  );
  const makeEntry = (mod, extraImport = '') =>
    badgeSource
      .replace(
        authoringImport,
        `${authoringImport}\nimport { labelOf } from './${mod}';\n${extraImport}`
      )
      .replace(badgeRead, 'labelOf(renderer.get(props.label))');
  write('alpha.proto.ts', makeEntry('labels-a'));
  write('beta.proto.ts', makeEntry('labels-b'));
  write(
    'counter.proto.ts',
    badgeSource
      .replace(authoringImport, `${authoringImport}\nimport { addTokens } from './stateful';`)
      .replace(badgeRead, 'addTokens(renderer.get(props.label))')
  );
  write(
    'tsconfig.json',
    JSON.stringify({ files: ['alpha.proto.ts', 'beta.proto.ts', 'counter.proto.ts'] }, null, 2)
  );

  const a0 = runPrototypeAt(directory, 'alpha.proto.ts', 'Alpha');
  const b0 = runPrototypeAt(directory, 'beta.proto.ts', 'Beta');
  const c0 = runPrototypeAt(directory, 'counter.proto.ts', 'Counter');
  assert.equal(a0.producedStatus, 'produced');
  assert.equal(b0.producedStatus, 'produced');
  assert.equal(c0.producedStatus, 'produced');
  assert.notEqual(a0.outputSha256, b0.outputSha256);
  assert.ok(c0.componentJson.includes('shared'));

  for (let round = 0; round < 4; round++) {
    churnOtherPrograms(t);
    const seq = [
      ['alpha.proto.ts', 'Alpha', a0],
      ['beta.proto.ts', 'Beta', b0],
      ['alpha.proto.ts', 'Alpha', a0],
      ['counter.proto.ts', 'Counter', c0],
      ['beta.proto.ts', 'Beta', b0],
    ];
    for (const [file, publicName, expected] of seq) {
      const next = runPrototypeAt(directory, file, publicName);
      assert.deepEqual(next, expected, `${file} drifted on round ${round}`);
    }
  }
});

test('editing deep transitive helpers and source overrides never reuse stale setup modules', (t) => {
  const { directory, write } = multiFixture(t);
  write(
    'level-one.ts',
    `import { deepValue } from './level-two';\nexport function tag(value: string): string { return deepValue(value); }\n`
  );
  write(
    'level-two.ts',
    `export function deepValue(value: string): string { return value + '|deep-one'; }\n`
  );
  const entryText = badgeSource
    .replace(authoringImport, `${authoringImport}\nimport { tag } from './level-one';`)
    .replace(badgeRead, 'tag(renderer.get(props.label))');
  write('entry.proto.ts', entryText);
  write('tsconfig.json', JSON.stringify({ files: ['entry.proto.ts'] }, null, 2));

  const base = runPrototypeAt(directory, 'entry.proto.ts', 'DeepProbe');
  assert.equal(base.producedStatus, 'produced');
  assert.ok(base.componentJson.includes('deep-one'), base.componentJson);

  const twoPath = path.join(directory, 'level-two.ts');
  write(
    'level-two.ts',
    `export function deepValue(value: string): string { return value + '|deep-two'; }\n`
  );
  const edited = runPrototypeAt(directory, 'entry.proto.ts', 'DeepProbe');
  assert.equal(edited.producedStatus, 'produced');
  assert.ok(edited.componentJson.includes('deep-two'), edited.componentJson);
  assert.ok(!edited.componentJson.includes('deep-one'));
  assert.notEqual(edited.outputSha256, base.outputSha256);
  assert.notEqual(edited.closureDigest, base.closureDigest);

  const overrideLeaf = path.join(directory, 'level-one.ts');
  const overrideText = `export function tag(value: string): string { return value + '|override-only'; }\n`;
  const overridden = runPrototypeAt(directory, 'entry.proto.ts', 'DeepProbe', {
    sourceOverrides: { [overrideLeaf]: overrideText },
  });
  assert.equal(overridden.producedStatus, 'produced');
  assert.ok(overridden.componentJson.includes('override-only'), overridden.componentJson);

  const backToDisk = runPrototypeAt(directory, 'entry.proto.ts', 'DeepProbe');
  assert.deepEqual(backToDisk, edited);
  assert.equal(readFileSync(twoPath, 'utf8').includes('deep-two'), true);

  write(
    'entry.proto.ts',
    entryText.replace('tag(renderer.get(props.label))', "tag(renderer.get(props.label)) + '!'")
  );
  const entryEdited = runPrototypeAt(directory, 'entry.proto.ts', 'DeepProbe');
  assert.equal(entryEdited.producedStatus, 'produced');
  assert.notEqual(entryEdited.outputSha256, edited.outputSha256);
});

test('getter refusals in executed and never-loaded imported modules stay identical warm and cold', (t) => {
  const { directory, write } = multiFixture(t);
  write(
    'getter-helper.ts',
    `export type G = { value: string };\nexport const boxed = { get value(): string { return 'boxed'; } };\n`
  );
  const executedEntry = badgeSource
    .replace(authoringImport, `${authoringImport}\nimport { boxed } from './getter-helper';`)
    .replace(badgeRead, 'boxed.value + renderer.get(props.label)');
  const typeOnlyEntry = badgeSource
    .replace(
      authoringImport,
      `${authoringImport}\nimport type { G } from './getter-helper';\nexport type { G } from './getter-helper';`
    )
    .replace('ButtonProps', 'ButtonProps & Partial<G>');
  write('executed-getter.proto.ts', executedEntry.replace('ButtonProps', 'ButtonProps'));
  write('type-only-getter.proto.ts', typeOnlyEntry);
  write(
    'tsconfig.json',
    JSON.stringify({ files: ['executed-getter.proto.ts', 'type-only-getter.proto.ts'] }, null, 2)
  );

  const coldExecuted = runPrototypeAt(directory, 'executed-getter.proto.ts', 'ExecGetter');
  assert.equal(coldExecuted.producedStatus, 'unavailable');
  assert.ok(
    coldExecuted.producedDiagnosticsJson.includes('getter'),
    coldExecuted.producedDiagnosticsJson
  );

  const coldTypeOnly = runPrototypeAt(directory, 'type-only-getter.proto.ts', 'TypeGetter');
  assert.equal(coldTypeOnly.producedStatus, 'unavailable');
  assert.ok(
    coldTypeOnly.producedDiagnosticsJson.includes('getter'),
    coldTypeOnly.producedDiagnosticsJson
  );

  for (let round = 0; round < 3; round++) {
    churnOtherPrograms(t);
    assert.deepEqual(
      runPrototypeAt(directory, 'type-only-getter.proto.ts', 'TypeGetter'),
      coldTypeOnly
    );
    assert.deepEqual(
      runPrototypeAt(directory, 'executed-getter.proto.ts', 'ExecGetter'),
      coldExecuted
    );
  }
});

test('modules with top-level throws execute only when value-required and stay deterministic', (t) => {
  const { directory, write } = multiFixture(t);
  write(
    'throws-at-init.ts',
    `throw new Error('top-level-boom-marker');\nexport type Marker = { tag: string };\nexport const value = 'never-read';\n`
  );
  const valueImportEntry = badgeSource
    .replace(authoringImport, `${authoringImport}\nimport { value } from './throws-at-init';`)
    .replace(badgeRead, `value + renderer.get(props.label)`);
  const typeImportEntry = badgeSource.replace(
    authoringImport,
    `${authoringImport}\nimport type { Marker } from './throws-at-init';`
  );
  write('value-throw.proto.ts', valueImportEntry);
  write('type-throw.proto.ts', typeImportEntry);
  write(
    'tsconfig.json',
    JSON.stringify({ files: ['value-throw.proto.ts', 'type-throw.proto.ts'] }, null, 2)
  );

  const coldValue = runPrototypeAt(directory, 'value-throw.proto.ts', 'ValueThrow');
  assert.equal(coldValue.producedStatus, 'unavailable');
  assert.ok(
    coldValue.producedDiagnosticsJson.includes('top-level-boom-marker'),
    coldValue.producedDiagnosticsJson
  );

  const coldType = runPrototypeAt(directory, 'type-throw.proto.ts', 'TypeThrow');
  assert.equal(coldType.producedStatus, 'produced');

  for (let round = 0; round < 3; round++) {
    churnOtherPrograms(t);
    assert.deepEqual(runPrototypeAt(directory, 'type-throw.proto.ts', 'TypeThrow'), coldType);
    assert.deepEqual(runPrototypeAt(directory, 'value-throw.proto.ts', 'ValueThrow'), coldValue);
  }
});

test('circular local imports in setup preserve lazy exports, cycle refusals and fresh runs', (t) => {
  const { directory, write } = multiFixture(t);
  write(
    'cycle-ok-a.ts',
    `import { suffixB } from './cycle-ok-b';\nexport const prefixA = 'A';\nexport function fullA(value: string): string { return value + prefixA + suffixB(); }\n`
  );
  write(
    'cycle-ok-b.ts',
    `import { prefixA } from './cycle-ok-a';\nexport function suffixB(): string { return 'B' + prefixA; }\n`
  );
  const okEntry = badgeSource
    .replace(authoringImport, `${authoringImport}\nimport { fullA } from './cycle-ok-a';`)
    .replace(badgeRead, 'fullA(renderer.get(props.label))');
  write('cycle-ok.proto.ts', okEntry);

  write(
    'cycle-tdz-a.ts',
    `import { earlyB } from './cycle-tdz-b';\nexport const earlyA = 'A' + earlyB;\nexport function tagLabel(a: string, b: string): string { return a + b; }\n`
  );
  write(
    'cycle-tdz-b.ts',
    `import { earlyA } from './cycle-tdz-a';\nexport const earlyB = earlyA + 'B';\n`
  );
  const tdzEntry = badgeSource
    .replace(authoringImport, `${authoringImport}\nimport { earlyA } from './cycle-tdz-a';`)
    .replace(badgeRead, 'tagLabel(earlyA, renderer.get(props.label))');
  write('cycle-tdz.proto.ts', tdzEntry);
  write(
    'tsconfig.json',
    JSON.stringify({ files: ['cycle-ok.proto.ts', 'cycle-tdz.proto.ts'] }, null, 2)
  );

  const okFirst = runPrototypeAt(directory, 'cycle-ok.proto.ts', 'CycleOk');
  assert.equal(okFirst.producedStatus, 'produced');
  const tdzFirst = runPrototypeAt(directory, 'cycle-tdz.proto.ts', 'CycleTdz');
  assert.equal(tdzFirst.producedStatus, 'unavailable');
  assert.ok(
    tdzFirst.producedDiagnosticsJson.includes('import cycle') ||
      tdzFirst.producedDiagnosticsJson.includes('cycle'),
    tdzFirst.producedDiagnosticsJson
  );

  for (let round = 0; round < 3; round++) {
    churnOtherPrograms(t);
    assert.deepEqual(runPrototypeAt(directory, 'cycle-ok.proto.ts', 'CycleOk'), okFirst);
    assert.deepEqual(runPrototypeAt(directory, 'cycle-tdz.proto.ts', 'CycleTdz'), tdzFirst);
  }
});
