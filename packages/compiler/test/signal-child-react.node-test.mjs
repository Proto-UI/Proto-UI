import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { supportsLocalModule } from '../src/emit/typescript-local.ts';
import { existsSync } from 'node:fs';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { openTabsServer } from './consumers/react/tabs-server.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const bindings = {
  'fixture.load-keyed-item': { module: './keyed-loader', export: 'loadKeyedItem' },
};

const signalTabsSource = `
import { createContextKey, declareExtern, definePrototype } from '@proto.ui/core/authoring';

export const ACTIVE_TAB = createContextKey<string>('active-tab');

const loadTab = declareExtern<[selected: string], string>({
  name: 'fixture.load-keyed-item',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react', 'vue3', 'vue2', 'web-components'],
});

export const SignalPanel = definePrototype({
  name: 'signal-tab-panel',
  setup(def) {
    const active = def.context.consume(ACTIVE_TAB);
    const status = def.state.define<string>('status', { initialize: () => 'idle' });
    const changed = def.expose.event<string>('changed');
    const settled = def.expose.event<{
      requested: string;
      current: string;
      status: string;
    }>('settled');
    const load = def.task('load', { policy: 'latest' }, async (task) => {
      const requested = task.get(active);
      task.set(status, 'loading:' + requested);
      const result = await task.await(loadTab, requested);
      const current = task.get(active);
      task.set(status, result + '@' + requested + '>' + current);
    });
    const notify = def.action('notify', (run) => {
      run.emit(changed, run.get(status));
    });
    def.observe(status, notify);
    const reload = def.action('reload', (run) => {
      run.start(load);
    });
    const mark = def.action('mark', (run, next: string) => {
      const requested = run.get(status);
      const current = run.get(active);
      run.set(status, next);
      run.emit(settled, { requested, current, status: next });
    });
    def.lifecycle.onCreated(reload);
    def.expose.state('status', status);
    def.expose.action('reload', reload);
    def.expose.action('mark', mark);
    return (view) => view.el('section', {}, [view.get(status)]);
  },
});

export const PassiveNotice = definePrototype({
  name: 'passive-notice',
  setup(def) {
    const active = def.context.consume(ACTIVE_TAB);
    def.expose.event<void>('empty');
    return (view) => view.el('span', {}, ['notice:', view.get(active)]);
  },
});

export default definePrototype({
  name: 'signal-tab-owner',
  setup(def) {
    const selected = def.state.define<string>('selected', { initialize: () => 'alpha' });
    const changed = def.expose.event<string>('changed');
    const select = def.action('select', (run, next: string) => {
      const before = run.get(selected);
      run.set(selected, next);
      run.emit(changed, before + '>' + next);
    });
    def.context.provide(ACTIVE_TAB, (read) => read.get(selected));
    def.expose.state('selected', selected);
    def.expose.action('select', select);
    return (view) =>
      view.el('div', {}, [
        view.get(selected),
        view.child(SignalPanel, { key: 'panel', props: {} }),
        view.child(PassiveNotice, { key: 'notice', props: {} }),
      ]);
  },
});
`;

const signalChildWithPropSource = `
import { definePrototype } from '@proto.ui/core/authoring';

export const PropSignalLeaf = definePrototype({
  name: 'prop-signal-leaf',
  setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'x' } });
    def.expose.event<string>('changed');
    return (view) => view.el('span', {}, [view.get(props.label)]);
  },
});

export default definePrototype({
  name: 'prop-signal-owner',
  setup() {
    return (view) => view.el('div', {}, [view.child(PropSignalLeaf, { key: 'leaf', props: {} })]);
  },
});
`;

const signalChildDynamicKeySource = `
import { definePrototype } from '@proto.ui/core/authoring';

export const DynamicSignalLeaf = definePrototype({
  name: 'dynamic-signal-leaf',
  setup(def) {
    def.expose.event<string>('changed');
    return (view) => view.el('span', {}, ['leaf']);
  },
});

export default definePrototype({
  name: 'dynamic-signal-owner',
  setup(def) {
    const key = def.state.define<string>('key', { initialize: () => 'a' });
    return (view) =>
      view.el('div', {}, [view.child(DynamicSignalLeaf, { key: view.get(key), props: {} })]);
  },
});
`;

const signalChildWithSlotSource = `
import { definePrototype } from '@proto.ui/core/authoring';

export const SlotSignalLeaf = definePrototype({
  name: 'slot-signal-leaf',
  setup(def) {
    def.expose.event<string>('changed');
    return (view) => view.el('section', {}, [view.slot()]);
  },
});

export default definePrototype({
  name: 'slot-signal-owner',
  setup() {
    return (view) => view.el('div', {}, [view.child(SlotSignalLeaf, { key: 'leaf', props: {} })]);
  },
});
`;

const signalChildNestedSource = `
import { definePrototype } from '@proto.ui/core/authoring';

export const InnerSignalLeaf = definePrototype({
  name: 'inner-signal-leaf',
  setup(def) {
    def.expose.event<string>('changed');
    return (view) => view.el('span', {}, ['inner']);
  },
});

export const MiddleLeaf = definePrototype({
  name: 'middle-leaf',
  setup() {
    return (view) =>
      view.el('div', {}, [view.child(InnerSignalLeaf, { key: 'inner', props: {} })]);
  },
});

export default definePrototype({
  name: 'nested-signal-owner',
  setup() {
    return (view) => view.el('div', {}, [view.child(MiddleLeaf, { key: 'middle', props: {} })]);
  },
});
`;

const collidingSignalChildSource = `
import { definePrototype } from '@proto.ui/core/authoring';

export const CollidingLeaf = definePrototype({
  name: 'colliding-leaf',
  setup(def) {
    def.expose.event<string>('item-changed');
    def.expose.event<string>('itemChanged');
    return (view) => view.el('span', {}, ['collide']);
  },
});

export default definePrototype({
  name: 'colliding-owner',
  setup() {
    return (view) => view.el('div', {}, [view.child(CollidingLeaf, { key: 'leaf', props: {} })]);
  },
});
`;

const clientSource = `
import { Component, createRef, StrictMode, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { DisposedInstanceError, HostValueError } from '@proto.ui/compiler/support/react';
import {
  ACTIVE_TAB,
  PassiveNotice,
  SignalPanel,
  SignalTabOwner,
  type PassiveNoticeProps,
  type SignalPanelHandle,
  type SignalPanelProps,
  type SignalTabOwnerHandle,
} from './SignalTabOwner';
import { enqueue, loadHistory } from './keyed-loader';

type PanelEvent =
  | { readonly kind: 'changed'; readonly value: string; readonly observedStatus: string | null }
  | {
      readonly kind: 'settled';
      readonly payload: { readonly requested: string; readonly current: string; readonly status: string };
      readonly immutable: boolean;
      readonly observedStatus: string | null;
    };

interface CaughtError {
  readonly typed: boolean;
  readonly code: string;
  readonly origin: string;
}

let caughtError: CaughtError | null = null;
class MountBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(error: unknown) {
    if (!(error instanceof HostValueError)) throw error;
    return { failed: true };
  }

  componentDidCatch(error: Error): void {
    if (!(error instanceof HostValueError)) throw error;
    caughtError = { typed: true, code: error.code, origin: error.origin };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const app = document.getElementById('app')!;
const root = createRoot(app);
const owner = createRef<SignalTabOwnerHandle>();
const panel = createRef<SignalPanelHandle>();
let provider = ACTIVE_TAB.createProvider('alpha');
let instance = 0;
let rememberedNode: Element | null = null;
let savedPanel: SignalPanelHandle | null = null;
const ownerEvents: string[] = [];
const panelEvents: PanelEvent[] = [];

const trace = {
  enqueue,
  history: loadHistory,
  mountOwner() {
    ownerEvents.length = 0;
    flushSync(() =>
      root.render(
        <StrictMode>
          <SignalTabOwner
            key={++instance}
            ref={owner}
            onChanged={(value) => {
              ownerEvents.push(value);
            }}
          />
        </StrictMode>
      )
    );
  },
  mountDirectPanel(initialTab: string) {
    panelEvents.length = 0;
    savedPanel = null;
    provider = ACTIVE_TAB.createProvider(initialTab);
    flushSync(() =>
      root.render(
        <StrictMode>
          <ACTIVE_TAB.Provider value={provider}>
            <SignalPanel
              key={++instance}
              ref={panel}
              onChanged={(value) => {
                panelEvents.push({
                  kind: 'changed',
                  value,
                  observedStatus: panel.current?.status ?? null,
                });
              }}
              onSettled={(payload) => {
                try {
                  Reflect.set(payload, 'status', 'mutated');
                } catch (error) {
                  if (!(error instanceof TypeError)) throw error;
                }
                panelEvents.push({
                  kind: 'settled',
                  payload: { ...payload },
                  immutable: payload.status !== 'mutated',
                  observedStatus: panel.current?.status ?? null,
                });
              }}
            />
          </ACTIVE_TAB.Provider>
        </StrictMode>
      )
    );
  },
  mountInvalidPanel() {
    caughtError = null;
    provider = ACTIVE_TAB.createProvider('alpha');
    const badProps = { onChanged: 123 } as unknown as SignalPanelProps;
    flushSync(() =>
      root.render(
        <StrictMode>
          <ACTIVE_TAB.Provider value={provider}>
            <MountBoundary key={++instance}>
              <SignalPanel {...badProps} />
            </MountBoundary>
          </ACTIVE_TAB.Provider>
        </StrictMode>
      )
    );
    return caughtError;
  },
  mountInvalidNotice() {
    caughtError = null;
    provider = ACTIVE_TAB.createProvider('alpha');
    const badProps = { onEmpty: 'bad' } as unknown as PassiveNoticeProps;
    flushSync(() =>
      root.render(
        <StrictMode>
          <ACTIVE_TAB.Provider value={provider}>
            <MountBoundary key={++instance}>
              <PassiveNotice {...badProps} />
            </MountBoundary>
          </ACTIVE_TAB.Provider>
        </StrictMode>
      )
    );
    return caughtError;
  },
  unmount() {
    flushSync(() => root.render(null));
  },
  select(next: string) {
    return owner.current!.select(next).status;
  },
  publishTab(next: string) {
    flushSync(() => provider.publish(next));
  },
  markPanel(next: string) {
    return panel.current!.mark(next).status;
  },
  reloadPanel() {
    return panel.current!.reload().status;
  },
  rememberNode() {
    rememberedNode = app.querySelector('section');
  },
  retainedNode() {
    return rememberedNode !== null && rememberedNode === app.querySelector('section');
  },
  rememberPanelHandle() {
    savedPanel = panel.current;
  },
  savedPanelAfterUnmount() {
    if (!savedPanel) throw new Error('Expected retained SignalPanel handle.');
    let readCode: string | null = null;
    try {
      void savedPanel.status;
    } catch (error) {
      if (!(error instanceof DisposedInstanceError)) throw error;
      readCode = error.code;
    }
    return { readCode, reloadStatus: savedPanel.reload().status };
  },
  panelText() {
    return app.querySelector('section')?.textContent ?? null;
  },
  noticeText() {
    return app.querySelector('span')?.textContent ?? null;
  },
  ownerEvents() {
    return [...ownerEvents];
  },
  panelEvents() {
    return [...panelEvents];
  },
};

declare global {
  interface Window {
    signalChildTrace: typeof trace;
  }
}
window.signalChildTrace = trace;
`;

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-signal-child-auth-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = path.join(directory, 'entry.ts');
  await writeFile(fileName, contents);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function replaceOnce(source, pattern, replacement, label) {
  const matches = [...source.matchAll(pattern)];
  assert.equal(matches.length, 1, `expected exactly one ${label} match`);
  return source.replace(pattern, replacement);
}

async function buildConsumer(t, moduleSource) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-signal-child-react-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const link = async (name, source) => {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  for (const name of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
    await link(name, path.dirname(require.resolve(`${name}/package.json`)));
  }
  const moduleFile = path.join(directory, 'SignalTabOwner.ts');
  await writeFile(moduleFile, moduleSource);
  await copyFile(
    new URL('./consumers/react/keyed-loader.ts.in', import.meta.url),
    path.join(directory, 'keyed-loader.ts')
  );
  const app = path.join(directory, 'client.tsx');
  await writeFile(app, clientSource);
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    types: [],
    allowImportingTsExtensions: true,
    strict: true,
    noEmit: true,
  };
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([app], options));
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );
  const buildApp = () =>
    build({
      entryPoints: [app],
      bundle: true,
      write: false,
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"' },
    });
  const original = (await buildApp()).outputFiles[0].text;
  const mutants = {};
  try {
    const definitions = [
      [
        'freshKey',
        `let __panelIdentity = 0;\n${replaceOnce(
          moduleSource,
          /\bkey:\s*"panel"/g,
          'key: ++__panelIdentity',
          'keyed SignalPanel element'
        )}`,
      ],
      [
        'dropTaskRetire',
        replaceOnce(
          moduleSource,
          /\buseTaskLifetime\(([^)]+)\);/g,
          'void $1;',
          'useTaskLifetime hook'
        ),
      ],
      [
        'dropChildChanged',
        replaceOnce(
          moduleSource,
          /\breadCallback\([^,]+,\s*"SignalPanel\.onChanged"\)/g,
          'undefined',
          'SignalPanel.onChanged callback reader'
        ),
      ],
    ];
    for (const [name, mutated] of definitions) {
      await writeFile(moduleFile, mutated);
      mutants[name] = (await buildApp()).outputFiles[0].text;
    }
  } finally {
    await writeFile(moduleFile, moduleSource);
  }
  return { original, mutants };
}

async function openPage(t, browser, origin, script) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    try {
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
  await page.goto(origin);
  await page.addScriptTag({ content: script });
  return page;
}

async function enqueue(page, key, resource, cancellable = true) {
  await page.evaluate(
    ({ key, path, cancellable }) => window.signalChildTrace.enqueue(key, path, cancellable),
    { key, path: resource.path, cancellable }
  );
}

async function requests(page) {
  const history = await page.evaluate(() => window.signalChildTrace.history());
  assert.deepEqual(history.unexpected, []);
  return history.requests;
}

async function waitForPanel(page, text) {
  await page.waitForFunction((text) => window.signalChildTrace.panelText() === text, text);
}

async function waitForNotice(page, text) {
  await page.waitForFunction((text) => window.signalChildTrace.noticeText() === text, text);
}

async function waitForRetired(page, resource) {
  await page.waitForFunction((path) => {
    const request = window.signalChildTrace.history().requests.find((row) => row.path === path);
    return request?.aborted === true && request.reason?.status === 'owner-ended';
  }, resource.path);
}

async function afterDelivery(page, path) {
  await page.waitForFunction((path) => {
    const request = window.signalChildTrace.history().requests.find((row) => row.path === path);
    return request?.state === 'returned';
  }, path);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
}

test('signal-declaring prop-free keyed React leaves lower natively while preserving admission boundaries', async (t) => {
  const component = await authored(t, signalTabsSource, 'SignalTabOwner');
  const unit = analyzeComponent(component, 'react');
  assert.equal(supportsLocalModule(unit, true), true);
  assert.equal(supportsLocalModule(unit, false), false);
  for (const target of ['vue3', 'vue2', 'web-components']) {
    assert.equal(
      supportsLocalModule(analyzeComponent(component, target)),
      false,
      `${target} keeps composed keyed children outside native admission`
    );
  }
  assert.equal(existsSync(new URL('../src/emit/code-writer.ts', import.meta.url)), false);
  assert.throws(
    () => emitReact(component),
    { code: 'extern-unbound' },
    'unbound extern diagnoses before legacy fallback'
  );
  for (const options of [{ bindings }, { bindings, minimumReact: '19.2' }]) {
    const output = emitReact(component, options);
    assert.doesNotMatch(output, /^  [^ ]/m, 'native output must not use legacy indentation');
    assert.match(output, /createElement\(SignalPanel, \{\s*key:\s*"panel"\s*\}\)/);
    assert.match(output, /createElement\(PassiveNotice, \{\s*key:\s*"notice"\s*\}\)/);
    assert.match(output, /readonly onChanged\?:/);
    assert.match(output, /readonly onSettled\?:/);
    assert.match(output, /readonly onEmpty\?:/);
  }

  const defaultedPropChild = await authored(t, signalChildWithPropSource, 'RejectedOwner');
  assert.equal(
    supportsLocalModule(analyzeComponent(defaultedPropChild, 'react'), { keyedChildren: true }),
    true,
    'defaulted omitted child props are admitted natively with signals'
  );
  assert.doesNotThrow(
    () => emitReact(defaultedPropChild),
    'defaulted omitted child prop signal leaf emits natively'
  );
  const dynamicKeyRejected = await authored(t, signalChildDynamicKeySource, 'RejectedOwner');
  assert.equal(
    supportsLocalModule(analyzeComponent(dynamicKeyRejected, 'react'), { keyedChildren: true }),
    false,
    'dynamic child key remains outside the static keyedChildren slice without dynamicChildKeys'
  );
  const slotChild = await authored(t, signalChildWithSlotSource, 'RejectedOwner');
  assert.equal(
    supportsLocalModule(analyzeComponent(slotChild, 'react'), true),
    true,
    'element-root slot leaves are admitted natively with signals'
  );
  assert.doesNotThrow(() => emitReact(slotChild), 'slot signal leaf emits natively');
  const nestedChild = await authored(t, signalChildNestedSource, 'RejectedOwner');
  assert.equal(
    supportsLocalModule(analyzeComponent(nestedChild, 'react'), true),
    true,
    'nested static child graphs are admitted natively with signals'
  );
  assert.doesNotThrow(() => emitReact(nestedChild), 'nested signal graph emits natively');

  const colliding = await authored(t, collidingSignalChildSource, 'CollidingOwner');
  assert.equal(supportsLocalModule(analyzeComponent(colliding, 'react'), true), true);
  assert.throws(
    () => emitReact(colliding),
    { code: 'host-name' },
    'colliding child signal names diagnose on the native path'
  );
});

test('composed and standalone signal leaves preserve keyed identity, late-task retirement, signal ordering, and negative controls', async (t) => {
  const component = await authored(t, signalTabsSource, 'SignalTabOwner');
  const moduleSource = emitReact(component, { bindings });
  const { original, mutants } = await buildConsumer(t, moduleSource);
  const server = await openTabsServer(t);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());

  await t.test(
    'composed owner retains keyed signal leaf across Context updates and rejects late responses after replacement',
    async (t) => {
      const page = await openPage(t, browser, server.origin, original);
      const first = server.resource('alpha', 'composed alpha');
      await enqueue(page, 'alpha', first, false);
      await page.evaluate(() => window.signalChildTrace.mountOwner());
      assert.equal(await first.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      await waitForNotice(page, 'notice:alpha');

      await page.evaluate(() => window.signalChildTrace.rememberNode());
      assert.equal(await page.evaluate(() => window.signalChildTrace.select('beta')), 'committed');
      await waitForNotice(page, 'notice:beta');
      assert.equal(await page.evaluate(() => window.signalChildTrace.retainedNode()), true);
      assert.deepEqual(await page.evaluate(() => window.signalChildTrace.ownerEvents()), [
        'alpha>beta',
      ]);
      assert.equal((await requests(page)).length, 1);

      first.release();
      await afterDelivery(page, first.path);
      await waitForPanel(page, 'composed alpha@alpha>beta');
      assert.deepEqual(
        await page.evaluate(() => window.signalChildTrace.ownerEvents()),
        ['alpha>beta'],
        'child signal emission does not collide with the parent changed listener'
      );

      const retiring = server.resource('alpha', 'late retired alpha');
      const replacement = server.resource('alpha', 'fresh replacement alpha');
      await enqueue(page, 'alpha', retiring, false);
      await enqueue(page, 'alpha', replacement, false);
      await page.evaluate(() => window.signalChildTrace.mountOwner());
      assert.equal(await retiring.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');

      await page.evaluate(() => window.signalChildTrace.unmount());
      await waitForRetired(page, retiring);
      assert.equal(await page.evaluate(() => window.signalChildTrace.panelText()), null);

      await page.evaluate(() => window.signalChildTrace.mountOwner());
      assert.equal(await replacement.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');

      retiring.release();
      await afterDelivery(page, retiring.path);
      assert.equal(await page.evaluate(() => window.signalChildTrace.panelText()), 'loading:alpha');

      replacement.release();
      await afterDelivery(page, replacement.path);
      await waitForPanel(page, 'fresh replacement alpha@alpha>alpha');
    }
  );

  await t.test(
    'exported signal leaf delivers task/observer/effect signals in order, rejects invalid callbacks, and drops late signals on unmount',
    async (t) => {
      const page = await openPage(t, browser, server.origin, original);
      const initial = server.resource('alpha', 'direct doc');
      await enqueue(page, 'alpha', initial, false);
      await page.evaluate(() => window.signalChildTrace.mountDirectPanel('alpha'));
      assert.equal(await initial.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      assert.deepEqual(await page.evaluate(() => window.signalChildTrace.panelEvents()), [
        { kind: 'changed', value: 'loading:alpha', observedStatus: 'loading:alpha' },
      ]);

      await page.evaluate(() => window.signalChildTrace.publishTab('beta'));
      initial.release();
      await afterDelivery(page, initial.path);
      await waitForPanel(page, 'direct doc@alpha>beta');
      assert.deepEqual(await page.evaluate(() => window.signalChildTrace.panelEvents()), [
        { kind: 'changed', value: 'loading:alpha', observedStatus: 'loading:alpha' },
        {
          kind: 'changed',
          value: 'direct doc@alpha>beta',
          observedStatus: 'direct doc@alpha>beta',
        },
      ]);

      assert.equal(
        await page.evaluate(() => window.signalChildTrace.markPanel('manual')),
        'committed'
      );
      await waitForPanel(page, 'manual');
      assert.deepEqual(await page.evaluate(() => window.signalChildTrace.panelEvents()), [
        { kind: 'changed', value: 'loading:alpha', observedStatus: 'loading:alpha' },
        {
          kind: 'changed',
          value: 'direct doc@alpha>beta',
          observedStatus: 'direct doc@alpha>beta',
        },
        {
          kind: 'settled',
          payload: {
            requested: 'direct doc@alpha>beta',
            current: 'beta',
            status: 'manual',
          },
          immutable: true,
          observedStatus: 'manual',
        },
        { kind: 'changed', value: 'manual', observedStatus: 'manual' },
      ]);

      const late = server.resource('beta', 'late after unmount');
      await enqueue(page, 'beta', late, false);
      assert.equal(await page.evaluate(() => window.signalChildTrace.reloadPanel()), 'committed');
      assert.equal(await late.requested(), 'beta');
      await waitForPanel(page, 'loading:beta');
      const eventsBeforeUnmount = await page.evaluate(() => window.signalChildTrace.panelEvents());
      assert.equal(eventsBeforeUnmount.length, 5);

      await page.evaluate(() => window.signalChildTrace.rememberPanelHandle());
      await page.evaluate(() => window.signalChildTrace.unmount());
      await waitForRetired(page, late);
      assert.deepEqual(
        await page.evaluate(() => window.signalChildTrace.savedPanelAfterUnmount()),
        { readCode: 'disposed', reloadStatus: 'disposed' }
      );

      late.release();
      await afterDelivery(page, late.path);
      assert.deepEqual(
        await page.evaluate(() => window.signalChildTrace.panelEvents()),
        eventsBeforeUnmount,
        'a late response after unmount must not deliver stale signals'
      );

      assert.deepEqual(await page.evaluate(() => window.signalChildTrace.mountInvalidPanel()), {
        typed: true,
        code: 'invalid-host-value',
        origin: 'SignalPanel.onChanged',
      });
      assert.deepEqual(await page.evaluate(() => window.signalChildTrace.mountInvalidNotice()), {
        typed: true,
        code: 'invalid-host-value',
        origin: 'PassiveNotice.onEmpty',
      });
    }
  );

  await t.test(
    'negative control: fresh-key mutant breaks keyed retention and aborts the pending child task on parent update',
    async (t) => {
      const page = await openPage(t, browser, server.origin, mutants.freshKey);
      const first = server.resource('alpha', 'aborted alpha');
      const second = server.resource('beta', 'remounted beta');
      await enqueue(page, 'alpha', first, false);
      await enqueue(page, 'beta', second, false);
      await page.evaluate(() => window.signalChildTrace.mountOwner());
      assert.equal(await first.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      await page.evaluate(() => window.signalChildTrace.rememberNode());

      assert.equal(await page.evaluate(() => window.signalChildTrace.select('beta')), 'committed');
      assert.equal(await second.requested(), 'beta');
      await waitForRetired(page, first);
      await waitForPanel(page, 'loading:beta');
      assert.equal(await page.evaluate(() => window.signalChildTrace.retainedNode()), false);
      assert.equal((await requests(page)).length, 2);
      first.release();
      second.release();
    }
  );

  await t.test(
    'negative control: dropping useTaskLifetime leaves the child task AbortSignal un-aborted on unmount',
    async (t) => {
      const page = await openPage(t, browser, server.origin, mutants.dropTaskRetire);
      const pending = server.resource('alpha', 'unretired alpha');
      await enqueue(page, 'alpha', pending, false);
      await page.evaluate(() => window.signalChildTrace.mountDirectPanel('alpha'));
      assert.equal(await pending.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');

      await page.evaluate(() => window.signalChildTrace.unmount());
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );
      const [row] = await requests(page);
      assert.deepEqual([row.state, row.aborted, row.reason], ['pending', false, null]);
      pending.release();
    }
  );

  await t.test(
    'negative control: stripping the generated SignalPanel.onChanged reader suppresses direct signal delivery',
    async (t) => {
      const page = await openPage(t, browser, server.origin, mutants.dropChildChanged);
      const initial = server.resource('alpha', 'direct doc');
      await enqueue(page, 'alpha', initial, false);
      await page.evaluate(() => window.signalChildTrace.mountDirectPanel('alpha'));
      assert.equal(await initial.requested(), 'alpha');
      await waitForPanel(page, 'loading:alpha');
      initial.release();
      await afterDelivery(page, initial.path);
      await waitForPanel(page, 'direct doc@alpha>alpha');

      assert.equal(
        await page.evaluate(() => window.signalChildTrace.markPanel('manual')),
        'committed'
      );
      await waitForPanel(page, 'manual');
      assert.deepEqual(await page.evaluate(() => window.signalChildTrace.panelEvents()), [
        {
          kind: 'settled',
          payload: {
            requested: 'direct doc@alpha>alpha',
            current: 'alpha',
            status: 'manual',
          },
          immutable: true,
          observedStatus: 'manual',
        },
      ]);
    }
  );
});
