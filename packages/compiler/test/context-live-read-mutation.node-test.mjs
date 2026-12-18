import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { authoredContextNoteSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const webComponentsClient = `
import { NoteOwner, NoteReader } from './NoteOwner.ts';

declare global {
  interface Window {
    noteTrace?: Record<string, unknown>;
  }
}

customElements.define('proto-context-note-owner', NoteOwner);
customElements.define('proto-context-note-reader', NoteReader);

async function run(): Promise<void> {
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const app = document.getElementById('app')!;
  const owner = new NoteOwner();
  app.append(owner);
  await settle();
  const initial = owner.textContent;
  const move = owner.move('b').status;
  await settle();
  const rendered = owner.textContent;
  owner.querySelector('button')!.click();
  await settle();
  const noted = owner.textContent;
  window.noteTrace = { initial, move, rendered, noted };
}

void run();
`;

function load(sourceText, dependencies = {}) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(
    (name) => dependencies[name] ?? require(name),
    module,
    module.exports
  );
  return module.exports;
}

function replaceOnce(generated, target, replacement) {
  assert.equal(
    generated.split(target).length,
    2,
    `expected exactly one generated provider site matching ${JSON.stringify(target)}`
  );
  return generated.replace(target, () => replacement);
}

async function runVue3(generated) {
  const Vue = require('vue');
  const { NoteOwner } = load(generated, { vue: Vue });
  const host = window.document.createElement('div');
  window.document.body.append(host);
  const owner = Vue.shallowRef(null);
  const app = Vue.createApp(
    Vue.defineComponent({ setup: () => () => Vue.h(NoteOwner, { ref: owner }) })
  );
  app.mount(host);
  await Vue.nextTick();
  const initial = host.textContent;
  const move = owner.value.move('b').status;
  await Vue.nextTick();
  const rendered = host.textContent;
  host.querySelector('button').click();
  await Vue.nextTick();
  const noted = host.textContent;
  app.unmount();
  host.remove();
  return { initial, move, rendered, noted };
}

async function runVue2(generated) {
  const Vue = require('vue2');
  const { NoteOwner } = load(generated, { vue: Vue });
  const host = window.document.createElement('div');
  window.document.body.append(host);
  const app = new Vue({
    render(h) {
      return h(NoteOwner, { ref: 'owner' });
    },
  }).$mount(host);
  await Vue.nextTick();
  const initial = app.$el.textContent;
  const move = app.$refs.owner.handle.move('b').status;
  await Vue.nextTick();
  const rendered = app.$el.textContent;
  app.$el.querySelector('button').click();
  await Vue.nextTick();
  const noted = app.$el.textContent;
  app.$destroy();
  app.$el.remove();
  return { initial, move, rendered, noted };
}

async function runWebComponents(t, generated) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-context-live-read-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const linked = path.join(directory, 'node_modules/@proto.ui/compiler');
  await mkdir(path.dirname(linked), { recursive: true });
  await symlink(compiler, linked, 'dir');
  await writeFile(path.join(directory, 'NoteOwner.ts'), generated);
  const client = path.join(directory, 'client.ts');
  await writeFile(client, webComponentsClient);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([client], {
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: [],
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
    })
  );
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );
  const bundle = await build({ entryPoints: [client], bundle: true, write: false });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.waitForFunction(() => window.noteTrace !== undefined);
  const trace = await page.evaluate(() => window.noteTrace);
  assert.deepEqual(errors, []);
  return trace;
}

test('Context Note consumers read committed provider values when actions run', async (t) => {
  const window = new Window({ url: 'http://localhost/' });
  const globals = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'CustomEvent',
    'Event',
    'Node',
    'Text',
    'MutationObserver',
    'navigator',
  ];
  const previous = new Map(
    globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  for (const name of globals)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  const source = authoredContextNoteSource();
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  const generated = {
    vue3: emitVue3(source.component),
    vue2: emitVue2(source.component),
    'web-components': emitWebComponents(source.component),
  };
  const spanRead = 'provide_span(stateCell.value["st_from:1"], stateCell.value["st_to:3"])';
  const stale = {
    // #2713 moved NoteOwner onto the native Vue lowering, which provides through a hoisted
    // `provide_span(...)` over the state cell instead of the legacy `fn_provide_span` closure.
    vue3: replaceOnce(
      generated.vue3,
      `provide(SPAN, () => ${spanRead});`,
      `const $stale = ${spanRead};\n        provide(SPAN, () => $stale);`
    ),
    vue2: replaceOnce(
      generated.vue2,
      `return {\n                        [SPAN]: () => ${spanRead}\n                    };`,
      `const $stale = ${spanRead};\n                    return { [SPAN]: () => $stale };`
    ),
    'web-components': replaceOnce(
      generated['web-components'],
      `readonly #pv = new ElementProvider(this, SPAN, () => {
    this.#_create();
    return this.#m_3();
  });`,
      `readonly #pv = new ElementProvider(this, SPAN, (() => {
    const $cache: { value?: string } = {};
    return () => {
      this.#_create();
      if ($cache.value === undefined) $cache.value = this.#m_3();
      return $cache.value!;
    };
  })());`
    ),
  };
  const expected = { initial: 'a..a', move: 'committed', rendered: 'a..a', noted: 'b..b' };
  const staleExpected = { ...expected, noted: 'a..a' };
  const runners = {
    vue3: (code) => runVue3(code),
    vue2: (code) => runVue2(code),
    'web-components': (code, subtest) => runWebComponents(subtest, code),
  };

  for (const [target, run] of Object.entries(runners)) {
    await t.test(
      `${target} follows a provider move and rejects render-time capture`,
      async (subtest) => {
        assert.deepEqual(await run(generated[target], subtest), expected);
        // Change only provider capture: freezing the getter at its initial value must leave
        // the action one move behind, proving the behavioral trace catches a stale artifact.
        assert.deepEqual(await run(stale[target], subtest), staleExpected);
      }
    );
  }
});
