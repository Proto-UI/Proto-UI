import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const source = { file: 'host-values.node-test.mjs', start: 0, end: 0 };
const binding = (id, type) => ({ id, name: id, type, source });
const value = (kind, id) => ({ kind, id });
const result = (value) => ({ kind: 'return', ...(value && { value }), source });
const behavior = (id, type, phase, dependencies, returned, instructions = [], params = []) => ({
  binding: binding(id, type),
  phase,
  dependencies,
  params,
  body: [...instructions, result(returned)],
});
const component = (name) => ({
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
    source,
  },
  version: 6,
  id: name,
  name,
  source,
  types: [],
  keys: [],
  externs: [],
  capabilities: [],
  components: [],
  props: [],
  consumes: [],
  provides: [],
  fields: [],
  signals: [],
  tasks: [],
  created: [],
  projections: [],
  actions: [],
  behaviors: [],
  view: {
    kind: 'element',
    tag: 'span',
    source,
    children: [{ kind: 'text', value: 'caption', source }],
  },
});

function numericProbe() {
  return {
    ...component('Numeric'),
    fields: [{ kind: 'state', binding: binding('current', 'number'), init: 'initial' }],
    projections: [{ name: 'value', fn: 'readValue' }],
    actions: [{ name: 'setValue', fn: 'setValue' }],
    behaviors: [
      behavior('initial', 'number', 'init', [], {
        kind: 'lit',
        value: { kind: 'number', bits: '0000000000000000' },
      }),
      behavior('readValue', 'number', 'pure', ['current'], value('state', 'current')),
      behavior('caption', 'text', 'pure', [], {
        kind: 'lit',
        value: { kind: 'text', value: 'number' },
      }),
      behavior(
        'setValue',
        'unit',
        'action',
        ['current'],
        undefined,
        [{ kind: 'set', target: 'current', value: value('ref', 'next'), source }],
        [binding('next', 'number')]
      ),
    ],
  };
}

function boundaryProbe(label) {
  return {
    ...component('Boundary'),
    props: [
      { ...binding('label', 'text'), name: label },
      binding('flag', 'bool'),
      binding('tokens', 'tokens'),
    ],
    fields: [{ kind: 'state', binding: binding('captured', 'tokens'), init: 'captureTokens' }],
    projections: [
      { name: 'label', fn: 'caption' },
      { name: 'flag', fn: 'readFlag' },
      { name: 'tokens', fn: 'readTokens' },
    ],
    behaviors: [
      behavior('captureTokens', 'tokens', 'init', ['tokens'], value('prop', 'tokens')),
      behavior('readTokens', 'tokens', 'pure', ['captured'], value('state', 'captured')),
      behavior('caption', 'text', 'pure', ['label'], value('prop', 'label')),
      behavior('readFlag', 'bool', 'pure', ['flag'], value('prop', 'flag')),
    ],
  };
}

// Exercise the native prop resolver before the compiled value readers run.
function defaultsProbe(name, withObserver) {
  const ir = boundaryProbe('visible-label');
  ir.name = ir.id = name;
  ir.props = [
    { ...ir.props[0], options: ['first', 'second'], default: { kind: 'text', value: 'first' } },
    { ...ir.props[1], default: { kind: 'bool', value: true } },
    { ...ir.props[2], default: { kind: 'tokens', values: ['root'] } },
    { ...binding('count', 'number'), default: { kind: 'number', bits: '0000000000000000' } },
  ];
  if (withObserver) {
    ir.behaviors.push(behavior('changed', 'unit', 'action', []));
    ir.observers = [{ watched: ['readFlag'], fn: 'changed', source }];
  }
  return ir;
}

const checkDefaults = `
  window.defaults = () => [PlainDefaults, WatchedDefaults].map(Component => {
    const first = mount(Component, {}), empty = mount(Component, { flag: undefined }),
      explicit = mount(Component, { flag: false, [labelProp]: 'second' });
    try {
      const invalid = [];
      for (const props of [{ [labelProp]: 'other' }, ...(TRUSTED_HOST_TYPES ? [] : [{ flag: '' }, { flag: 'flag' }])]) {
        let mounted;
        try { mounted = mount(Component, props); void mounted.handle.flag; invalid.push('accepted'); }
        catch (error) { invalid.push(error.code); }
        finally { mounted?.dispose(); }
      }
      return {
        flags: [first.handle.flag, empty.handle.flag, explicit.handle.flag],
        labels: [first.handle.label, explicit.handle.label],
        tokens: [...first.handle.tokens], independent: first.handle.tokens !== empty.handle.tokens,
        invalid,
      };
    } finally { first.dispose(); empty.dispose(); explicit.dispose(); }
  });`;

const hostSetup = {
  vue2: `import Vue from 'vue';
    let hostError;
    Vue.config.errorHandler = error => { hostError ??= error; };
    const tick = () => Vue.nextTick();
    const retry = () => null;
    const mount = (Component, props) => {
      hostError = undefined;
      const instance = new Component({ propsData: props });
      instance.$mount(document.createElement('div'));
      if (hostError) { instance.$destroy(); throw hostError; }
      return { handle: instance.handle, dispose: () => instance.$destroy() };
    };`,
  vue3: `import { createApp, nextTick } from 'vue';
    const tick = nextTick;
    const retry = () => null;
    const mount = (Component, props) => {
      const app = createApp(Component, props);
      let hostError;
      app.config.errorHandler = error => { hostError ??= error; };
      const handle = app.mount(document.createElement('div'));
      if (hostError) { app.unmount(); throw hostError; }
      return { handle, dispose: () => app.unmount() };
    };`,
  'web-components': `customElements.define('numeric-probe', Numeric);
    customElements.define('boundary-probe', Boundary);
    const tick = () => Promise.resolve();
    const retry = () => {
      const instance = new Boundary();
      let failure = 'accepted';
      try { void instance.label; } catch (error) { failure = error.code; }
      Object.assign(instance, { label: 'valid', flag: true, tokens: ['a'] });
      return [failure, ...instance.tokens];
    };
    const mount = (Component, props) => {
      const instance = new Component();
      Object.assign(instance, props);
      // Reading the projection initializes state. Invalid inputs fail before a
      // platform callback could report and swallow the exception.
      void (Component === Numeric ? instance.value : instance.label);
      document.body.append(instance);
      return { handle: instance, dispose: () => instance.remove() };
    };`,
};

const probe = `
  window.probe = async () => {
    const numeric = mount(Numeric, { styleProjection: ({ value }) => ({ color: Object.is(value, -0) ? 'red' : 'blue' }) });
    const numbers = [];
    for (const next of [-0, +0, NaN, NaN]) {
      const outcome = numeric.handle.setValue(next);
      await tick();
      numbers.push([outcome.status, Object.is(numeric.handle.value, -0), Number.isNaN(numeric.handle.value)]);
    }
    numeric.dispose();
    const invalid = [];
    for (const props of [
      { [labelProp]: 'bad\\uD800', flag: true, tokens: ['a'] },
      { [labelProp]: 1, flag: true, tokens: ['a'] },
      ...(TRUSTED_HOST_TYPES ? [] : [{ [labelProp]: 'valid', flag: '', tokens: ['a'] }]),
      { [labelProp]: 'valid', flag: true, tokens: ['has space'] },
      { [labelProp]: null, flag: true, tokens: ['a'] },
    ]) {
      let mounted;
      try { mounted = mount(Boundary, props); void mounted.handle.label; invalid.push('accepted'); }
      catch (error) { invalid.push(error.code); }
      finally { mounted?.dispose(); }
    }
    const tokens = ['a'];
    const valid = mount(Boundary, { [labelProp]: 'A\\u{1f642}e\\u0301', flag: true, tokens });
    const captured = valid.handle.tokens;
    tokens.push('b');
    const snapshot = { label: valid.handle.label, tokens: [...valid.handle.tokens], frozen: Object.isFrozen(captured) };
    valid.dispose();
    return { numbers, invalid, snapshot, retry: retry() };
  };`;

test('native segment hosts preserve value domains, signed zero and owned snapshots', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-host-values-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'node_modules', '@proto.ui'), { recursive: true });
  await symlink(compiler, path.join(directory, 'node_modules', '@proto.ui', 'compiler'), 'dir');
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries({
    vue2: emitVue2,
    vue3: emitVue3,
    'web-components': emitWebComponents,
  })) {
    for (const trustedHostTypes of [false, true])
      await t.test(`${target} trusted=${trustedHostTypes}`, async () => {
        const hostDirectory = path.join(directory, `${target}-${trustedHostTypes}`);
        await mkdir(path.join(hostDirectory, 'node_modules'), { recursive: true });
        if (target !== 'web-components') {
          await symlink(
            path.dirname(require.resolve(`${target === 'vue2' ? 'vue2' : 'vue'}/package.json`)),
            path.join(hostDirectory, 'node_modules', 'vue'),
            'dir'
          );
        }
        const files = ['Numeric.ts', 'Boundary.ts'].map((name) => path.join(hostDirectory, name));
        await writeFile(files[0], emit(numericProbe(), { trustedHostTypes }));
        await writeFile(
          files[1],
          emit(boundaryProbe(target === 'web-components' ? 'label' : 'visible-label'), {
            trustedHostTypes,
          })
        );
        const vue = target !== 'web-components';
        if (vue) {
          for (const name of ['PlainDefaults', 'WatchedDefaults']) {
            const file = path.join(hostDirectory, `${name}.ts`);
            files.push(file);
            await writeFile(
              file,
              emit(defaultsProbe(name, name === 'WatchedDefaults'), { trustedHostTypes })
            );
          }
        }
        const diagnostics = ts.getPreEmitDiagnostics(
          ts.createProgram(files, {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            moduleResolution: ts.ModuleResolutionKind.Bundler,
            types: [],
            strict: true,
            noEmit: true,
            allowImportingTsExtensions: true,
          })
        );
        assert.deepEqual(
          diagnostics.map((diagnostic) =>
            ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
          ),
          []
        );
        const app = path.join(hostDirectory, 'app.ts');
        const labelProp = {
          vue2: 'visibleLabel',
          vue3: 'visible-label',
          'web-components': 'label',
        }[target];
        await writeFile(
          app,
          `import { Numeric } from './Numeric'; import { Boundary } from './Boundary';\nconst labelProp = ${JSON.stringify(labelProp)};\n${hostSetup[target]}\n${probe}\n` +
            (vue
              ? `import { PlainDefaults } from './PlainDefaults'; import { WatchedDefaults } from './WatchedDefaults';\n${checkDefaults}`
              : '')
        );
        const bundled = await build({
          entryPoints: [app],
          bundle: true,
          write: false,
          define: {
            TRUSTED_HOST_TYPES: JSON.stringify(trustedHostTypes),
            'process.env.NODE_ENV': '"production"',
            __VUE_OPTIONS_API__: 'false',
            __VUE_PROD_DEVTOOLS__: 'false',
            __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
          },
        });
        const page = await browser.newPage();
        try {
          await page.setContent('<main></main>');
          await page.addScriptTag({ content: bundled.outputFiles[0].text });
          if (vue) {
            const observations = await page.evaluate(() => window.defaults());
            assert.deepEqual(
              observations,
              [0, 1].map(() => ({
                flags: [true, true, false],
                labels: ['first', 'second'],
                tokens: ['root'],
                independent: true,
                invalid: Array(trustedHostTypes ? 1 : 3).fill('invalid-host-value'),
              }))
            );
          }
          const observed = await page.evaluate(() => window.probe());
          assert.deepEqual(observed.numbers, [
            ['committed', true, false],
            ['committed', false, false],
            ['committed', false, true],
            ['committed', false, true],
          ]);
          assert.deepEqual(
            observed.invalid,
            Array(trustedHostTypes ? 4 : 5).fill('invalid-host-value')
          );
          assert.deepEqual(observed.snapshot, {
            label: 'A\u{1f642}e\u0301',
            tokens: ['a'],
            frozen: true,
          });
          assert.deepEqual(
            observed.retry,
            target === 'web-components' ? ['invalid-host-value', 'a'] : null
          );
        } finally {
          await page.close();
        }
      });
  }
});
