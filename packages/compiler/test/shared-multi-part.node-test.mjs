/**
 * Cross-part sharing of pure derived functions and Context keys for Web targets (#3131 Slice 2):
 * planner canonicalization, candidate rejection, emitted module typechecking, React SSR
 * behavioral equivalence and context identity sharing, non-Web isolation, and compileUnits.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import {
  emitTargetComponent,
  emitTargetSync,
  hasTargetSharedFunctions,
  loadTargetSharedFunctionsEmitter,
} from '../src/target-dispatch.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { pureFunctionShape } from '../src/shared-functions.ts';
import { compileUnit, compileUnits } from '../../app/src/compile.ts';
import { loadGenerated } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const compilerDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const WEB_TARGETS = ['react', 'vue3', 'vue2', 'web-components'];

function makeWorkspace(t) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-shared-mp-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

const makeComponentSource = (name, propsBlock, separator, deriveBody) => `
import { definePrototype } from '@proto.ui/core/authoring';
import { THEME_LABEL } from './keys';

export default definePrototype({
  name: ${JSON.stringify(name)},
  setup(def) {
    const props = def.props.define(${propsBlock});
    const label = def.context.consume(THEME_LABEL);
    const combined = def.derive('combineLabel', (read) => {
      const first = read.get(props.alpha) + ${JSON.stringify(separator)} + read.get(props.zeta);
      if (read.get(label) === 'dark') {
        return first + ':dark';
      }
      return first + ':light';
    });
    ${deriveBody}
    return (view) => view.el('span', {}, [view.get(combined)]);
  },
});
`;

function writeFixtureFamily(t) {
  const root = makeWorkspace(t);
  writeFileSync(
    path.join(root, 'keys.ts'),
    `
import { createContextKey } from '@proto.ui/core/authoring';
export const THEME_LABEL = createContextKey<string>('mp-test-theme-label');
`
  );
  const sources = {
    'provider.proto.ts': `
import { definePrototype } from '@proto.ui/core/authoring';
import { THEME_LABEL } from './keys';

export default definePrototype({
  name: 'mp-provider',
  setup(def) {
    const props = def.props.define({ mode: { type: 'string', default: 'dark' } });
    def.context.provide(THEME_LABEL, (read) => read.get(props.mode));
    return (view) => view.el('div', {}, [view.slot()]);
  },
});
`,
    'alpha.proto.ts': makeComponentSource(
      'mp-alpha',
      `{ zeta: { type: 'string', default: 'Z' }, alpha: { type: 'string', default: 'A' } }`,
      ':',
      ''
    ),
    'beta.proto.ts': makeComponentSource(
      'mp-beta',
      `{ alpha: { type: 'string', default: 'a2' }, extra: { type: 'string', default: 'e2' }, zeta: { type: 'string', default: 'z2' } }`,
      ':',
      ''
    ),
    'gamma.proto.ts': makeComponentSource(
      'mp-gamma',
      `{ alpha: { type: 'string', default: 'ga' }, zeta: { type: 'string', default: 'gz' } }`,
      '#',
      ''
    ),
  };
  const names = ['provider.proto.ts', 'alpha.proto.ts', 'beta.proto.ts', 'gamma.proto.ts'];
  const rootNames = names.map((file) => path.join(root, file));
  for (const file of names) writeFileSync(path.join(root, file), sources[file]);
  const program = createProtoProgram({ rootNames, currentDirectory: root });
  const produced = rootNames.map((fileName) => {
    const result = produceComponentIR(program, { fileName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result;
  });
  return { root, names, produced };
}

function typecheckEmittedFiles(t, entries, target) {
  const dir = mkdtempSync(path.join(compilerDir, '.tmp-mp-typecheck-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ext = target === 'react' ? '.tsx' : '.ts';
  const rootNames = entries.map(({ name, text }) => {
    const file = path.join(dir, `${name}${ext}`);
    writeFileSync(file, text);
    return file;
  });
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    types: [],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    ...(target === 'vue2' && {
      paths: { vue: [path.resolve(require.resolve('vue2/types/index.d.ts'))] },
    }),
  };
  const program = ts.createProgram(rootNames, options);
  const diagnostics = [
    ...program.getOptionsDiagnostics(),
    ...program.getSyntacticDiagnostics(),
    ...rootNames.flatMap((file) => {
      const source = program.getSourceFile(file);
      return source ? program.getSemanticDiagnostics(source) : [];
    }),
  ];
  assert.deepEqual(
    diagnostics.map(
      (d) => `${d.file?.fileName ?? ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`
    ),
    [],
    `${target} emitted multi-part modules and shared modules must typecheck`
  );
}

test('pureFunctionShape rejects non-pure, effectful, call-containing, and trivial functions', () => {
  const source = { file: 'x.proto.ts', start: 0, end: 1 };
  const lit = (value) => ({ kind: 'lit', value: { kind: 'text', value }, source });
  const mkFn = (id, body, phase = 'pure', params = []) => ({
    binding: { id, name: id, type: 'text', source },
    phase,
    params,
    body,
    dependencies: [],
  });
  const info = {
    reachedBehaviors: new Set(['f', 'g', 'h', 't', 'a']),
    inlinedPureBehaviors: new Set(['h']),
    behaviors: new Map(
      ['f', 'g', 'h', 't', 'a'].map((id) => [
        id,
        {
          reads: new Set(),
          calls: new Set(),
          capOps: new Set(),
          emits: new Set(),
          starts: new Set(),
          cancels: new Set(),
          awaits: new Set(),
          hasEffects: false,
          mayFail: false,
        },
      ])
    ),
  };
  const ir = { id: 'ir', types: [], props: [], fields: [], consumes: [], behaviors: [] };
  const unit = { expressionTypes: new Map() };
  const ret = (value) => [{ kind: 'return', value, source }];
  const retTwo = [
    ret(lit('a'))[0],
    { kind: 'let', binding: { id: 'v', name: 'v', type: 'text', source }, value: lit('b'), source },
  ];

  assert.ok(pureFunctionShape(ir, unit, info, mkFn('f', retTwo)));
  assert.equal(pureFunctionShape(ir, unit, info, mkFn('t', ret(lit('a')))), undefined);
  assert.equal(pureFunctionShape(ir, unit, info, mkFn('h', retTwo)), undefined);
  assert.equal(pureFunctionShape(ir, unit, info, mkFn('a', retTwo, 'action')), undefined);
  const callExpr = mkFn('g', ret({ kind: 'call', fn: 'other', args: [], source }));
  info.behaviors.get('g').calls.add('other');
  assert.equal(pureFunctionShape(ir, unit, info, callExpr), undefined);
  const setStmt = mkFn('g', [{ kind: 'set', target: 'field', value: lit('x'), source }]);
  assert.equal(pureFunctionShape(ir, unit, info, setStmt), undefined);
});

test('planMultiPartSharing hoists shared pure functions once and shares Context keys across Web targets', async (t) => {
  const { produced } = writeFixtureFamily(t);
  const inputs = produced.map((r) => ({
    component: r.component,
    declarations: r.declarations,
  }));

  for (const target of WEB_TARGETS) {
    assert.equal(hasTargetSharedFunctions(target), true);
    const sharing = await planMultiPartSharing(inputs, target);
    const pureModules = sharing.modules.filter((m) => m.name.startsWith('shared-pure-'));
    assert.equal(pureModules.length, 1, `${target}: exactly one shared pure module`);
    assert.ok(sharing.modules.length >= 2, `${target}: context key module also shared`);
    const pureModule = pureModules[0];
    const moduleTexts = sharing.modules.map((m) => m.text);
    const allText = [
      ...moduleTexts,
      ...inputs.map((_, i) =>
        emitTargetSync(target, produced[i].component, {
          shared: sharing.parts[i].shared,
          sharedFunctions: sharing.parts[i].sharedFunctions,
        })
      ),
    ].join('\n');
    const partTexts = inputs.map((_, i) =>
      emitTargetSync(target, produced[i].component, {
        shared: sharing.parts[i].shared,
        sharedFunctions: sharing.parts[i].sharedFunctions,
      })
    );

    assert.equal((pureModule.text.match(/function combineLabel\b/g) || []).length, 1);
    assert.equal(
      (allText.match(/function combineLabel\b/g) || []).length,
      2,
      `${target}: one hoisted combineLabel plus gamma's distinct constant version`
    );
    assert.doesNotMatch(partTexts[1], /function combineLabel\b/);
    assert.doesNotMatch(partTexts[2], /function combineLabel\b/);
    assert.match(partTexts[3], /function combineLabel\b/);
    assert.match(
      pureModule.text,
      /function combineLabel\(alpha: string, mp_test_theme_label: string, zeta: string\)/
    );
    assert.ok(partTexts[1].includes(pureModule.specifier));
    assert.ok(
      partTexts[0].includes(
        sharing.modules.find((m) => !m.name.startsWith('shared-pure-')).specifier
      )
    );

    // No part needs to pass sharedFunctions for non-Web targets, and compileUnit is unchanged.
    const sharingOnlyCtx = await planMultiPartSharing(inputs, target, { pureFunctions: false });
    assert.ok(sharingOnlyCtx.modules.every((m) => !m.name.startsWith('shared-pure-')));
    assert.equal(sharingOnlyCtx.parts[1].sharedFunctions.size, 0);
    // 按需加载的两个部件无法同时提交给编译器，仍需导入同一个声明。
    for (const input of inputs.slice(0, 2)) {
      const single = await planMultiPartSharing([input], target, { minUsers: 1 });
      const defaultPlan = await planMultiPartSharing([input], target);
      assert.equal(defaultPlan.modules.length, 0);
      assert.equal(single.parts[0].sharedFunctions.size, 0);
      assert.ok(single.modules.length > 0);
      for (const shared of sharingOnlyCtx.modules) {
        assert.deepEqual(
          single.modules.find((m) => m.specifier === shared.specifier),
          shared
        );
      }
    }

    typecheckEmittedFiles(
      t,
      [
        ...sharing.modules.map((m) => ({ name: m.name, text: m.text })),
        ...partTexts.map((text, i) => ({ name: `part-${i}`, text })),
      ],
      target
    );
  }
});

test('共享枚举保留顺序、字面量类型和各部件独立的非法输入策略', async (t) => {
  const root = makeWorkspace(t);
  const choices = [
    'small',
    'large',
    'a,b',
    'a"b',
    ...Array.from({ length: 12 }, (_, i) => `variant-${i}`),
  ];
  const variants = [choices, [...choices], [...choices].reverse()];
  const rootNames = variants.map((options, i) => {
    const fileName = path.join(root, `choice-${i}.proto.ts`);
    writeFileSync(
      fileName,
      `import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'mp-choice-${i}',
        setup(def) {
          const props = def.props.define({
            mode: { type: 'enum', options: ${JSON.stringify(options)}, default: 'small', ${i === 1 ? "empty: 'fallback'" : ''} },
            size: { type: 'enum', options: ['s', 'm'], default: 's' },
          });
          return (view) => view.el('span', {}, [view.get(props.mode)]);
        },
      });`
    );
    return fileName;
  });
  const program = createProtoProgram({ rootNames, currentDirectory: root });
  const inputs = rootNames.map((fileName) => {
    const result = produceComponentIR(program, { fileName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result;
  });
  for (const target of WEB_TARGETS) {
    const plan = await planMultiPartSharing(inputs, target);
    assert.equal(plan.modules.length, 1);
    const [shared] = plan.modules;
    const exports = loadGenerated(shared.text);
    const [table] = Object.values(exports);
    assert.deepEqual(Object.values(exports), [choices]);
    assert.ok(Object.isFrozen(table));
    const entries = inputs.map(({ component }, i) => ({
      name: `choice-${i}`,
      text: emitTargetSync(target, component, plan.parts[i]),
    }));
    assert.ok(!entries[2].text.includes(shared.specifier));
    for (const { text } of entries.slice(0, 2)) {
      assert.ok(text.includes(shared.specifier));
      assert.ok(!text.includes('variant-11'));
    }
    typecheckEmittedFiles(t, [...entries, shared], target);
    if (target === 'react') {
      const render = (index, mode) => {
        const mod = loadGenerated(entries[index].text, { [shared.specifier]: exports });
        return renderToStaticMarkup(React.createElement(Object.values(mod)[0], { mode }));
      };
      assert.match(render(0, 'a,b'), /a,b/);
      assert.throws(() => render(0, 'invalid'), /declared text options/);
      assert.match(render(1, 'invalid'), /small/);
    }
  }
  const strict = await planMultiPartSharing(inputs, 'react', { minUsers: 3 });
  assert.equal(strict.modules.length, 0);
});

test('React multi-part hoisted output is runtime-equivalent and shares Context identity across modules', async (t) => {
  const { produced } = writeFixtureFamily(t);
  const inputs = produced.map((r) => ({
    component: r.component,
    declarations: r.declarations,
  }));
  const sharing = await planMultiPartSharing(inputs, 'react');
  const ctxSharing = await planMultiPartSharing(inputs, 'react', { pureFunctions: false });

  const emitWith = (plan, i) =>
    emitTargetSync('react', produced[i].component, {
      shared: plan.parts[i].shared,
      sharedFunctions: plan.parts[i].sharedFunctions,
    });

  const loadModules = (partCodes, sharedModules) => {
    const deps = {};
    const ordered = [
      ...sharedModules.filter((m) => !m.name.startsWith('shared-pure-')),
      ...sharedModules.filter((m) => m.name.startsWith('shared-pure-')),
    ];
    for (const m of ordered) deps[m.specifier] = loadGenerated(m.text, deps);
    return { loaded: partCodes.map((text) => loadGenerated(text, deps)), deps };
  };

  const mpBundle = loadModules(
    inputs.map((_, i) => emitWith(sharing, i)),
    sharing.modules
  );
  const ctxBundle = loadModules(
    inputs.map((_, i) => emitWith(ctxSharing, i)),
    ctxSharing.modules
  );
  const mpLoaded = mpBundle.loaded;
  const ctxOnlyLoaded = ctxBundle.loaded;
  const pureSpecifiers = new Set(
    sharing.modules.filter((m) => m.name.startsWith('shared-pure-')).map((m) => m.specifier)
  );
  const componentOf = (mod) => Object.values(mod).find((v) => typeof v === 'function');
  const renderWith = (loaded, theme, props) =>
    renderToStaticMarkup(
      React.createElement(
        componentOf(loaded[0]),
        { mode: theme },
        ...loaded.slice(1).map((mod) => React.createElement(componentOf(mod), props))
      )
    );

  for (const theme of ['dark', 'light']) {
    for (const props of [{}, { alpha: 'first', zeta: 'last' }]) {
      const hoisted = renderWith(mpLoaded, theme, props);
      const baseline = renderWith(ctxOnlyLoaded, theme, props);
      assert.equal(hoisted, baseline);
      if (theme === 'dark' && !('alpha' in props)) {
        assert.ok(hoisted.includes('A:Z:dark'), `canonical captured order in ${hoisted}`);
        assert.ok(hoisted.includes('a2:z2:dark'), `second part args in ${hoisted}`);
        assert.ok(hoisted.includes('ga#gz:dark'), `unshared variant stays local in ${hoisted}`);
      }
      if (theme === 'dark' && 'alpha' in props) {
        assert.ok(
          hoisted.includes('first:last:dark'),
          `prop overrides keep positions in ${hoisted}`
        );
      }
    }
  }

  // Context identity: a separately loaded consumer with local context keys cannot see this provider,
  // while multi-part consumers import the exact shared context key object.
  const localConsumer = emitTargetSync('react', produced[1].component, {});
  const localMod = loadGenerated(localConsumer, {});
  assert.throws(
    () =>
      renderToStaticMarkup(
        React.createElement(
          componentOf(mpLoaded[0]),
          { mode: 'dark' },
          React.createElement(componentOf(localMod))
        )
      ),
    /matching provider/
  );
});

test('non-Web targets do not hoist shared pure functions and ignore sharedFunctions', async (t) => {
  const { produced } = writeFixtureFamily(t);
  const inputs = produced.map((r) => ({ component: r.component, declarations: r.declarations }));
  for (const target of ['gpui', 'flutter']) {
    assert.equal(hasTargetSharedFunctions(target), false);
    assert.throws(
      () => loadTargetSharedFunctionsEmitter(target),
      /does not support shared pure function/
    );
    const sharing = await planMultiPartSharing(inputs, target);
    assert.ok(sharing.modules.every((m) => !m.name.startsWith('shared-pure-')));
    for (const part of sharing.parts) assert.equal(part.sharedFunctions.size, 0);

    if (target === 'gpui') {
      const baseline = emitTargetSync('gpui', produced[0].component, {});
      const withOption = emitTargetSync('gpui', produced[0].component, {
        sharedFunctions: new Map([['anything', { specifier: './x', exportName: 'x' }]]),
      });
      assert.equal(withOption, baseline);
    }
  }
});

test('compileUnits shares modules across a batch and isolates per-unit failures', async (t) => {
  const { root, names } = writeFixtureFamily(t);
  const project = {
    root,
    outDir: path.join(root, 'out'),
    tsconfig: undefined,
    target: 'react',
    trustedHostTypes: false,
    bindings: {},
    minimumReact: undefined,
    host: {},
    discover: true,
    units: [],
  };
  const units = names.map((file, i) => ({
    key: `u${i}`,
    source: path.join(root, file),
    exportName: undefined,
    name: undefined,
    target: 'react',
    trustedHostTypes: false,
  }));
  const batch = await compileUnits(project, units);
  assert.deepEqual(
    batch.results.map((r) => r.ok),
    [true, true, true, true]
  );
  assert.ok(batch.modules.some((m) => m.name.startsWith('shared-pure-')));
  const sharedSpecifiers = new Set(batch.modules.map((m) => m.specifier));
  for (const result of batch.results) {
    assert.ok(result.ok);
    for (const match of result.text.matchAll(/from "(\.[^"]+)"/g)) {
      assert.ok(sharedSpecifiers.has(match[1]), `relative import ${match[1]} has a shared module`);
    }
  }
  const solo = await compileUnit(project, units[1]);
  assert.ok(solo.ok);
  assert.ok(batch.results[1].ok && batch.results[1].text.length < solo.text.length);

  const badPath = path.join(root, 'broken.proto.ts');
  writeFileSync(badPath, 'export const broken = ( => {');
  const mixed = await compileUnits(project, [
    ...units,
    {
      key: 'bad',
      source: badPath,
      exportName: undefined,
      name: undefined,
      target: 'react',
      trustedHostTypes: false,
    },
  ]);
  assert.equal(mixed.results.length, 5);
  assert.deepEqual(
    mixed.results.slice(0, 4).map((r) => r.ok),
    [true, true, true, true]
  );
  assert.equal(mixed.results[4].ok, false);
  for (let i = 0; i < 4; i++) {
    const soloUnit = await compileUnit(project, units[i]);
    assert.ok(soloUnit.ok && mixed.results[i].ok && mixed.results[i].text === soloUnit.text);
  }

  // emitTargetComponent also forwards sharedFunctions through dispatch.
  const ir = produceComponentIR(
    createProtoProgram({ rootNames: [path.join(root, names[0])], currentDirectory: root }),
    { fileName: path.join(root, names[0]) }
  );
  assert.equal(ir.status, 'produced');
  const viaDispatch = await emitTargetComponent('react', ir.component, {
    bindings: {},
    trustedHostTypes: true,
  });
  assert.ok(viaDispatch.length > 0);
});
