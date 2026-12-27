import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const fixture = new URL(
  './fixtures/authoring-native-controls/controls.proto.ts.txt',
  import.meta.url
);
// Generic anchor ownership only: this is NOT compiler native-link navigation support.
// The current authoring prelude/IR has no native-link/href API. Real navigation
// remains covered by the independent module/adapter native-link fixtures.
const anchorSource =
  readFileSync(fixture, 'utf8').replace('  asFocusable,', '  asAccessible,\n  asFocusable,') +
  `
export const Anchor = definePrototype({
  name: 'generic-declared-anchor',
  rootSurface: {
    resolution: { kind: 'declared', tag: 'a' },
    layout: { kind: 'explicit', targets: {
      react: 'inline', vue3: 'inline', vue2: 'inline', 'web-components': 'inline',
      gpui: 'box', flutter: 'box'
    } }
  },
  setup(def) {
    const accessible = asAccessible();
    accessible.role('link');
    accessible.name('Documentation');
    const focus = asFocusable();
    def.expose.method('focusSelf', focus.focusSelf);
    return () => 'Read documentation';
  }
});`;

function component(exportName) {
  const fileName = fileURLToPath(fixture);
  const result =
    exportName === 'Anchor'
      ? produceComponentIR(
          createProtoProgram({
            rootNames: [fileName],
            project: fileURLToPath(new URL('tsconfig.json', fixture)),
            sourceOverrides: { [fileName]: anchorSource },
          }),
          { fileName, publicName: 'Carrier', exportName }
        )
      : authoredSource(fixture, 'Carrier', exportName);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(result.diagnostics, []);
  return result.component;
}

const cases = [
  { name: 'input', tag: 'input', kind: 'text-control', mode: 'single', ir: component('Single') },
  {
    name: 'textarea',
    tag: 'textarea',
    kind: 'text-control',
    mode: 'multiline',
    ir: component('Multi'),
  },
  { name: 'image', tag: 'img', kind: 'image-view', ir: component('Picture') },
  { name: 'genericAnchor', tag: 'a', ir: component('Anchor') },
];
const allEmitters = { ...emitters, gpui: emitGpui, flutter: emitFlutter };

for (const { name, tag, kind, mode, ir } of cases) {
  test(`${name}: one explicit declared carrier across six target admissions`, async (t) => {
    assert.deepEqual(ir.rootSurface.resolution, { kind: 'declared', tag });
    assert.equal(ir.components?.length ?? 0, 0, 'no synthetic carrier component');
    if (kind) {
      assert.equal(ir.view.kind, 'empty', 'replaced control TemplateChildren are null');
      const native = ir.capabilities.filter((cap) =>
        ['text-control', 'image-view', 'file-picker'].includes(cap.kind)
      );
      assert.equal(native.length, 1);
      assert.equal(native[0].kind, kind);
      if (mode) assert.equal(native[0].mode, mode);
    } else {
      assert.equal(ir.capabilities.find((cap) => cap.kind === 'accessible').meta.role, 'link');
      assert.equal(ir.capabilities.filter((cap) => cap.kind === 'focus').length, 1);
    }
    for (const [target, emit] of Object.entries(allEmitters)) {
      await t.test(target, () => {
        let unsupported;
        let diagnosticSource;
        if (tag === 'a' && (target === 'gpui' || target === 'flutter')) {
          unsupported = `${target}: Root Surface declared tag "a"; no faithful native carrier mapping is implemented.`;
          diagnosticSource = ir.rootSurface.source;
        } else if (tag === 'img' && target === 'gpui') {
          unsupported =
            'gpui does not implement capability image-view. There is no owned image request binding.';
          diagnosticSource = ir.capabilities.find((cap) => cap.kind === 'image-view').source;
        }
        if (unsupported) {
          const rejected = (error) => {
            assert.equal(error.code, 'host-lowering');
            assert.equal(error.category, 'backend-missing');
            assert.deepEqual(error.source, diagnosticSource);
            assert.equal(
              error.message,
              `${diagnosticSource.file}:${diagnosticSource.start}-${diagnosticSource.end}: ${unsupported}`
            );
            return true;
          };
          assert.throws(() => analyzeComponent(ir, target), rejected);
          assert.throws(() => emit(ir), rejected);
          return;
        }
        const unit = analyzeComponent(ir, target);
        assert.equal(unit.bodies.size, 1);
        const body = unit.bodies.get(ir.id);
        const root = body.resolvedRootSurface;
        assert.equal(root.owner, 'root-surface');
        assert.deepEqual(root.resolution, { kind: 'declared', tag });
        assert.equal(root.splitSurface, target === 'web-components');
        assert.equal(root.shell, target === 'web-components' ? 'separate' : 'same');
        assert.equal(
          root.layout,
          target === 'gpui' || target === 'flutter'
            ? 'box'
            : tag === 'a'
              ? 'inline'
              : 'inline-block'
        );
        if (target === 'gpui' || target === 'flutter') {
          assert.equal(body.nativeRootView.tag, 'native-control');
          assert.deepEqual(body.nativeRootView.children, []);
        }
        const generated = emit(ir);
        assert.ok(generated.length > 0);
        if (target in emitters) typecheckNativeModule(generated, target);
      });
    }
  });
}

// This checks emitted carrier ownership, not the already-covered native editing,
// loading or navigation algorithms. WC alone has an unavoidable non-owning shell.
async function carrierTrace({ target, name }) {
  const sdk = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const Component = sdk[name];
  let boundary, handle, dispose;
  if (target === 'react') {
    const root = sdk.createRoot(host),
      ref = { current: null };
    sdk.flushSync(() => root.render(sdk.createElement(Component, { ref })));
    boundary = host.firstElementChild;
    handle = ref.current;
    dispose = () => sdk.flushSync(() => root.unmount());
  } else if (target === 'vue3') {
    const app = sdk.createApp(Component);
    handle = app.mount(host);
    boundary = host.firstElementChild;
    dispose = () => app.unmount();
  } else if (target === 'vue2') {
    const vm = new sdk.Vue({ render: (h) => h(Component, { ref: 'carrier' }) }).$mount();
    host.append(vm.$el);
    boundary = vm.$el;
    handle = vm.$refs.carrier.handle;
    dispose = () => vm.$destroy();
  } else {
    const tag = `pui-carrier-${name.toLowerCase()}`;
    customElements.define(tag, Component);
    boundary = host.appendChild(document.createElement(tag));
    handle = boundary;
    dispose = () => boundary.remove();
  }
  try {
    const root =
      target === 'web-components' ? boundary.querySelector('[part="surface"]') : boundary;
    const result = {
      tag: root.localName,
      count: host.querySelectorAll(root.localName).length,
      children: root.childElementCount,
      parts: host.querySelectorAll('[part="surface"]').length,
    };
    if (name === 'genericAnchor') {
      handle.focusSelf();
      result.anchor = {
        role: root.getAttribute('role'),
        name: root.getAttribute('aria-label'),
        text: root.textContent,
        focused: document.activeElement === root,
        tabIndex: root.tabIndex,
        href: root.getAttribute('href'),
        shellOwnsRole: boundary !== root && boundary.hasAttribute('role'),
        shellOwnsTabIndex: boundary !== root && boundary.hasAttribute('tabindex'),
      };
    }
    return result;
  } finally {
    dispose();
    host.remove();
  }
}

test('compiled DOM carriers keep native leaves and generic anchor semantics on the resolved Root', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const modules = Object.fromEntries(cases.map(({ name, ir }) => [name, emit(ir)]));
    const traces = await inputTraces(browser, target, 'Carrier', modules, carrierTrace);
    for (const { name, tag } of cases) {
      assert.deepEqual(
        traces[name],
        {
          tag,
          count: 1,
          children: 0,
          parts: target === 'web-components' ? 1 : 0,
          ...(name === 'genericAnchor'
            ? {
                anchor: {
                  role: 'link',
                  name: 'Documentation',
                  text: 'Read documentation',
                  focused: true,
                  tabIndex: 0,
                  href: null,
                  shellOwnsRole: false,
                  shellOwnsTabIndex: false,
                },
              }
            : {}),
        },
        `${target}/${name}`
      );
    }
  }
});
