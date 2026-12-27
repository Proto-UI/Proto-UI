import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const authoring = fileURLToPath(new URL('../prelude/authoring.d.ts', import.meta.url));
const toggle = new URL(
  '../../../internal/compiler/examples/controlled-toggle.proto.ts.txt',
  import.meta.url
);

function loadToggle(cwd, target, Vue) {
  const compiled = spawnSync(
    process.execPath,
    [
      cli,
      'compile',
      'toggle.proto.ts',
      '--target',
      target,
      '--name',
      'Toggle',
      '--out',
      `${target}.ts`,
    ],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(compiled.status, 0, compiled.stderr);
  const { outputText } = ts.transpileModule(readFileSync(path.join(cwd, `${target}.ts`), 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const module = { exports: {} };
  const load = (name) => (name === 'vue' ? Vue : require(name));
  new Function('require', 'module', 'exports', outputText)(load, module, module.exports);
  return module.exports.Toggle;
}

test('Vue generated buttons stop activating when their owner ends during leave', async (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'proto-vue-retired-view-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const source = readFileSync(toggle, 'utf8');
  const withDisabled = source
    .replace('{ definePrototype, tw }', '{ asAccessible, definePrototype, tw }')
    .replace(
      "    const localActive = def.state.define<boolean>('localActive', {",
      "    asAccessible().state('disabled', props.disabled);\n" +
        "    const localActive = def.state.define<boolean>('localActive', {"
    );
  assert.notEqual(withDisabled, source);
  assert.ok(withDisabled.includes("asAccessible().state('disabled', props.disabled);"));
  writeFileSync(path.join(cwd, 'toggle.proto.ts'), withDisabled);
  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { paths: { '@proto.ui/core/authoring': [authoring] } },
    })
  );

  const window = new Window();
  const globals = ['window', 'document', 'Element', 'SVGElement'];
  const descriptors = globals.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  for (const name of globals) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  }
  t.after(async () => {
    await window.happyDOM.close();
    globals.forEach((name, index) => {
      if (descriptors[index]) Object.defineProperty(globalThis, name, descriptors[index]);
      else delete globalThis[name];
    });
  });

  for (const target of ['vue2', 'vue3']) {
    await t.test(target, async (t) => {
      const Vue = require(target === 'vue2' ? 'vue2' : 'vue');
      const Toggle = loadToggle(cwd, target, Vue);
      const host = window.document.createElement('main');
      window.document.body.append(host);
      let leaves;
      let button;
      let handle;
      let hide;
      const events = [];
      const errors = [];
      const onLeave = (node, done) => {
        assert.equal(node, button);
        leaves = done;
      };
      const onChange = (value) => events.push(value.active);
      const onError = (error) => errors.push(error.name);
      if (target === 'vue2') {
        const previous = Vue.config.errorHandler;
        Vue.config.errorHandler = onError;
        const vm = new Vue({
          data: () => ({ shown: true }),
          render(h) {
            const child = this.shown
              ? h(Toggle, { ref: 'toggle', on: { 'active-change': onChange } })
              : null;
            return h('transition', { props: { css: false }, on: { leave: onLeave } }, [child]);
          },
        }).$mount(host);
        t.after(() => {
          vm.$destroy();
          Vue.config.errorHandler = previous;
        });
        handle = vm.$refs.toggle.handle;
        button = vm.$el;
        hide = () => {
          vm.shown = false;
        };
      } else {
        const shown = Vue.ref(true);
        const ref = Vue.ref();
        const app = Vue.createApp({
          render: () =>
            Vue.h(Vue.Transition, { css: false, onLeave }, () =>
              shown.value ? Vue.h(Toggle, { ref, onActiveChange: onChange }) : null
            ),
        });
        app.config.errorHandler = onError;
        app.mount(host);
        t.after(() => app.unmount());
        handle = ref.value;
        button = host.querySelector('button');
        hide = () => {
          shown.value = false;
        };
      }

      button.click();
      await Vue.nextTick();
      assert.equal(button.textContent, 'On');
      assert.deepEqual(events, [true]);
      hide();
      await Vue.nextTick();
      assert.equal(typeof leaves, 'function');
      assert.equal(button.isConnected, true);
      assert.equal(handle.activate().status, 'disposed');
      button.click();
      await Vue.nextTick();
      leaves();
      assert.equal(button.isConnected, false);
      assert.deepEqual(events, [true]);
      assert.deepEqual(errors, []);
    });
  }
});
