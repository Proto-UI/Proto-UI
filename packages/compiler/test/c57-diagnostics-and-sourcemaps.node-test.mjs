// Stage 5 C57 verification suite: full-pipeline diagnostics across all 4 compiler phases,
// standard Source Map v3 generation & round-trip resolution for TypeScript/Web targets
// (React, Vue 3, Vue 2, Web Components), and structured source-origin mapping for GPUI Rust.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AUTHORING_DECLARATIONS,
  analyzeProtoProgram,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import {
  decodeSourceMapV3,
  decodeVlq,
  encodeVlq,
  resolveOriginPosition,
  resolveSourceMapPosition,
  sourceTextsFromProgram,
} from '../src/sourcemap.ts';
import { emitGpui, emitGpuiWithSourceMap } from '../src/targets/gpui.ts';
import { emitReact, emitReactWithSourceMap } from '../src/targets/react.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';
import { emitVue2, emitVue2WithSourceMap } from '../src/targets/vue2.ts';
import { emitVue3, emitVue3WithSourceMap } from '../src/targets/vue3.ts';
import {
  emitWebComponents,
  emitWebComponentsWithSourceMap,
} from '../src/targets/web-components.ts';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));

function tempWorkspace(t, files) {
  const cwd = mkdtempSync(path.join(realpathSync(tmpdir()), 'proto-c57-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    })
  );
  for (const [rel, text] of Object.entries(files)) {
    const full = path.join(cwd, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return {
    cwd,
    file: (rel) => path.join(cwd, rel),
    runCli: (args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' }),
  };
}

function lineNumberOf(text, needle) {
  const idx = text.indexOf(needle);
  assert.notEqual(idx, -1, `Expected snippet ${JSON.stringify(needle)} in:\n${text}`);
  return text.slice(0, idx).split('\n').length;
}

function lineAndColOf(text, needle) {
  const idx = text.indexOf(needle);
  assert.notEqual(idx, -1, `Expected snippet ${JSON.stringify(needle)} in:\n${text}`);
  const before = text.slice(0, idx);
  const lines = before.split('\n');
  return { line: lines.length, column: lines.at(-1).length + 1 };
}

function findGeneratedLine(code, matcher) {
  const lines = code.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const idx =
      typeof matcher === 'string' ? lines[i].indexOf(matcher) : lines[i].search(matcher);
    if (idx !== -1) return { line: i + 1, column: idx + 1, text: lines[i] };
  }
  return undefined;
}

function assertNoStackTrace(text, label) {
  assert.doesNotMatch(text, /^\s+at\s+\S+\s+\(/m, `${label}: raw stack trace leaked:\n${text}`);
}

// ---------------------------------------------------------------------------
// 1. Full-pipeline diagnostic fidelity across all 4 compiler phases
// ---------------------------------------------------------------------------

test('Phase 1 (frontend): transitive imported violations keep exact span, cross-module callChain, and resist disabling tsconfig', (t) => {
  const helperText = [
    "import type { ActionContext } from '@proto.ui/core/authoring';",
    'declare const run: ActionContext;',
    'function leafEffect(): number {',
    '  return run.now();',
    '}',
    'export function computeValue(): number {',
    '  return leafEffect();',
    '}',
    '',
  ].join('\n');
  const barrelText = "export { computeValue as readValue } from './helper';\n";
  const entryText = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    "import { readValue } from './barrel';",
    "export default definePrototype({ name: 'c57-pure-chain', setup(def) {",
    "  const derived = def.derive('derived', () => readValue());",
    "  def.expose.state('derived', derived);",
    "  return (view) => view.el('span', {}, [view.get(derived) > 0 ? 'ok' : 'zero']);",
    '} });',
    '',
  ].join('\n');

  const ws = tempWorkspace(t, {
    'helper.ts': helperText,
    'barrel.ts': barrelText,
    'entry.proto.ts': entryText,
  });

  // Override tsconfig with hostile disabling options (negative control).
  writeFileSync(
    path.join(ws.cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] },
        noCheck: true,
        strict: false,
        skipLibCheck: true,
        lib: ['es2024', 'dom'],
        types: ['node'],
      },
    })
  );

  // Lint CLI JSON output
  const lintJson = ws.runCli(['lint', 'entry.proto.ts', '--target', 'react', '--json']);
  assert.equal(lintJson.status, 1, lintJson.stderr);
  assert.equal(lintJson.stderr, '');
  assertNoStackTrace(lintJson.stdout, 'lint --json');
  const report = JSON.parse(lintJson.stdout);
  assert.equal(report.sourceValid, false);
  assert.equal(report.sourceClosure.compilerOptions.noCheck, false);
  assert.equal(report.sourceClosure.compilerOptions.strict, true);
  assert.equal(report.sourceClosure.compilerOptions.skipLibCheck, false);

  const pureDiag = report.diagnostics.find((d) => d.code === 'PUI_PURE_DERIVATION');
  assert.ok(pureDiag, JSON.stringify(report.diagnostics));
  assert.equal(pureDiag.category, 'source-invalid');
  assert.equal(pureDiag.ruleId, 'proto/pure-derivation');
  assert.equal(pureDiag.location.file, ws.file('helper.ts'));
  assert.equal(pureDiag.location.line, 4);
  assert.ok(pureDiag.location.column > 0 && pureDiag.location.length > 0);
  assert.ok(
    Array.isArray(pureDiag.callChain) && pureDiag.callChain.length >= 3,
    `expected multi-hop helper callChain, got ${JSON.stringify(pureDiag.callChain)}`
  );
  assert.ok(
    pureDiag.relatedLocations.some((loc) => loc.file === ws.file('entry.proto.ts')),
    `expected relatedLocations to include entry call site: ${JSON.stringify(pureDiag.relatedLocations)}`
  );
  assert.ok(
    pureDiag.relatedLocations.some((loc) => loc.file === ws.file('helper.ts')),
    `expected relatedLocations to include helper call site: ${JSON.stringify(pureDiag.relatedLocations)}`
  );

  // Lint CLI text output
  const lintText = ws.runCli(['lint', 'entry.proto.ts', '--target', 'react']);
  assert.equal(lintText.status, 1);
  assertNoStackTrace(lintText.stdout, 'lint text');
  assert.match(
    lintText.stdout,
    /helper\.ts:4:\d+: error \[proto\/pure-derivation\] \(source-invalid\)/
  );

  // Compile CLI JSON output refuses to emit and leaks no stack trace
  const compileJson = ws.runCli(['compile', 'entry.proto.ts', '--target', 'react', '--json']);
  assert.equal(compileJson.status, 1);
  assert.equal(compileJson.stdout, '');
  assertNoStackTrace(compileJson.stderr, 'compile --json phase 1');
  const compileErr = JSON.parse(compileJson.stderr);
  assert.equal(compileErr.status, 'error');
  assert.ok(
    compileErr.diagnostics.some((d) => d.code === 'PUI_PURE_DERIVATION' && d.location?.line === 4)
  );

  // Unresolved module import must carry exact source location on proto/source-closure diagnostic
  const missingWs = tempWorkspace(t, {
    'broken.proto.ts': "import { missing } from './no-such-helper';\nexport const x = missing;\n",
  });
  const missingLint = missingWs.runCli(['lint', 'broken.proto.ts', '--json']);
  assert.equal(missingLint.status, 2);
  const missingReport = JSON.parse(missingLint.stdout);
  const closureDiag = missingReport.diagnostics.find((d) => d.ruleId === 'proto/source-closure');
  assert.ok(closureDiag, JSON.stringify(missingReport.diagnostics));
  assert.equal(closureDiag.location?.file, missingWs.file('broken.proto.ts'));
  assert.equal(closureDiag.location?.line, 1);
  assert.ok(closureDiag.location?.column > 0 && closureDiag.location?.length > 0);

  // Ambient type-reference directives (`/// <reference types="..." />`) must also carry exact source location
  const ambientRefWs = tempWorkspace(t, {
    'ambient-ref.proto.ts': '/// <reference types="node" />\nexport const value = 1;\n',
  });
  const ambientLint = ambientRefWs.runCli(['lint', 'ambient-ref.proto.ts', '--json']);
  assert.equal(ambientLint.status, 2);
  const ambientReport = JSON.parse(ambientLint.stdout);
  const ambientDiag = ambientReport.diagnostics.find(
    (d) => d.ruleId === 'proto/source-closure' && /Ambient types disallowed/.test(d.message)
  );
  assert.ok(ambientDiag, JSON.stringify(ambientReport.diagnostics));
  assert.equal(ambientDiag.location?.file, ambientRefWs.file('ambient-ref.proto.ts'));
  assert.equal(ambientDiag.location?.line, 1);
  assert.ok(ambientDiag.location?.column > 0 && ambientDiag.location?.length > 0);
});

test('Phase 2 (producer): bad authoring calls and unsupported value domains report exact authored spans in CLI text and JSON', (t) => {
  const badTraitSource = [
    "import { asAccessible, definePrototype } from '@proto.ui/core/authoring';",
    "export default definePrototype({ name: 'c57-bad-trait', setup(def) {",
    "  const flag = def.state.define<boolean>('flag', { initialize: () => false });",
    "  asAccessible().state('nonexistent' as any, flag);",
    "  return (view) => view.el('div');",
    '} });',
    '',
  ].join('\n');
  const ws = tempWorkspace(t, { 'bad-trait.proto.ts': badTraitSource });

  const jsonRun = ws.runCli(['compile', 'bad-trait.proto.ts', '--target', 'react', '--json']);
  assert.equal(jsonRun.status, 1);
  assert.equal(jsonRun.stdout, '');
  assertNoStackTrace(jsonRun.stderr, 'phase 2 trait --json');
  const parsed = JSON.parse(jsonRun.stderr);
  assert.equal(parsed.status, 'error');
  assert.equal(parsed.diagnostics[0].category, 'source-invalid');
  assert.equal(parsed.diagnostics[0].location.file, ws.file('bad-trait.proto.ts'));
  assert.equal(parsed.diagnostics[0].location.line, 4);
  assert.ok(parsed.diagnostics[0].location.column > 0 && parsed.diagnostics[0].location.length > 0);
  assert.ok(parsed.diagnostics[0].code && parsed.diagnostics[0].message.length > 0);

  const unsupportedDomainSource = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    'type Narrow = 1 | 2;',
    "export default definePrototype({ name: 'c57-domain', setup(def) {",
    "  const value = def.state.define<Narrow>('value', { initialize: () => 1 });",
    "  def.expose.state('value', value);",
    "  return (view) => view.el('span', {}, ['ok']);",
    '} });',
    '',
  ].join('\n');
  const ws2 = tempWorkspace(t, { 'domain.proto.ts': unsupportedDomainSource });
  const domainRun = ws2.runCli(['compile', 'domain.proto.ts', '--target', 'gpui', '--json']);
  assert.equal(domainRun.status, 2);
  assert.equal(domainRun.stdout, '');
  assertNoStackTrace(domainRun.stderr, 'phase 2 domain --json');
  const domainErr = JSON.parse(domainRun.stderr);
  assert.equal(domainErr.diagnostics[0].code, 'PUI_COMPILER_MISSING');
  assert.equal(domainErr.diagnostics[0].category, 'compiler-missing');
  assert.equal(domainErr.diagnostics[0].location.file, ws2.file('domain.proto.ts'));
  assert.equal(domainErr.diagnostics[0].location.line, 4);
});

test('Phase 3 (IR validation): phase violations, pure cycles, and duplicate declarations carry exact spans and codes', () => {
  const rootSpan = { file: 'ir-phase3.proto.ts', start: 0, end: 20 };
  const writeSpan = { file: 'ir-phase3.proto.ts', start: 42, end: 64 };
  const cycleSpan = { file: 'ir-phase3.proto.ts', start: 80, end: 98 };
  const dupSpan = { file: 'ir-phase3.proto.ts', start: 110, end: 130 };

  const baseIr = () => ({
    version: 6,
    id: 'phase3',
    name: 'Phase3',
    source: rootSpan,
    types: [],
    keys: [],
    externs: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    signals: [],
    fields: [
      {
        kind: 'state',
        binding: { id: 'count', name: 'count', type: 'number', source: rootSpan },
        init: 'initCount',
      },
    ],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    behaviors: [
      {
        binding: { id: 'initCount', name: 'initCount', type: 'number', source: rootSpan },
        phase: 'init',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } },
            source: rootSpan,
          },
        ],
      },
    ],
    view: { kind: 'element', tag: 'div', children: [], source: rootSpan },
  });

  // 3a. Phase violation: set inside pure behavior
  const illegalWrite = baseIr();
  illegalWrite.behaviors.push({
    binding: { id: 'badPure', name: 'badPure', type: 'number', source: rootSpan },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'set',
        target: 'count',
        value: { kind: 'lit', value: { kind: 'number', bits: '3ff0000000000000' } },
        source: writeSpan,
      },
      { kind: 'return', value: { kind: 'state', id: 'count' }, source: rootSpan },
    ],
  });
  assert.throws(
    () => validateComponent(illegalWrite),
    (err) => {
      assert.ok(err instanceof ComponentIRDiagnostic);
      assert.equal(err.code, 'illegal-effect');
      assert.equal(err.category, 'invalid-ir');
      assert.deepEqual(err.source, writeSpan);
      return true;
    }
  );

  // 3b. Pure dependency cycle with cycle bindings & exact closing span
  const cyclic = baseIr();
  cyclic.behaviors.push(
    {
      binding: { id: 'a', name: 'a', type: 'number', source: rootSpan },
      phase: 'pure',
      params: [],
      dependencies: ['b'],
      body: [{ kind: 'return', value: { kind: 'derived', id: 'b' }, source: rootSpan }],
    },
    {
      binding: { id: 'b', name: 'b', type: 'number', source: rootSpan },
      phase: 'pure',
      params: [],
      dependencies: ['a'],
      body: [{ kind: 'return', value: { kind: 'derived', id: 'a' }, source: cycleSpan }],
    }
  );
  assert.throws(
    () => validateComponent(cyclic),
    (err) => {
      assert.ok(err instanceof ComponentIRDiagnostic);
      assert.equal(err.code, 'pure-cycle');
      assert.equal(err.category, 'invalid-ir');
      assert.deepEqual(err.source, cycleSpan);
      assert.ok(err.bindings.includes('a') && err.bindings.includes('b'));
      return true;
    }
  );

  // 3c. Duplicate exposed name reports exact declaration span
  const dupExpose = baseIr();
  dupExpose.behaviors.push(
    {
      binding: { id: 'act1', name: 'act1', type: 'unit', source: rootSpan },
      phase: 'action',
      params: [],
      dependencies: [],
      body: [],
    },
    {
      binding: { id: 'act2', name: 'act2', type: 'unit', source: dupSpan },
      phase: 'action',
      params: [],
      dependencies: [],
      body: [],
    }
  );
  dupExpose.actions.push({ name: 'sameName', fn: 'act1' }, { name: 'sameName', fn: 'act2' });
  assert.throws(
    () => validateComponent(dupExpose),
    (err) => {
      assert.ok(err instanceof ComponentIRDiagnostic);
      assert.equal(err.code, 'ir-shape');
      assert.equal(err.category, 'invalid-ir');
      assert.deepEqual(err.source, dupSpan);
      return true;
    }
  );
});

test('Phase 4 (target admission & externs): host-name, backend-missing, and extern-unbound report exact spans and exit code 2', (t) => {
  // 4a. Host-name collision from imported helper
  const wsHost = tempWorkspace(t, {
    'helper.ts': 'export function activate() {}\n',
    'entry.proto.ts': [
      "import { definePrototype } from '@proto.ui/core/authoring';",
      "import { activate } from './helper';",
      "export default definePrototype({ name: 'c57-host', setup(def) {",
      "  const act = def.action('constructor', activate);",
      "  def.expose.action('constructor', act);",
      "  return (view) => view.el('div');",
      '} });',
      '',
    ].join('\n'),
  });
  const hostJson = wsHost.runCli([
    'compile',
    'entry.proto.ts',
    '--target',
    'web-components',
    '--json',
  ]);
  assert.equal(hostJson.status, 2);
  assert.equal(hostJson.stdout, '');
  assertNoStackTrace(hostJson.stderr, 'phase 4 host-name --json');
  const hostErr = JSON.parse(hostJson.stderr);
  assert.equal(hostErr.diagnostics[0].code, 'host-name');
  assert.equal(hostErr.diagnostics[0].category, 'backend-missing');
  assert.equal(hostErr.diagnostics[0].location.file, wsHost.file('helper.ts'));
  assert.equal(hostErr.diagnostics[0].location.line, 1);

  // 4b. Backend-missing on GPUI (slot view node)
  const wsSlot = tempWorkspace(t, {
    'slot.proto.ts': [
      "import { definePrototype } from '@proto.ui/core/authoring';",
      "export default definePrototype({ name: 'c57-slot', setup() {",
      "  return (view) => view.el('div', {}, [view.slot()]);",
      '} });',
      '',
    ].join('\n'),
  });
  const slotJson = wsSlot.runCli(['compile', 'slot.proto.ts', '--target', 'gpui', '--json']);
  assert.equal(slotJson.status, 2);
  assert.equal(slotJson.stdout, '');
  assertNoStackTrace(slotJson.stderr, 'phase 4 backend-missing --json');
  const slotErr = JSON.parse(slotJson.stderr);
  assert.equal(slotErr.diagnostics[0].code, 'host-lowering');
  assert.equal(slotErr.diagnostics[0].category, 'backend-missing');
  assert.equal(slotErr.diagnostics[0].location.file, wsSlot.file('slot.proto.ts'));
  assert.equal(slotErr.diagnostics[0].location.line, 3);

  // 4c. Unbound extern on React & GPUI
  const wsExt = tempWorkspace(t, {
    'ext.proto.ts': [
      "import { declareExtern, definePrototype } from '@proto.ui/core/authoring';",
      'const loadValue = declareExtern<[id: string], string>({',
      "  name: 'c57.fetch',",
      "  effect: 'after-state-commit',",
      "  lifetime: 'task',",
      '  async: true,',
      "  targets: ['react', 'gpui'],",
      '});',
      "export default definePrototype({ name: 'c57-ext', setup(def) {",
      "  const label = def.state.define<string>('label', { initialize: () => '' });",
      "  const fetchTask = def.task('fetch', { policy: 'latest' }, async (task) => {",
      "    const next = await task.await(loadValue, 'item-1');",
      '    task.set(label, next);',
      '  });',
      "  const start = def.action('start', (run) => { run.start(fetchTask); });",
      "  def.expose.action('start', start);",
      "  return (view) => view.el('span', {}, [view.get(label)]);",
      '} });',
      '',
    ].join('\n'),
  });
  for (const target of ['react', 'gpui']) {
    const extJson = wsExt.runCli(['compile', 'ext.proto.ts', '--target', target, '--json']);
    assert.equal(extJson.status, 2, `${target}: ${extJson.stderr}`);
    assert.equal(extJson.stdout, '');
    assertNoStackTrace(extJson.stderr, `phase 4 extern-unbound ${target}`);
    const extErr = JSON.parse(extJson.stderr);
    assert.equal(extErr.diagnostics[0].code, 'extern-unbound', target);
    assert.equal(extErr.diagnostics[0].category, 'extern-unbound', target);
    assert.equal(extErr.diagnostics[0].location.file, wsExt.file('ext.proto.ts'), target);
    assert.equal(extErr.diagnostics[0].location.line, 12, target);
    assert.ok(extErr.diagnostics[0].callChain?.length > 0, target);
  }
});

// ---------------------------------------------------------------------------
// 2 & 3. Source Map v3 & GPUI Rust origin round-trip across multi-file sources
// ---------------------------------------------------------------------------

function multiFileFixture(t) {
  const helpersText = [
    '// Pure arithmetic helper in a separate module.',
    'export function scaleCount(count: number, step: number): number {',
    '  const doubled = count * 2;',
    '  return doubled + step;',
    '}',
    '',
  ].join('\n');

  const hookText = [
    "import { defineAsHook } from '@proto.ui/core/authoring';",
    '',
    'export const useCounterState = defineAsHook({',
    "  name: 'counter-state-hook',",
    '  setup(def) {',
    "    const count = def.state.define<number>('count', {",
    '      initialize: () => 0,',
    '      constraints: { min: 0, max: 100 },',
    '    });',
    "    const bump = def.action<[delta: number], void>('bump', (run, delta) => {",
    '      const next = run.get(count) + delta;',
    '      run.set(count, next);',
    '    });',
    '    return { count, bump };',
    '  },',
    '});',
    '',
  ].join('\n');

  const entryText = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    "import { useCounterState } from './counter-hook';",
    "import { scaleCount } from './helpers';",
    '',
    'export default definePrototype({',
    "  name: 'c57-counter',",
    '  setup(def) {',
    '    const props = def.props.define({',
    "      step: { type: 'number', default: 1 },",
    '    });',
    '    const { count, bump } = useCounterState();',
    "    const scaled = def.derive('scaled', (read) =>",
    '      scaleCount(read.get(count), read.get(props.step))',
    '    );',
    "    const noticed = def.expose.event<number>('noticed');",
    "    const onScaled = def.action('onScaled', (run) => {",
    '      const currentScaled = run.get(scaled);',
    '      run.emit(noticed, currentScaled);',
    '    });',
    '    def.observe(scaled, onScaled);',
    "    def.expose.state('count', count);",
    "    def.expose.state('scaled', scaled);",
    "    def.expose.action('bump', bump);",
    '    return (view) =>',
    "      view.el('div', {}, [",
    "        view.el('span', {}, [view.get(scaled) > 0 ? 'positive' : 'zero']),",
    '      ]);',
    '  },',
    '});',
    '',
  ].join('\n');

  const ws = tempWorkspace(t, {
    'helpers.ts': helpersText,
    'counter-hook.ts': hookText,
    'counter.proto.ts': entryText,
  });

  const program = createProtoProgram({
    rootNames: [ws.file('counter.proto.ts')],
    currentDirectory: ws.cwd,
  });
  const analysis = analyzeProtoProgram(program);
  assert.equal(analysis.sourceValid, true, JSON.stringify(analysis.diagnostics));
  const produced = produceComponentIR(program, {
    fileName: ws.file('counter.proto.ts'),
    publicName: 'C57Counter',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const sources = sourceTextsFromProgram(program, ws.cwd);

  return {
    ws,
    ir: produced.component,
    sources,
    texts: {
      'helpers.ts': helpersText,
      'counter-hook.ts': hookText,
      'counter.proto.ts': entryText,
    },
    expectedLines: {
      helperFn: lineNumberOf(helpersText, 'export function scaleCount'),
      helperDoubled: lineNumberOf(helpersText, 'const doubled = count * 2;'),
      helperReturn: lineNumberOf(helpersText, 'return doubled + step;'),
      hookState: lineNumberOf(hookText, "const count = def.state.define<number>('count'"),
      hookBump: lineNumberOf(hookText, 'const bump = def.action'),
      hookNext: lineNumberOf(hookText, 'const next = run.get(count) + delta;'),
      hookSet: lineNumberOf(hookText, 'run.set(count, next);'),
      entryScaled: lineNumberOf(entryText, "const scaled = def.derive('scaled'"),
      entryEmit: lineNumberOf(entryText, 'run.emit(noticed, currentScaled);'),
      entryObserve: lineNumberOf(entryText, 'def.observe(scaled, onScaled);'),
      entrySpan: lineNumberOf(entryText, "view.el('span'"),
    },
  };
}

test('VLQ encoder/decoder round-trips signed integers and rejects malformed inputs', () => {
  for (const n of [
    0,
    1,
    -1,
    15,
    -15,
    16,
    -16,
    31,
    -32,
    1024,
    -65535,
    1_000_000,
    2 ** 31 - 1,
    2 ** 31,
    -(2 ** 31),
    -(2 ** 31) + 1,
    Number.MAX_SAFE_INTEGER,
    Number.MIN_SAFE_INTEGER,
  ]) {
    const encoded = encodeVlq(n);
    const [decoded, next] = decodeVlq(encoded, 0);
    assert.equal(decoded, n, `round-trip mismatch for ${n}`);
    assert.equal(next, encoded.length);
  }
  assert.notEqual(encodeVlq(2 ** 31), encodeVlq(0));
  assert.throws(() => decodeVlq('!', 0), /Invalid Base64 VLQ/);
  assert.throws(() => decodeVlq('g', 0), /Unexpected end of Base64 VLQ/);
  assert.throws(() => decodeVlq('ggggggggggggA', 0), /exceeds safe integer range/);
});

test('TypeScript/Web targets emit valid Source Map v3 and round-trip multi-file actions, writes, observers, derived helpers, and views', (t) => {
  const fx = multiFileFixture(t);
  const webTargets = [
    ['react', emitReact, emitReactWithSourceMap],
    ['vue3', emitVue3, emitVue3WithSourceMap],
    ['vue2', emitVue2, emitVue2WithSourceMap],
    ['web-components', emitWebComponents, emitWebComponentsWithSourceMap],
  ];

  for (const [target, emitPlain, emitWithMap] of webTargets) {
    const plain = emitPlain(fx.ir);
    const artifact = emitWithMap(fx.ir, { file: `C57Counter.${target}.ts`, sources: fx.sources });

    // Golden invariance: default string emission and artifact.code must be byte-identical.
    assert.equal(artifact.code, plain, `${target}: source map emission mutated generated code`);

    // Structural Source Map v3 validity
    const sm = artifact.sourceMap;
    assert.equal(sm.version, 3, target);
    assert.equal(sm.file, `C57Counter.${target}.ts`, target);
    assert.deepEqual(
      sm.sources,
      ['counter-hook.ts', 'counter.proto.ts', 'helpers.ts'],
      `${target}: expected all 3 multi-file sources`
    );
    assert.deepEqual(
      sm.sourcesContent,
      [fx.texts['counter-hook.ts'], fx.texts['counter.proto.ts'], fx.texts['helpers.ts']],
      `${target}: sourcesContent must match exact authored file text`
    );
    assert.ok(sm.mappings.length > 0, target);
    const decoded = decodeSourceMapV3(sm);
    assert.ok(decoded.length >= 10, `${target}: expected rich mappings, got ${decoded.length}`);

    // 1. Multi-file imported helper (helpers.ts)
    const doubledLine = findGeneratedLine(artifact.code, /const doubled =/);
    assert.ok(doubledLine, `${target}: missing helper doubled statement`);
    assert.ok(doubledLine.column > 1, `${target}: expected indented helper statement`);
    assert.equal(
      resolveSourceMapPosition(sm, doubledLine.line, 1),
      undefined,
      `${target}: column before first segment must return undefined`
    );
    assert.equal(
      resolveOriginPosition(artifact.origins, doubledLine.line, 1),
      undefined,
      `${target}: origin column before first segment must return undefined`
    );
    const doubledPos = resolveSourceMapPosition(sm, doubledLine.line, doubledLine.column);
    assert.equal(doubledPos?.source, 'helpers.ts', target);
    assert.equal(doubledPos?.line, fx.expectedLines.helperDoubled, target);

    // 2. Imported hook action + local + state write (counter-hook.ts)
    const nextLine = findGeneratedLine(artifact.code, /const next =/);
    assert.ok(nextLine, `${target}: missing hook next statement`);
    const nextPos = resolveSourceMapPosition(sm, nextLine.line, nextLine.column);
    assert.equal(nextPos?.source, 'counter-hook.ts', target);
    assert.equal(nextPos?.line, fx.expectedLines.hookNext, target);

    const initLine = findGeneratedLine(artifact.code, /checkConstrainedNumber\(0\b/);
    assert.ok(initLine, `${target}: missing constrained state initializer line`);
    const initPos = resolveSourceMapPosition(sm, initLine.line, initLine.column);
    assert.equal(initPos?.source, 'counter-hook.ts', target);
    assert.equal(initPos?.line, fx.expectedLines.hookState, target);

    const writeLine = findGeneratedLine(artifact.code, /checkConstrainedNumber\(next\b/);
    assert.ok(writeLine, `${target}: missing constrained state write line`);
    const writePos = resolveSourceMapPosition(sm, writeLine.line, writeLine.column);
    assert.equal(writePos?.source, 'counter-hook.ts', target);
    assert.equal(writePos?.line, fx.expectedLines.hookSet, target);

    // 3. Derived computation (counter.proto.ts)
    const derivedLine = findGeneratedLine(artifact.code, /function scaled\(/);
    assert.ok(derivedLine, `${target}: missing derived function`);
    const derivedPos = resolveSourceMapPosition(sm, derivedLine.line, derivedLine.column);
    assert.equal(derivedPos?.source, 'counter.proto.ts', target);
    assert.equal(derivedPos?.line, fx.expectedLines.entryScaled, target);

    // 4. Observer publication & callback reservation (counter.proto.ts)
    const pubObsLine = findGeneratedLine(artifact.code, /observeCallback\(dispatchAction\(/);
    assert.ok(pubObsLine, `${target}: missing input observer publication line`);
    const pubObsPos = resolveSourceMapPosition(sm, pubObsLine.line, pubObsLine.column);
    assert.equal(pubObsPos?.source, 'counter.proto.ts', target);
    assert.equal(pubObsPos?.line, fx.expectedLines.entryObserve, target);

    const obsLine = findGeneratedLine(
      artifact.code,
      /observeCallback\((?!dispatchAction\()[\w$]+\(/
    );
    assert.ok(obsLine, `${target}: missing observer callback reservation`);
    const obsPos = resolveSourceMapPosition(sm, obsLine.line, obsLine.column);
    assert.equal(obsPos?.source, 'counter.proto.ts', target);
    assert.equal(obsPos?.line, fx.expectedLines.entryObserve, target);

    // 5. View node (counter.proto.ts)
    const viewOrigin = artifact.origins.find(
      (entry) => entry.file === 'counter.proto.ts' && entry.line === fx.expectedLines.entrySpan
    );
    assert.ok(viewOrigin, `${target}: missing view span origin in origins table`);
    const viewPos = resolveSourceMapPosition(
      sm,
      viewOrigin.generatedLine,
      viewOrigin.generatedColumn
    );
    assert.equal(viewPos?.source, 'counter.proto.ts', target);
    assert.equal(viewPos?.line, fx.expectedLines.entrySpan, target);
  }
});

test('GPUI Rust emits Source Map v3 and structured origins with zero golden mutation', (t) => {
  const fx = multiFileFixture(t);
  const plainRust = emitGpui(fx.ir);
  const artifact = emitGpuiWithSourceMap(fx.ir, { file: 'C57Counter.rs', sources: fx.sources });

  // Zero golden mutation
  assert.equal(artifact.code, plainRust, 'GPUI source map emission mutated generated Rust code');

  const sm = artifact.sourceMap;
  assert.equal(sm.version, 3);
  assert.equal(sm.file, 'C57Counter.rs');
  assert.deepEqual(sm.sources, ['counter-hook.ts', 'counter.proto.ts', 'helpers.ts']);
  assert.deepEqual(sm.sourcesContent, [
    fx.texts['counter-hook.ts'],
    fx.texts['counter.proto.ts'],
    fx.texts['helpers.ts'],
  ]);
  const decoded = decodeSourceMapV3(sm);
  assert.ok(decoded.length >= 10, `expected rich Rust mappings, got ${decoded.length}`);

  // 1. Multi-file imported pure helper (helpers.ts)
  const helperOrigin = artifact.origins.find(
    (entry) => entry.file === 'helpers.ts' && entry.line === fx.expectedLines.helperDoubled
  );
  assert.ok(helperOrigin, 'GPUI origins missing helpers.ts doubled statement');
  const helperLine = artifact.code.split('\n')[helperOrigin.generatedLine - 1];
  assert.match(helperLine, /let local_\d+: f64 =/);
  const helperViaMap = resolveSourceMapPosition(
    sm,
    helperOrigin.generatedLine,
    helperOrigin.generatedColumn
  );
  assert.equal(helperViaMap?.source, 'helpers.ts');
  assert.equal(helperViaMap?.line, fx.expectedLines.helperDoubled);

  // 2. Imported hook action state write & constraint check (counter-hook.ts)
  const constraintLine = findGeneratedLine(artifact.code, /constraint-violation/);
  assert.ok(constraintLine, 'GPUI missing constrained state write check');
  assert.equal(resolveOriginPosition(artifact.origins, constraintLine.line, 1), undefined);
  const constraintOrigin = resolveOriginPosition(
    artifact.origins,
    constraintLine.line,
    constraintLine.column
  );
  assert.ok(constraintOrigin, 'GPUI missing origin for constraint-violation line');
  assert.equal(constraintOrigin.file, 'counter-hook.ts');
  assert.equal(constraintOrigin.line, fx.expectedLines.hookSet);
  assert.ok(constraintOrigin.end > constraintOrigin.start);

  const stateWriteLine = findGeneratedLine(artifact.code, /pending_0\.write\(|self\.field_0 =/);
  assert.ok(stateWriteLine, 'GPUI missing state write statement');
  const writeViaMap = resolveSourceMapPosition(sm, stateWriteLine.line, stateWriteLine.column);
  assert.equal(writeViaMap?.source, 'counter-hook.ts');
  assert.equal(writeViaMap?.line, fx.expectedLines.hookSet);

  // 3. Observer scheduling (counter.proto.ts)
  const obsLine = findGeneratedLine(artifact.code, /if observer_changed_0/);
  assert.ok(obsLine, 'GPUI missing observer_changed_0 scheduling check');
  const obsViaMap = resolveSourceMapPosition(sm, obsLine.line, obsLine.column);
  assert.equal(obsViaMap?.source, 'counter.proto.ts');
  assert.equal(obsViaMap?.line, fx.expectedLines.entryObserve);

  // 4. View expression call into derived helper (counter.proto.ts)
  const viewCallOrigin = artifact.origins.find(
    (entry) => entry.file === 'counter.proto.ts' && entry.line === fx.expectedLines.entryScaled
  );
  assert.ok(viewCallOrigin, 'GPUI missing derived/view origin for scaled');
  const viewViaMap = resolveSourceMapPosition(
    sm,
    viewCallOrigin.generatedLine,
    viewCallOrigin.generatedColumn
  );
  assert.equal(viewViaMap?.source, 'counter.proto.ts');
  assert.equal(viewViaMap?.line, fx.expectedLines.entryScaled);
});

test('compile CLI --sourcemap emits sidecar .map files, sourceMappingURL, JSON envelope, and protects inputs', (t) => {
  const fx = multiFileFixture(t);

  // React --out + --sourcemap
  const reactRun = fx.ws.runCli([
    'compile',
    'counter.proto.ts',
    '--target',
    'react',
    '--name',
    'C57Counter',
    '--out',
    'out/C57Counter.tsx',
    '--sourcemap',
  ]);
  // Ensure parent dir exists first
  mkdirSync(path.join(fx.ws.cwd, 'out'), { recursive: true });
  const reactOk = fx.ws.runCli([
    'compile',
    'counter.proto.ts',
    '--target',
    'react',
    '--name',
    'C57Counter',
    '--out',
    'out/C57Counter.tsx',
    '--sourcemap',
    '--json',
  ]);
  assert.equal(reactOk.status, 0, reactOk.stderr);
  assert.equal(reactRun.status, 1); // missing parent directory fails cleanly with no stack trace
  assertNoStackTrace(reactRun.stderr, 'compile missing out dir');
  const reactSummary = JSON.parse(reactOk.stdout);
  assert.equal(reactSummary.status, 'ok');
  assert.ok(reactSummary.originsCount > 0);
  const tsText = readFileSync(path.join(fx.ws.cwd, 'out/C57Counter.tsx'), 'utf8');
  assert.match(tsText, /\/\/# sourceMappingURL=C57Counter\.tsx\.map\n$/);
  const tsMap = JSON.parse(readFileSync(path.join(fx.ws.cwd, 'out/C57Counter.tsx.map'), 'utf8'));
  assert.equal(tsMap.version, 3);
  assert.equal(tsMap.file, 'C57Counter.tsx');

  // GPUI --out + --sourcemap keeps .rs pure Rust and emits sidecar .rs.map
  const gpuiOk = fx.ws.runCli([
    'compile',
    'counter.proto.ts',
    '--target',
    'gpui',
    '--name',
    'C57Counter',
    '--out',
    'out/C57Counter.rs',
    '--sourcemap',
  ]);
  assert.equal(gpuiOk.status, 0, gpuiOk.stderr);
  const rsText = readFileSync(path.join(fx.ws.cwd, 'out/C57Counter.rs'), 'utf8');
  assert.equal(rsText, emitGpui(fx.ir));
  assert.doesNotMatch(rsText, /sourceMappingURL/);
  assert.ok(existsSync(path.join(fx.ws.cwd, 'out/C57Counter.rs.map')));
  const rsMap = JSON.parse(readFileSync(path.join(fx.ws.cwd, 'out/C57Counter.rs.map'), 'utf8'));
  assert.equal(rsMap.version, 3);
  assert.equal(rsMap.file, 'C57Counter.rs');

  // Stdout --sourcemap --json returns full sourceMap + origins without writing disk files
  const stdoutJson = fx.ws.runCli([
    'compile',
    'counter.proto.ts',
    '--target',
    'vue3',
    '--name',
    'C57Counter',
    '--sourcemap',
    '--json',
  ]);
  assert.equal(stdoutJson.status, 0, stdoutJson.stderr);
  const envelope = JSON.parse(stdoutJson.stdout);
  assert.equal(envelope.status, 'ok');
  assert.equal(envelope.target, 'vue3');
  assert.equal(envelope.sourceMap.version, 3);
  assert.ok(Array.isArray(envelope.origins) && envelope.origins.length > 0);
});

// ---------------------------------------------------------------------------
// 4. Negative control: deliberate failure line resolves to exact authored span
// ---------------------------------------------------------------------------

test('Negative control: deliberate failure statement in generated TS and Rust maps to exact authored handler line (never line 1 or <unknown>)', (t) => {
  const sourceText = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    '',
    '// Padding comment lines to ensure handler statements are well past line 1.',
    '// Line 4',
    '// Line 5',
    '// Line 6',
    'export default definePrototype({',
    "  name: 'c57-negative-control',",
    '  setup(def) {',
    "    const count = def.state.define<number>('count', {",
    '      initialize: () => 0,',
    '    });',
    "    const guarded = def.action<[delta: number], void>('guarded', (run, delta) => {",
    '      const next = run.get(count) + delta;',
    '      if (next > 10) {',
    '        run.set(count, 10);',
    '        return;',
    '      }',
    '      run.set(count, next);',
    '    });',
    "    def.expose.action('guarded', guarded);",
    "    def.expose.state('count', count);",
    "    return (view) => view.el('span', {}, [view.get(count) > 0 ? 'set' : 'empty']);",
    '  },',
    '});',
    '',
  ].join('\n');

  const ws = tempWorkspace(t, { 'guarded.proto.ts': sourceText });
  const program = createProtoProgram({
    rootNames: [ws.file('guarded.proto.ts')],
    currentDirectory: ws.cwd,
  });
  const produced = produceComponentIR(program, {
    fileName: ws.file('guarded.proto.ts'),
    publicName: 'C57Guarded',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const sources = sourceTextsFromProgram(program, ws.cwd);

  // Inject an explicit IR fail statement at the exact authored span of `run.set(count, 10);` (line 16).
  const expected = lineAndColOf(sourceText, 'run.set(count, 10);');
  assert.ok(expected.line > 10, `expected failure line well past line 1, got ${expected.line}`);
  const failOffset = sourceText.indexOf('run.set(count, 10);');
  const failSpan = {
    file: 'guarded.proto.ts',
    start: failOffset,
    end: failOffset + 'run.set(count, 10);'.length,
  };

  const mutatedIr = structuredClone(produced.component);
  const action = mutatedIr.behaviors.find((b) => b.phase === 'action');
  assert.ok(action);
  const ifStmt = action.body.find((s) => s.kind === 'if');
  assert.ok(ifStmt && ifStmt.kind === 'if');
  ifStmt.then = [{ kind: 'fail', reason: 'c57-deliberate-failure', source: failSpan }];
  validateComponent(mutatedIr);

  const targets = [
    ['react', emitReactWithSourceMap],
    ['vue3', emitVue3WithSourceMap],
    ['vue2', emitVue2WithSourceMap],
    ['web-components', emitWebComponentsWithSourceMap],
    ['gpui', emitGpuiWithSourceMap],
  ];

  for (const [target, emitWithMap] of targets) {
    const artifact = emitWithMap(mutatedIr, { file: `C57Guarded.${target}`, sources });
    const failureLine = findGeneratedLine(artifact.code, /c57-deliberate-failure/);
    assert.ok(failureLine, `${target}: missing deliberate failure line in generated output`);

    const resolvedMap = resolveSourceMapPosition(
      artifact.sourceMap,
      failureLine.line,
      failureLine.column
    );
    assert.ok(resolvedMap, `${target}: failure line ${failureLine.line} was unmapped`);
    assert.notEqual(resolvedMap.source, '<unknown>', target);
    assert.notEqual(resolvedMap.line, 1, `${target}: mapped to line 1 instead of authored handler`);
    assert.equal(resolvedMap.source, 'guarded.proto.ts', target);
    assert.equal(resolvedMap.line, expected.line, target);
    assert.equal(resolvedMap.column, expected.column, target);

    const resolvedOrigin = resolveOriginPosition(
      artifact.origins,
      failureLine.line,
      failureLine.column
    );
    assert.ok(resolvedOrigin, `${target}: missing structured origin for failure line`);
    assert.equal(resolvedOrigin.file, 'guarded.proto.ts', target);
    assert.equal(resolvedOrigin.line, expected.line, target);
    assert.equal(resolvedOrigin.column, expected.column, target);
    assert.equal(resolvedOrigin.start, failSpan.start, target);
    assert.equal(resolvedOrigin.end, failSpan.end, target);

    // Negative control on unmapped line: resolving an out-of-range line returns undefined (never line 1).
    assert.equal(
      resolveSourceMapPosition(artifact.sourceMap, artifact.code.split('\n').length + 50, 1),
      undefined,
      `${target}: out-of-range line must return undefined`
    );
  }
});
