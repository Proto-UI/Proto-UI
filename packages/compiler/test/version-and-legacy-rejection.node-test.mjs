// The compiler refuses what it does not support: foreign IR versions, 0.3 authoring and bad CLI
// requests. A refused CLI request leaves an existing output file untouched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';
import { COMPILER_STATUS } from '../src/index.ts';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
import { supportsEarlierReact } from '../src/targets/react.ts';

const cliEntry = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));

function createTempProject(t, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'proto-rejection-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  const tsconfigPath = path.join(dir, 'tsconfig.json');
  if (!existsSync(tsconfigPath)) {
    writeFileSync(
      tsconfigPath,
      JSON.stringify(
        {
          compilerOptions: {
            paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] },
          },
        },
        null,
        2
      ),
      'utf8'
    );
  }
  return { dir, tsconfigPath };
}

function produceFromFile(entryFile, projectDir, tsconfigPath, exportName, publicName) {
  const program = createProtoProgram({
    rootNames: [entryFile],
    currentDirectory: projectDir,
    project: tsconfigPath,
  });
  const result = produceComponentIR(program, { fileName: entryFile, exportName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return { program, result };
}

test('IR validator rejects unknown/unsupported version envelopes and malformed shapes fail-closed', (t) => {
  const { dir, tsconfigPath } = createTempProject(t, {
    'valid.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'version-check',
  setup() {
    return (r) => r.el('span', {}, ['ok']);
  },
});
`,
  });
  const entry = path.join(dir, 'valid.proto.ts');
  const { program, result } = produceFromFile(entry, dir, tsconfigPath, 'default', 'VersionCheck');
  const validIR = result.component;

  assert.equal(validIR.version, 6);
  assert.doesNotThrow(() => validateComponent(validIR));

  // Analysis envelope and static compiler status version invariants.
  const analysis = analyzeProtoProgram(program, { target: 'react' });
  assert.equal(analysis.schemaVersion, 1);
  assert.equal(analysis.languageVersion, '0.4');
  assert.equal(analysis.ruleSetVersion, '0.4.0');
  assert.equal(analysis.compilerVersion, '0.4.0');
  assert.equal(COMPILER_STATUS.frontend.languageVersion, '0.4');
  assert.equal(COMPILER_STATUS.legacyImplementation, 'retired');

  // Historical / future / non-integer IR versions must fail closed with ComponentIRDiagnostic.
  for (const badVersion of [0, 1, 5, 7, '6', null, undefined, Number.NaN]) {
    assert.throws(
      () => validateComponent({ ...validIR, version: badVersion }),
      (err) => {
        assert.ok(
          err instanceof ComponentIRDiagnostic,
          `expected ComponentIRDiagnostic for ${String(badVersion)}`
        );
        assert.equal(err.code, 'ir-shape');
        assert.equal(err.category, 'invalid-ir');
        assert.match(err.message, /Unsupported IR version/);
        return true;
      }
    );
  }

  // Malformed root envelopes must fail closed instead of coercing defaults.
  for (const malformed of [
    null,
    [],
    { ...validIR, types: null },
    { ...validIR, keys: 'bad' },
    { ...validIR, externs: {} },
    { ...validIR, components: null },
    { ...validIR, view: null },
  ]) {
    assert.throws(
      () => validateComponent(malformed),
      (err) => {
        assert.ok(err instanceof ComponentIRDiagnostic);
        assert.equal(err.code, 'ir-shape');
        assert.equal(err.category, 'invalid-ir');
        return true;
      }
    );
  }
});

test('legacy 0.3 authoring patterns, ambient globals, and non-authoring hooks fail closed with located diagnostics', (t) => {
  const cases = [
    {
      name: 'importing @proto.ui/core 0.3 runtime APIs directly in closed-world .proto.ts',
      source: `import { definePrototype } from '@proto.ui/core';
export default definePrototype({
  name: 'legacy-import',
  setup(def) {
    const on = def.state.bool('on', false);
    def.expose.state('on', on);
    return (r) => r.slot();
  },
});
`,
    },
    {
      name: 'ambient DOM global access (window/document)',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'dom-global',
  setup(def) {
    const label = def.state.define<string>('label', { initialize: () => window.document.title });
    def.expose.state('label', label);
    return (r) => r.el('span', {}, [r.get(label)]);
  },
});
`,
    },
    {
      name: 'legacy def.lifecycle.onMounted asserted via any',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'legacy-lifecycle',
  setup(def) {
    const act = def.action('mount', () => {});
    (def.lifecycle as any).onMounted(act);
    return (r) => r.el('div');
  },
});
`,
      expectedCapabilityKey: 'lifecycle',
    },
    {
      name: 'dynamic runtime HTML tag',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'dynamic-tag',
  setup(def) {
    const flag = def.state.define<boolean>('flag', { initialize: () => true });
    return (r) => r.el(r.get(flag) ? 'button' : 'span');
  },
});
`,
      expectedCapabilityKey: 'producer/view-tag',
    },
    {
      name: 'unknown prop schema type asserted via any',
      source: `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'bad-prop',
  setup(def) {
    def.props.define({ count: { type: 'integer', default: 1 } } as any);
    return (r) => r.el('div');
  },
});
`,
      expectedCapabilityKey: 'props',
    },
  ];

  for (const [idx, item] of cases.entries()) {
    const { dir, tsconfigPath } = createTempProject(t, {
      [`case-${idx}.proto.ts`]: item.source,
    });
    const entry = path.join(dir, `case-${idx}.proto.ts`);
    const program = createProtoProgram({
      rootNames: [entry],
      currentDirectory: dir,
      project: tsconfigPath,
    });
    const produced = produceComponentIR(program, {
      fileName: entry,
      publicName: `RejectCase${idx}`,
    });
    assert.equal(produced.status, 'unavailable', `${item.name} must not produce IR`);
    assert.equal(produced.component, undefined, `${item.name} must not emit component`);
    assert.ok(produced.diagnostics.length > 0, `${item.name} must report diagnostics`);
    assert.ok(
      produced.diagnostics.some((d) => d.location && d.location.line > 0),
      `${item.name} must report located source span: ${JSON.stringify(produced.diagnostics)}`
    );
    if (item.expectedCapabilityKey) {
      assert.ok(
        produced.diagnostics.some((d) => d.capabilityKey === item.expectedCapabilityKey),
        `${item.name} expected capabilityKey=${item.expectedCapabilityKey}, got ${JSON.stringify(produced.diagnostics)}`
      );
    }
  }
});

test('React minimumReact floor checks and compile-cli fail-closed rules preserve existing outputs', (t) => {
  // React minimum-host boundary rules.
  assert.equal(supportsEarlierReact(undefined), true);
  assert.equal(supportsEarlierReact('18.3'), true);
  assert.equal(supportsEarlierReact('19.0'), true);
  assert.equal(supportsEarlierReact('19.1'), true);
  assert.equal(supportsEarlierReact('19.2'), false);
  assert.throws(() => supportsEarlierReact('18.2'), RangeError);
  assert.throws(() => supportsEarlierReact('17.0'), RangeError);
  assert.throws(() => supportsEarlierReact('19'), TypeError);
  assert.throws(() => supportsEarlierReact('latest'), TypeError);

  const sentinel = '// EXISTING ARTIFACT SENTINEL — MUST NOT BE OVERWRITTEN\n';
  const validSource = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'cli-valid',
  setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const bump = def.action('bump', (run) => { run.set(count, run.get(count) + 1); });
    def.expose.state('count', count);
    def.expose.action('bump', bump);
    return (r) => r.el('button', {}, ['ok']);
  },
});
`;
  const invalidSource = `import { definePrototype } from '@proto.ui/core';
export default definePrototype({
  name: 'cli-legacy',
  setup(def) {
    def.state.bool('on', false);
    return (r) => r.slot();
  },
});
`;

  const { dir } = createTempProject(t, {
    'valid.proto.ts': validSource,
    'legacy.proto.ts': invalidSource,
    'existing-out.ts': sentinel,
  });
  const outFile = path.join(dir, 'existing-out.ts');

  const runCli = (args) =>
    spawnSync(process.execPath, [cliEntry, ...args], { cwd: dir, encoding: 'utf8' });

  // Unknown target -> exit 64, existing output untouched.
  const badTarget = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'qt',
    '--out',
    'existing-out.ts',
  ]);
  assert.equal(badTarget.status, 64, badTarget.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  // Target-mismatched ABI flags -> exit 64, existing output untouched.
  const badMinReact = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'vue3',
    '--minimum-react',
    '19.2',
    '--out',
    'existing-out.ts',
  ]);
  assert.equal(badMinReact.status, 64, badMinReact.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  const badTrustedGpui = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'gpui',
    '--trusted-host-types',
    '--out',
    'existing-out.ts',
  ]);
  assert.equal(badTrustedGpui.status, 64, badTrustedGpui.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  const badSourcemapFlutter = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'flutter',
    '--sourcemap',
    '--out',
    'existing-out.ts',
  ]);
  assert.equal(badSourcemapFlutter.status, 64, badSourcemapFlutter.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  // Unsupported React version floor (< 18.3) -> non-zero exit, existing output untouched.
  const badReactFloor = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'react',
    '--minimum-react',
    '18.2',
    '--out',
    'existing-out.ts',
  ]);
  assert.notEqual(badReactFloor.status, 0);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  // Invalid legacy 0.3 source -> non-zero exit (1 or 2), existing output untouched.
  const legacyFail = runCli([
    'compile',
    'legacy.proto.ts',
    '--target',
    'react',
    '--out',
    'existing-out.ts',
  ]);
  assert.ok(legacyFail.status === 1 || legacyFail.status === 2, legacyFail.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), sentinel);

  // Refusing to overwrite input source file.
  const overwriteInput = runCli([
    'compile',
    'valid.proto.ts',
    '--target',
    'react',
    '--out',
    'valid.proto.ts',
  ]);
  assert.notEqual(overwriteInput.status, 0);
  assert.equal(readFileSync(path.join(dir, 'valid.proto.ts'), 'utf8'), validSource);
});
