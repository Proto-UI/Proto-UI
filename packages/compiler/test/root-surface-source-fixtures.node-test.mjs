import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const cases = [
  ['context/owner', ['default', 'LevelReader']],
  ['context-commit/owner', ['default', 'SpanReader']],
  ['context-note/owner', ['default', 'NoteReader']],
  ['context-relay/owner', ['default', 'LevelRelay', 'LabelReader']],
  ['context-task/owner', ['default', 'LevelTask']],
  ['keyed-tasks/owner', ['default', 'KeyedTaskItem']],
  ['sync-retirement/owner', ['default', 'SyncBranch', 'SyncLeaf']],
  ['created/created', ['default']],
  ['equals/parity', ['default']],
  ['bidi-text/text', ['default']],
  ['utf16-order/order', ['default']],
  ['literal/tone', ['default']],
  ['task-policies/owner', ['default']],
  ['vue-task-policies/owner', ['default']],
  ['task-helper/task-helper', ['default']],
  ['task-branches/branches', ['default']],
  ['pair/owner', ['default']],
];
for (const [fixture, exports] of cases) {
  test(`${fixture} declares its carriers separately from the rendered children`, () => {
    const file = path.join(import.meta.dirname, `fixtures/authoring-${fixture}.proto.ts.txt`);
    const program = createProtoProgram({
      rootNames: [file],
      project: path.join(path.dirname(file), 'tsconfig.json'),
    });
    for (const exportName of exports) {
      const result = produceComponentIR(program, {
        fileName: file,
        exportName,
        publicName: 'Fixture',
      });
      assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
      for (const body of [result.component, ...result.component.components]) {
        assert.ok(body.rootSurface);
        assert.notEqual(
          body.view.kind,
          'element',
          `${fixture}/${exportName}: obsolete root wrapper`
        );
      }
      analyzeComponent(result.component, fixture.startsWith('vue-') ? 'vue3' : 'react');
    }
  });
}

test('painted examples own their declared surfaces and retain reactive child behavior on every DOM target', async (t) => {
  const badge = authoredSource('readonly-badge.proto.ts.txt', 'Fixture');
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'Fixture');
  const tabs = authoredSource('context-owned-async-tabs.proto.ts.txt', 'Fixture');
  for (const source of [badge, toggle, tabs]) {
    assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
    for (const body of [source.component, ...source.component.components]) {
      assert.ok(body.rootSurface);
      assert.notEqual(body.view.kind, 'element');
    }
  }
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const modules = { badge: emit(badge.component), toggle: emit(toggle.component) };
    for (const code of Object.values(modules)) typecheckNativeModule(code, target);
    const results = await inputTraces(
      browser,
      target,
      'Fixture',
      modules,
      async ({ target, name }) => {
        const c = window.consumer,
          Component = c[name];
        const host = document.body.appendChild(document.createElement('main'));
        const changes = [];
        let update, dispose;
        const initial =
          name === 'badge' ? { label: 'Ready', tone: 'online' } : { defaultActive: false };
        if (target === 'react') {
          const root = c.createRoot(host);
          update = (props) =>
            c.flushSync(() =>
              root.render(
                c.createElement(Component, {
                  ...props,
                  onActiveChange: (value) => changes.push(value.active),
                })
              )
            );
          dispose = () => c.flushSync(() => root.unmount());
        } else if (target === 'vue3') {
          const props = c.ref(initial);
          const app = c.createApp({
            render: () =>
              c.h(Component, {
                ...props.value,
                onActiveChange: (value) => changes.push(value.active),
              }),
          });
          app.mount(host);
          update = async (next) => {
            props.value = next;
            await c.nextTick();
          };
          dispose = () => app.unmount();
        } else if (target === 'vue2') {
          let props = initial;
          const vm = new c.Vue({
            render: (h) =>
              h(Component, {
                props,
                on: { 'active-change': (value) => changes.push(value.active) },
              }),
          }).$mount(host.appendChild(document.createElement('div')));
          update = async (next) => {
            props = next;
            vm.$forceUpdate();
            await c.Vue.nextTick();
          };
          dispose = () => vm.$destroy();
        } else {
          customElements.define(`example-${name}`, Component);
          const shell = document.createElement(`example-${name}`);
          Object.assign(shell, initial);
          shell.addEventListener('activeChange', (e) => changes.push(e.detail.active));
          host.append(shell);
          update = async (props) => {
            Object.assign(shell, props);
            await Promise.resolve();
          };
          dispose = () => shell.remove();
        }
        await update(initial);
        const tag = name === 'badge' ? 'span' : 'button';
        const surface = host.querySelector(tag);
        const result = { count: host.querySelectorAll(tag).length, initial: surface.textContent };
        if (name === 'badge') {
          result.initialPaint = surface.className;
          await update({ label: 'Retry', tone: 'reconnecting' });
          result.updated = surface.textContent;
          result.updatedPaint = surface.className;
          result.localDots = surface.querySelectorAll('i.shenko-status-dot').length;
        } else {
          surface.click();
          await Promise.resolve();
          if (c.nextTick) await c.nextTick();
          result.clicked = surface.textContent;
          await update({ disabled: true });
          surface.click();
          await Promise.resolve();
          if (c.nextTick) await c.nextTick();
          result.disabled = surface.textContent;
          result.changes = changes;
        }
        result.same = host.querySelector(tag) === surface;
        dispose();
        host.remove();
        return result;
      }
    );
    assert.equal(results.badge.count, 1, target);
    assert.equal(results.badge.initial, 'Ready', target);
    assert.equal(results.badge.updated, 'Retry', target);
    assert.match(results.badge.initialPaint, /shenko-status-online/);
    assert.match(results.badge.updatedPaint, /shenko-status-reconnecting/);
    assert.equal(results.badge.localDots, 1);
    assert.equal(results.badge.same, true);
    assert.deepEqual(
      results.toggle,
      { count: 1, initial: 'Off', clicked: 'On', disabled: 'On', changes: [true], same: true },
      target
    );
  }
});
