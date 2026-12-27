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
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { printItemsWithOrigins, withRustOrigin } from '../src/emit/rust-ast.ts';
import {
  AUTHORING_DECLARATIONS,
  analyzeProtoProgram,
  createProtoProgram,
} from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { componentIRDiagnosticReport } from '../src/compile-cli.mjs';
import {
  canonicalSpanFileName,
  decodeSourceMapV3,
  decodeVlq,
  encodeVlq,
  findSpanSourceFile,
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
import { resolveRustTools } from './fixtures/rust-tools.mjs';

const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const compilerPackageDir = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);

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
    const idx = typeof matcher === 'string' ? lines[i].indexOf(matcher) : lines[i].search(matcher);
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
    "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'c57-pure-chain', setup(def) {",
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
    "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'c57-bad-trait', setup(def) {",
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
    "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'c57-domain', setup(def) {",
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
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' }, source: rootSpan },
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
      "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'c57-host', setup(def) {",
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

  // 4b. Backend-missing on GPUI, which reports no press start
  const wsStart = tempWorkspace(t, {
    'start.proto.ts': [
      "import { definePrototype } from '@proto.ui/core/authoring';",
      "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'c57-start', setup(def) {",
      "  def.event.on('press.start', def.action('start', () => undefined));",
      "  return (view) => view.el('div');",
      '} });',
      '',
    ].join('\n'),
  });
  const startJson = wsStart.runCli(['compile', 'start.proto.ts', '--target', 'gpui', '--json']);
  assert.equal(startJson.status, 2);
  assert.equal(startJson.stdout, '');
  assertNoStackTrace(startJson.stderr, 'phase 4 backend-missing --json');
  const startErr = JSON.parse(startJson.stderr);
  assert.equal(startErr.diagnostics[0].code, 'host-lowering');
  assert.equal(startErr.diagnostics[0].category, 'backend-missing');
  assert.equal(startErr.diagnostics[0].location.file, wsStart.file('start.proto.ts'));
  assert.equal(startErr.diagnostics[0].location.line, 3);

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
      "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'c57-ext', setup(def) {",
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
    "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}},",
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

test('canonicalSpanFileName matches producer span filenames and omits ambiguous basenames', (t) => {
  const root = path.join(path.sep, 'proto-span-root', 'workspace');
  const inside = (rel) => path.join(root, rel);
  const outside = (rel) => path.resolve(root, '..', rel);

  assert.equal(
    canonicalSpanFileName(inside('src/deep/Button.proto.ts'), root),
    'src/deep/Button.proto.ts'
  );
  assert.equal(canonicalSpanFileName(`${root}/./src/Button.proto.ts`, root), 'src/Button.proto.ts');
  assert.equal(
    canonicalSpanFileName(inside('.proto/.hidden.proto.ts'), root),
    '.proto/.hidden.proto.ts'
  );
  assert.equal(canonicalSpanFileName(outside('../shared/helper.ts'), root), 'helper.ts');
  assert.equal(canonicalSpanFileName(outside('../.hidden.proto.ts'), root), '.hidden.proto.ts');
  assert.equal(canonicalSpanFileName(outside('a/helper.ts'), root), 'helper.ts');
  assert.equal(
    canonicalSpanFileName(inside('src\\win\\Button.proto.ts'), root),
    path.sep === '/' ? 'src\\win\\Button.proto.ts' : 'src/win/Button.proto.ts'
  );

  const ws = tempWorkspace(t, {
    'src/nested/deep/step.ts':
      'export function stepValue(x: number): number {\n  return x + 1;\n}\n',
    '.config/dot.ts': 'export function dotValue(x: number): number {\n  return x * 2;\n}\n',
  });
  const ext = tempWorkspace(t, {
    'a/shared.ts': 'export function leftValue(x: number): number {\n  return x + 10;\n}\n',
    'b/shared.ts': 'export function rightValue(x: number): number {\n  return x + 20;\n}\n',
  });
  const entryPath = ws.file('src/nested/main.proto.ts');
  const importSpec = (file) =>
    path.relative(path.dirname(entryPath), file).split(path.sep).join('/');
  const entryText = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    "import { stepValue } from './deep/step';",
    "import { dotValue } from '../../.config/dot';",
    `import { leftValue } from '${importSpec(ext.file('a/shared'))}';`,
    `import { rightValue } from '${importSpec(ext.file('b/shared'))}';`,
    '',
    "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}},",
    "  name: 'span-file-probe',",
    '  setup(def) {',
    "    const props = def.props.define({ n: { type: 'number', default: 1 } });",
    '    const total = def.derive(',
    "      'total',",
    '      (read) =>',
    '        stepValue(read.get(props.n)) +',
    '        dotValue(read.get(props.n)) +',
    '        leftValue(read.get(props.n)) +',
    '        rightValue(read.get(props.n))',
    '    );',
    "    return (view) => view.el('div', {}, [view.get(total) > 0 ? 'positive' : 'zero']);",
    '  },',
    '});',
    '',
  ].join('\n');
  writeFileSync(entryPath, entryText);

  const program = createProtoProgram({ rootNames: [entryPath], currentDirectory: ws.cwd });
  const produced = produceComponentIR(program, {
    fileName: entryPath,
    publicName: 'SpanFileProbe',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));

  const spanFiles = new Set();
  const visit = (value) => {
    if (!value || typeof value !== 'object') return;
    if (typeof value.file === 'string' && typeof value.start === 'number')
      spanFiles.add(value.file);
    for (const child of Object.values(value)) visit(child);
  };
  visit(produced.component);

  const expectedSpanFiles = new Set(
    program.getSourceFiles().map((sf) => canonicalSpanFileName(sf.fileName, ws.cwd))
  );
  for (const expected of [
    'src/nested/main.proto.ts',
    'src/nested/deep/step.ts',
    '.config/dot.ts',
    'shared.ts',
  ]) {
    assert.ok(
      spanFiles.has(expected),
      `expected producer span file ${expected} in ${[...spanFiles]}`
    );
  }
  for (const file of spanFiles) {
    assert.ok(expectedSpanFiles.has(file), `unexpected producer span file ${file}`);
    assert.ok(!path.isAbsolute(file), `span file must not be absolute: ${file}`);
  }

  const sources = sourceTextsFromProgram(program, ws.cwd);
  assert.equal(sources.get('src/nested/main.proto.ts'), entryText);
  assert.equal(
    sources.get('src/nested/deep/step.ts'),
    'export function stepValue(x: number): number {\n  return x + 1;\n}\n'
  );
  assert.equal(
    sources.get('.config/dot.ts'),
    'export function dotValue(x: number): number {\n  return x * 2;\n}\n'
  );
  assert.equal(sources.has('shared.ts'), false, 'ambiguous external basenames must be omitted');
  const nonDeclarationFiles = program
    .getSourceFiles()
    .filter((sf) => !sf.isDeclarationFile)
    .map((sf) => canonicalSpanFileName(sf.fileName, ws.cwd));
  for (const key of sources.keys()) {
    assert.equal(nonDeclarationFiles.filter((name) => name === key).length, 1, key);
  }
});

test('findSpanSourceFile resolves canonical span file names uniquely and rejects ambiguity', (t) => {
  const ws = tempWorkspace(t, {});
  const outside = tempWorkspace(t, {
    'a/dup-span-helper.ts': 'export const dupA = 10;\n',
    'b/dup-span-helper.ts': 'export const dupB = 20;\n',
    'unique/ext-only-span-helper.ts': 'export const extOnly = 30;\n',
  });
  const helperText =
    "const pad = '🙂';\nexport function spanTargetHelperValue() {\n  return pad.length + 1;\n}\n";
  const helperPath = ws.file('src/deep/span-target-helper.ts');
  mkdirSync(path.dirname(helperPath), { recursive: true });
  writeFileSync(helperPath, helperText);

  const entryPath = ws.file('src/entry.ts');
  mkdirSync(path.dirname(entryPath), { recursive: true });
  const importSpec = (absTsFile) => {
    const rel = path
      .relative(path.dirname(entryPath), absTsFile.replace(/\.ts$/, ''))
      .split(path.sep)
      .join('/');
    return rel.startsWith('.') ? rel : `./${rel}`;
  };
  writeFileSync(
    entryPath,
    [
      `import { spanTargetHelperValue } from '${importSpec(helperPath)}';`,
      `import { dupA } from '${importSpec(outside.file('a/dup-span-helper.ts'))}';`,
      `import { dupB } from '${importSpec(outside.file('b/dup-span-helper.ts'))}';`,
      `import { extOnly } from '${importSpec(outside.file('unique/ext-only-span-helper.ts'))}';`,
      'export const total = spanTargetHelperValue() + dupA + dupB + extOnly;',
      '',
    ].join('\n')
  );

  const program = createProtoProgram({
    rootNames: [path.join(ws.cwd, 'src/./entry.ts')],
    currentDirectory: ws.cwd,
  });

  const helperKey = canonicalSpanFileName(helperPath, ws.cwd);
  assert.equal(helperKey, 'src/deep/span-target-helper.ts');
  const helperSf = findSpanSourceFile(program, ws.cwd, helperKey);
  assert.ok(helperSf, 'expected unique in-root SourceFile');
  assert.equal(path.resolve(helperSf.fileName), helperPath);
  assert.equal(helperSf.text, helperText);

  // Non-normalized currentDirectory and a subdirectory root both canonicalize through path.relative.
  assert.equal(
    findSpanSourceFile(program, `${ws.cwd}${path.sep}.${path.sep}`, helperKey),
    helperSf
  );
  assert.equal(findSpanSourceFile(program, ws.file('src'), 'deep/span-target-helper.ts'), helperSf);

  // External files outside currentDirectory match by basename only when unique.
  const extOnlySf = findSpanSourceFile(program, ws.cwd, 'ext-only-span-helper.ts');
  assert.ok(extOnlySf, 'expected unique external basename to resolve');
  assert.equal(path.resolve(extOnlySf.fileName), outside.file('unique/ext-only-span-helper.ts'));
  assert.ok(path.relative(ws.cwd, extOnlySf.fileName).startsWith('..'));

  const ambiguousMatches = program
    .getSourceFiles()
    .filter((sf) => canonicalSpanFileName(sf.fileName, ws.cwd) === 'dup-span-helper.ts');
  assert.equal(ambiguousMatches.length, 2, 'fixture must load both ambiguous external files');
  assert.equal(findSpanSourceFile(program, ws.cwd, 'dup-span-helper.ts'), undefined);
  assert.equal(
    findSpanSourceFile(program, outside.cwd, 'src/deep/span-target-helper.ts'),
    undefined
  );

  // Names are matched verbatim against canonicalSpanFileName(fileName, currentDirectory).
  assert.equal(findSpanSourceFile(program, ws.cwd, './src/deep/span-target-helper.ts'), undefined);
  assert.equal(findSpanSourceFile(program, ws.cwd, helperPath), undefined);
  assert.equal(
    program
      .getSourceFiles()
      .filter((sf) => canonicalSpanFileName(sf.fileName, ws.cwd) === 'span-target-helper.ts')
      .length,
    0
  );
  assert.equal(findSpanSourceFile(program, ws.cwd, 'span-target-helper.ts'), undefined);
  assert.equal(findSpanSourceFile(program, ws.cwd, 'src/missing-span-file.ts'), undefined);
  assert.equal(findSpanSourceFile(program, ws.cwd, ''), undefined);
  assert.equal(findSpanSourceFile(program, ws.cwd, undefined), undefined);

  const sources = sourceTextsFromProgram(program, ws.cwd);
  assert.ok(sources.size >= 2);
  assert.equal(sources.has('dup-span-helper.ts'), false);
  for (const [key, text] of sources) {
    const sf = findSpanSourceFile(program, ws.cwd, key);
    assert.ok(sf, `expected SourceFile for sourceTextsFromProgram key ${key}`);
    assert.equal(sf.text, text, key);
  }
});

test('componentIRDiagnosticReport resolves spans via canonical names and keeps raw prefix otherwise', (t) => {
  const ws = tempWorkspace(t, {});
  const outside = tempWorkspace(t, {
    'a/dup-diag-needle.ts': 'export const dupLeft = 1;\n',
    'b/dup-diag-needle.ts': 'export const dupRight = 2;\n',
    'unique/ext-diag-needle.ts': 'export const first = 0;\n\nexport const extTargetValue = 42;\n',
  });
  const helperText =
    "export const pad = '🙂';\nexport function activateSpanProbe() {\n  return 'ok';\n}\n";
  const helperPath = ws.file('src/span-diag-helper.ts');
  mkdirSync(path.dirname(helperPath), { recursive: true });
  writeFileSync(helperPath, helperText);

  const entryPath = ws.file('src/entry.proto.ts');
  const importSpec = (absTsFile) => {
    const rel = path
      .relative(path.dirname(entryPath), absTsFile.replace(/\.ts$/, ''))
      .split(path.sep)
      .join('/');
    return rel.startsWith('.') ? rel : `./${rel}`;
  };
  writeFileSync(
    entryPath,
    [
      `import { activateSpanProbe } from '${importSpec(helperPath)}';`,
      `import { dupLeft } from '${importSpec(outside.file('a/dup-diag-needle.ts'))}';`,
      `import { dupRight } from '${importSpec(outside.file('b/dup-diag-needle.ts'))}';`,
      `import { extTargetValue } from '${importSpec(outside.file('unique/ext-diag-needle.ts'))}';`,
      'export const total = activateSpanProbe().length + dupLeft + dupRight + extTargetValue;',
      '',
    ].join('\n')
  );
  const program = createProtoProgram({
    rootNames: [entryPath],
    currentDirectory: ws.cwd,
  });
  const cwd = ws.cwd;

  const makeReport = (span, overrides = {}) =>
    componentIRDiagnosticReport(
      new ComponentIRDiagnostic(
        'host-name',
        span,
        'probe detail',
        ['constructor'],
        'backend-missing'
      ),
      { target: 'web-components', program, cwd, ...overrides }
    );

  // 1. In-root relative canonical path: located, offset prefix stripped, UTF-16 line/column/length.
  const helperStart = helperText.indexOf('activateSpanProbe');
  const helperSpan = {
    file: canonicalSpanFileName(helperPath, cwd),
    start: helperStart,
    end: helperStart + 'activateSpanProbe'.length,
  };
  const helperReport = makeReport(helperSpan);
  const expectedHelperLoc = lineAndColOf(helperText, 'activateSpanProbe');
  assert.deepEqual(helperReport.located, {
    file: helperPath,
    ...expectedHelperLoc,
    length: helperSpan.end - helperSpan.start,
  });
  assert.deepEqual(helperReport.diagnostic.location, helperReport.located);
  assert.equal(helperReport.message, 'probe detail');
  assert.equal(helperReport.diagnostic.message, 'probe detail');
  assert.deepEqual(helperReport.diagnostic.span, helperSpan);
  assert.equal(helperReport.diagnostic.code, 'host-name');
  assert.equal(helperReport.diagnostic.category, 'backend-missing');
  assert.equal(helperReport.diagnostic.severity, 'info');
  assert.equal(helperReport.exitCode, 2);
  assert.deepEqual(helperReport.diagnostic.callChain, ['constructor']);
  assert.equal(helperReport.diagnostic.capabilityKey, 'target/web-components/host-name');
  assert.equal(helperReport.diagnostic.trackingRef, null);

  // 2. Unique external basename: located in external file by absolute fileName.
  const extPath = outside.file('unique/ext-diag-needle.ts');
  const extText = readFileSync(extPath, 'utf8');
  const extStart = extText.indexOf('extTargetValue');
  const extSpan = {
    file: canonicalSpanFileName(extPath, cwd),
    start: extStart,
    end: extStart + 14,
  };
  assert.equal(extSpan.file, 'ext-diag-needle.ts');
  const extReport = makeReport(extSpan);
  assert.deepEqual(extReport.diagnostic.location, {
    file: extPath,
    ...lineAndColOf(extText, 'extTargetValue'),
    length: 14,
  });
  assert.equal(extReport.message, 'probe detail');

  // 3. Ambiguous external basename: no location, raw span prefix preserved, span retained.
  assert.equal(
    program
      .getSourceFiles()
      .filter((sf) => canonicalSpanFileName(sf.fileName, cwd) === 'dup-diag-needle.ts').length,
    2
  );
  const ambiguousSpan = { file: 'dup-diag-needle.ts', start: 11, end: 19 };
  const ambiguousReport = makeReport(ambiguousSpan);
  const ambiguousPrefix = `${ambiguousSpan.file}:${ambiguousSpan.start}-${ambiguousSpan.end}: `;
  assert.equal(ambiguousReport.located, undefined);
  assert.equal('location' in ambiguousReport.diagnostic, false);
  assert.equal(ambiguousReport.message, `${ambiguousPrefix}probe detail`);
  assert.equal(ambiguousReport.diagnostic.message, `${ambiguousPrefix}probe detail`);
  assert.deepEqual(ambiguousReport.diagnostic.span, ambiguousSpan);
  assert.equal(ambiguousReport.exitCode, 2);

  // 4. Non-existent canonical file name: unresolved, raw prefix preserved.
  const missingSpan = { file: 'src/not-loaded-span.ts', start: 0, end: 4 };
  const missingReport = makeReport(missingSpan);
  assert.equal('location' in missingReport.diagnostic, false);
  assert.equal(missingReport.message, 'src/not-loaded-span.ts:0-4: probe detail');

  // 5. currentDirectory selects the root used by canonicalSpanFileName (project.root contract).
  const subRoot = ws.file('src');
  const subRootSpan = {
    file: canonicalSpanFileName(helperPath, subRoot),
    start: helperStart,
    end: helperSpan.end,
  };
  assert.equal(subRootSpan.file, 'span-diag-helper.ts');
  const subRootReport = makeReport(subRootSpan, { cwd: subRoot });
  assert.equal(subRootReport.message, 'probe detail');
  assert.equal(subRootReport.diagnostic.location.file, helperPath);
  const mismatchedRootReport = makeReport(helperSpan, { cwd: subRoot });
  assert.equal('location' in mismatchedRootReport.diagnostic, false);
  assert.equal(mismatchedRootReport.message, mismatchedRootReport.diagnostic.message);
  assert.ok(mismatchedRootReport.message.startsWith('src/span-diag-helper.ts:'));

  // 6. No program: span cannot be located, raw prefix preserved, policy exitCode unchanged.
  const noProgramReport = makeReport(helperSpan, { program: undefined });
  assert.equal('location' in noProgramReport.diagnostic, false);
  assert.equal(
    noProgramReport.message,
    `${helperSpan.file}:${helperSpan.start}-${helperSpan.end}: probe detail`
  );
  assert.equal(noProgramReport.exitCode, 2);
});

test('compile CLI emits identical canonical spans and source maps for ./-prefixed and absolute entry paths', (t) => {
  const ws = tempWorkspace(t, {
    'src/entry.proto.ts': [
      "import { definePrototype } from '@proto.ui/core/authoring';",
      "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'span-entry', setup() {",
      "  return view => view.el('div', {}, ['canonical-span']);",
      '}});',
      '',
    ].join('\n'),
  });
  const entryArgs = ['./src/./entry.proto.ts', 'src/entry.proto.ts', ws.file('src/entry.proto.ts')];
  const bodies = entryArgs.map((entryArg) => {
    const run = ws.runCli(['compile', entryArg, '--target', 'react', '--sourcemap', '--json']);
    assert.equal(run.status, 0, `${entryArg}: ${run.stderr}`);
    assert.equal(run.stderr, '');
    return JSON.parse(run.stdout);
  });

  const [first] = bodies;
  assert.equal(first.status, 'ok');
  assert.equal(first.sourceMap.version, 3);
  assert.ok(Array.isArray(first.origins) && first.origins.length > 0);
  for (const body of bodies.slice(1)) {
    assert.deepEqual(body, first);
  }

  assert.ok(first.sourceMap.sources.includes('src/entry.proto.ts'));
  for (const source of first.sourceMap.sources) {
    assert.equal(path.isAbsolute(source), false, source);
    assert.equal(source.startsWith('..'), false, source);
    assert.equal(canonicalSpanFileName(path.resolve(ws.cwd, source), ws.cwd), source);
  }
  const entrySourceIndex = first.sourceMap.sources.indexOf('src/entry.proto.ts');
  assert.equal(
    first.sourceMap.sourcesContent[entrySourceIndex],
    readFileSync(ws.file('src/entry.proto.ts'), 'utf8')
  );
  for (const origin of first.origins) {
    assert.ok(first.sourceMap.sources.includes(origin.file), origin.file);
    assert.ok(origin.line >= 1 && origin.column >= 1);
    assert.ok(origin.end >= origin.start);
  }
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
    "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}},",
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

// ---------------------------------------------------------------------------
// 5. Real SDK end-to-end compile & runtime failure localization (TS, Node/V8, Rust)
// ---------------------------------------------------------------------------

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseStackFramesForFile(stack, filePath) {
  const escapedUrl = escapeRegExp(pathToFileURL(filePath).href);
  const escapedPath = escapeRegExp(filePath);
  const re = new RegExp(`(?:${escapedUrl}|${escapedPath}):(\\d+):(\\d+)`, 'g');
  const frames = [];
  for (const match of String(stack ?? '').matchAll(re)) {
    frames.push({ line: Number(match[1]), column: Number(match[2]) });
  }
  return frames;
}

function linkCompilerSupport(dir, { includeReact = false } = {}) {
  const scopeDir = path.join(dir, 'node_modules', '@proto.ui');
  mkdirSync(scopeDir, { recursive: true });
  symlinkSync(compilerPackageDir, path.join(scopeDir, 'compiler'), 'dir');
  symlinkSync(
    path.resolve(compilerPackageDir, '../modules/feedback'),
    path.join(scopeDir, 'module-feedback'),
    'dir'
  );
  if (includeReact) {
    symlinkSync(
      path.dirname(require.resolve('react/package.json')),
      path.join(dir, 'node_modules', 'react'),
      'dir'
    );
  }
}

test('Real TypeScript SDK (tsc) compile diagnostics resolve through emitted Source Map v3 to multi-file Proto sources', (t) => {
  const fx = multiFileFixture(t);
  assert.ok(fx.ir.id, 'expected stable component ID on produced IR');

  const dir = mkdtempSync(path.join(realpathSync(tmpdir()), 'proto-c57-tsc-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  linkCompilerSupport(dir);

  const genPath = path.join(dir, 'C57Counter.ts');
  const mapPath = `${genPath}.map`;
  const artifact = emitWebComponentsWithSourceMap(fx.ir, {
    file: 'C57Counter.ts',
    sources: fx.sources,
  });
  writeFileSync(genPath, artifact.code);
  writeFileSync(mapPath, JSON.stringify(artifact.sourceMap));

  const tsOptions = {
    target: ts.ScriptTarget.ES2022,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    allowImportingTsExtensions: true,
    strict: true,
    noEmit: true,
  };

  // Baseline: unmodified generated output must typecheck cleanly with real tsc.
  const baselineDiags = ts.getPreEmitDiagnostics(ts.createProgram([genPath], tsOptions));
  assert.equal(
    baselineDiags.length,
    0,
    ts.formatDiagnostics(baselineDiags, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => dir,
      getNewLine: () => '\n',
    })
  );

  // Inject real TypeScript type errors on mapped statements across all 3 authored files
  // without altering line numbers so the emitted Source Map v3 stays aligned 1-to-1.
  let brokenCode = artifact.code;
  const replacements = [
    ['const doubled =', 'const doubled: string ='],
    ['const next =', 'const next: string ='],
    ['const currentScaled =', 'const currentScaled: boolean ='],
  ];
  for (const [before, after] of replacements) {
    assert.ok(brokenCode.includes(before), `missing expected generated statement: ${before}`);
    brokenCode = brokenCode.replace(before, after);
  }
  assert.equal(
    brokenCode.split('\n').length,
    artifact.code.split('\n').length,
    'type-error injection must preserve line numbers'
  );
  writeFileSync(genPath, brokenCode);

  const loadedMap = JSON.parse(readFileSync(mapPath, 'utf8'));
  const diagnostics = ts
    .getPreEmitDiagnostics(ts.createProgram([genPath], tsOptions))
    .filter((d) => d.file && path.resolve(d.file.fileName) === path.resolve(genPath));
  const typeErrors = diagnostics.filter((d) => d.code === 2322);
  // 3 injected declaration type mismatches + 1 downstream return-type mismatch on `return doubled + step;`.
  assert.equal(typeErrors.length, 4, `expected 4 TS2322 errors, got ${typeErrors.length}`);

  const resolvedLocations = [];
  for (const diag of typeErrors) {
    assert.ok(diag.file && diag.start !== undefined);
    const { line, character } = diag.file.getLineAndCharacterOfPosition(diag.start);
    const genLine = line + 1;
    const genCol = character + 1;

    const fromMap = resolveSourceMapPosition(loadedMap, genLine, genCol);
    assert.ok(fromMap, `TS${diag.code} at ${genLine}:${genCol} was unmapped in .map`);
    assert.notEqual(fromMap.source, '<unknown>');
    assert.notEqual(fromMap.line, 1);

    const fromOrigin = resolveOriginPosition(artifact.origins, genLine, genCol);
    assert.ok(fromOrigin, `TS${diag.code} at ${genLine}:${genCol} missing in origins table`);
    assert.equal(fromOrigin.file, fromMap.source);
    assert.equal(fromOrigin.line, fromMap.line);
    assert.equal(fromOrigin.column, fromMap.column);
    assert.ok(fromOrigin.end > fromOrigin.start, 'expected non-empty authored byte span');

    resolvedLocations.push({
      file: fromMap.source,
      line: fromMap.line,
      column: fromMap.column,
    });
  }

  const expectedDoubled = lineAndColOf(fx.texts['helpers.ts'], 'doubled = count * 2');
  const expectedReturn = lineAndColOf(fx.texts['helpers.ts'], 'return doubled + step;');
  const expectedNext = lineAndColOf(fx.texts['counter-hook.ts'], 'next = run.get(count) + delta');
  const expectedCurrentScaled = lineAndColOf(
    fx.texts['counter.proto.ts'],
    'currentScaled = run.get(scaled)'
  );

  for (const expected of [
    { file: 'helpers.ts', line: expectedDoubled.line, column: expectedDoubled.column },
    { file: 'helpers.ts', line: expectedReturn.line, column: expectedReturn.column },
    { file: 'counter-hook.ts', line: expectedNext.line, column: expectedNext.column },
    {
      file: 'counter.proto.ts',
      line: expectedCurrentScaled.line,
      column: expectedCurrentScaled.column,
    },
  ]) {
    assert.ok(
      resolvedLocations.some(
        (loc) =>
          loc.file === expected.file && loc.line === expected.line && loc.column === expected.column
      ),
      `expected resolved TS2322 at ${expected.file}:${expected.line}:${expected.column}, got ${JSON.stringify(resolvedLocations)}`
    );
  }
});

test('Real Node/V8 runtime exception stack frames resolve through emitted Source Map v3 across Web Components and React', async (t) => {
  const helpersText = [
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
    "  name: 'c57-runtime-hook',",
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
    "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}},",
    "  name: 'c57-runtime-counter',",
    '  setup(def) {',
    '    const props = def.props.define({',
    "      step: { type: 'number', default: 1 },",
    '    });',
    '    const { count, bump } = useCounterState();',
    "    const capped = def.state.define<number>('capped', {",
    '      initialize: () => 0,',
    '      constraints: { min: 0, max: 5 },',
    '    });',
    "    const applyScaled = def.action<[delta: number], void>('applyScaled', (run, delta) => {",
    '      const val = scaleCount(run.get(count) + delta, run.get(props.step));',
    '      run.set(capped, val);',
    '    });',
    "    def.expose.state('count', count);",
    "    def.expose.state('capped', capped);",
    "    def.expose.action('bump', bump);",
    "    def.expose.action('applyScaled', applyScaled);",
    '    return (view) =>',
    "      view.el('span', {}, [view.get(capped) > 0 ? 'capped' : 'zero']);",
    '  },',
    '});',
    '',
  ].join('\n');

  const seedText = [
    "import { definePrototype } from '@proto.ui/core/authoring';",
    "import { scaleCount } from './helpers';",
    '',
    "export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}},",
    "  name: 'c57-react-seed',",
    '  setup(def) {',
    "    const seed = def.state.define<number>('seed', {",
    '      initialize: () => scaleCount(5, 1),',
    '      constraints: { min: 0, max: 5 },',
    '    });',
    "    def.expose.state('seed', seed);",
    "    return (view) => view.el('span', {}, [view.get(seed) > 0 ? 'ok' : 'zero']);",
    '  },',
    '});',
    '',
  ].join('\n');

  const ws = tempWorkspace(t, {
    'helpers.ts': helpersText,
    'counter-hook.ts': hookText,
    'counter.proto.ts': entryText,
    'seed.proto.ts': seedText,
  });

  const wcProgram = createProtoProgram({
    rootNames: [ws.file('counter.proto.ts')],
    currentDirectory: ws.cwd,
  });
  const wcProduced = produceComponentIR(wcProgram, {
    fileName: ws.file('counter.proto.ts'),
    publicName: 'C57Runtime',
  });
  assert.equal(wcProduced.status, 'produced', JSON.stringify(wcProduced.diagnostics));
  const wcSources = sourceTextsFromProgram(wcProgram, ws.cwd);

  const reactProgram = createProtoProgram({
    rootNames: [ws.file('seed.proto.ts')],
    currentDirectory: ws.cwd,
  });
  const reactProduced = produceComponentIR(reactProgram, {
    fileName: ws.file('seed.proto.ts'),
    publicName: 'C57ReactSeed',
  });
  assert.equal(reactProduced.status, 'produced', JSON.stringify(reactProduced.diagnostics));
  const reactSources = sourceTextsFromProgram(reactProgram, ws.cwd);

  const runDir = mkdtempSync(path.join(realpathSync(tmpdir()), 'proto-c57-v8-'));
  t.after(() => rmSync(runDir, { recursive: true, force: true }));
  linkCompilerSupport(runDir, { includeReact: true });

  // 1. Web Components native Node 24 execution (unmodified emitted .mts + .mts.map)
  const wcArtifact = emitWebComponentsWithSourceMap(wcProduced.component, {
    file: 'C57Runtime.mts',
    sources: wcSources,
  });
  const wcPath = path.join(runDir, 'C57Runtime.mts');
  const wcMapPath = `${wcPath}.map`;
  writeFileSync(wcPath, wcArtifact.code);
  writeFileSync(wcMapPath, JSON.stringify(wcArtifact.sourceMap));
  const wcLoadedMap = JSON.parse(readFileSync(wcMapPath, 'utf8'));

  const window = new Window();
  const prevHTMLElement = globalThis.HTMLElement;
  const prevCustomEvent = globalThis.CustomEvent;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.CustomEvent = window.CustomEvent;
  t.after(() => {
    globalThis.HTMLElement = prevHTMLElement;
    globalThis.CustomEvent = prevCustomEvent;
    window.happyDOM.close();
  });

  const { C57Runtime } = await import(pathToFileURL(wcPath).href);
  window.customElements.define('c57-runtime-counter', C57Runtime);
  const el = window.document.createElement('c57-runtime-counter');
  window.document.body.append(el);

  // 1a. Real runtime RangeError in imported hook (counter-hook.ts: run.set(count, next);)
  let hookError;
  try {
    el.bump(150);
  } catch (err) {
    hookError = err;
  }
  assert.ok(hookError instanceof RangeError, `expected RangeError, got ${hookError}`);
  assert.match(hookError.message, /C57Runtime\.count/);
  const hookFrames = parseStackFramesForFile(hookError.stack, wcPath);
  assert.ok(
    hookFrames.length > 0,
    `expected V8 stack frame in C57Runtime.mts:\n${hookError.stack}`
  );
  const hookResolved = resolveSourceMapPosition(
    wcLoadedMap,
    hookFrames[0].line,
    hookFrames[0].column
  );
  const expectedHookSet = lineAndColOf(hookText, 'run.set(count, next);');
  assert.equal(hookResolved?.source, 'counter-hook.ts');
  assert.equal(hookResolved?.line, expectedHookSet.line);
  assert.equal(hookResolved?.column, expectedHookSet.column);

  // 1b. Real runtime RangeError in entry prototype (counter.proto.ts: run.set(capped, val);)
  let entryError;
  try {
    el.applyScaled(4);
  } catch (err) {
    entryError = err;
  }
  assert.ok(entryError instanceof RangeError, `expected RangeError, got ${entryError}`);
  assert.match(entryError.message, /C57Runtime\.capped/);
  const entryFrames = parseStackFramesForFile(entryError.stack, wcPath);
  assert.ok(
    entryFrames.length > 0,
    `expected V8 stack frame in C57Runtime.mts:\n${entryError.stack}`
  );
  const entryResolved = resolveSourceMapPosition(
    wcLoadedMap,
    entryFrames[0].line,
    entryFrames[0].column
  );
  const expectedEntrySet = lineAndColOf(entryText, 'run.set(capped, val);');
  assert.equal(entryResolved?.source, 'counter.proto.ts');
  assert.equal(entryResolved?.line, expectedEntrySet.line);
  assert.equal(entryResolved?.column, expectedEntrySet.column);

  // 1c. Real runtime Error inside imported helper (helpers.ts: const doubled = count * 2;)
  const helperThrowPath = path.join(runDir, 'C57HelperThrow.mts');
  const helperThrowCode = wcArtifact.code.replace(
    /const doubled = [^;]+;/,
    "const doubled: number = (() => { throw new Error('c57-helper-runtime'); })();"
  );
  assert.notEqual(helperThrowCode, wcArtifact.code, 'expected helper statement in generated code');
  assert.equal(helperThrowCode.split('\n').length, wcArtifact.code.split('\n').length);
  writeFileSync(helperThrowPath, helperThrowCode);
  const { C57Runtime: C57HelperThrow } = await import(pathToFileURL(helperThrowPath).href);
  window.customElements.define('c57-helper-throw', C57HelperThrow);
  const helperEl = window.document.createElement('c57-helper-throw');
  window.document.body.append(helperEl);

  let helperError;
  try {
    helperEl.applyScaled(1);
  } catch (err) {
    helperError = err;
  }
  assert.ok(helperError instanceof Error && helperError.message === 'c57-helper-runtime');
  const helperFrames = parseStackFramesForFile(helperError.stack, helperThrowPath);
  assert.ok(
    helperFrames.length > 0,
    `expected V8 stack frame in C57HelperThrow.mts:\n${helperError.stack}`
  );
  const helperResolved = resolveSourceMapPosition(
    wcLoadedMap,
    helperFrames[0].line,
    helperFrames[0].column
  );
  const expectedHelperDoubled = lineAndColOf(helpersText, 'doubled = count * 2');
  assert.equal(helperResolved?.source, 'helpers.ts');
  assert.equal(helperResolved?.line, expectedHelperDoubled.line);
  assert.equal(helperResolved?.column, expectedHelperDoubled.column);

  // 2. React native Node 24 execution via renderToStaticMarkup (unmodified emitted .mts + .mts.map)
  const reactArtifact = emitReactWithSourceMap(reactProduced.component, {
    file: 'C57ReactSeed.mts',
    sources: reactSources,
  });
  const reactPath = path.join(runDir, 'C57ReactSeed.mts');
  const reactMapPath = `${reactPath}.map`;
  writeFileSync(reactPath, reactArtifact.code);
  writeFileSync(reactMapPath, JSON.stringify(reactArtifact.sourceMap));
  const reactLoadedMap = JSON.parse(readFileSync(reactMapPath, 'utf8'));

  const { C57ReactSeed } = await import(pathToFileURL(reactPath).href);
  let reactError;
  try {
    renderToStaticMarkup(createElement(C57ReactSeed, {}));
  } catch (err) {
    reactError = err;
  }
  assert.ok(reactError instanceof RangeError, `expected RangeError, got ${reactError}`);
  assert.match(reactError.message, /C57ReactSeed\.seed/);
  const reactFrames = parseStackFramesForFile(reactError.stack, reactPath);
  assert.ok(
    reactFrames.length > 0,
    `expected V8 stack frame in C57ReactSeed.mts:\n${reactError.stack}`
  );
  const reactResolved = resolveSourceMapPosition(
    reactLoadedMap,
    reactFrames[0].line,
    reactFrames[0].column
  );
  const expectedSeedState = lineAndColOf(seedText, "def.state.define<number>('seed'");
  assert.equal(reactResolved?.source, 'seed.proto.ts');
  assert.equal(reactResolved?.line, expectedSeedState.line);
  assert.equal(reactResolved?.column, expectedSeedState.column);
});

test('Real Rust SDK (rustc) compile diagnostics and compiled binary runtime panics resolve through emitted Source Map v3 to multi-file Proto sources', (t) => {
  const tools = resolveRustTools(
    t,
    ['rustc'],
    'cannot verify real rustc compile and runtime panic source-map localization'
  );
  if (!tools) return;

  const fx = multiFileFixture(t);
  const scaleBeh = fx.ir.behaviors.find((b) => b.binding.name === 'scaleCount');
  const bumpBeh = fx.ir.behaviors.find((b) => b.binding.name === 'bump');
  const onScaledBeh = fx.ir.behaviors.find((b) => b.binding.name === 'onScaled');
  assert.ok(scaleBeh && bumpBeh && onScaledBeh, 'expected all 3 multi-file behaviors in IR');

  const doubledStmt = scaleBeh.body.find((s) => s.kind === 'let' && s.binding.name === 'doubled');
  const nextStmt = bumpBeh.body.find((s) => s.kind === 'let' && s.binding.name === 'next');
  const setStmt = bumpBeh.body.find((s) => s.kind === 'set');
  const currentScaledStmt = onScaledBeh.body.find(
    (s) => s.kind === 'let' && s.binding.name === 'currentScaled'
  );
  const emitStmt = onScaledBeh.body.find((s) => s.kind === 'emit');
  assert.ok(doubledStmt && nextStmt && setStmt && currentScaledStmt && emitStmt);

  const doubledSpan = doubledStmt.binding.source ?? doubledStmt.source;
  const nextSpan = nextStmt.binding.source ?? nextStmt.source;
  const setSpan = setStmt.source;
  const currentScaledSpan = currentScaledStmt.binding.source ?? currentScaledStmt.source;
  const emitSpan = emitStmt.source;

  const expectedDoubled = lineAndColOf(fx.texts['helpers.ts'], 'doubled = count * 2');
  const expectedNext = lineAndColOf(fx.texts['counter-hook.ts'], 'next = run.get(count) + delta');
  const expectedSet = lineAndColOf(fx.texts['counter-hook.ts'], 'run.set(count, next);');
  const expectedCurrentScaled = lineAndColOf(
    fx.texts['counter.proto.ts'],
    'currentScaled = run.get(scaled)'
  );
  const expectedEmit = lineAndColOf(
    fx.texts['counter.proto.ts'],
    'run.emit(noticed, currentScaled);'
  );

  // Confirm emitGpuiWithSourceMap carries the same multi-file authored spans.
  const gpuiArtifact = emitGpuiWithSourceMap(fx.ir, {
    file: 'C57Counter.rs',
    sources: fx.sources,
  });
  assert.ok(
    gpuiArtifact.origins.some((o) => o.file === 'helpers.ts' && o.line === expectedDoubled.line),
    'expected helpers.ts origin in GPUI output'
  );
  assert.ok(
    gpuiArtifact.origins.some((o) => o.file === 'counter-hook.ts' && o.line === expectedSet.line),
    'expected counter-hook.ts origin in GPUI output'
  );
  assert.ok(
    gpuiArtifact.origins.some((o) => o.file === 'counter.proto.ts' && o.line === expectedEmit.line),
    'expected counter.proto.ts origin in GPUI output'
  );

  const rustDir = mkdtempSync(path.join(realpathSync(tmpdir()), 'proto-c57-rustc-'));
  t.after(() => rmSync(rustDir, { recursive: true, force: true }));

  const rPath = (...segments) => ({
    kind: 'path',
    path: { segments: segments.map((name) => ({ name })) },
  });
  const rType = (name) => ({ kind: 'path', path: { segments: [{ name }] } });
  const rStrRef = { kind: 'ref', to: rType('str') };
  const rParam = (name, type) => ({ kind: 'param', pat: { kind: 'ident', name }, type });

  // Part A: Real rustc --error-format=json compile diagnostics across all 3 authored files.
  const compileErrArtifact = printItemsWithOrigins(
    [
      {
        kind: 'fn',
        name: 'scale_count',
        params: [rParam('count', rType('f64')), rParam('step', rType('f64'))],
        ret: rType('f64'),
        body: {
          stmts: [
            withRustOrigin(
              {
                kind: 'let',
                pat: { kind: 'ident', name: 'doubled' },
                type: rStrRef,
                init: {
                  kind: 'binary',
                  op: '*',
                  left: rPath('count'),
                  right: { kind: 'float', value: 2 },
                },
              },
              doubledSpan,
              'doubled'
            ),
          ],
          tail: {
            kind: 'binary',
            op: '+',
            left: {
              kind: 'cast',
              expr: { kind: 'method', on: rPath('doubled'), name: 'len', args: [] },
              to: rType('f64'),
            },
            right: rPath('step'),
          },
        },
      },
      {
        kind: 'fn',
        name: 'bump',
        params: [rParam('count', rType('f64')), rParam('delta', rType('f64'))],
        ret: rType('f64'),
        body: {
          stmts: [
            withRustOrigin(
              {
                kind: 'let',
                pat: { kind: 'ident', name: 'next' },
                type: rStrRef,
                init: {
                  kind: 'binary',
                  op: '+',
                  left: rPath('count'),
                  right: rPath('delta'),
                },
              },
              nextSpan,
              'next'
            ),
          ],
          tail: {
            kind: 'cast',
            expr: { kind: 'method', on: rPath('next'), name: 'len', args: [] },
            to: rType('f64'),
          },
        },
      },
      {
        kind: 'fn',
        name: 'on_scaled',
        params: [rParam('scaled', rType('f64'))],
        ret: rType('f64'),
        body: {
          stmts: [
            withRustOrigin(
              {
                kind: 'let',
                pat: { kind: 'ident', name: 'current_scaled' },
                type: rType('bool'),
                init: rPath('scaled'),
              },
              currentScaledSpan,
              'currentScaled'
            ),
          ],
          tail: {
            kind: 'if',
            cond: rPath('current_scaled'),
            then: { stmts: [], tail: { kind: 'float', value: 1 } },
            else: { stmts: [], tail: { kind: 'float', value: 0 } },
          },
        },
      },
      {
        kind: 'fn',
        name: 'main',
        params: [],
        body: {
          stmts: [
            {
              kind: 'let',
              pat: { kind: 'wild' },
              init: {
                kind: 'call',
                fn: rPath('on_scaled'),
                args: [
                  {
                    kind: 'call',
                    fn: rPath('scale_count'),
                    args: [
                      {
                        kind: 'call',
                        fn: rPath('bump'),
                        args: [
                          { kind: 'float', value: 0 },
                          { kind: 'float', value: 1 },
                        ],
                      },
                      { kind: 'float', value: 2 },
                    ],
                  },
                ],
              },
            },
          ],
        },
      },
    ],
    { file: 'c57_compile_err.rs', sources: fx.sources }
  );

  const errRsPath = path.join(rustDir, 'c57_compile_err.rs');
  const errMapPath = `${errRsPath}.map`;
  const errBinPath = path.join(rustDir, 'c57_compile_err');
  writeFileSync(errRsPath, compileErrArtifact.code);
  writeFileSync(errMapPath, JSON.stringify(compileErrArtifact.sourceMap));
  const loadedErrMap = JSON.parse(readFileSync(errMapPath, 'utf8'));

  const rustcCheck = spawnSync(
    tools.rustc,
    ['--edition=2021', '--error-format=json', errRsPath, '-o', errBinPath],
    { encoding: 'utf8' }
  );
  assert.notEqual(rustcCheck.status, 0, 'expected real rustc compile failure on type mismatches');

  const rustcMessages = rustcCheck.stderr
    .split(/\r?\n/)
    .filter((line) => line.trim().startsWith('{'))
    .map((line) => JSON.parse(line));
  const rustcTypeErrors = rustcMessages.filter(
    (msg) => msg.level === 'error' && msg.code?.code === 'E0308'
  );
  assert.equal(
    rustcTypeErrors.length,
    3,
    `expected 3 rustc E0308 diagnostics, got ${rustcTypeErrors.length}:\n${rustcCheck.stderr}`
  );

  const rustResolvedByFile = new Map();
  for (const msg of rustcTypeErrors) {
    const primary = msg.spans?.find((s) => s.is_primary);
    assert.ok(primary, `expected primary span on rustc diagnostic: ${JSON.stringify(msg)}`);
    const fromMap = resolveSourceMapPosition(
      loadedErrMap,
      primary.line_start,
      primary.column_start
    );
    assert.ok(
      fromMap,
      `rustc E0308 at ${primary.line_start}:${primary.column_start} was unmapped in .map`
    );
    assert.notEqual(fromMap.source, '<unknown>');
    assert.notEqual(fromMap.line, 1);

    const fromOrigin = resolveOriginPosition(
      compileErrArtifact.origins,
      primary.line_start,
      primary.column_start
    );
    assert.ok(fromOrigin);
    assert.equal(fromOrigin.file, fromMap.source);
    assert.equal(fromOrigin.line, fromMap.line);
    assert.equal(fromOrigin.column, fromMap.column);
    rustResolvedByFile.set(fromMap.source, fromMap);
  }

  assert.equal(rustResolvedByFile.get('helpers.ts')?.line, expectedDoubled.line);
  assert.equal(rustResolvedByFile.get('helpers.ts')?.column, expectedDoubled.column);
  assert.equal(rustResolvedByFile.get('counter-hook.ts')?.line, expectedNext.line);
  assert.equal(rustResolvedByFile.get('counter-hook.ts')?.column, expectedNext.column);
  assert.equal(rustResolvedByFile.get('counter.proto.ts')?.line, expectedCurrentScaled.line);
  assert.equal(rustResolvedByFile.get('counter.proto.ts')?.column, expectedCurrentScaled.column);

  // Part B: Real compiled Rust binary runtime panic! localization across multi-file spans.
  const panicArtifact = printItemsWithOrigins(
    [
      {
        kind: 'fn',
        name: 'check_hook_write',
        params: [rParam('next', rType('f64'))],
        body: {
          stmts: [
            {
              kind: 'expr',
              expr: {
                kind: 'if',
                cond: {
                  kind: 'binary',
                  op: '>',
                  left: rPath('next'),
                  right: { kind: 'float', value: 100 },
                },
                then: {
                  stmts: [
                    withRustOrigin(
                      {
                        kind: 'expr',
                        expr: {
                          kind: 'macro',
                          path: { segments: [{ name: 'panic' }] },
                          args: [{ kind: 'str', value: 'C57Counter.count requires <= 100' }],
                        },
                      },
                      setSpan,
                      'count'
                    ),
                  ],
                },
              },
            },
          ],
        },
      },
      {
        kind: 'fn',
        name: 'check_entry_scaled',
        params: [rParam('current_scaled', rType('f64'))],
        body: {
          stmts: [
            {
              kind: 'expr',
              expr: {
                kind: 'if',
                cond: {
                  kind: 'binary',
                  op: '>',
                  left: rPath('current_scaled'),
                  right: { kind: 'float', value: 5 },
                },
                then: {
                  stmts: [
                    withRustOrigin(
                      {
                        kind: 'expr',
                        expr: {
                          kind: 'macro',
                          path: { segments: [{ name: 'panic' }] },
                          args: [{ kind: 'str', value: 'C57Counter.noticed requires <= 5' }],
                        },
                      },
                      emitSpan,
                      'noticed'
                    ),
                  ],
                },
              },
            },
          ],
        },
      },
      {
        kind: 'fn',
        name: 'main',
        params: [],
        body: {
          stmts: [
            {
              kind: 'let',
              pat: { kind: 'ident', name: 'mode' },
              init: {
                kind: 'method',
                on: {
                  kind: 'method',
                  on: { kind: 'call', fn: rPath('std', 'env', 'args'), args: [] },
                  name: 'nth',
                  args: [{ kind: 'int', value: 1 }],
                },
                name: 'unwrap_or_default',
                args: [],
              },
            },
            {
              kind: 'expr',
              expr: {
                kind: 'if',
                cond: {
                  kind: 'binary',
                  op: '==',
                  left: rPath('mode'),
                  right: { kind: 'str', value: 'hook' },
                },
                then: {
                  stmts: [
                    {
                      kind: 'expr',
                      expr: {
                        kind: 'call',
                        fn: rPath('check_hook_write'),
                        args: [{ kind: 'float', value: 150 }],
                      },
                    },
                  ],
                },
                else: {
                  stmts: [
                    {
                      kind: 'expr',
                      expr: {
                        kind: 'call',
                        fn: rPath('check_entry_scaled'),
                        args: [{ kind: 'float', value: 12 }],
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
      },
    ],
    { file: 'c57_runtime_panic.rs', sources: fx.sources }
  );

  const panicRsPath = path.join(rustDir, 'c57_runtime_panic.rs');
  const panicMapPath = `${panicRsPath}.map`;
  const panicBinPath = path.join(rustDir, 'c57_runtime_panic');
  writeFileSync(panicRsPath, panicArtifact.code);
  writeFileSync(panicMapPath, JSON.stringify(panicArtifact.sourceMap));
  const loadedPanicMap = JSON.parse(readFileSync(panicMapPath, 'utf8'));

  const builtPanic = spawnSync(tools.rustc, ['--edition=2021', panicRsPath, '-o', panicBinPath], {
    encoding: 'utf8',
  });
  assert.equal(builtPanic.status, 0, builtPanic.stderr);

  const panicLocRe = /c57_runtime_panic\.rs:(\d+):(\d+)/;

  const hookPanic = spawnSync(panicBinPath, ['hook'], {
    encoding: 'utf8',
    env: { ...process.env, RUST_BACKTRACE: '0' },
  });
  assert.notEqual(hookPanic.status, 0, 'expected compiled Rust binary to panic on hook path');
  assert.match(hookPanic.stderr, /C57Counter\.count requires <= 100/);
  const hookPanicMatch = hookPanic.stderr.match(panicLocRe);
  assert.ok(hookPanicMatch, `expected panic file:line:col in stderr:\n${hookPanic.stderr}`);
  const hookPanicPos = resolveSourceMapPosition(
    loadedPanicMap,
    Number(hookPanicMatch[1]),
    Number(hookPanicMatch[2])
  );
  assert.equal(hookPanicPos?.source, 'counter-hook.ts');
  assert.equal(hookPanicPos?.line, expectedSet.line);
  assert.equal(hookPanicPos?.column, expectedSet.column);

  const entryPanic = spawnSync(panicBinPath, ['entry'], {
    encoding: 'utf8',
    env: { ...process.env, RUST_BACKTRACE: '0' },
  });
  assert.notEqual(entryPanic.status, 0, 'expected compiled Rust binary to panic on entry path');
  assert.match(entryPanic.stderr, /C57Counter\.noticed requires <= 5/);
  const entryPanicMatch = entryPanic.stderr.match(panicLocRe);
  assert.ok(entryPanicMatch, `expected panic file:line:col in stderr:\n${entryPanic.stderr}`);
  const entryPanicPos = resolveSourceMapPosition(
    loadedPanicMap,
    Number(entryPanicMatch[1]),
    Number(entryPanicMatch[2])
  );
  assert.equal(entryPanicPos?.source, 'counter.proto.ts');
  assert.equal(entryPanicPos?.line, expectedEmit.line);
  assert.equal(entryPanicPos?.column, expectedEmit.column);
});
