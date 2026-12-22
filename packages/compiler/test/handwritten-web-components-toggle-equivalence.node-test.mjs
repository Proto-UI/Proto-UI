import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const compiler = fileURLToPath(new URL('../', import.meta.url));
const fixture = 'controlled-toggle.proto.ts.txt';
const handwrittenSource = await readFile(
  new URL('./benchmarks/handwritten-web-components-toggle.ts.in', import.meta.url),
  'utf8'
);

async function bundle(client, modules) {
  const result = await build({
    stdin: { contents: client, resolveDir: compiler },
    bundle: true,
    write: false,
    plugins: [
      {
        name: 'handwritten-modules',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path: path.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path }) => ({
            contents: modules[path],
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

async function evaluate(t, script) {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(() => window.toggleResults());
  assert.deepEqual(errors, []);
  return result;
}

const client = `
  import { ControlledToggle as Generated } from 'generated:native';
  import { ControlledToggle as Handwritten } from 'generated:handwritten';
  import { ControlledToggle as Doubled } from 'generated:doubled';
  import { ControlledToggle as Unguarded } from 'generated:unguarded';
  import { ControlledToggle as Optimistic } from 'generated:optimistic';

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  function readHandle(read) {
    try {
      return { value: read() };
    } catch (error) {
      return { name: error.name, code: error.code };
    }
  }

  const implementations = {
    generated: Generated,
    handwritten: Handwritten,
    doubled: Doubled,
    unguarded: Unguarded,
    optimistic: Optimistic,
  };
  const tags = {};
  for (const [name, Element] of Object.entries(implementations)) {
    tags[name] = 'probe-' + name + '-toggle';
    customElements.define(tags[name], Element);
  }

  async function runScenario(name, mode) {
    const host = document.body.appendChild(document.createElement('main'));
    const element = document.createElement(tags[name]);
    const appearances = [];
    const events = [];
    element.styleProjection = (projection) => {
      appearances.push({
        active: projection.active,
        disabled: projection.disabled,
        frozen: Object.isFrozen(projection),
      });
      return { borderLeftWidth: projection.active ? '3px' : '1px' };
    };
    element.addEventListener('activeChange', (event) => {
      const detail = event.detail;
      const button = element.querySelector('button');
      events.push({
        active: detail.active,
        frozen: Object.isFrozen(detail),
        bubbles: event.bubbles,
        cancelable: event.cancelable,
        composed: event.composed,
        target: event.target === element,
        observedActive: element.active,
        observedDisabled: element.disabled,
        observedText: button ? button.textContent : null,
      });
    });
    if (mode === 'controlled') {
      element.active = false;
      element.defaultActive = false;
      element.disabled = false;
    } else {
      element.defaultActive = true;
      element.disabled = false;
    }
    host.append(element);
    await tick();

    const currentButton = () => element.querySelector('button');
    const capture = () => {
      const button = currentButton();
      const last = appearances.length ? appearances[appearances.length - 1] : null;
      return {
        active: element.active,
        disabled: element.disabled,
        text: button ? button.textContent : null,
        type: button ? button.getAttribute('type') : null,
        className: button ? button.getAttribute('class') : null,
        border: button ? button.style.borderLeftWidth : null,
        renders: appearances.length,
        projection: last ? { ...last } : null,
        events: events.map((event) => ({ ...event })),
      };
    };

    const trace = { initial: capture(), timeline: [] };
    const step = async (label, run) => {
      const outcome = await run();
      await tick();
      trace.timeline.push({ label, outcome, snapshot: capture() });
    };
    const click = () => {
      currentButton().dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );
    };

    if (mode === 'controlled') {
      await step('request', () => element.activate().status);
      await step('accept-update', () => {
        element.active = true;
        return null;
      });
      await step('reject-request', () => element.activate().status);
      await step('disable-update', () => {
        element.active = true;
        element.disabled = true;
        return null;
      });
      await step('disabled-activate', () => element.activate().status);
      await step('disabled-click', () => {
        click();
        return null;
      });
      await step('enable-update', () => {
        element.active = false;
        element.disabled = false;
        return null;
      });
    } else {
      await step('click', () => {
        click();
        return null;
      });
      await step('activate', () => element.activate().status);
      await step('disable-update', () => {
        element.disabled = true;
        return null;
      });
      await step('disabled-activate', () => element.activate().status);
      await step('disabled-click', () => {
        click();
        return null;
      });
      await step('enable-update', () => {
        element.disabled = false;
        return null;
      });
      await step('default-update', () => {
        element.defaultActive = false;
        return null;
      });
    }

    await step('move', () => {
      const before = currentButton();
      element.remove();
      host.append(element);
      return currentButton() === before;
    });

    const oldButton = currentButton();
    const eventsBeforeRelease = events.length;
    const rendersBeforeRelease = appearances.length;
    element.remove();
    await tick();
    const released = {
      children: element.childNodes.length,
      detached: oldButton.parentNode === null,
      active: readHandle(() => element.active),
      disabled: readHandle(() => element.disabled),
      activate: element.activate().status,
      eventsAfterRelease: events.length - eventsBeforeRelease,
      rendersAfterRelease: appearances.length - rendersBeforeRelease,
    };
    oldButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await tick();
    released.eventsAfterOldClick = events.length - eventsBeforeRelease;
    released.rendersAfterOldClick = appearances.length - rendersBeforeRelease;
    released.stillDisposed = readHandle(() => element.active);

    host.append(element);
    await tick();
    const reconnected = {
      ...capture(),
      replaced: currentButton() !== oldButton,
    };
    await step('reconnected-activate', () => element.activate().status);
    host.remove();
    await tick();
    return { ...trace, released, reconnected };
  }

  async function runAll(name) {
    return {
      uncontrolled: await runScenario(name, 'uncontrolled'),
      controlled: await runScenario(name, 'controlled'),
    };
  }

  window.toggleResults = async () => ({
    generated: await runAll('generated'),
    handwritten: await runAll('handwritten'),
    doubled: await runAll('doubled'),
    unguarded: await runAll('unguarded'),
    optimistic: await runAll('optimistic'),
  });
`;

const event = (active, observedActive, observedText, observedDisabled = false) => ({
  active,
  frozen: true,
  bubbles: true,
  cancelable: true,
  composed: false,
  target: true,
  observedActive,
  observedDisabled,
  observedText,
});
const projection = (active, disabled) => ({ active, disabled, frozen: true });
const snapshot = (active, disabled, text, renders, events) => ({
  active,
  disabled,
  text,
  type: 'button',
  className: 'authoring-toggle',
  border: active ? '3px' : '1px',
  renders,
  projection: projection(active, disabled),
  events: events.map((entry) => ({ ...entry })),
});
const disposed = { name: 'DisposedInstanceError', code: 'disposed' };
const released = {
  children: 0,
  detached: true,
  active: disposed,
  disabled: disposed,
  activate: 'disposed',
  eventsAfterRelease: 0,
  rendersAfterRelease: 0,
  eventsAfterOldClick: 0,
  rendersAfterOldClick: 0,
  stillDisposed: disposed,
};

const uncontrolledClickEvent = event(false, false, 'On');
const uncontrolledActivateEvent = event(true, true, 'Off');
const uncontrolledEvents = [uncontrolledClickEvent, uncontrolledActivateEvent];
const expectedUncontrolled = {
  initial: snapshot(true, false, 'On', 1, []),
  timeline: [
    {
      label: 'click',
      outcome: null,
      snapshot: snapshot(false, false, 'Off', 2, [uncontrolledClickEvent]),
    },
    {
      label: 'activate',
      outcome: 'committed',
      snapshot: snapshot(true, false, 'On', 3, uncontrolledEvents),
    },
    {
      label: 'disable-update',
      outcome: null,
      snapshot: snapshot(true, true, 'On', 4, uncontrolledEvents),
    },
    {
      label: 'disabled-activate',
      outcome: 'committed',
      snapshot: snapshot(true, true, 'On', 4, uncontrolledEvents),
    },
    {
      label: 'disabled-click',
      outcome: null,
      snapshot: snapshot(true, true, 'On', 4, uncontrolledEvents),
    },
    {
      label: 'enable-update',
      outcome: null,
      snapshot: snapshot(true, false, 'On', 5, uncontrolledEvents),
    },
    {
      label: 'default-update',
      outcome: null,
      snapshot: snapshot(true, false, 'On', 6, uncontrolledEvents),
    },
    {
      label: 'move',
      outcome: true,
      snapshot: snapshot(true, false, 'On', 6, uncontrolledEvents),
    },
    {
      label: 'reconnected-activate',
      outcome: 'committed',
      snapshot: snapshot(true, false, 'On', 8, [
        ...uncontrolledEvents,
        event(true, true, 'Off'),
      ]),
    },
  ],
  released,
  reconnected: {
    ...snapshot(false, false, 'Off', 7, uncontrolledEvents),
    replaced: true,
  },
};

const controlledRequestEvent = event(true, false, 'Off');
const controlledRejectEvent = event(false, true, 'On');
const controlledEvents = [controlledRequestEvent, controlledRejectEvent];
const expectedControlled = {
  initial: snapshot(false, false, 'Off', 1, []),
  timeline: [
    {
      label: 'request',
      outcome: 'committed',
      snapshot: snapshot(false, false, 'Off', 1, [controlledRequestEvent]),
    },
    {
      label: 'accept-update',
      outcome: null,
      snapshot: snapshot(true, false, 'On', 2, [controlledRequestEvent]),
    },
    {
      label: 'reject-request',
      outcome: 'committed',
      snapshot: snapshot(true, false, 'On', 2, controlledEvents),
    },
    {
      label: 'disable-update',
      outcome: null,
      snapshot: snapshot(true, true, 'On', 3, controlledEvents),
    },
    {
      label: 'disabled-activate',
      outcome: 'committed',
      snapshot: snapshot(true, true, 'On', 3, controlledEvents),
    },
    {
      label: 'disabled-click',
      outcome: null,
      snapshot: snapshot(true, true, 'On', 3, controlledEvents),
    },
    {
      label: 'enable-update',
      outcome: null,
      snapshot: snapshot(false, false, 'Off', 4, controlledEvents),
    },
    {
      label: 'move',
      outcome: true,
      snapshot: snapshot(false, false, 'Off', 4, controlledEvents),
    },
    {
      label: 'reconnected-activate',
      outcome: 'committed',
      snapshot: snapshot(false, false, 'Off', 5, [
        ...controlledEvents,
        event(true, false, 'Off'),
      ]),
    },
  ],
  released,
  reconnected: {
    ...snapshot(false, false, 'Off', 5, controlledEvents),
    replaced: true,
  },
};

test('Web Components generated controlled Toggle matches an independent handwritten host', async (t) => {
  const result = authoredSource(fixture, 'ControlledToggle');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.equal(result.component.name, 'ControlledToggle');
  const native = emitWebComponents(result.component);
  typecheckNativeModule(native, 'web-components');
  assert.match(native, /class ControlledToggle extends HTMLElement/);
  assert.doesNotMatch(handwrittenSource, /@proto\.ui\/|LiveInputs|dispatchAction|observeNativeAction/);

  const doubledSource = handwrittenSource.replace(
    'const style = input.styleProjection?.(state);',
    'const style = (input.styleProjection?.(state), input.styleProjection?.(state));'
  );
  assert.notEqual(doubledSource, handwrittenSource, 'doubled projection mutation applies');
  const unguardedSource = handwrittenSource.replace(
    "if (input.disabled) return { status: 'committed' };",
    "if (false) return { status: 'committed' };"
  );
  assert.notEqual(unguardedSource, handwrittenSource, 'removed disabled guard mutation applies');
  const optimisticSource = handwrittenSource.replace(
    'if (input.active === undefined) {',
    'if (true) {'
  );
  assert.notEqual(optimisticSource, handwrittenSource, 'removed commit guard mutation applies');

  const script = await bundle(client, {
    native,
    handwritten: handwrittenSource,
    doubled: doubledSource,
    unguarded: unguardedSource,
    optimistic: optimisticSource,
  });
  const results = await evaluate(t, script);

  for (const mode of ['uncontrolled', 'controlled']) {
    const expected = mode === 'uncontrolled' ? expectedUncontrolled : expectedControlled;
    assert.deepEqual(results.generated[mode], expected);
    assert.deepEqual(results.handwritten[mode], expected);
    assert.deepEqual(results.generated[mode], results.handwritten[mode]);
  }

  // Negative control: evaluating the appearance projection twice is visible.
  const doubled = results.doubled.uncontrolled;
  assert.notDeepEqual(doubled, expectedUncontrolled);
  assert.equal(doubled.initial.renders, 2);
  assert.deepEqual(doubled.initial.projection, projection(true, false));

  // Negative control: dropping the disabled guard lets disabled activation commit.
  const unguarded = results.unguarded.uncontrolled;
  assert.notDeepEqual(unguarded, expectedUncontrolled);
  const disabledActivate = unguarded.timeline.find(
    ({ label }) => label === 'disabled-activate'
  ).snapshot;
  assert.equal(disabledActivate.active, false);
  assert.equal(disabledActivate.renders, 5);
  assert.equal(disabledActivate.events.length, 3);

  // Negative control: committing a controlled request locally adds a projection render.
  const optimistic = results.optimistic.controlled;
  assert.notDeepEqual(optimistic, expectedControlled);
  assert.equal(optimistic.timeline[0].snapshot.renders, 2);
  assert.equal(optimistic.timeline[0].snapshot.active, false);

  t.diagnostic(
    `Web Components ControlledToggle source bytes: generated=${Buffer.byteLength(
      native,
      'utf8'
    )} handwritten=${Buffer.byteLength(handwrittenSource, 'utf8')}`
  );
});
