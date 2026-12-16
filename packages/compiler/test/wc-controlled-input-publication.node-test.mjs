import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const flush = () => new Promise((resolve) => setImmediate(resolve));

const CONTROLLED_IDS = [
  'ir/backend-programs/dynamicSelection',
  'ir/backend-programs/passiveSelection',
  'virtual/middle-end/Panel-16ec5bf1',
];

function loadElement(window, sourceText, exportName) {
  const { outputText } = ts.transpileModule(sourceText, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  const module = { exports: {} };
  new Function(
    'require',
    'module',
    'exports',
    'HTMLElement',
    'document',
    'CustomEvent',
    outputText
  )(
    require,
    module,
    module.exports,
    window.HTMLElement,
    window.document,
    window.CustomEvent
  );
  return module.exports[exportName];
}

function assertSynthesized(node) {
  assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retains a parsed position`);
  assert.ok(node.flags & ts.NodeFlags.Synthesized, `${ts.SyntaxKind[node.kind]} was parsed`);
  ts.forEachChild(node, assertSynthesized);
}

test('Web Components publish controlled inputs locally without legacy fallback', async (t) => {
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
  assert.ok(targetWired, 'guard intercepts the actual Web Components target import');

  const { CodeWriter, ImportBag, NameAllocator } = await import('../src/emit/code-writer.ts');
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired text generator was reached by the native module path');
    });
  }

  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { loadProgram } = await import('./golden/harness.mjs');
  const { analyzeComponent } = await import('../src/middle.ts');
  const { lowerLocalModule } = await import('../src/emit/typescript-local.ts');
  const { printFile } = await import('../src/emit/typescript-ast.ts');
  const { supportsWebComponentsLocal, webComponentsLocalBinding } =
    await import('../src/hosts/web-components.ts');

  const programs = new Map();
  const sources = new Map();
  for (const id of CONTROLLED_IDS) {
    const entry = MANIFEST.find((item) => item.id === id);
    assert.ok(entry, `missing manifest entry ${id}`);
    const produced = await loadProgram(entry);
    assert.equal(produced.status, 'produced', `${id}: ${JSON.stringify(produced.diagnostics)}`);
    programs.set(id, produced.component);

    const unit = analyzeComponent(produced.component, 'web-components');
    assert.equal(supportsWebComponentsLocal(unit), true, `${id} should admit native WC lowering`);
    const source = emitWebComponents(produced.component);
    assert.equal(trap.calls, 0, `${id} reached the legacy Web Components emitter`);
    const file = lowerLocalModule(unit, webComponentsLocalBinding);
    assert.ok(file, `${id} produced no native AST`);
    assertSynthesized(file);
    assert.equal(source, printFile(file), `${id} entrypoint drifted from lowerLocalModule`);
    typecheckNativeModule(source, 'web-components');
    sources.set(id, source);
  }

  await t.test('the no-legacy trap still trips when any of the three ids drops admission', () => {
    for (const id of CONTROLLED_IDS) {
      const ir = programs.get(id);
      const dropped = {
        ...ir,
        capabilities: [{ kind: 'preferences', inputs: [], source: ir.source }],
      };
      assert.equal(
        supportsWebComponentsLocal(analyzeComponent(dropped, 'web-components')),
        false,
        `${id} with preferences capability must drop native admission`
      );
      const before = trap.calls;
      assert.throws(() => emitWebComponents(dropped), /unexpected legacy Web Components emission/);
      assert.equal(trap.calls, before + 1, `${id} admission drop trap count`);
    }
    const dynamic = programs.get('ir/backend-programs/dynamicSelection');
    const observed = {
      ...dynamic,
      observers: [{ watched: ['label'], fn: 'discard', source: dynamic.source }],
    };
    assert.equal(
      supportsWebComponentsLocal(analyzeComponent(observed, 'web-components')),
      false,
      'controlled input publication observer must drop native admission'
    );
    const before = trap.calls;
    assert.throws(() => emitWebComponents(observed), /unexpected legacy Web Components emission/);
    assert.equal(trap.calls, before + 1);
  });

  await t.test('missing observeInput throws TypeError and input-selected storage remains refused', () => {
    const unit = analyzeComponent(
      programs.get('ir/backend-programs/dynamicSelection'),
      'web-components'
    );
    assert.throws(
      () =>
        lowerLocalModule(unit, (context) => {
          const host = webComponentsLocalBinding(context);
          const { observeInput: _omitted, ...ownerWithoutObserveInput } = host.publicOwner;
          return { ...host, publicOwner: ownerWithoutObserveInput };
        }),
      TypeError
    );
    assert.throws(() => {
      const names = new NameAllocator();
      const host = webComponentsLocalBinding({
        names,
        imports: new ImportBag(names),
        localName: 'Probe',
        authoredName: 'Probe',
        propsName: 'ProbeProps',
        props: 'props',
        hasChildren: false,
        hasEvents: false,
        hasOwner: true,
        projectsInputs: false,
        trustedHostTypes: false,
      });
      host.storage(
        'accepted',
        ts.factory.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
        true,
        'accepted',
        {
          inputs: ts.factory.createIdentifier('$published'),
          value: ts.factory.createIdentifier('$select'),
        }
      );
    }, /input-selected storage/);
  });

  await t.test('DynamicSelection keeps omission, equal assignment, reentry, failure and lifetime', async (sub) => {
    const window = new Window();
    sub.after(() => window.happyDOM.close());
    const DynamicSelection = loadElement(
      window,
      sources.get('ir/backend-programs/dynamicSelection'),
      'DynamicSelection'
    );
    window.customElements.define('wc-dynamic-selection', DynamicSelection);
    const host = window.document.createElement('main');
    const aside = window.document.createElement('aside');
    window.document.body.append(host, aside);

    const el = window.document.createElement('wc-dynamic-selection');
    // Before #open, the setter only stores the property.
    el.selection = 'seed';
    assert.equal(el.selection, 'seed');
    host.append(el);
    await flush();
    assert.equal(el.current, 'seed');
    assert.equal(el.textContent, 'seed');

    // Present followed by omission keeps the previous local value.
    el.selection = 'alpha';
    await flush();
    assert.equal(el.current, 'alpha');
    assert.equal(el.textContent, 'alpha');

    el.selection = undefined;
    await flush();
    assert.equal(el.selection, undefined);
    assert.equal(el.current, 'alpha');
    assert.equal(el.textContent, 'alpha');

    el.selection = '';
    await flush();
    assert.equal(el.current, '');
    assert.equal(el.textContent, '');

    el.selection = undefined;
    await flush();
    assert.equal(el.current, '');
    assert.equal(el.textContent, '');

    // Assigning the current value does not invalidate.
    el.selection = 'steady';
    await flush();
    let renders = 0;
    el.appearance = () => {
      renders += 1;
      return {};
    };
    await flush();
    assert.equal(renders, 1);

    renders = 0;
    el.selection = 'steady';
    await flush();
    assert.equal(renders, 0);
    assert.equal(el.current, 'steady');
    assert.equal(el.textContent, 'steady');

    el.selection = 'changed';
    await flush();
    assert.equal(renders, 1);
    assert.equal(el.current, 'changed');
    assert.equal(el.textContent, 'changed');

    // Reentrant present then omitted inside an action callback keeps the present value.
    const requests = [];
    let reenter = true;
    el.addEventListener('request', (event) => {
      requests.push(event.detail);
      if (!reenter) return;
      reenter = false;
      el.selection = 'reentered';
      el.selection = undefined;
      assert.equal(el.current, 'changed');
    });
    const chosen = el.choose('ask');
    assert.deepEqual(chosen, { status: 'committed', value: 'changed' });
    assert.deepEqual(requests, ['ask']);
    assert.equal(el.current, 'reentered');
    await flush();
    assert.equal(el.textContent, 'reentered');

    // Reentrant writes inside another component's dispatchAction capture post-write reads synchronously.
    const { LiveInputs, dispatchAction } = require('@proto.ui/compiler/support/actions');
    const otherOwner = new LiveInputs(() => undefined);
    let invalidError;
    dispatchAction(otherOwner, () => {
      el.selection = 'other-present';
      try {
        el.selection = 42;
      } catch (error) {
        invalidError = error;
      }
      el.selection = undefined;
      assert.equal(el.current, 'reentered');
    });
    assert.equal(invalidError?.name, 'HostValueError');
    assert.equal(el.current, 'other-present');
    await flush();
    assert.equal(el.textContent, 'other-present');

    // Invalid top-level write throws synchronously without scheduling a failing render.
    assert.throws(
      () => {
        el.selection = 99;
      },
      { name: 'HostValueError' }
    );
    await flush();
    el.selection = 'other-present';
    await flush();
    assert.equal(el.current, 'other-present');
    assert.equal(el.textContent, 'other-present');

    // Failed action does not commit its staged write to the controlled local.
    requests.length = 0;
    const failed = el.discard();
    assert.equal(failed.status, 'failed');
    assert.equal(failed.reason, 'selection-refused');
    assert.deepEqual(requests, []);
    assert.equal(el.current, 'other-present');
    await flush();
    assert.equal(el.textContent, 'other-present');

    // A DOM move keeps the view; retirement releases the owner; reconnect opens fresh from storage.
    const firstSpan = el.querySelector('span');
    aside.append(el);
    host.append(el);
    await flush();
    assert.equal(el.querySelector('span'), firstSpan);
    assert.equal(el.current, 'other-present');

    el.remove();
    await flush();
    assert.throws(() => el.current, { name: 'DisposedInstanceError' });
    assert.deepEqual(el.choose('late'), { status: 'disposed' });

    el.selection = 'reopened';
    assert.equal(el.selection, 'reopened');
    host.append(el);
    await flush();
    assert.notEqual(el.querySelector('span'), firstSpan);
    assert.equal(el.current, 'reopened');
    assert.equal(el.textContent, 'reopened');
  });

  await t.test('PassiveSelection, Panel, and non-identifier/view-member controlled props behave natively', async (sub) => {
    const window = new Window();
    sub.after(() => window.happyDOM.close());
    const { LiveInputs, dispatchAction } = require('@proto.ui/compiler/support/actions');
    const host = window.document.createElement('main');
    window.document.body.append(host);

    const PassiveSelection = loadElement(
      window,
      sources.get('ir/backend-programs/passiveSelection'),
      'PassiveSelection'
    );
    window.customElements.define('wc-passive-selection', PassiveSelection);
    const passive = window.document.createElement('wc-passive-selection');
    host.append(passive);
    await flush();
    assert.equal(passive.textContent, 'initial');

    passive.selection = 'accepted';
    await flush();
    assert.equal(passive.textContent, 'accepted');
    passive.selection = undefined;
    await flush();
    assert.equal(passive.textContent, 'accepted');

    const otherOwner = new LiveInputs(() => undefined);
    dispatchAction(otherOwner, () => {
      passive.selection = 'queued-present';
      passive.selection = undefined;
    });
    await flush();
    assert.equal(passive.textContent, 'queued-present');

    assert.throws(
      () => {
        passive.selection = 7;
      },
      { name: 'HostValueError' }
    );
    passive.selection = undefined;
    passive.remove();
    await flush();
    host.append(passive);
    await flush();
    assert.equal(passive.textContent, 'initial');

    const Panel = loadElement(
      window,
      sources.get('virtual/middle-end/Panel-16ec5bf1'),
      'Panel'
    );
    window.customElements.define('wc-controlled-panel', Panel);
    const panel = window.document.createElement('wc-controlled-panel');
    panel.fallback = 'custom';
    host.append(panel);
    await flush();
    assert.equal(panel.textContent, 'custom');

    panel.value = 'live';
    await flush();
    assert.equal(panel.textContent, 'live');
    panel.value = undefined;
    panel.fallback = 'after-retire';
    await flush();
    assert.equal(panel.textContent, 'live');

    dispatchAction(otherOwner, () => {
      panel.value = 'reentered-panel';
      panel.value = undefined;
    });
    await flush();
    assert.equal(panel.textContent, 'reentered-panel');

    panel.remove();
    await flush();
    host.append(panel);
    await flush();
    assert.equal(panel.textContent, 'after-retire');

    // Non-identifier and view-member prop names stay isolated under view.accept.
    const base = programs.get('ir/backend-programs/passiveSelection');
    for (const [tag, propName] of [
      ['wc-hyphen-controlled', 'x-selection'],
      ['wc-retire-controlled', 'retire'],
    ]) {
      const variant = structuredClone(base);
      variant.props[0].name = propName;
      const before = trap.calls;
      const emitted = emitWebComponents(variant);
      assert.equal(trap.calls, before);
      typecheckNativeModule(emitted, 'web-components');
      const Variant = loadElement(window, emitted, 'PassiveSelection');
      window.customElements.define(tag, Variant);
      const element = window.document.createElement(tag);
      host.append(element);
      await flush();
      assert.equal(element.textContent, 'initial');

      element[propName] = 'named';
      await flush();
      assert.equal(element.textContent, 'named');
      element[propName] = undefined;
      await flush();
      assert.equal(element.textContent, 'named');

      element.remove();
      await flush();
      host.append(element);
      await flush();
      assert.equal(element.textContent, 'initial');
    }
  });
});
