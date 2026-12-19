import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { a11yPrograms } from './fixtures/a11y-programs.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));

async function bundle(client, generated) {
  const result = await build({
    stdin: { contents: client, resolveDir: compiler },
    bundle: true,
    write: false,
    plugins: [
      {
        name: 'generated-source',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path: path.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path }) => ({
            contents: generated[path],
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

async function evaluate(t, script, run) {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(run);
  assert.deepEqual(errors, []);
  return result;
}

test('accessible and control-label components lower natively on Web Components without the legacy emitter', async (t) => {
  const legacy = new URL('../src/emit/web-components.ts', import.meta.url).href;
  const target = new URL('../src/targets/web-components.ts', import.meta.url).href;
  let targetWired = false;
  const shim =
    'data:text/javascript,' +
    encodeURIComponent(`
    export let calls = 0;
    export function emitWebComponentsModule() {
      calls++;
      throw new Error('unexpected legacy Web Components emission');
    }
  `);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (result.url === legacy) {
        if (context.parentURL === target) targetWired = true;
        return { url: shim, shortCircuit: true };
      }
      return result;
    },
  });
  t.after(() => hooks.deregister());

  const trap = await import(legacy);
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  assert.equal(targetWired, false, 'Web Components target has no runtime legacy import');

  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired text generator was reached by the native module path');
    });
  }

  const { analyzeComponent } = await import('../src/middle.ts');
  const { lowerLocalModule } = await import('../src/emit/typescript-local.ts');
  const { printFile } = await import('../src/emit/typescript-ast.ts');
  const { supportsWebComponentsLocal, webComponentsLocalBinding } =
    await import('../src/hosts/web-components.ts');

  const { button, label, pressableLabel } = a11yPrograms();
  const outputs = {};
  for (const [name, ir] of Object.entries({ button, label, pressableLabel })) {
    const unit = analyzeComponent(ir, 'web-components');
    assert.equal(supportsWebComponentsLocal(unit), true, `${name} should be admitted natively`);
    const output = emitWebComponents(ir);
    const file = lowerLocalModule(unit, webComponentsLocalBinding);
    assert.ok(file, `${name} produced a native AST`);
    const visit = (node) => {
      assert.equal(node.pos, -1, `${name}: ${ts.SyntaxKind[node.kind]} retains a parsed position`);
      assert.ok(
        node.flags & ts.NodeFlags.Synthesized,
        `${name}: ${ts.SyntaxKind[node.kind]} was parsed`
      );
      ts.forEachChild(node, visit);
    };
    visit(file);
    assert.equal(output, printFile(file), `${name}: entrypoint uses native AST`);
    typecheckNativeModule(output, 'web-components');
    outputs[name] = output;
  }

  assert.equal(trap.calls, 0, 'an admitted a11y or control-label program reached legacy');
  assert.match(outputs.button, /setAttribute\("role", "button"\)/);
  // The name is the authored derive, lowered as its pure helper on every host (React and Vue
  // print `"aria-label": acc_name()` too); the Chromium trace below checks the DOM reads "Mute".
  assert.match(outputs.button, /function acc_name\(\): Data0 \{\s*return "Mute";/);
  assert.match(outputs.button, /setAttribute\("aria-label", acc_name\(\)\)/);
  assert.match(outputs.button, /setAttribute\("aria-pressed",/);
  assert.match(outputs.button, /setAttribute\("aria-disabled",/);
  assert.match(outputs.button, /\bbindPress\(/);
  assert.doesNotMatch(outputs.button, /addEventListener\("click"/);
  assert.match(outputs.label, /createLabelParticipant/);
  assert.match(outputs.label, /upgradeProperties\(this, \["instanceAssociations"\]\)/);
  assert.match(outputs.pressableLabel, /createLabelParticipant/);
  assert.match(outputs.pressableLabel, /\bbindPress\(/);
  assert.doesNotMatch(outputs.pressableLabel, /addEventListener\("click"/);

  // Callback-bearing accessible roots lower natively with their static action attribute.
  const withCallback = {
    ...button,
    capabilities: button.capabilities.map((cap) => ({
      ...cap,
      callback: button.connections[0].fn,
    })),
  };
  assert.equal(supportsWebComponentsLocal(analyzeComponent(withCallback, 'web-components')), true);
  const callbackOutput = emitWebComponents(withCallback);
  assert.equal(trap.calls, 0, 'callback-bearing accessible root reached legacy');
  assert.match(callbackOutput, /setAttribute\("data-pui-a11y-actions", "activate"\)/);
  typecheckNativeModule(callbackOutput, 'web-components');

  // Control: incompatible capability shapes fail closed without legacy fallback.
  const withPreferences = {
    ...label,
    capabilities: [
      ...label.capabilities,
      { kind: 'preferences', inputs: [], source: label.source },
    ],
  };
  assert.equal(
    supportsWebComponentsLocal(analyzeComponent(withPreferences, 'web-components')),
    false
  );
  assert.throws(
    () => emitWebComponents(withPreferences),
    (error) => error?.code === 'host-lowering' && /no legacy fallback/.test(error.message)
  );
  assert.equal(trap.calls, 0);
});

test('native Web Components accessible root enforces ARIA state, press guard, move and retirement in Chromium', async (t) => {
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  const { button } = a11yPrograms();
  const original = emitWebComponents(button);
  const unguarded = original.replace(/return !\$inputs\.disabled;/, 'return true;');
  assert.notEqual(unguarded, original, 'expected an accessible press guard');

  const client = `
    import { MuteButton as Original } from 'generated:original';
    import { MuteButton as Unguarded } from 'generated:unguarded';
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    async function run(tag, Element) {
      const host = document.body.appendChild(document.createElement('main'));
      const aside = document.body.appendChild(document.createElement('aside'));
      const el = document.createElement(tag);
      el.disabled = true;
      customElements.define(tag, Element);
      customElements.upgrade(el);
      host.append(el);
      const root = () => el.firstElementChild;
      const facts = () => [
        ...['role', 'aria-label', 'aria-pressed', 'aria-disabled'].map((key) =>
          root().getAttribute(key)
        ),
        el.on,
      ];
      const trace = {};
      trace.disabledInitial = facts();
      root().click();
      await settle();
      trace.disabledClicked = facts();
      el.disabled = false;
      await settle();
      trace.enabledBeforeClick = facts();
      root().click();
      await settle();
      trace.enabledAfterClick = facts();
      const firstRoot = root();
      aside.append(el);
      host.append(el);
      await settle();
      trace.movedSameRoot = root() === firstRoot;
      trace.movedFacts = facts();
      root().click();
      await settle();
      trace.afterMoveClick = facts();
      el.remove();
      await tick();
      try {
        void el.on;
        trace.retiredRead = 'alive';
      } catch (error) {
        trace.retiredRead = error.name;
      }
      host.append(el);
      await settle();
      trace.reconnected = [root() !== firstRoot, ...facts()];
      host.remove();
      aside.remove();
      return trace;
    }
    window.runA11yButton = async () => ({
      original: await run('wc-a11y-btn-original', Original),
      unguarded: await run('wc-a11y-btn-unguarded', Unguarded),
    });
  `;
  const traces = await evaluate(t, await bundle(client, { original, unguarded }), () =>
    window.runA11yButton()
  );
  assert.deepEqual(traces.original, {
    disabledInitial: ['button', 'Mute', 'false', 'true', false],
    disabledClicked: ['button', 'Mute', 'false', 'true', false],
    enabledBeforeClick: ['button', 'Mute', 'false', 'false', false],
    enabledAfterClick: ['button', 'Mute', 'true', 'false', true],
    movedSameRoot: true,
    movedFacts: ['button', 'Mute', 'true', 'false', true],
    afterMoveClick: ['button', 'Mute', 'false', 'false', false],
    retiredRead: 'DisposedInstanceError',
    reconnected: [true, 'button', 'Mute', 'false', 'false', false],
  });
  assert.deepEqual(traces.unguarded.disabledClicked, ['button', 'Mute', 'true', 'true', true]);
});

test('native Web Components control labels synchronize associations, survive moves, and preserve pressable commits in Chromium', async (t) => {
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  const { label, pressableLabel } = a11yPrograms();
  const labelCode = emitWebComponents(label);
  const pressLabelCode = emitWebComponents(pressableLabel);
  const presslessCode = pressLabelCode.replace(
    /\bbindPress\((_root(?:_\d+)?)/,
    '((..._: unknown[]) => {})($1'
  );
  assert.notEqual(presslessCode, pressLabelCode, 'expected a shared press recognizer');

  const client = `
    import { Label } from 'generated:label';
    import { PressLabel } from 'generated:pressLabel';
    import { PressLabel as PresslessLabel } from 'generated:pressless';
    import {
      createControlLabelRef,
      createLabelParticipant,
    } from '@proto.ui/compiler/support/control-label';
    const settle = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    function gesture(target) {
      const box = target.getBoundingClientRect();
      const at = { clientX: box.x + 2, clientY: box.y + 2, bubbles: true, composed: true };
      const pointer = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      target.dispatchEvent(new PointerEvent('pointerdown', pointer));
      target.dispatchEvent(new PointerEvent('pointerup', pointer));
      target.dispatchEvent(new PointerEvent('click', { ...pointer, detail: 1 }));
    }
    function makeControl() {
      const input = document.body.appendChild(document.createElement('input'));
      const controller = new AbortController();
      const participant = createLabelParticipant();
      const ref = createControlLabelRef();
      let activations = 0;
      participant.attach(
        input,
        controller.signal,
        { naming: false, activation: false },
        (live) => {
          if (live()) activations++;
        }
      );
      participant.update({ controlLabel: ref });
      return {
        ref,
        named: () => {
          const by = input.getAttribute('aria-labelledby');
          return by ? document.getElementById(by)?.textContent ?? null : null;
        },
        activations: () => activations,
        dispose: () => {
          controller.abort();
          input.remove();
        },
      };
    }
    async function runOwnerlessLabel() {
      const host = document.body.appendChild(document.createElement('main'));
      const aside = document.body.appendChild(document.createElement('aside'));
      const first = makeControl();
      const second = makeControl();
      const el = document.createElement('wc-native-label');
      el.instanceAssociations = { controlLabel: first.ref };
      customElements.define('wc-native-label', Label);
      customElements.upgrade(el);
      host.append(el);
      await settle();
      gesture(el.firstElementChild);
      const initial = [first.named(), first.activations(), second.named(), second.activations()];
      aside.append(el);
      await settle();
      gesture(el.firstElementChild);
      const moved = [first.named(), first.activations()];
      el.instanceAssociations = undefined;
      await settle();
      const cleared = [first.named(), second.named()];
      el.instanceAssociations = { controlLabel: second.ref };
      await settle();
      gesture(el.firstElementChild);
      const rebound = [first.named(), first.activations(), second.named(), second.activations()];
      el.remove();
      await tick();
      await settle();
      const retired = [second.named(), second.activations()];
      host.append(el);
      await settle();
      const reconnected = [second.named()];
      el.remove();
      await tick();
      const unassociated = document.createElement('wc-native-label');
      host.append(unassociated);
      await settle();
      gesture(unassociated.firstElementChild);
      const alone = [first.named(), first.activations(), second.named(), second.activations()];
      unassociated.remove();
      first.dispose();
      second.dispose();
      host.remove();
      aside.remove();
      return { initial, moved, cleared, rebound, retired, reconnected, alone };
    }
    async function runPressable(tag, Element) {
      customElements.define(tag, Element);
      const host = document.body.appendChild(document.createElement('main'));
      const steps = [];
      for (const associated of [true, false]) {
        const control = makeControl();
        const el = document.createElement(tag);
        if (associated) el.instanceAssociations = { controlLabel: control.ref };
        host.append(el);
        await settle();
        gesture(el.firstElementChild);
        steps.push([control.named(), control.activations(), el.count]);
        el.remove();
        await tick();
        await settle();
        steps.push([control.named(), control.activations()]);
        control.dispose();
      }
      host.remove();
      return steps;
    }
    window.runControlLabels = async () => ({
      ownerless: await runOwnerlessLabel(),
      pressable: await runPressable('wc-native-press-label', PressLabel),
      pressless: await runPressable('wc-native-pressless-label', PresslessLabel),
    });
  `;
  const traces = await evaluate(
    t,
    await bundle(client, {
      label: labelCode,
      pressLabel: pressLabelCode,
      pressless: presslessCode,
    }),
    () => window.runControlLabels()
  );

  assert.deepEqual(traces.ownerless, {
    initial: ['Enable alerts', 1, null, 0],
    moved: ['Enable alerts', 2],
    cleared: [null, null],
    rebound: [null, 2, 'Enable alerts', 1],
    retired: [null, 1],
    reconnected: ['Enable alerts'],
    alone: [null, 2, null, 1],
  });
  assert.deepEqual(traces.pressable, [
    ['Enable alerts', 1, 1],
    [null, 1],
    [null, 0, 1],
    [null, 0],
  ]);
  assert.deepEqual(traces.pressless[0], ['Enable alerts', 1, 0]);
});
