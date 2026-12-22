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
const fixture = new URL('./fixtures/authoring-pointer/pressable.proto.ts.txt', import.meta.url);
const handwrittenSource = await readFile(
  new URL('./benchmarks/handwritten-web-components-pressable.ts.in', import.meta.url),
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
  await page.addScriptTag({ content: script });
  const result = await page.evaluate(() => window.pressableResults());
  assert.deepEqual(errors, []);
  return result;
}

const client = `
  import { Pressable as Generated } from 'generated:native';
  import { Pressable as Handwritten } from 'generated:handwritten';
  import { Pressable as Doubled } from 'generated:doubled';
  import { Pressable as Unguarded } from 'generated:unguarded';

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  async function runScenario(tag, Element) {
    customElements.define(tag, Element);
    const host = document.body.appendChild(document.createElement('main'));
    const element = document.createElement(tag);
    const appearances = [];
    const lefts = [];
    const pointer = (type) => {
      const button = element.querySelector('button');
      return button.dispatchEvent(
        new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, button: 0 })
      );
    };
    const click = (detail) => {
      const button = element.querySelector('button');
      return button.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail })
      );
    };
    const readState = () => ({
      hovered: element.hovered,
      pressed: element.pressed,
      moves: element.moves,
      leaves: element.leaves,
      commits: element.commits,
    });
    const readHandle = (name) => {
      try {
        return { value: element[name] };
      } catch (error) {
        return { name: error.name, code: error.code };
      }
    };
    const capture = () => {
      const button = element.querySelector('button');
      const last = appearances[appearances.length - 1];
      return {
        state: readState(),
        text: button ? button.textContent : null,
        type: button ? button.getAttribute('type') : null,
        className: button ? button.getAttribute('class') : null,
        border: button ? button.style.borderLeftWidth : null,
        renders: appearances.length,
        projection: last ? { ...last } : null,
        events: lefts.map((event) => ({ ...event })),
      };
    };
    element.styleProjection = (projection) => {
      appearances.push({
        hovered: projection.hovered,
        pressed: projection.pressed,
        moves: projection.moves,
        leaves: projection.leaves,
        commits: projection.commits,
        frozen: Object.isFrozen(projection),
      });
      return {
        borderLeftWidth: projection.pressed ? '3px' : projection.hovered ? '2px' : '1px',
      };
    };
    element.addEventListener('left', (event) => {
      const detail = event.detail;
      lefts.push({
        pressed: detail.pressed,
        frozen: Object.isFrozen(detail),
        bubbles: event.bubbles,
        cancelable: event.cancelable,
        target: event.target === element,
        observedHovered: element.hovered,
        observedPressed: element.pressed,
        observedLeaves: element.leaves,
        observedMoves: element.moves,
        observedCommits: element.commits,
        observedText: element.querySelector('button')?.textContent ?? null,
      });
    });
    element.disabled = false;
    host.append(element);
    await tick();
    const trace = { initial: capture(), timeline: [] };
    const step = async (label, run) => {
      run();
      await tick();
      trace.timeline.push({ label, snapshot: capture() });
    };
    await step('enter', () => pointer('pointerenter'));
    await step('move', () => pointer('pointermove'));
    await step('down', () => pointer('pointerdown'));
    await step('leave', () => pointer('pointerleave'));
    await step('disable-update', () => {
      element.disabled = true;
    });
    await step('disabled-enter', () => pointer('pointerenter'));
    await step('disabled-down', () => pointer('pointerdown'));
    await step('enable-update', () => {
      element.disabled = false;
    });
    await step('enter-after-enable', () => pointer('pointerenter'));
    await step('down-after-enable', () => pointer('pointerdown'));
    await step('up', () => pointer('pointerup'));
    await step('detail-click', () => click(1));
    await step('leave-after-commit', () => pointer('pointerleave'));

    const oldButton = element.querySelector('button');
    element.remove();
    await tick();
    const eventsBeforeStale = lefts.length;
    const released = {
      children: element.childNodes.length,
      detached: oldButton.parentNode === null,
      handle: {
        hovered: readHandle('hovered'),
        pressed: readHandle('pressed'),
        moves: readHandle('moves'),
        leaves: readHandle('leaves'),
        commits: readHandle('commits'),
      },
    };
    for (const type of [
      'pointerenter',
      'pointerdown',
      'pointerup',
      'pointermove',
      'pointercancel',
      'pointerleave',
    ]) {
      oldButton.dispatchEvent(
        new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, button: 0 })
      );
    }
    oldButton.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    );
    await tick();
    released.eventsAfterRelease = lefts.length - eventsBeforeStale;
    released.stillDisposed = readHandle('hovered');

    host.append(element);
    await tick();
    const reconnected = {
      ...capture(),
      replaced: element.querySelector('button') !== oldButton,
    };
    await step('reconnected-enter', () => pointer('pointerenter'));
    host.remove();
    return { ...trace, released, reconnected };
  }

  window.pressableResults = async () => ({
    generated: await runScenario('probe-generated-pressable', Generated),
    handwritten: await runScenario('probe-handwritten-pressable', Handwritten),
    doubled: await runScenario('probe-doubled-pressable', Doubled),
    unguarded: await runScenario('probe-unguarded-pressable', Unguarded),
  });
`;

const restingState = { hovered: false, pressed: false, moves: 0, leaves: 0, commits: 0 };
const hoveredState = { ...restingState, hovered: true };
const movedState = { ...hoveredState, moves: 1 };
const pressedState = { ...movedState, pressed: true };
const leftPressedState = { ...restingState, moves: 1, leaves: 1 };
const enabledHoverState = { ...leftPressedState, hovered: true };
const enabledPressedState = { ...enabledHoverState, pressed: true };
const committedHoverState = { ...leftPressedState, hovered: true, commits: 1 };
const finalState = { ...restingState, moves: 1, leaves: 2, commits: 1 };

const leftEvent = (pressed, observed, observedText) => ({
  pressed,
  frozen: true,
  bubbles: true,
  cancelable: true,
  target: true,
  observedHovered: observed.hovered,
  observedPressed: observed.pressed,
  observedLeaves: observed.leaves,
  observedMoves: observed.moves,
  observedCommits: observed.commits,
  observedText,
});
const firstLeft = leftEvent(
  true,
  { hovered: false, pressed: false, moves: 1, leaves: 0, commits: 0 },
  'pressed'
);
const secondLeft = leftEvent(
  false,
  { hovered: false, pressed: false, moves: 1, leaves: 1, commits: 1 },
  'hovered'
);

const snapshot = (state, text, renders, events) => ({
  state: { ...state },
  text,
  type: 'button',
  className: 'pressable',
  border: state.pressed ? '3px' : state.hovered ? '2px' : '1px',
  renders,
  projection: { ...state, frozen: true },
  events: events.map((event) => ({ ...event })),
});

const expectedTrace = {
  initial: snapshot(restingState, 'resting', 1, []),
  timeline: [
    { label: 'enter', snapshot: snapshot(hoveredState, 'hovered', 2, []) },
    { label: 'move', snapshot: snapshot(movedState, 'hovered', 3, []) },
    { label: 'down', snapshot: snapshot(pressedState, 'pressed', 4, []) },
    { label: 'leave', snapshot: snapshot(leftPressedState, 'resting', 5, [firstLeft]) },
    {
      label: 'disable-update',
      snapshot: snapshot(leftPressedState, 'resting', 6, [firstLeft]),
    },
    {
      label: 'disabled-enter',
      snapshot: snapshot(leftPressedState, 'resting', 6, [firstLeft]),
    },
    {
      label: 'disabled-down',
      snapshot: snapshot(leftPressedState, 'resting', 6, [firstLeft]),
    },
    {
      label: 'enable-update',
      snapshot: snapshot(leftPressedState, 'resting', 7, [firstLeft]),
    },
    {
      label: 'enter-after-enable',
      snapshot: snapshot(enabledHoverState, 'hovered', 8, [firstLeft]),
    },
    {
      label: 'down-after-enable',
      snapshot: snapshot(enabledPressedState, 'pressed', 9, [firstLeft]),
    },
    {
      label: 'up',
      snapshot: snapshot(committedHoverState, 'hovered', 10, [firstLeft]),
    },
    {
      label: 'detail-click',
      snapshot: snapshot(committedHoverState, 'hovered', 10, [firstLeft]),
    },
    {
      label: 'leave-after-commit',
      snapshot: snapshot(finalState, 'resting', 11, [firstLeft, secondLeft]),
    },
    {
      label: 'reconnected-enter',
      snapshot: snapshot(hoveredState, 'hovered', 13, [firstLeft, secondLeft]),
    },
  ],
  released: {
    children: 0,
    detached: true,
    handle: {
      hovered: { name: 'DisposedInstanceError', code: 'disposed' },
      pressed: { name: 'DisposedInstanceError', code: 'disposed' },
      moves: { name: 'DisposedInstanceError', code: 'disposed' },
      leaves: { name: 'DisposedInstanceError', code: 'disposed' },
      commits: { name: 'DisposedInstanceError', code: 'disposed' },
    },
    eventsAfterRelease: 0,
    stillDisposed: { name: 'DisposedInstanceError', code: 'disposed' },
  },
  reconnected: {
    ...snapshot(restingState, 'resting', 12, [firstLeft, secondLeft]),
    replaced: true,
  },
};

test('Web Components generated Base Button transient states match an independent handwritten host', async (t) => {
  const result = authoredSource(fixture, 'Pressable');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const native = emitWebComponents(result.component);
  typecheckNativeModule(native, 'web-components');

  const doubledSource = handwrittenSource.replace(
    'const style = host.#in_styleProjection?.(projection());',
    'const style = (host.#in_styleProjection?.(projection()), host.#in_styleProjection?.(projection()));'
  );
  assert.notEqual(doubledSource, handwrittenSource, 'doubled projection mutation applies');
  const unguardedSource = handwrittenSource.replace(
    'return this.#in_disabled === true;',
    'return false;'
  );
  assert.notEqual(unguardedSource, handwrittenSource, 'removed disabled guard mutation applies');

  const script = await bundle(client, {
    native,
    handwritten: handwrittenSource,
    doubled: doubledSource,
    unguarded: unguardedSource,
  });
  const results = await evaluate(t, script);

  assert.deepEqual(results.generated, expectedTrace);
  assert.deepEqual(results.handwritten, expectedTrace);
  assert.deepEqual(results.generated, results.handwritten);

  // Negative control: evaluating the appearance projection twice is visible.
  assert.equal(results.doubled.initial.renders, 2);
  assert.deepEqual(results.doubled.initial.projection, {
    ...restingState,
    frozen: true,
  });
  assert.notDeepEqual(results.doubled, expectedTrace);

  // Negative control: dropping the disabled guard lets disabled pointer input mutate state.
  const disabledEnter = results.unguarded.timeline.find(
    ({ label }) => label === 'disabled-enter'
  ).snapshot;
  const disabledDown = results.unguarded.timeline.find(
    ({ label }) => label === 'disabled-down'
  ).snapshot;
  assert.equal(disabledEnter.state.hovered, true);
  assert.equal(disabledDown.state.pressed, true);
  assert.notDeepEqual(results.unguarded, expectedTrace);

  t.diagnostic(
    `Web Components Pressable source bytes: generated=${Buffer.byteLength(
      native,
      'utf8'
    )} handwritten=${Buffer.byteLength(handwrittenSource, 'utf8')}`
  );
});
