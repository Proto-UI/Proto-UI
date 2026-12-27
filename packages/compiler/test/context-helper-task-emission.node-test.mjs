import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { PROTO_TARGETS, numberBits } from '@proto.ui/compiler/ir';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { authoredContextTaskSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compilerRoot = fileURLToPath(new URL('../', import.meta.url));

async function typecheckGenerated(t, target, code, extraFiles = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), `proto-wave4-${target}-`));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const link = async (mod, dest) => {
    const targetPath = path.join(dir, 'node_modules', mod);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await symlink(dest, targetPath, 'dir');
  };
  await link('@proto.ui/compiler', compilerRoot);
  if (target === 'react') {
    for (const mod of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
      await link(mod, path.dirname(require.resolve(`${mod}/package.json`)));
    }
  } else if (target === 'vue3') {
    await link('vue', path.dirname(require.resolve('vue/package.json')));
  } else if (target === 'vue2') {
    await link('vue', path.dirname(require.resolve('vue2/package.json')));
  }
  const entry = path.join(dir, 'generated.ts');
  await writeFile(entry, code);
  for (const [name, content] of Object.entries(extraFiles)) {
    await writeFile(path.join(dir, name), content);
  }
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([entry], {
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      types: [],
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
    })
  );
  assert.equal(
    diagnostics.length,
    0,
    `[${target}] TypeScript diagnostics:\n${ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (f) => f,
      getCurrentDirectory: () => dir,
      getNewLine: () => '\n',
    })}\n--- Generated ---\n${code}`
  );
}

const EMITTERS = [
  ['react', emitReact],
  ['vue3', emitVue3],
  ['vue2', emitVue2],
  ['web-components', emitWebComponents],
];

const span = { file: 'synthetic.proto.ts', start: 0, end: 1 };
const bind = (id, name, type) => ({ id, name, type, source: span });
const num = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });
const txt = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const ret = (value) => ({ kind: 'return', ...(value ? { value } : {}), source: span });

const delayTypes = () => [
  { kind: 'record', fields: [{ name: 'value', type: 'number', source: span }], source: span },
  { kind: 'text-literal', value: 'invalid-duration', source: span },
  { kind: 'record', fields: [{ name: 'error', type: 'data:1', source: span }], source: span },
  {
    kind: 'tagged',
    discriminant: 'kind',
    cases: [
      { tag: 'ok', payload: 'data:0', source: span },
      { tag: 'err', payload: 'data:2', source: span },
    ],
    source: span,
  },
];

const delayExtern = () => ({
  intrinsic: 'delay',
  binding: bind('ext_delay', 'delay', 'data:3'),
  name: 'delay',
  params: [bind('ms', 'ms', 'number')],
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: [...PROTO_TARGETS],
});

test('pure part-read in non-inlined helpers, event predicates, observers, and provider-only projections compiles cleanly on all TS targets', async (t) => {
  const partsOfItems = {
    kind: 'capOp',
    cap: 'anatomy',
    op: 'partsOf',
    args: [txt('fam'), txt('item')],
    source: span,
  };
  const partCountExpr = {
    kind: 'capOp',
    cap: 'anatomy',
    op: 'length',
    args: [partsOfItems],
    source: span,
  };
  const indexOfSelfExpr = {
    kind: 'capOp',
    cap: 'anatomy',
    op: 'indexOfSelf',
    args: [txt('fam')],
    source: span,
  };

  // 1. Helper + event predicate + observer reading partsOf/indexOfSelf with no props.
  const irHelpers = {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source: span,
    },
    version: 6,
    id: 'part-read-helpers',
    name: 'PartReadHelpers',
    source: span,
    types: [
      { kind: 'parts', family: 'fam', role: 'item', source: span },
      {
        kind: 'record',
        fields: [
          { name: 'key', type: 'text', source: span },
          { name: 'code', type: 'text', source: span },
          { name: 'repeat', type: 'bool', source: span },
          { name: 'altKey', type: 'bool', source: span },
          { name: 'ctrlKey', type: 'bool', source: span },
          { name: 'metaKey', type: 'bool', source: span },
          { name: 'shiftKey', type: 'bool', source: span },
        ],
        source: span,
      },
    ],
    keys: [],
    externs: [],
    families: [
      {
        id: 'fam',
        debugName: 'Fam',
        source: span,
        roles: [
          { name: 'root', states: [], actions: [], focusSelf: false, source: span },
          { name: 'item', states: [], actions: [], focusSelf: false, source: span },
        ],
      },
    ],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    fields: [{ kind: 'state', binding: bind('last', 'last', 'number'), init: 'init_last' }],
    signals: [],
    projections: [{ name: 'last', fn: 'read_last' }],
    actions: [{ name: 'sync', fn: 'act_sync' }],
    tasks: [],
    created: [],
    capabilities: [
      { kind: 'anatomy', inputs: [], meta: { family: 'fam', role: 'root' }, source: span },
    ],
    connections: [
      {
        event: 'key.down',
        payload: 'data:1',
        fn: 'on_key',
        response: { kind: 'prevent-default', when: 'should_prevent' },
        source: span,
      },
    ],
    observers: [{ watched: ['watch_index'], fn: 'on_observed', source: span }],
    behaviors: [
      {
        binding: bind('init_last', 'initLast', 'number'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret(num(0))],
      },
      {
        binding: bind('read_last', 'readLast', 'number'),
        phase: 'pure',
        params: [],
        dependencies: ['last'],
        body: [ret({ kind: 'state', id: 'last' })],
      },
      {
        binding: bind('helper_count', 'helperCount', 'number'),
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'if',
            test: { kind: 'bin', op: 'gt', left: partCountExpr, right: num(0) },
            then: [ret(partCountExpr)],
            else: [ret(num(0))],
            source: span,
          },
        ],
      },
      {
        binding: bind('should_prevent', 'shouldPrevent', 'bool'),
        phase: 'pure',
        params: [bind('p_ev', 'ev', 'data:1')],
        dependencies: [],
        body: [
          ret({
            kind: 'bin',
            op: 'gt',
            left: { kind: 'call', fn: 'helper_count', args: [] },
            right: num(0),
          }),
        ],
      },
      {
        binding: bind('watch_index', 'watchIndex', 'number'),
        phase: 'pure',
        params: [],
        dependencies: ['last'],
        body: [
          ret({
            kind: 'bin',
            op: 'add',
            left: { kind: 'state', id: 'last' },
            right: indexOfSelfExpr,
          }),
        ],
      },
      {
        binding: bind('act_sync', 'sync', 'unit'),
        phase: 'action',
        params: [],
        dependencies: [],
        body: [
          {
            kind: 'set',
            target: 'last',
            value: { kind: 'call', fn: 'helper_count', args: [] },
            source: span,
          },
        ],
      },
      {
        binding: bind('on_key', 'onKey', 'unit'),
        phase: 'action',
        params: [bind('p_k', 'ev', 'data:1')],
        dependencies: [],
        body: [{ kind: 'set', target: 'last', value: indexOfSelfExpr, source: span }],
      },
      {
        binding: bind('on_observed', 'onObserved', 'unit'),
        phase: 'action',
        params: [],
        dependencies: [],
        body: [ret()],
      },
    ],
    view: { kind: 'element', tag: 'div', children: [{ kind: 'slot', source: span }], source: span },
  };
  validateComponent(irHelpers);

  // 2. PR2305-WC-PROVIDER-PART-READ-INPUTS-001: provider-only pure partsOf/indexOfSelf read
  // with zero props, zero consumed Context, and zero ordinary projections.
  const irProviderOnly = {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source: span,
    },
    version: 6,
    id: 'part-read-provider-only',
    name: 'PartReadProviderOnly',
    source: span,
    types: [{ kind: 'parts', family: 'fam', role: 'item', source: span }],
    keys: [
      { binding: bind('k_count', 'COUNT', 'number'), debugName: 'COUNT', exportName: 'COUNT' },
    ],
    externs: [],
    families: [
      {
        id: 'fam',
        debugName: 'Fam',
        source: span,
        roles: [
          { name: 'root', states: [], actions: [], focusSelf: false, source: span },
          { name: 'item', states: [], actions: [], focusSelf: false, source: span },
        ],
      },
    ],
    components: [],
    props: [],
    consumes: [],
    provides: [{ key: 'k_count', fn: 'provided_count', source: span }],
    fields: [],
    signals: [],
    projections: [],
    actions: [],
    tasks: [],
    created: [],
    capabilities: [
      { kind: 'anatomy', inputs: [], meta: { family: 'fam', role: 'root' }, source: span },
    ],
    behaviors: [
      {
        binding: bind('provided_count', 'providedCount', 'number'),
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [
          ret({
            kind: 'bin',
            op: 'add',
            left: partCountExpr,
            right: indexOfSelfExpr,
          }),
        ],
      },
    ],
    view: { kind: 'element', tag: 'div', children: [{ kind: 'slot', source: span }], source: span },
  };
  validateComponent(irProviderOnly);

  for (const [target, emit] of EMITTERS) {
    await typecheckGenerated(t, target, emit(irHelpers));
    await typecheckGenerated(t, target, emit(irProviderOnly));
  }
});

test('native task and direct action reading Context with no host Inputs compile cleanly on all TS targets', async (t) => {
  const ir = {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source: span,
    },
    version: 6,
    id: 'context-only-task',
    name: 'ContextOnlyTask',
    source: span,
    types: delayTypes(),
    keys: [{ binding: bind('k_step', 'STEP', 'number'), debugName: 'STEP', exportName: 'STEP' }],
    externs: [delayExtern()],
    components: [],
    props: [],
    consumes: [{ key: 'k_step', binding: bind('ctx_step', 'step', 'number') }],
    provides: [],
    fields: [{ kind: 'state', binding: bind('total', 'total', 'number'), init: 'init_total' }],
    signals: [],
    projections: [],
    actions: [
      { name: 'run', fn: 'act_run' },
      { name: 'bump', fn: 'act_bump' },
    ],
    tasks: [{ fn: 'task_bump', policy: 'latest', source: span }],
    created: [],
    capabilities: [],
    behaviors: [
      {
        binding: bind('init_total', 'initTotal', 'number'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret(num(0))],
      },
      {
        binding: bind('act_bump', 'bump', 'unit'),
        phase: 'action',
        params: [],
        dependencies: ['ctx_step', 'total'],
        body: [
          {
            kind: 'set',
            target: 'total',
            value: {
              kind: 'bin',
              op: 'add',
              left: { kind: 'state', id: 'total' },
              right: { kind: 'context', id: 'ctx_step' },
            },
            source: span,
          },
        ],
      },
      {
        binding: bind('act_run', 'run', 'unit'),
        phase: 'action',
        params: [],
        dependencies: [],
        body: [{ kind: 'call', fn: 'task_bump', args: [], effect: 'start', source: span }],
      },
      {
        binding: bind('task_bump', 'taskBump', 'unit'),
        phase: 'task',
        params: [],
        dependencies: ['ctx_step', 'total'],
        body: [
          { kind: 'await', extern: 'ext_delay', args: [num(10)], source: span },
          {
            kind: 'set',
            target: 'total',
            value: {
              kind: 'bin',
              op: 'add',
              left: { kind: 'state', id: 'total' },
              right: { kind: 'context', id: 'ctx_step' },
            },
            source: span,
          },
          ret(),
        ],
      },
    ],
    view: { kind: 'element', tag: 'div', children: [{ kind: 'slot', source: span }], source: span },
  };
  validateComponent(ir);

  for (const [target, emit] of EMITTERS) {
    await typecheckGenerated(t, target, emit(ir));
  }
});

test('unreachable lifetime:view task is pruned without crashing, emitting bindView, or breaking transparentSlot/plainRoot', async (t) => {
  const ir = {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source: span,
    },
    version: 6,
    id: 'dead-view-task',
    name: 'DeadViewTask',
    source: span,
    types: delayTypes(),
    keys: [],
    externs: [delayExtern()],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    projections: [],
    actions: [],
    tasks: [{ fn: 'task_dead', policy: 'latest', lifetime: 'view', source: span }],
    created: [],
    capabilities: [],
    behaviors: [
      {
        binding: bind('task_dead', 'taskDead', 'unit'),
        phase: 'task',
        params: [],
        dependencies: [],
        body: [{ kind: 'await', extern: 'ext_delay', args: [num(5)], source: span }, ret()],
      },
    ],
    view: { kind: 'slot', source: span },
  };
  validateComponent(ir);

  for (const [target, emit] of EMITTERS) {
    const code = emit(ir);
    assert.doesNotMatch(code, /\bbindView\b/, `[${target}] unreachable view task leaked bindView`);
    assert.doesNotMatch(
      code,
      /\bOwnedTaskGroup\b/,
      `[${target}] unreachable view task leaked OwnedTaskGroup`
    );
    await typecheckGenerated(t, target, code);
  }
});

test('authored context-task fixture still produces and typechecks across all TS targets', async (t) => {
  const produced = authoredContextTaskSource();
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  validateComponent(produced.component);
  const bindings = { 'fixture.context-turn': { module: './context-turn.ts', export: 'waitTurn' } };
  const extraFiles = {
    'context-turn.ts':
      'export async function waitTurn(value: string, _signal: AbortSignal): Promise<string> { return value; }\n',
  };
  for (const [target, emit] of EMITTERS) {
    await typecheckGenerated(t, target, emit(produced.component, { bindings }), extraFiles);
  }
});
