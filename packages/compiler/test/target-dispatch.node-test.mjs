import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import {
  emitTargetComponent,
  loadTargetDeclarationEmitter,
  targetDeclarationModule,
  targetErrorDescriptor,
} from '@proto.ui/compiler/target-dispatch';
import * as targetDispatch from '../src/target-dispatch.ts';
import { compileUnit, exitStatus } from '../../app/src/compile.ts';
import { PROTO_TARGETS } from '../src/ir.ts';
import { produceComponentIR } from '../src/producer.ts';
import { createProtoProgram } from '../src/frontend.ts';
import { sourceTextsFromProgram } from '../src/sourcemap.ts';
import { emitFlutter, emitFlutterDeclaration } from '../src/targets/flutter.ts';
import { emitGpui, emitGpuiDeclaration, emitGpuiWithSourceMap } from '../src/targets/gpui.ts';
import { emitReact, emitReactDeclaration, emitReactWithSourceMap } from '../src/targets/react.ts';
import { emitVue2, emitVue2Declaration, emitVue2WithSourceMap } from '../src/targets/vue2.ts';
import { emitVue3, emitVue3Declaration, emitVue3WithSourceMap } from '../src/targets/vue3.ts';
import {
  emitWebComponents,
  emitWebComponentsDeclaration,
  emitWebComponentsWithSourceMap,
} from '../src/targets/web-components.ts';
import { ComponentIRDiagnostic, validateComponent } from '../src/targets/validate.ts';

const examplesDir = fileURLToPath(new URL('../../../internal/compiler/examples/', import.meta.url));
const appCompileUrl = pathToFileURL(
  fileURLToPath(new URL('../../app/src/compile.ts', import.meta.url))
).href;

const badgeSource = readFileSync(path.join(examplesDir, 'readonly-badge.proto.ts.txt'), 'utf8');
const toggleSource = readFileSync(path.join(examplesDir, 'controlled-toggle.proto.ts.txt'), 'utf8');
const tabsSource = readFileSync(
  path.join(examplesDir, 'context-owned-async-tabs.proto.ts.txt'),
  'utf8'
);

const execFileAsync = promisify(execFile);

function makeWorkspace(t) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-target-dispatch-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function produceIn(root, relativeFile, text, options = {}) {
  const source = path.join(root, relativeFile);
  mkdirSync(path.dirname(source), { recursive: true });
  writeFileSync(source, text);
  const program = createProtoProgram({ rootNames: [source], currentDirectory: root });
  const produced = produceComponentIR(program, { fileName: source, ...options });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return { source, component: produced.component, declarations: produced.declarations };
}

function bindingsFor(target, component) {
  const table = {};
  component.externs.forEach((extern, index) => {
    if (target === 'gpui') table[extern.name] = { path: `crate::host::binding_${index}` };
    else if (target === 'flutter')
      table[extern.name] = { import: 'package:host/bindings.dart', name: `binding_${index}` };
    else table[extern.name] = { module: './host-bindings', export: `binding_${index}` };
  });
  return { [target]: table };
}

function directEmit(target, component, { bindings, minimumReact, trustedHostTypes, shared }) {
  switch (target) {
    case 'react':
      return emitReact(component, {
        bindings: bindings.react,
        shared,
        trustedHostTypes,
        ...(minimumReact === undefined ? {} : { minimumReact }),
      });
    case 'vue3':
      return emitVue3(component, { bindings: bindings.vue3, shared, trustedHostTypes });
    case 'vue2':
      return emitVue2(component, { bindings: bindings.vue2, shared, trustedHostTypes });
    case 'web-components':
      return emitWebComponents(component, {
        bindings: bindings['web-components'],
        shared,
        trustedHostTypes,
      });
    case 'gpui':
      return emitGpui(component, { bindings: bindings.gpui, shared });
    case 'flutter':
      return emitFlutter(component, { bindings: bindings.flutter, shared });
    default:
      throw new Error(`Unexpected test target ${target}`);
  }
}

function directDeclaration(target, component, id) {
  switch (target) {
    case 'react':
      return emitReactDeclaration(component, id);
    case 'vue3':
      return emitVue3Declaration(component, id);
    case 'vue2':
      return emitVue2Declaration(component, id);
    case 'web-components':
      return emitWebComponentsDeclaration(component, id);
    case 'gpui':
      return emitGpuiDeclaration(component, id);
    case 'flutter':
      return emitFlutterDeclaration(component, id);
    default:
      throw new Error(`Unexpected declaration target ${target}`);
  }
}

function projectFor(root, target, overrides = {}) {
  return {
    root,
    outDir: path.join(root, 'out'),
    tsconfig: undefined,
    target,
    trustedHostTypes: false,
    bindings: {},
    minimumReact: undefined,
    host: {},
    discover: true,
    units: [],
    ...overrides,
  };
}

function unitFor(source, target, overrides = {}) {
  return {
    key: `${source}#default@${target}`,
    source,
    exportName: 'default',
    name: undefined,
    target,
    trustedHostTypes: false,
    ...overrides,
  };
}

test('target-dispatch package subpath resolves to the source module without a shim', async () => {
  const sourceModule = await import('../src/target-dispatch.ts');
  const packageModule = await import('@proto.ui/compiler/target-dispatch');
  assert.equal(packageModule.emitTargetComponent, sourceModule.emitTargetComponent);
  assert.equal(
    packageModule.loadTargetDeclarationEmitter,
    sourceModule.loadTargetDeclarationEmitter
  );
  assert.equal(packageModule.targetDeclarationModule, sourceModule.targetDeclarationModule);
  assert.equal(packageModule.targetErrorDescriptor, sourceModule.targetErrorDescriptor);
  for (const name of ['emitTargetSync', 'emitTargetWithSourceMap', 'hasTargetSourceMap']) {
    assert.equal(packageModule[name], sourceModule[name], `${name} subpath identity`);
  }
  assert.deepEqual(Object.keys(packageModule).sort(), [
    'emitTargetComponent',
    'emitTargetSync',
    'emitTargetWithSourceMap',
    'hasTargetSharedFunctions',
    'hasTargetSourceMap',
    'loadTargetDeclarationEmitter',
    'loadTargetSharedFunctionsEmitter',
    'targetDeclarationModule',
    'targetErrorDescriptor',
  ]);
});

test('emitTargetComponent emits every canonical target byte-identically to its own emitter', async (t) => {
  const root = makeWorkspace(t);
  const fixtures = [
    produceIn(root, 'badge.proto.ts', badgeSource),
    produceIn(root, 'toggle.proto.ts', toggleSource),
  ];
  assert.deepEqual([...PROTO_TARGETS].sort(), [
    'flutter',
    'gpui',
    'react',
    'vue2',
    'vue3',
    'web-components',
  ]);

  for (const { component } of fixtures) {
    for (const trustedHostTypes of [false, true]) {
      const emittedByTarget = new Map();
      for (const target of PROTO_TARGETS) {
        const options = {
          bindings: bindingsFor(target, component),
          // Non-applicable floors/host-type flags must not leak into targets that ignore them.
          minimumReact: '19.2',
          trustedHostTypes,
        };
        const actual = await emitTargetComponent(target, component, options);
        const expected = directEmit(target, component, options);
        assert.equal(actual, expected, `${target} trustedHostTypes=${trustedHostTypes}`);
        emittedByTarget.set(target, actual);
      }
      assert.equal(
        new Set(emittedByTarget.values()).size,
        PROTO_TARGETS.length,
        'each target must dispatch to its own emitter, not a shared emitter'
      );
    }
  }
});

test('emitTargetComponent forwards minimumReact and target bindings and passes IR diagnostics through', async (t) => {
  const root = makeWorkspace(t);
  const { component: badge } = produceIn(root, 'badge.proto.ts', badgeSource);
  const { component: tabs } = produceIn(root, 'tabs.proto.ts', tabsSource);

  const react19 = await emitTargetComponent('react', badge, {
    bindings: {},
    trustedHostTypes: false,
    minimumReact: '19.2',
  });
  const react18 = await emitTargetComponent('react', badge, {
    bindings: {},
    trustedHostTypes: false,
    minimumReact: '18.3',
  });
  const reactDefault = await emitTargetComponent('react', badge, {
    bindings: {},
    trustedHostTypes: false,
  });
  assert.ok(react19.includes('support/react/retained'));
  assert.ok(react18.includes('support/react/earlier'));
  assert.notEqual(react19, react18);
  assert.equal(reactDefault, react18);
  assert.equal(reactDefault, emitReact(badge, { bindings: undefined, trustedHostTypes: false }));

  await assert.rejects(
    emitTargetComponent('react', badge, {
      bindings: {},
      trustedHostTypes: false,
      minimumReact: 'invalid-floor',
    }),
    (error) =>
      error instanceof TypeError &&
      error.message ===
        'minimumReact must be a major.minor release such as "19.2", not "invalid-floor".'
  );

  // Unbound externs fail on every target with the original ComponentIRDiagnostic, not a wrapped error.
  for (const target of PROTO_TARGETS) {
    let directError;
    try {
      directEmit(target, tabs, { bindings: {}, trustedHostTypes: false });
    } catch (error) {
      directError = error;
    }
    assert.ok(directError instanceof ComponentIRDiagnostic, `${target} direct diagnostic`);
    await assert.rejects(
      emitTargetComponent(target, tabs, { bindings: {}, trustedHostTypes: false }),
      (error) => {
        assert.ok(error instanceof ComponentIRDiagnostic, `${target} instanceof`);
        assert.equal(error.code, directError.code);
        assert.equal(error.category, directError.category);
        assert.equal(error.message, directError.message);
        assert.deepEqual(error.bindings, directError.bindings);
        return true;
      }
    );
  }

  const reactBindings = bindingsFor('react', tabs);
  const boundReact = await emitTargetComponent('react', tabs, {
    bindings: reactBindings,
    trustedHostTypes: false,
  });
  assert.ok(boundReact.includes('./host-bindings'));
  assert.equal(
    boundReact,
    emitReact(tabs, { bindings: reactBindings.react, trustedHostTypes: false })
  );
  // Bindings for one target must not satisfy another target's extern lookup.
  await assert.rejects(
    emitTargetComponent('react', tabs, {
      bindings: bindingsFor('gpui', tabs),
      trustedHostTypes: false,
    }),
    (error) => error instanceof ComponentIRDiagnostic && error.code === 'extern-unbound'
  );
});

test('shared declarations and shared import specifiers dispatch by target through compileUnit', async (t) => {
  const root = makeWorkspace(t);
  const everyTarget = tabsSource.replace('targets: [', "targets: ['flutter', 'gpui', ");
  const {
    source,
    component: tabs,
    declarations,
  } = produceIn(root, 'tabs.proto.ts', everyTarget, {
    exportName: 'AsyncTabPanel',
  });
  assert.ok(declarations.size > 0, 'tabs fixture declares shared Context keys');
  const ids = [...declarations.keys()];

  for (const target of PROTO_TARGETS) {
    const loadDeclaration = await loadTargetDeclarationEmitter(target);
    assert.equal(typeof loadDeclaration, 'function', `${target} loads a declaration emitter`);
    for (const id of ids) {
      assert.equal(loadDeclaration(tabs, id), directDeclaration(target, tabs, id));
    }

    const bindings = bindingsFor(target, tabs);
    const probeSpecifiers = new Map(
      ids.map((id, index) => [
        id,
        targetDeclarationModule(target, `probe-shared-${index}`).specifier,
      ])
    );
    const forwarded = await emitTargetComponent(target, tabs, {
      bindings,
      minimumReact: '19.2',
      trustedHostTypes: false,
      shared: probeSpecifiers,
    });
    assert.equal(
      forwarded,
      directEmit(target, tabs, {
        bindings,
        minimumReact: '19.2',
        trustedHostTypes: false,
        shared: probeSpecifiers,
      }),
      `${target} forwards shared specifiers`
    );
    assert.notEqual(
      forwarded,
      directEmit(target, tabs, { bindings, minimumReact: '19.2', trustedHostTypes: false }),
      `${target} shared specifiers change emitted imports`
    );

    const unit = await compileUnit(
      projectFor(root, target, { bindings, minimumReact: '19.2' }),
      unitFor(source, target, { exportName: 'AsyncTabPanel' }),
      false
    );
    assert.equal(unit.ok, true, `${target} compileUnit: ${JSON.stringify(unit)}`);
    assert.equal(unit.shared.length, ids.length, `${target} shared module count`);
    for (const [index, id] of ids.entries()) {
      assert.equal(unit.shared[index].text, directDeclaration(target, tabs, id));
    }
    const emittedSpecifiers = new Map(ids.map((id, index) => [id, unit.shared[index].specifier]));
    assert.equal(
      unit.text,
      directEmit(target, tabs, {
        bindings,
        minimumReact: '19.2',
        trustedHostTypes: false,
        shared: emittedSpecifiers,
      }),
      `${target} compileUnit text matches direct emitter with shared specifiers`
    );
  }
});

test('targetErrorDescriptor maps errors to generic internal descriptors for every target', () => {
  const enoent = Object.assign(new Error('spawn cargo ENOENT'), { code: 'ENOENT' });
  for (const target of PROTO_TARGETS) {
    assert.deepEqual(targetErrorDescriptor(target, enoent), {
      code: 'internal',
      category: 'internal',
      message: 'spawn cargo ENOENT',
    });
    assert.deepEqual(
      targetErrorDescriptor(target, Object.assign(new Error('denied'), { code: 'EACCES' })),
      { code: 'internal', category: 'internal', message: 'denied' }
    );
  }
  assert.deepEqual(targetErrorDescriptor('gpui', 'plain string failure'), {
    code: 'internal',
    category: 'internal',
    message: 'plain string failure',
  });
  assert.deepEqual(targetErrorDescriptor('gpui', undefined), {
    code: 'internal',
    category: 'internal',
    message: 'undefined',
  });
  const first = targetErrorDescriptor('gpui', enoent);
  const second = targetErrorDescriptor('gpui', enoent);
  assert.deepEqual(first, second);
  assert.notEqual(first, second, 'descriptors must not share a mutable singleton');
});

test('compileUnit preserves emitted bytes, audit bindings, diagnostic locations and exit statuses', async (t) => {
  const root = makeWorkspace(t);
  const badgeRel = 'src/badge.proto.ts';
  const tabsRel = 'src/tabs.proto.ts';
  const { component: badge } = produceIn(root, badgeRel, badgeSource);
  const { component: tabs } = produceIn(root, tabsRel, tabsSource);

  for (const target of PROTO_TARGETS) {
    const bindings = bindingsFor(target, badge);
    const result = await compileUnit(
      projectFor(root, target, { bindings, minimumReact: '19.2' }),
      unitFor(path.join(root, badgeRel), target, { trustedHostTypes: true }),
      false
    );
    assert.equal(result.ok, true, `${target}: ${JSON.stringify(result)}`);
    assert.equal(
      result.text,
      directEmit(target, badge, {
        bindings,
        minimumReact: '19.2',
        trustedHostTypes: true,
      })
    );
  }

  // audit boundExterns for a bound component with externs.
  const tabsBindings = bindingsFor('react', tabs);
  const audited = await compileUnit(
    projectFor(root, 'react', { bindings: tabsBindings }),
    unitFor(path.join(root, tabsRel), 'react'),
    true
  );
  assert.equal(audited.ok, true, JSON.stringify(audited));
  const expectedBound = [
    ...new Set(
      validateComponent(tabs)
        .filter(({ extern }) => !extern.intrinsic)
        .map(({ extern }) => extern.name)
    ),
  ].sort();
  assert.deepEqual(audited.boundExterns, expectedBound);
  assert.ok(expectedBound.length > 0);

  // Unbound extern is unavailable (exit 2).
  const unbound = await compileUnit(
    projectFor(root, 'gpui'),
    unitFor(path.join(root, tabsRel), 'gpui'),
    false
  );
  assert.equal(unbound.ok, false);
  assert.equal(unbound.failure, 'unavailable');
  assert.equal(exitStatus([unbound.failure]), 2);
  assert.equal(unbound.diagnostics[0].code, 'extern-unbound');

  // Non-IR emitter failures are internal compile failures (exit 1).
  const internal = await compileUnit(
    projectFor(root, 'react', { minimumReact: 'invalid-floor' }),
    unitFor(path.join(root, badgeRel), 'react'),
    false
  );
  assert.deepEqual(
    { ok: internal.ok, failure: internal.failure, diagnostics: internal.diagnostics },
    {
      ok: false,
      failure: 'compile',
      diagnostics: [
        {
          code: 'internal',
          category: 'internal',
          message:
            'minimumReact must be a major.minor release such as "19.2", not "invalid-floor".',
        },
      ],
    }
  );
  assert.equal(exitStatus([internal.failure]), 1);

  // Target ComponentIRDiagnostic location mapping in app remains intact.
  const marker = "export const marker = '🙂'; ";
  const hostNameRel = 'src/entry.proto.ts';
  writeFileSync(path.join(root, 'src/helper.ts'), `${marker}export function activate() {}\n`);
  writeFileSync(
    path.join(root, hostNameRel),
    `import { definePrototype } from '@proto.ui/core/authoring';
import { activate } from './helper';
export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'panel', setup(def) {
  const act = def.action('constructor', activate);
  def.expose.action('constructor', act);
  return view => view.el('div');
}});
`
  );
  const hostName = await compileUnit(
    projectFor(root, 'web-components'),
    unitFor(path.join(root, hostNameRel), 'web-components'),
    false
  );
  assert.equal(hostName.ok, false);
  assert.equal(hostName.failure, 'unavailable');
  assert.equal(exitStatus([hostName.failure]), 2);
  assert.equal(hostName.diagnostics[0].code, 'host-name');
  assert.equal(hostName.diagnostics[0].category, 'backend-missing');
  assert.equal(
    hostName.diagnostics[0].message,
    'web-components cannot expose "constructor". HTMLElement member, lifecycle callback, or reserved property already uses this name.'
  );
  assert.deepEqual(hostName.diagnostics[0].location, {
    file: path.join(root, 'src/helper.ts'),
    line: 1,
    column: marker.length + 1,
  });

  // Project configuration errors still return configuration failure (exit 64).
  const missingTsconfig = path.join(root, 'missing-tsconfig.json');
  const configFailure = await compileUnit(
    projectFor(root, 'react', { tsconfig: missingTsconfig }),
    unitFor(path.join(root, badgeRel), 'react'),
    false
  );
  assert.equal(configFailure.ok, false);
  assert.equal(configFailure.failure, 'configuration');
  assert.equal(exitStatus([configFailure.failure]), 64);
  assert.equal(configFailure.diagnostics[0].code, 'project');
  assert.equal(configFailure.diagnostics[0].category, 'configuration');
});

test('compileUnit lazy-loads only the requested target and maps ENOENT to generic compile failure', async (t) => {
  const root = makeWorkspace(t);
  const { component: badge } = produceIn(root, 'src/badge.proto.ts', badgeSource);
  const source = path.join(root, 'src/badge.proto.ts');

  const hooksPath = path.join(root, 'hooks.mjs');
  writeFileSync(
    hooksPath,
    `import fs from 'node:fs';
const EMITTER_RE = /\\/src\\/targets\\/(react|vue2|vue3|web-components|gpui|flutter)\\.ts$/;
export async function load(url, context, nextLoad) {
  if (process.env.LOAD_LOG && EMITTER_RE.test(url)) {
    fs.appendFileSync(process.env.LOAD_LOG, url + '\\n');
  }
  const target = process.env.INJECT_TARGET;
  if (target && url.endsWith('/src/targets/' + target + '.ts')) {
    const code = process.env.INJECT_CODE;
    const message = process.env.INJECT_MESSAGE;
    const body = code === '__STRING__'
      ? 'throw ' + JSON.stringify(message) + ';'
      : 'const e = new Error(' + JSON.stringify(message) + '); e.code = ' + JSON.stringify(code) + '; throw e;';
    const names = ['emitReact', 'emitVue3', 'emitVue2', 'emitWebComponents', 'emitGpui', 'emitFlutter'];
    return {
      format: 'module',
      shortCircuit: true,
      source: names.map((name) => 'export function ' + name + '() { ' + body + ' }').join('\\n'),
    };
  }
  return nextLoad(url, context);
}
`
  );
  const registerPath = path.join(root, 'register.mjs');
  writeFileSync(
    registerPath,
    `import { register } from 'node:module';\nregister('./hooks.mjs', import.meta.url);\n`
  );
  const runnerPath = path.join(root, 'runner.mjs');
  writeFileSync(
    runnerPath,
    `import fs from 'node:fs';
const { compileUnit, exitStatus } = await import(process.env.COMPILE_URL);
fs.appendFileSync(process.env.LOAD_LOG, '__IMPORT_DONE__\\n');
const spec = JSON.parse(fs.readFileSync(process.env.SPEC_PATH, 'utf8'));
const result = await compileUnit(spec.project, spec.unit, false);
fs.appendFileSync(process.env.LOAD_LOG, '__COMPILE_DONE__\\n');
const summary = result.ok
  ? { ok: true, name: result.name, text: result.text, exitStatus: exitStatus([]) }
  : { ok: false, failure: result.failure, diagnostics: result.diagnostics, exitStatus: exitStatus([result.failure]) };
fs.writeFileSync(process.env.RESULT_PATH, JSON.stringify(summary));
`
  );

  async function runIsolated(name, target, inject = {}) {
    const loadLog = path.join(root, `${name}.loads.log`);
    const resultPath = path.join(root, `${name}.result.json`);
    const specPath = path.join(root, `${name}.spec.json`);
    writeFileSync(
      specPath,
      JSON.stringify({
        project: projectFor(root, target, {
          bindings: bindingsFor(target, badge),
          minimumReact: undefined,
        }),
        unit: unitFor(source, target),
      })
    );
    await execFileAsync(process.execPath, ['--import', registerPath, runnerPath], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        LOAD_LOG: loadLog,
        RESULT_PATH: resultPath,
        SPEC_PATH: specPath,
        COMPILE_URL: appCompileUrl,
        INJECT_TARGET: '',
        INJECT_CODE: '',
        INJECT_MESSAGE: '',
        ...inject,
      },
    });
    const lines = readFileSync(loadLog, 'utf8').trim().split('\n');
    const importedAt = lines.indexOf('__IMPORT_DONE__');
    const compiledAt = lines.indexOf('__COMPILE_DONE__');
    assert.ok(importedAt >= 0 && compiledAt > importedAt, `${name}: loader markers present`);
    const toTargetFiles = (slice) =>
      slice
        .filter((line) => line.startsWith('file://'))
        .map((line) => line.replace(/^.*\/src\/targets\//, 'targets/'))
        .sort();
    return {
      loadedAtImport: toTargetFiles(lines.slice(0, importedAt)),
      loadedDuringCompile: toTargetFiles(lines.slice(importedAt + 1, compiledAt)),
      result: JSON.parse(readFileSync(resultPath, 'utf8')),
    };
  }

  const lazyRuns = await Promise.all(
    PROTO_TARGETS.map(async (target) => [target, await runIsolated(`lazy-${target}`, target)])
  );
  for (const [target, run] of lazyRuns) {
    assert.deepEqual(run.loadedAtImport, [], `${target}: no target printer loaded at import`);
    assert.deepEqual(
      run.loadedDuringCompile,
      [`targets/${target}.ts`],
      `${target}: only requested target printer loaded during compileUnit`
    );
    assert.equal(run.result.ok, true, `${target}: ${JSON.stringify(run.result)}`);
    assert.equal(run.result.exitStatus, 0);
    assert.equal(
      run.result.text,
      directEmit(target, badge, {
        bindings: bindingsFor(target, badge),
        minimumReact: undefined,
        trustedHostTypes: false,
      })
    );
  }

  const [gpuiEnoent, reactEnoent, flutterEnoent] = await Promise.all([
    runIsolated('inject-gpui-enoent', 'gpui', {
      INJECT_TARGET: 'gpui',
      INJECT_CODE: 'ENOENT',
      INJECT_MESSAGE: 'spawn cargo ENOENT',
    }),
    runIsolated('inject-react-enoent', 'react', {
      INJECT_TARGET: 'react',
      INJECT_CODE: 'ENOENT',
      INJECT_MESSAGE: 'spawn cargo ENOENT',
    }),
    runIsolated('inject-flutter-enoent', 'flutter', {
      INJECT_TARGET: 'flutter',
      INJECT_CODE: 'ENOENT',
      INJECT_MESSAGE: 'spawn cargo ENOENT',
    }),
  ]);
  assert.deepEqual(gpuiEnoent.loadedAtImport, []);
  assert.deepEqual(gpuiEnoent.loadedDuringCompile, ['targets/gpui.ts']);
  for (const enoent of [gpuiEnoent, reactEnoent, flutterEnoent]) {
    assert.deepEqual(enoent.result, {
      ok: false,
      failure: 'compile',
      diagnostics: [{ code: 'internal', category: 'internal', message: 'spawn cargo ENOENT' }],
      exitStatus: 1,
    });
  }
});

const allTargetNames = ['flutter', 'gpui', 'react', 'vue2', 'vue3', 'web-components'];

function directRawEmit(target, component, options) {
  switch (target) {
    case 'react':
      return emitReact(component, options);
    case 'gpui':
      return emitGpui(component, options);
    case 'vue2':
      return emitVue2(component, options);
    case 'vue3':
      return emitVue3(component, options);
    case 'web-components':
      return emitWebComponents(component, options);
    case 'flutter':
      return emitFlutter(component, options);
    default:
      throw new Error(`Unexpected test target ${target}`);
  }
}

function directSourceMapEmit(target, component, options) {
  switch (target) {
    case 'react':
      return emitReactWithSourceMap(component, options);
    case 'gpui':
      return emitGpuiWithSourceMap(component, options);
    case 'vue2':
      return emitVue2WithSourceMap(component, options);
    case 'vue3':
      return emitVue3WithSourceMap(component, options);
    case 'web-components':
      return emitWebComponentsWithSourceMap(component, options);
    default:
      throw new Error(`Target ${target} has no sourcemap emitter`);
  }
}

function observedUrls() {
  return {
    dispatch: new URL('../src/target-dispatch.ts', import.meta.url).href,
    compileCli: new URL('../src/compile-cli.mjs', import.meta.url).href,
    lintCli: new URL('../src/lint-cli.mjs', import.meta.url).href,
  };
}

function makeObservedWorkspace(t) {
  const root = makeWorkspace(t);
  writeFileSync(
    path.join(root, 'hooks.mjs'),
    `import fs from 'node:fs';
const EMITTER_RE = /\\/src\\/targets\\/(react|vue2|vue3|web-components|gpui|flutter)\\.ts$/;
export async function load(url, context, nextLoad) {
  if (process.env.LOAD_LOG && EMITTER_RE.test(url)) {
    fs.appendFileSync(process.env.LOAD_LOG, url + '\\n');
  }
  return nextLoad(url, context);
}
`
  );
  writeFileSync(
    path.join(root, 'register.mjs'),
    `import { register } from 'node:module';\nregister('./hooks.mjs', import.meta.url);\n`
  );
  writeFileSync(
    path.join(root, 'runner.mjs'),
    `import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGET_FILES = new Set([
  'react.ts',
  'gpui.ts',
  'vue2.ts',
  'vue3.ts',
  'web-components.ts',
  'flutter.ts',
]);
const require = createRequire(process.env.REQUIRE_BASE);
const loadLog = process.env.LOAD_LOG;
const isTargetPath = (p) => p.includes('/src/targets/') && TARGET_FILES.has(path.basename(p));
const requireCacheTargets = () =>
  Object.keys(require.cache)
    .filter(isTargetPath)
    .map((p) => 'targets/' + path.basename(p))
    .sort();
const mark = (line) => fs.appendFileSync(loadLog, line + '\\n');
const makeIo = () => {
  const state = { stdout: '', stderr: '' };
  return {
    state,
    io: {
      stdout: { write(chunk) { state.stdout += String(chunk); return true; } },
      stderr: { write(chunk) { state.stderr += String(chunk); return true; } },
    },
  };
};

const spec = JSON.parse(fs.readFileSync(process.env.SPEC_PATH, 'utf8'));
await import(spec.urls.dispatch);
const compileMod = await import(spec.urls.compileCli);
const lintMod = await import(spec.urls.lintCli);
mark('__IMPORT_DONE__');
const requireCacheAtImport = requireCacheTargets();

const out = {};
if (spec.action === 'compile') {
  const { state, io } = makeIo();
  const exitCode = await compileMod.runCompileCli(spec.args, io);
  mark('__ACTION_DONE__');
  out.result = { exitCode, stdout: state.stdout, stderr: state.stderr };
} else if (spec.action === 'lint') {
  const { state, io } = makeIo();
  const raw = lintMod.runLintCli(spec.args, io);
  const returnedType = typeof raw;
  mark('__ACTION_DONE__');
  out.result = { returnedType, exitCode: raw, stdout: state.stdout, stderr: state.stderr };
}
const requireCacheAfterAction = requireCacheTargets();

const lines = fs.existsSync(loadLog)
  ? fs.readFileSync(loadLog, 'utf8').split('\\n').filter(Boolean)
  : [];
const importIdx = lines.indexOf('__IMPORT_DONE__');
const doneIdx = lines.indexOf('__ACTION_DONE__');
const fromLines = (slice) =>
  slice
    .filter((line) => line.startsWith('file://') && isTargetPath(fileURLToPath(line)))
    .map((line) => 'targets/' + path.basename(fileURLToPath(line)));

const esmAtImport = fromLines(lines.slice(0, importIdx));
const esmDuringAction = doneIdx > importIdx ? fromLines(lines.slice(importIdx + 1, doneIdx)) : [];
out.esmAtImport = esmAtImport;
out.esmDuringAction = esmDuringAction;
out.requireCacheAtImport = requireCacheAtImport;
out.requireCacheAfterAction = requireCacheAfterAction;
out.targetsAtImport = [...new Set([...esmAtImport, ...requireCacheAtImport])].sort();
out.targetsDuringAction = [
  ...new Set([
    ...esmDuringAction,
    ...requireCacheAfterAction.filter((t) => !requireCacheAtImport.includes(t)),
  ]),
].sort();
fs.writeFileSync(process.env.RESULT_PATH, JSON.stringify(out));
`
  );
  return root;
}

async function runObserved(root, name, spec) {
  const loadLog = path.join(root, `${name}.loads.log`);
  const resultPath = path.join(root, `${name}.result.json`);
  const specPath = path.join(root, `${name}.spec.json`);
  writeFileSync(loadLog, '');
  writeFileSync(specPath, JSON.stringify(spec));
  await execFileAsync(
    process.execPath,
    ['--import', path.join(root, 'register.mjs'), path.join(root, 'runner.mjs')],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        LOAD_LOG: loadLog,
        RESULT_PATH: resultPath,
        SPEC_PATH: specPath,
        REQUIRE_BASE: fileURLToPath(new URL('../src/lint-cli.mjs', import.meta.url)),
      },
    }
  );
  return JSON.parse(readFileSync(resultPath, 'utf8'));
}

test('target-dispatch, compile-cli and lint-cli import without loading any target printer', async (t) => {
  const root = makeObservedWorkspace(t);
  const observed = await runObserved(root, 'imports', {
    action: 'none',
    urls: observedUrls(),
  });
  assert.deepEqual(
    observed.esmAtImport,
    [],
    'zero target URLs in loader hook log at import marker'
  );
  assert.deepEqual(
    observed.requireCacheAtImport,
    [],
    'zero target files in require.cache at import'
  );
  assert.deepEqual(observed.targetsAtImport, []);
  assert.deepEqual(observed.targetsDuringAction, []);
});

test('compile CLI dispatches only the requested target lazily and preserves sourcemap contracts', async (t) => {
  assert.equal(typeof targetDispatch.emitTargetSync, 'function');
  assert.equal(typeof targetDispatch.emitTargetWithSourceMap, 'function');
  assert.equal(typeof targetDispatch.hasTargetSourceMap, 'function');

  const root = makeObservedWorkspace(t);
  const urls = observedUrls();
  const { source, component } = produceIn(root, 'src/badge.proto.ts', badgeSource);

  const plain = await runObserved(root, 'compile-react', {
    action: 'compile',
    urls,
    args: [source, '--target', 'react'],
  });
  const expectedCode = emitReact(component, {
    bindings: undefined,
    trustedHostTypes: undefined,
    minimumReact: undefined,
  });
  assert.equal(plain.result.exitCode, 0, plain.result.stderr);
  assert.equal(plain.result.stderr, '');
  assert.equal(plain.result.stdout, expectedCode);
  assert.deepEqual(plain.targetsAtImport, []);
  assert.deepEqual(plain.targetsDuringAction, ['targets/react.ts']);

  const sm = await runObserved(root, 'compile-react-sourcemap', {
    action: 'compile',
    urls,
    args: [source, '--target', 'react', '--sourcemap', '--json'],
  });
  assert.equal(sm.result.exitCode, 0, sm.result.stderr);
  assert.equal(sm.result.stderr, '');
  const program = createProtoProgram({ rootNames: [source], currentDirectory: root });
  const produced = produceComponentIR(program, { fileName: source });
  assert.equal(produced.status, 'produced');
  const expectedArtifact = emitReactWithSourceMap(produced.component, {
    bindings: undefined,
    trustedHostTypes: undefined,
    minimumReact: undefined,
    file: undefined,
    sources: sourceTextsFromProgram(program, root),
  });
  const parsed = JSON.parse(sm.result.stdout);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.target, 'react');
  assert.equal(parsed.code, expectedArtifact.code);
  assert.deepEqual(parsed.sourceMap, expectedArtifact.sourceMap);
  assert.deepEqual(parsed.origins, expectedArtifact.origins);
  assert.equal(parsed.sourceMap.version, 3);
  assert.ok(parsed.sourceMap.mappings.length > 0, 'sourceMap mappings present');
  assert.ok(parsed.origins.length > 0, 'sourcemap origins present');
  assert.deepEqual(sm.targetsAtImport, []);
  assert.deepEqual(sm.targetsDuringAction, ['targets/react.ts']);

  const help = await runObserved(root, 'compile-help', {
    action: 'compile',
    urls,
    args: ['--help'],
  });
  assert.equal(help.result.exitCode, 0);
  assert.deepEqual(help.targetsDuringAction, []);

  const flutterSm = await runObserved(root, 'compile-flutter-sourcemap', {
    action: 'compile',
    urls,
    args: [source, '--target', 'flutter', '--sourcemap'],
  });
  assert.equal(flutterSm.result.exitCode, 64);
  assert.equal(flutterSm.result.stdout, '');
  assert.equal(
    flutterSm.result.stderr,
    `--sourcemap is not supported for target flutter.\n${help.result.stdout}`
  );
  assert.deepEqual(flutterSm.targetsAtImport, []);
  assert.deepEqual(flutterSm.targetsDuringAction, []);
  assert.deepEqual(flutterSm.esmDuringAction, []);
  assert.deepEqual(flutterSm.requireCacheAfterAction, []);

  const flutterSmJson = await runObserved(root, 'compile-flutter-sourcemap-json', {
    action: 'compile',
    urls,
    args: [source, '--target', 'flutter', '--sourcemap', '--json'],
  });
  assert.equal(flutterSmJson.result.exitCode, 64);
  assert.equal(flutterSmJson.result.stdout, '');
  const jsonError = JSON.parse(flutterSmJson.result.stderr);
  assert.equal(jsonError.status, 'error');
  assert.equal(jsonError.diagnostics.length, 1);
  assert.equal(
    jsonError.diagnostics[0].message,
    '--sourcemap is not supported for target flutter.'
  );
  assert.deepEqual(flutterSmJson.targetsAtImport, []);
  assert.deepEqual(flutterSmJson.targetsDuringAction, []);
  assert.deepEqual(flutterSmJson.requireCacheAfterAction, []);
});

test('lint CLI stays synchronous and loads target printers only for target admission', async (t) => {
  assert.equal(typeof targetDispatch.emitTargetSync, 'function');

  const root = makeObservedWorkspace(t);
  const urls = observedUrls();

  const invalidSource = path.join(root, 'invalid.proto.ts');
  writeFileSync(invalidSource, 'export const label: string = 1;\n');
  const invalid = await runObserved(root, 'lint-invalid', {
    action: 'lint',
    urls,
    args: [invalidSource, '--json'],
  });
  assert.equal(invalid.result.returnedType, 'number');
  assert.notEqual(invalid.result.exitCode, 0);
  assert.equal(JSON.parse(invalid.result.stdout).sourceValid, false);
  assert.deepEqual(invalid.targetsAtImport, []);
  assert.deepEqual(invalid.targetsDuringAction, []);
  assert.deepEqual(invalid.esmDuringAction, []);
  assert.deepEqual(invalid.requireCacheAfterAction, []);

  const noPrototypeSource = path.join(root, 'helpers.ts');
  writeFileSync(
    noPrototypeSource,
    'export function same(a: number, b: number): boolean { return a == b; }\n'
  );
  const noPrototype = await runObserved(root, 'lint-no-prototype', {
    action: 'lint',
    urls,
    args: [noPrototypeSource, '--json'],
  });
  assert.equal(noPrototype.result.returnedType, 'number');
  assert.equal(noPrototype.result.exitCode, 0, noPrototype.result.stderr);
  assert.deepEqual(noPrototype.targetsAtImport, []);
  assert.deepEqual(noPrototype.targetsDuringAction, []);
  assert.deepEqual(noPrototype.requireCacheAfterAction, []);

  const lintBadgeSource = badgeSource.replace(
    `    for (const tone of ['online', 'connecting', 'reconnecting', 'local']) {
      def.rule({ when: (read) => read.get(props.tone) === tone, style: badgeStyle(tone) });
    }`,
    `    def.rule({ when: (read) => read.get(props.tone) === 'online', style: badgeStyle('online') });
    def.rule({ when: (read) => read.get(props.tone) === 'connecting', style: badgeStyle('connecting') });
    def.rule({ when: (read) => read.get(props.tone) === 'reconnecting', style: badgeStyle('reconnecting') });
    def.rule({ when: (read) => read.get(props.tone) === 'local', style: badgeStyle('local') });`
  );
  assert.notEqual(lintBadgeSource, badgeSource);
  const { source, component } = produceIn(root, 'badge.proto.ts', lintBadgeSource);
  const expectedTargets = Object.fromEntries(
    PROTO_TARGETS.map((target) => {
      try {
        directRawEmit(target, component, {});
        return [target, { compilable: true }];
      } catch {
        return [target, { compilable: false, reason: 'backend-missing' }];
      }
    })
  );
  const valid = await runObserved(root, 'lint-valid-react', {
    action: 'lint',
    urls,
    args: [source, '--target', 'react', '--json'],
  });
  assert.equal(valid.result.returnedType, 'number');
  assert.equal(valid.result.exitCode, 0, valid.result.stderr);
  assert.equal(valid.result.stderr, '');
  const report = JSON.parse(valid.result.stdout);
  assert.deepEqual(Object.keys(report.targets).sort(), allTargetNames);
  assert.deepEqual(report.targets, expectedTargets);
  assert.deepEqual(valid.targetsAtImport, []);
  assert.deepEqual(
    valid.targetsDuringAction,
    allTargetNames.map((target) => `targets/${target}.ts`)
  );
});

test('sync dispatch helpers match direct emitters byte-for-byte and rethrow original IR diagnostics', async (t) => {
  const root = makeWorkspace(t);
  const { component: badge } = produceIn(root, 'badge.proto.ts', badgeSource);
  const { component: tabs } = produceIn(root, 'tabs.proto.ts', tabsSource);

  for (const target of PROTO_TARGETS) {
    const directOut = directRawEmit(target, badge, {});
    const actual = targetDispatch.emitTargetSync(target, badge, {});
    assert.equal(typeof actual, 'string', `${target} synchronous string`);
    assert.equal(actual, directOut, `${target} {} options equivalence`);

    const options = {
      bindings: bindingsFor(target, badge)[target],
      ...(target !== 'gpui' && target !== 'flutter' ? { trustedHostTypes: true } : {}),
      ...(target === 'react' ? { minimumReact: '19.2' } : {}),
    };
    assert.equal(
      targetDispatch.emitTargetSync(target, badge, options),
      directRawEmit(target, badge, options),
      `${target} options pass-through equivalence`
    );

    let directError;
    try {
      directRawEmit(target, tabs, {});
    } catch (error) {
      directError = error;
    }
    assert.ok(directError instanceof ComponentIRDiagnostic, `${target} direct diagnostic`);
    assert.throws(
      () => targetDispatch.emitTargetSync(target, tabs, {}),
      (error) => {
        assert.ok(error instanceof ComponentIRDiagnostic, `${target} instanceof`);
        assert.equal(error.code, directError.code);
        assert.equal(error.message, directError.message);
        assert.equal(error.category, directError.category);
        return true;
      }
    );
  }

  assert.equal(targetDispatch.hasTargetSourceMap('flutter'), false);
  for (const target of PROTO_TARGETS) {
    assert.equal(
      targetDispatch.hasTargetSourceMap(target),
      target !== 'flutter',
      `${target} hasTargetSourceMap`
    );
    if (!targetDispatch.hasTargetSourceMap(target)) continue;
    const smOptions = {
      bindings: undefined,
      trustedHostTypes: false,
      minimumReact: undefined,
      file: undefined,
      sources: undefined,
    };
    const actualArtifact = targetDispatch.emitTargetWithSourceMap(target, badge, smOptions);
    assert.equal(typeof actualArtifact.code, 'string');
    assert.deepEqual(actualArtifact, directSourceMapEmit(target, badge, smOptions), target);
  }
});
