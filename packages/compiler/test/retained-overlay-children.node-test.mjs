import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import ts from 'typescript';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { readonlyBadge } from './fixtures/backend-programs.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const names = ['Root', 'Trigger', 'Content', 'Item', 'Value'];

// Exercise the real authored family with a typed test-only declaration. The official family
// must not opt in before all its declared target paths support the same lifecycle.
function retainedContentSource(fileName, text) {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  let count = 0;
  const transformed = ts.transform(source, [
    (context) => {
      const visit = (node) => {
        if (ts.isCallExpression(node) && node.expression.getText(source) === 'def.view.presence') {
          count++;
          const [options] = node.arguments;
          assert.ok(ts.isObjectLiteralExpression(options));
          return ts.factory.updateCallExpression(node, node.expression, node.typeArguments, [
            ts.factory.updateObjectLiteralExpression(options, [
              ...options.properties,
              ts.factory.createPropertyAssignment(
                'content',
                ts.factory.createStringLiteral('retain')
              ),
            ]),
            ...node.arguments.slice(1),
          ]);
        }
        return ts.visitEachChild(node, visit, context);
      };
      return (node) => ts.visitNode(node, visit);
    },
  ]);
  try {
    assert.equal(count, 1);
    return ts.createPrinter().printFile(transformed.transformed[0]);
  } finally {
    transformed.dispose();
  }
}

async function authoredInputs() {
  const rootNames = names.map((name) =>
    path.join(repoRoot, 'packages/prototypes/base/src/select', `${name.toLowerCase()}.proto.ts`)
  );
  const content = rootNames[2];
  const program = createProtoProgram({
    rootNames,
    project: path.join(repoRoot, 'tsconfig.json'),
    sourceOverrides: { [content]: retainedContentSource(content, await readFile(content, 'utf8')) },
  });
  const retained = rootNames.map((fileName, index) => {
    const result = produceComponentIR(program, { fileName, publicName: names[index] });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    return result;
  });
  const capability = retained[2].component.capabilities.find((cap) => cap.kind === 'presence');
  assert.equal(capability.policies.content, 'retain');
  const defaultInputs = retained.map((input, index) =>
    index !== 2
      ? input
      : {
          ...input,
          component: {
            ...input.component,
            capabilities: input.component.capabilities.map((cap) => {
              if (cap.kind !== 'presence') return cap;
              const { content: _policy, ...policies } = cap.policies;
              return { ...cap, policies };
            }),
          },
        }
  );
  return { retained, defaultInputs };
}

function mountReact() {
  const {
    Root,
    Trigger,
    Content,
    Item,
    Value,
    createElement: e,
    createRoot,
    flushSync,
  } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const root = createRoot(host);
  const draw = (label = 'Alpha') =>
    flushSync(() =>
      root.render(
        e(
          Root,
          { defaultValue: 'alpha' },
          e(Trigger, { accessibleLabel: 'Choose' }, e(Value, { placeholder: 'Pick a letter' })),
          e(
            Content,
            { position: 'popper' },
            e(Item, { value: 'alpha', textValue: label }, label),
            e(Item, { value: 'beta', textValue: 'Beta' }, 'Beta')
          )
        )
      )
    );
  draw();
  window.renameAlpha = draw;
  window.releaseFixture = () => flushSync(() => root.unmount());
}

function mountVue() {
  const { Root, Trigger, Content, Item, Value, h, createApp, ref, nextTick } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const label = ref('Alpha');
  const app = createApp({
    render: () =>
      h(Root, { defaultValue: 'alpha' }, () => [
        h(Trigger, { accessibleLabel: 'Choose' }, () => [
          h(Value, { placeholder: 'Pick a letter' }),
        ]),
        h(Content, { position: 'popper' }, () => [
          h(Item, { value: 'alpha', textValue: label.value }, () => label.value),
          h(Item, { value: 'beta', textValue: 'Beta' }, () => 'Beta'),
        ]),
      ]),
  });
  app.mount(host);
  window.renameAlpha = async (value) => {
    label.value = value;
    await nextTick();
  };
  window.releaseFixture = () => app.unmount();
}

function mountVue2() {
  const { Root, Trigger, Content, Item, Value, Vue } = window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const vm = new Vue({
    data: () => ({ label: 'Alpha', rendered: true }),
    render(h) {
      return h(
        'main',
        this.rendered
          ? [
              h(Root, { props: { defaultValue: 'alpha' } }, [
                h(Trigger, { props: { accessibleLabel: 'Choose' } }, [
                  h(Value, { props: { placeholder: 'Pick a letter' } }),
                ]),
                h(Content, { props: { position: 'popper' } }, [
                  h(Item, { props: { value: 'alpha', textValue: this.label } }, [this.label]),
                  h(Item, { props: { value: 'beta', textValue: 'Beta' } }, ['Beta']),
                ]),
              ]),
            ]
          : []
      );
    },
  }).$mount(host);
  window.renameAlpha = async (value) => {
    vm.label = value;
    await vm.$nextTick();
  };
  window.releaseFixture = async () => {
    vm.rendered = false;
    await vm.$nextTick();
    vm.$destroy();
    vm.$el.remove();
  };
}

function mountWebComponents() {
  const { Root, Trigger, Content, Item, Value } = window.consumer;
  for (const [name, part] of Object.entries({ Root, Trigger, Content, Item, Value })) {
    const tag = 'retained-select-' + name.toLowerCase();
    if (!customElements.get(tag)) customElements.define(tag, part);
  }
  const host = document.body.appendChild(document.createElement('main'));
  const root = new Root(),
    trigger = new Trigger(),
    content = new Content(),
    value = new Value();
  root.defaultValue = 'alpha';
  trigger.accessibleLabel = 'Choose';
  value.placeholder = 'Pick a letter';
  content.position = 'popper';
  const item = (value, label) => {
    const node = new Item();
    node.value = value;
    node.textValue = label;
    node.append(document.createTextNode(label));
    return node;
  };
  const alpha = item('alpha', 'Alpha'),
    beta = item('beta', 'Beta');
  const alphaText = alpha.firstChild;
  content.append(alpha, beta);
  trigger.append(value);
  root.append(trigger, content);
  host.append(root);
  window.renameAlpha = (label) => {
    alpha.textValue = label;
    alphaText.textContent = label;
  };
  window.appendFixtureOption = () => {
    window.extraFixtureOption = item('gamma', 'Gamma');
    content.append(window.extraFixtureOption);
  };
  window.removeFixtureOption = () => window.extraFixtureOption.remove();
  window.releaseFixture = () => host.remove();
}

async function exercise(page, retain, target, mountAgain) {
  page.setDefaultTimeout(3500);
  const trigger = page.getByRole('combobox');
  await trigger.waitFor();
  assert.equal(
    (await trigger.innerText()).trim(),
    retain || target === 'web-components' ? 'Alpha' : 'alpha'
  );
  const closed = await page.evaluate(() => {
    const options = [...document.querySelectorAll('[role=option]')];
    window.firstOptions = options;
    options[0]?.focus();
    return {
      instances: options.length,
      hidden: options.every((node) => node.getClientRects().length === 0),
      inert: options.every((node) => {
        const holder = node.closest('[inert][aria-hidden=true]');
        return holder && getComputedStyle(holder).display === 'none';
      }),
      focused: options.includes(document.activeElement),
    };
  });
  assert.deepEqual(closed, {
    instances: retain ? 2 : 0,
    hidden: true,
    inert: true,
    focused: false,
  });
  if (retain) {
    await page.evaluate(() => window.renameAlpha('Alpha v2'));
    await page.waitForFunction(() =>
      document.querySelector('[role=combobox]').textContent.includes('Alpha v2')
    );
    if (target === 'web-components') {
      // A caller can insert/remove a real slotted item while the holder is closed.
      await page.evaluate(() => window.appendFixtureOption());
      await page.waitForFunction(() => {
        const options = [...document.querySelectorAll('[role=option]')];
        return (
          options.length === 3 &&
          options.every(
            (node) =>
              node.getClientRects().length === 0 && node.closest('[inert][aria-hidden=true]')
          )
        );
      });
      await page.evaluate(() => window.removeFixtureOption());
      await page.waitForFunction(() => document.querySelectorAll('[role=option]').length === 2);
    }
  }
  await trigger.click();
  const option = page.getByRole('option', { name: 'Beta' });
  await option.waitFor();
  if (retain) {
    assert.equal(
      await page.evaluate(
        () =>
          [...document.querySelectorAll('[role=option]')].every(
            (node, index) => node === window.firstOptions[index]
          ) && window.firstOptions.every((node) => !node.closest('[inert]'))
      ),
      true
    );
  }
  await option.click();
  await page.waitForFunction(() => document.querySelector('[role=combobox][aria-expanded=false]'));
  assert.equal((await trigger.innerText()).trim(), 'Beta');
  if (!retain) {
    await page.waitForFunction(() => document.querySelectorAll('[role=option]').length === 0);
    await page.evaluate(() => window.releaseFixture());
    return;
  }
  const closedCommit = () =>
    window.firstOptions.every(
      (node) =>
        node.isConnected &&
        node.getClientRects().length === 0 &&
        node.closest('[inert][aria-hidden=true]')
    ) && !window.firstOptions.includes(document.activeElement);
  // A trigger's aria-expanded publication and the retained overlay view commit
  // can be scheduled independently. Require the actual withdrawal before reopening.
  await page.waitForFunction(closedCommit);
  assert.equal(await page.evaluate(closedCommit), true);
  if (target === 'web-components')
    assert.equal(
      await page.evaluate(
        () => document.activeElement === document.querySelector('[role=combobox]')
      ),
      true
    );
  await trigger.click();
  await option.waitFor();
  assert.equal(await option.getAttribute('aria-selected'), 'true');
  assert.equal(
    await page.evaluate(() =>
      [...document.querySelectorAll('[role=option]')].every(
        (node, index) => node === window.firstOptions[index]
      )
    ),
    true
  );
  await trigger.press('Escape');
  await page.waitForFunction(() => document.querySelector('[role=combobox][aria-expanded=false]'));
  if (target === 'web-components') {
    await page.waitForFunction(closedCommit);
    assert.equal(await page.evaluate(closedCommit), true);
    assert.equal(
      await page.evaluate(
        () => document.activeElement === document.querySelector('[role=combobox]')
      ),
      true
    );
  }
  await page.evaluate(() => window.releaseFixture());
  assert.equal(
    await page.evaluate(() => window.firstOptions.every((node) => !node.isConnected)),
    true
  );
  if (mountAgain) {
    // A framework or native host must remove its holder when its owner dies while
    // the portal is physically elsewhere, not only after the normal close path.
    await page.evaluate(mountAgain);
    await trigger.waitFor();
    await trigger.click();
    await option.waitFor();
    const portalled = await page.evaluate(() => {
      window.openOptions = [...document.querySelectorAll('[role=option]')];
      const root = window.openOptions[0].closest('[role=listbox]');
      window.openHolder = root?.parentElement;
      return window.openHolder?.parentNode === document.body;
    });
    assert.equal(portalled, true);
    await page.evaluate(() => window.releaseFixture());
    assert.equal(
      await page.evaluate(
        () =>
          !window.openHolder.isConnected &&
          window.openOptions.every((node) => !node.isConnected) &&
          document.querySelectorAll('[role=option]').length === 0
      ),
      true
    );
  }
}

test(
  'explicit retained overlay children preserve authored identities without changing default presence',
  { timeout: 120000 },
  async (t) => {
    const { retained, defaultInputs } = await authoredInputs();
    await t.test('reject unsupported topology and targets before emitting', async () => {
      const badge = readonlyBadge();
      assert.throws(
        () =>
          validateComponent({
            ...badge,
            capabilities: [
              {
                kind: 'presence',
                source: badge.source,
                inputs: [{ name: 'present', fn: 'availableValue', source: badge.source }],
                policies: { content: 'retain' },
              },
            ],
          }),
        /presence content 'retain' requires an element-rooted overlay/
      );
      for (const [target, emit] of Object.entries({
        flutter: emitFlutter,
        gpui: emitGpui,
      })) {
        const plan = await planMultiPartSharing(retained, target, { pureFunctions: false });
        assert.throws(
          () => emit(retained[2].component, { ...plan.parts[2], onWarning() {} }),
          /presence policy content=retain/,
          target
        );
      }
    });
    const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
    try {
      for (const [target, mount] of [
        ['react', mountReact],
        ['vue3', mountVue],
        ['vue2', mountVue2],
        ['web-components', mountWebComponents],
      ]) {
        for (const [retain, inputs] of [
          [false, defaultInputs],
          [true, retained],
        ]) {
          await t.test(`${target}: ${retain ? 'retained' : 'default'} children`, async () => {
            const plan = await planMultiPartSharing(inputs, target, { pureFunctions: false });
            const imports = Object.fromEntries(
              plan.modules.map((module) => [module.specifier, module.text])
            );
            const source = names
              .map((name, index) => {
                imports[name] = emitters[target](inputs[index].component, {
                  shared: new Map(
                    [...plan.parts[index].shared].map(([key, value]) => [key, `generated:${value}`])
                  ),
                });
                return `export { ${name} } from "generated:${name}";`;
              })
              .join('\n');
            await inputTraces(browser, target, names, { select: source }, mount, {
              imports,
              build: 'development',
              exercise: (page) =>
                exercise(
                  page,
                  retain,
                  target,
                  target === 'vue2' || target === 'web-components' ? mount : undefined
                ),
            });
          });
        }
      }
    } finally {
      await browser.close();
    }
  }
);

// An actual synchronous custom-element style reaction can retire and replace a layer during
// acquisition. Retention must preserve the real logical child without preserving old resources.
test('retained overlay child keeps its lease through reentrant resource acquisition and retirement', async () => {
  const built = await build({
    stdin: {
      contents: `export { OverlaySurface } from '@proto.ui/module-overlay/web';
        export { ViewGeometry } from '@proto.ui/module-positioning/web';
        export { PartParticipant } from '@proto.ui/module-anatomy/web';`,
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'combinedProof',
    platform: 'browser',
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
  });
  const browser = await chromium.launch({
    executablePath: process.env.PUI_CHROMIUM_EXECUTABLE,
  });
  try {
    const page = await browser.newPage();
    const errors = [],
      requests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/^https?:/, (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.setContent(
      '<!doctype html><html><body><button id="anchor">Open panel</button><main id="owner"></main></body></html>'
    );
    await page.addScriptTag({ content: built.outputFiles[0].text });
    const report = await page.evaluate(() => {
      const { OverlaySurface, ViewGeometry, PartParticipant } = combinedProof;
      class ReentrantLayer extends HTMLElement {
        static observedAttributes = ['style'];
        attributeChangedCallback() {
          this.changed?.();
        }
      }
      customElements.define('coord-retained-reentrant-layer', ReentrantLayer);
      const owner = document.querySelector('#owner'),
        anchor = document.querySelector('#anchor');
      const controller = new AbortController(),
        ownerController = new AbortController(),
        surface = new OverlaySurface(),
        geometry = new ViewGeometry();
      const holder = surface.target(owner);
      const root = document.createElement('coord-retained-reentrant-layer');
      root.style.cssText = 'display:block;width:120px;height:60px;';
      const child = document.createElement('button');
      child.textContent = 'Retained child';
      root.append(child);
      holder.append(root);
      owner.append(holder);
      const parent = new PartParticipant('root', true),
        item = new PartParticipant('item', false);
      parent.attach(owner, ownerController.signal, {});
      item.bind(parent);
      const publicItem = { value: 'retained' };
      item.attach(child, controller.signal, publicItem);
      const originalLease = parent.partsOf('item')[0],
        originalId = item.idOfSelf();
      geometry.attach(root, controller.signal);
      surface.attach(
        geometry,
        root,
        owner,
        controller.signal,
        () => ({
          open: false,
          shown: false,
          portal: true,
          retainClosedContent: true,
          layerRole: 'panel',
          modal: true,
          availableSpace: true,
          position: {
            placement: 'bottom',
            align: 'start',
            avoidCollisions: false,
          },
        }),
        { anchor: () => [anchor] }
      );
      const resource = () => ({
        z: root.style.zIndex,
        overflow: document.body.style.overflow,
        probes: document.querySelectorAll('[data-pui-available-space-probe]').length,
      });
      const state = (tryFocus = false) => {
        if (tryFocus) {
          anchor.focus();
          child.focus();
        }
        const leases = parent.partsOf('item');
        return {
          connected: child.isConnected,
          owner: holder.parentNode === owner,
          hidden: holder.hidden && root.hidden && child.getClientRects().length === 0,
          inert: holder.inert,
          aria: hiddenAria(),
          focused: document.activeElement === child,
          registered: leases.length,
          sameLease: leases[0] === originalLease,
          sameId: item.idOfSelf() === originalId,
          sameValue: leases[0]?.() === publicItem,
          ...resource(),
        };
      };
      const hiddenAria = () => holder.getAttribute('aria-hidden');
      geometry.publish(1);
      geometry.commit(1);
      const first = state(true);
      const layerWrites = [];
      const nested = [];
      let callbackPhase = 'replace',
        replaced = 0,
        aborted = 0;
      root.changed = () => {
        const z = root.style.zIndex;
        if (layerWrites.at(-1) !== z) layerWrites.push(z);
        if (!z) return;
        if (callbackPhase === 'replace') {
          callbackPhase = 'none';
          replaced++;
          surface.closeOverlay();
          nested.push({ phase: 'closed within acquisition', ...state(true) });
          surface.openOverlay();
        } else if (callbackPhase === 'abort') {
          callbackPhase = 'none';
          aborted++;
          controller.abort();
        }
      };
      surface.openOverlay();
      // A closed holder has no measurable frame; the actual framework publishes after showing.
      geometry.publish(2);
      geometry.commit(2);
      const reopened = state(false);
      child.focus();
      const openFocus = document.activeElement === child;
      surface.closeOverlay();
      const closedAgain = state(true);
      callbackPhase = 'abort';
      surface.openOverlay();
      if (!controller.signal.aborted) {
        geometry.publish(3);
        geometry.commit(3);
      }
      const retired = {
        connected: child.isConnected,
        holderConnected: holder.isConnected,
        registered: parent.partsOf('item').length,
        ...resource(),
      };
      ownerController.abort();
      return {
        initial: first,
        nested,
        reopened,
        openFocus,
        closedAgain,
        retired,
        replaced,
        aborted,
        layerWrites: layerWrites.filter((x, i) => i || x),
      };
    });
    const assertClosed = (s) => {
      assert.equal(s.connected, true);
      assert.equal(s.owner, true);
      assert.equal(s.hidden, true);
      assert.equal(s.inert, true);
      assert.equal(s.aria, 'true');
      assert.equal(s.focused, false);
      assert.equal(s.registered, 1);
      assert.equal(s.sameLease, true);
      assert.equal(s.sameId, true);
      assert.equal(s.sameValue, true);
    };
    const assertClean = (s) => assert.deepEqual([s.z, s.overflow, s.probes], ['', '', 0]);
    assertClosed(report.initial);
    assertClean(report.initial);
    assert.equal(report.replaced, 1);
    assert.equal(report.nested.length, 1);
    assertClosed(report.nested[0]);
    assert.deepEqual(
      [
        report.reopened.connected,
        report.reopened.hidden,
        report.reopened.inert,
        report.reopened.aria,
        report.reopened.registered,
        report.reopened.sameLease,
        report.reopened.sameId,
        report.reopened.sameValue,
      ],
      [true, false, false, null, 1, true, true, true]
    );
    assert.ok(report.reopened.z);
    assert.equal(report.reopened.overflow, 'hidden');
    assert.equal(report.reopened.probes, 1);
    assert.equal(report.openFocus, true);
    assertClosed(report.closedAgain);
    assertClean(report.closedAgain);
    assert.equal(report.aborted, 1);
    assert.deepEqual(
      [report.retired.connected, report.retired.holderConnected, report.retired.registered],
      [false, false, 0]
    );
    assertClean(report.retired);
    assert.deepEqual(report.layerWrites, ['10000', '', '10000', '', '10000', '']);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  } finally {
    await browser.close();
  }
});
