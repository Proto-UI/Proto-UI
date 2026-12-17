// C15 bounded slice: a generated Context reader runs under named keys, provider
// reordering, equal-valued provider replacement, and retired-provider controls.
// Unlike Context live-read mutation controls, this file checks subscription ownership
// and logical ancestry for the same live provider value across React, Vue and Web Components.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { authoredContextSource } from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

const reactClient = String.raw`
import { createRef } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { LEVEL, OTHER, LevelReader, type LevelReaderHandle } from './LevelOwner';

declare global {
  interface Window {
    contextSliceTrace?: {
      snapshot(): unknown;
      reorder(): void;
      publishOther(next: string): void;
      publishOuter(next: string): void;
      publishBranchA(next: string): void;
      switchProvider(): void;
      publishLeft(next: string): void;
      publishRight(next: string): void;
    };
  }
}

const root = createRoot(document.getElementById('app')!);
const outerValue = LEVEL.createProvider('outer');
const branchAValue = LEVEL.createProvider('branch-a');
const branchBValue = LEVEL.createProvider('branch-b');
const otherValue = OTHER.createProvider('other-nearest');
const leftValue = LEVEL.createProvider('equal');
const rightValue = LEVEL.createProvider('equal');
const outerReader = createRef<LevelReaderHandle>();
const branchAReader = createRef<LevelReaderHandle>();
const branchBReader = createRef<LevelReaderHandle>();
const replacementReader = createRef<LevelReaderHandle>();

let order: 'a-b' | 'b-a' = 'a-b';
let active: 'left' | 'right' = 'left';

function render(): void {
  const branchA = (
    <LEVEL.Provider key="scope-a" value={branchAValue}>
      <section id="branch-a">
        <LevelReader key="reader-a" ref={branchAReader} />
      </section>
    </LEVEL.Provider>
  );
  const branchB = (
    <LEVEL.Provider key="scope-b" value={branchBValue}>
      <OTHER.Provider value={otherValue}>
        <section id="branch-b">
          <LevelReader key="reader-b" ref={branchBReader} />
        </section>
      </OTHER.Provider>
    </LEVEL.Provider>
  );
  flushSync(() =>
    root.render(
      <div id="tree">
        <LEVEL.Provider value={outerValue}>
          <section id="outer">
            <LevelReader key="reader-outer" ref={outerReader} />
            <div id="branches">
              {order === 'a-b' ? [branchA, branchB] : [branchB, branchA]}
            </div>
          </section>
        </LEVEL.Provider>
        <section id="replacement">
          <LEVEL.Provider value={active === 'left' ? leftValue : rightValue}>
            <LevelReader key="reader-replacement" ref={replacementReader} />
          </LEVEL.Provider>
        </section>
      </div>
    )
  );
}

render();

const spanText = (selector: string): string | null =>
  document.querySelector(selector)?.textContent ?? null;
const remembered = {
  outer: document.querySelector('#outer > span'),
  branchA: document.querySelector('#branch-a > span'),
  branchB: document.querySelector('#branch-b > span'),
  replacement: document.querySelector('#replacement > span'),
};
const pair = (handle: LevelReaderHandle | null): readonly [string, string] | null =>
  handle ? [handle.initial, handle.current] : null;

const trace = {
  snapshot() {
    return {
      distinctKeys: !Object.is(LEVEL, OTHER),
      values: {
        outer: pair(outerReader.current),
        branchA: pair(branchAReader.current),
        branchB: pair(branchBReader.current),
        replacement: pair(replacementReader.current),
      },
      text: {
        outer: spanText('#outer > span'),
        branchA: spanText('#branch-a > span'),
        branchB: spanText('#branch-b > span'),
        replacement: spanText('#replacement > span'),
      },
      nodes: {
        outer: document.querySelector('#outer > span') === remembered.outer,
        branchA: document.querySelector('#branch-a > span') === remembered.branchA,
        branchB: document.querySelector('#branch-b > span') === remembered.branchB,
        replacement: document.querySelector('#replacement > span') === remembered.replacement,
      },
      leftSnapshot: leftValue.getSnapshot(),
      rightSnapshot: rightValue.getSnapshot(),
    };
  },
  reorder() {
    order = 'b-a';
    render();
  },
  publishOther(next: string) {
    flushSync(() => otherValue.publish(next));
  },
  publishOuter(next: string) {
    flushSync(() => outerValue.publish(next));
  },
  publishBranchA(next: string) {
    flushSync(() => branchAValue.publish(next));
  },
  switchProvider() {
    active = 'right';
    render();
  },
  publishLeft(next: string) {
    flushSync(() => leftValue.publish(next));
  },
  publishRight(next: string) {
    flushSync(() => rightValue.publish(next));
  },
};

window.contextSliceTrace = trace;
`;

const vue3Client = String.raw`
import { createApp, defineComponent, h, nextTick, provide, shallowRef } from 'vue';
import { LEVEL, OTHER, LevelReader, type LevelReaderHandle } from './LevelOwner';

declare global {
  interface Window {
    contextSliceTrace?: {
      snapshot(): unknown;
      reorder(): Promise<void>;
      publishOther(next: string): Promise<void>;
      publishOuter(next: string): Promise<void>;
      publishBranchA(next: string): Promise<void>;
      switchProvider(): Promise<void>;
      publishLeft(next: string): Promise<void>;
      publishRight(next: string): Promise<void>;
    };
  }
}

const state = {
  order: shallowRef<'a-b' | 'b-a'>('a-b'),
  active: shallowRef<'left' | 'right'>('left'),
  outer: shallowRef('outer'),
  branchA: shallowRef('branch-a'),
  branchB: shallowRef('branch-b'),
  other: shallowRef('other-nearest'),
  left: shallowRef('equal'),
  right: shallowRef('equal'),
};
const outerReader = shallowRef<LevelReaderHandle | null>(null);
const branchAReader = shallowRef<LevelReaderHandle | null>(null);
const branchBReader = shallowRef<LevelReaderHandle | null>(null);
const replacementReader = shallowRef<LevelReaderHandle | null>(null);

const BranchAProvider = defineComponent({
  name: 'BranchAProvider',
  setup(_, { slots }) {
    provide(LEVEL, () => state.branchA.value);
    return () => slots.default?.();
  },
});
const BranchBProvider = defineComponent({
  name: 'BranchBProvider',
  setup(_, { slots }) {
    provide(LEVEL, () => state.branchB.value);
    provide(OTHER, () => state.other.value);
    return () => slots.default?.();
  },
});
const ReplacementProvider = defineComponent({
  name: 'ReplacementProvider',
  setup(_, { slots }) {
    provide(LEVEL, () => (state.active.value === 'left' ? state.left.value : state.right.value));
    return () => slots.default?.();
  },
});
const Root = defineComponent({
  name: 'Root',
  setup() {
    provide(LEVEL, () => state.outer.value);
    return () => {
      const branchA = h(
        BranchAProvider,
        { key: 'scope-a' },
        {
          default: () =>
            h('section', { id: 'branch-a' }, [
              h(LevelReader, { key: 'reader-a', ref: branchAReader }),
            ]),
        }
      );
      const branchB = h(
        BranchBProvider,
        { key: 'scope-b' },
        {
          default: () =>
            h('section', { id: 'branch-b' }, [
              h(LevelReader, { key: 'reader-b', ref: branchBReader }),
            ]),
        }
      );
      return h('div', { id: 'tree' }, [
        h('section', { id: 'outer' }, [
          h(LevelReader, { key: 'reader-outer', ref: outerReader }),
        ]),
        h(
          'div',
          { id: 'branches' },
          state.order.value === 'a-b' ? [branchA, branchB] : [branchB, branchA]
        ),
        h(ReplacementProvider, null, {
          default: () =>
            h('section', { id: 'replacement' }, [
              h(LevelReader, { key: 'reader-replacement', ref: replacementReader }),
            ]),
        }),
      ]);
    };
  },
});

createApp(Root).mount(document.getElementById('app')!);

const spanText = (selector: string): string | null =>
  document.querySelector(selector)?.textContent ?? null;
const pair = (reader: { value: LevelReaderHandle | null }): readonly [string, string] | null => {
  const handle = reader.value;
  return handle ? ([handle.initial, handle.current] as const) : null;
};

async function run(): Promise<void> {
  await nextTick();
  const remembered = {
    outer: document.querySelector('#outer > span'),
    branchA: document.querySelector('#branch-a > span'),
    branchB: document.querySelector('#branch-b > span'),
    replacement: document.querySelector('#replacement > span'),
  };
  const snapshot = () => ({
    distinctKeys: !Object.is(LEVEL, OTHER),
    values: {
      outer: pair(outerReader),
      branchA: pair(branchAReader),
      branchB: pair(branchBReader),
      replacement: pair(replacementReader),
    },
    text: {
      outer: spanText('#outer > span'),
      branchA: spanText('#branch-a > span'),
      branchB: spanText('#branch-b > span'),
      replacement: spanText('#replacement > span'),
    },
    nodes: {
      outer: document.querySelector('#outer > span') === remembered.outer,
      branchA: document.querySelector('#branch-a > span') === remembered.branchA,
      branchB: document.querySelector('#branch-b > span') === remembered.branchB,
      replacement: document.querySelector('#replacement > span') === remembered.replacement,
    },
    leftSnapshot: state.left.value,
    rightSnapshot: state.right.value,
  });
  window.contextSliceTrace = {
    snapshot,
    async reorder() {
      state.order.value = 'b-a';
      await nextTick();
    },
    async publishOther(next: string) {
      state.other.value = next;
      await nextTick();
    },
    async publishOuter(next: string) {
      state.outer.value = next;
      await nextTick();
    },
    async publishBranchA(next: string) {
      state.branchA.value = next;
      await nextTick();
    },
    async switchProvider() {
      state.active.value = 'right';
      await nextTick();
    },
    async publishLeft(next: string) {
      state.left.value = next;
      await nextTick();
    },
    async publishRight(next: string) {
      state.right.value = next;
      await nextTick();
    },
  };
}

void run();
`;

const vue2Client = String.raw`
import Vue, { type CreateElement } from 'vue';
import { LEVEL, OTHER, LevelReader } from './LevelOwner';

declare global {
  interface Window {
    contextSliceTrace?: {
      snapshot(): unknown;
      reorder(): Promise<void>;
      publishOther(next: string): Promise<void>;
      publishOuter(next: string): Promise<void>;
      publishBranchA(next: string): Promise<void>;
      switchProvider(): Promise<void>;
      publishLeft(next: string): Promise<void>;
      publishRight(next: string): Promise<void>;
    };
  }
}

interface ReaderVm extends Vue {
  readonly handle: { readonly initial: string; readonly current: string };
}
const readers: ReaderVm[] = [];
Vue.mixin({
  created(this: Vue) {
    if (this.$options.name === 'LevelReader') readers.push(this as ReaderVm);
  },
});

const state = Vue.observable({
  order: 'a-b' as 'a-b' | 'b-a',
  active: 'left' as 'left' | 'right',
  outer: 'outer',
  branchA: 'branch-a',
  branchB: 'branch-b',
  other: 'other-nearest',
  left: 'equal',
  right: 'equal',
});

const BranchAProvider = Vue.extend({
  name: 'BranchAProvider',
  provide() {
    return { [LEVEL]: () => state.branchA };
  },
  render(h: CreateElement) {
    return h('section', { attrs: { id: 'branch-a' } }, [
      h(LevelReader, { key: 'reader-a' }),
    ]);
  },
});
const BranchBProvider = Vue.extend({
  name: 'BranchBProvider',
  provide() {
    return { [LEVEL]: () => state.branchB, [OTHER]: () => state.other };
  },
  render(h: CreateElement) {
    return h('section', { attrs: { id: 'branch-b' } }, [
      h(LevelReader, { key: 'reader-b' }),
    ]);
  },
});
const ReplacementProvider = Vue.extend({
  name: 'ReplacementProvider',
  provide() {
    return {
      [LEVEL]: () => (state.active === 'left' ? state.left : state.right),
    };
  },
  render(h: CreateElement) {
    return h('section', { attrs: { id: 'replacement' } }, [
      h(LevelReader, { key: 'reader-replacement' }),
    ]);
  },
});
const Root = Vue.extend({
  name: 'Root',
  provide() {
    return { [LEVEL]: () => state.outer };
  },
  render(h: CreateElement) {
    return h('div', { attrs: { id: 'tree' } }, [
      h('section', { attrs: { id: 'outer' } }, [
        h(LevelReader, { key: 'reader-outer' }),
      ]),
      h(
        'div',
        { attrs: { id: 'branches' } },
        state.order === 'a-b'
          ? [h(BranchAProvider, { key: 'scope-a' }), h(BranchBProvider, { key: 'scope-b' })]
          : [h(BranchBProvider, { key: 'scope-b' }), h(BranchAProvider, { key: 'scope-a' })]
      ),
      h(ReplacementProvider, { key: 'replacement' }),
    ]);
  },
});

new Vue({
  render: (h: CreateElement) => h(Root),
}).$mount(document.getElementById('app')!.appendChild(document.createElement('div')));

const spanText = (selector: string): string | null =>
  document.querySelector(selector)?.textContent ?? null;
function readerAt(parentId: string): ReaderVm | null {
  return (
    readers.find((reader) => {
      const el: Element | undefined = reader.$el;
      return !!el && el.isConnected && el.parentElement?.id === parentId;
    }) ?? null
  );
}
function pair(reader: ReaderVm | null): readonly [string, string] | null {
  return reader ? ([reader.handle.initial, reader.handle.current] as const) : null;
}

async function run(): Promise<void> {
  await Vue.nextTick();
  const remembered = {
    outer: document.querySelector('#outer > span'),
    branchA: document.querySelector('#branch-a > span'),
    branchB: document.querySelector('#branch-b > span'),
    replacement: document.querySelector('#replacement > span'),
  };
  const snapshot = () => ({
    distinctKeys: !Object.is(LEVEL, OTHER),
    values: {
      outer: pair(readerAt('outer')),
      branchA: pair(readerAt('branch-a')),
      branchB: pair(readerAt('branch-b')),
      replacement: pair(readerAt('replacement')),
    },
    text: {
      outer: spanText('#outer > span'),
      branchA: spanText('#branch-a > span'),
      branchB: spanText('#branch-b > span'),
      replacement: spanText('#replacement > span'),
    },
    nodes: {
      outer: document.querySelector('#outer > span') === remembered.outer,
      branchA: document.querySelector('#branch-a > span') === remembered.branchA,
      branchB: document.querySelector('#branch-b > span') === remembered.branchB,
      replacement: document.querySelector('#replacement > span') === remembered.replacement,
    },
    leftSnapshot: state.left,
    rightSnapshot: state.right,
  });
  window.contextSliceTrace = {
    snapshot,
    async reorder() {
      state.order = 'b-a';
      await Vue.nextTick();
    },
    async publishOther(next: string) {
      state.other = next;
      await Vue.nextTick();
    },
    async publishOuter(next: string) {
      state.outer = next;
      await Vue.nextTick();
    },
    async publishBranchA(next: string) {
      state.branchA = next;
      await Vue.nextTick();
    },
    async switchProvider() {
      state.active = 'right';
      await Vue.nextTick();
    },
    async publishLeft(next: string) {
      state.left = next;
      await Vue.nextTick();
    },
    async publishRight(next: string) {
      state.right = next;
      await Vue.nextTick();
    },
  };
}

void run();
`;

const webComponentsClient = String.raw`
import { ElementProvider } from '@proto.ui/compiler/support/elements';
import { LEVEL, OTHER, LevelReader } from './LevelOwner.ts';

declare global {
  interface Window {
    contextSliceTrace?: {
      snapshot(): unknown;
      reorder(): Promise<void>;
      publishOther(next: string): Promise<void>;
      publishOuter(next: string): Promise<void>;
      publishBranchA(next: string): Promise<void>;
      switchProvider(): Promise<void>;
      publishLeft(next: string): Promise<void>;
      publishRight(next: string): Promise<void>;
    };
  }
}

customElements.define('proto-level-reader', LevelReader);

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const app = document.getElementById('app')!;
let outerValue = 'outer';
let branchAValue = 'branch-a';
let branchBValue = 'branch-b';
let otherValue = 'other-nearest';
let leftValue = 'equal';
let rightValue = 'equal';

const tree = document.createElement('div');
tree.id = 'tree';
const outerSection = document.createElement('section');
outerSection.id = 'outer';
const outerProvider = new ElementProvider(outerSection, LEVEL, () => outerValue);
const outerReader = new LevelReader();
outerSection.append(outerReader);

const branchASection = document.createElement('section');
branchASection.id = 'branch-a';
const branchAProvider = new ElementProvider(branchASection, LEVEL, () => branchAValue);
const branchAReader = new LevelReader();
branchASection.append(branchAReader);

const branchBSection = document.createElement('section');
branchBSection.id = 'branch-b';
const branchBProvider = new ElementProvider(branchBSection, LEVEL, () => branchBValue);
const otherProvider = new ElementProvider(branchBSection, OTHER, () => otherValue);
const branchBReader = new LevelReader();
branchBSection.append(branchBReader);

const branches = document.createElement('div');
branches.id = 'branches';
branches.append(branchASection, branchBSection);
outerSection.append(branches);
tree.append(outerSection);

const replacementSection = document.createElement('section');
replacementSection.id = 'replacement';
const leftSection = document.createElement('section');
const rightSection = document.createElement('section');
const leftProvider = new ElementProvider(leftSection, LEVEL, () => leftValue);
const rightProvider = new ElementProvider(rightSection, LEVEL, () => rightValue);
const replacementReader = new LevelReader();
leftSection.append(replacementReader);
replacementSection.append(leftSection, rightSection);
app.append(tree, replacementSection);

const spanText = (selector: string): string | null =>
  document.querySelector(selector)?.textContent ?? null;
const readerPair = (reader: LevelReader): readonly [string, string] =>
  [reader.initial, reader.current] as const;

async function run(): Promise<void> {
  await settle();
  const remembered = {
    outer: outerReader.firstElementChild,
    branchA: branchAReader.firstElementChild,
    branchB: branchBReader.firstElementChild,
    replacement: replacementReader.firstElementChild,
  };
  const snapshot = () => ({
    distinctKeys: !Object.is(LEVEL, OTHER),
    values: {
      outer: readerPair(outerReader),
      branchA: readerPair(branchAReader),
      branchB: readerPair(branchBReader),
      replacement: readerPair(replacementReader),
    },
    text: {
      outer: outerReader.textContent,
      branchA: branchAReader.textContent,
      branchB: branchBReader.textContent,
      replacement: replacementReader.textContent,
    },
    nodes: {
      outer: outerReader.firstElementChild === remembered.outer,
      branchA: branchAReader.firstElementChild === remembered.branchA,
      branchB: branchBReader.firstElementChild === remembered.branchB,
      replacement: replacementReader.firstElementChild === remembered.replacement,
    },
    leftSnapshot: leftValue,
    rightSnapshot: rightValue,
  });
  window.contextSliceTrace = {
    snapshot,
    async reorder() {
      branches.append(branchBSection, branchASection);
      await settle();
    },
    async publishOther(next: string) {
      otherValue = next;
      otherProvider.publish();
      await settle();
    },
    async publishOuter(next: string) {
      outerValue = next;
      outerProvider.publish();
      await settle();
    },
    async publishBranchA(next: string) {
      branchAValue = next;
      branchAProvider.publish();
      await settle();
    },
    async switchProvider() {
      rightSection.append(replacementReader);
      await settle();
    },
    async publishLeft(next: string) {
      leftValue = next;
      leftProvider.publish();
      await settle();
    },
    async publishRight(next: string) {
      rightValue = next;
      rightProvider.publish();
      await settle();
    },
  };
}

void run();
`;

const initial = {
  distinctKeys: true,
  values: {
    outer: ['outer', 'outer'],
    branchA: ['branch-a', 'branch-a'],
    branchB: ['branch-b', 'branch-b'],
    replacement: ['equal', 'equal'],
  },
  text: {
    outer: 'outer / outer',
    branchA: 'branch-a / branch-a',
    branchB: 'branch-b / branch-b',
    replacement: 'equal / equal',
  },
  nodes: { outer: true, branchA: true, branchB: true, replacement: true },
  leftSnapshot: 'equal',
  rightSnapshot: 'equal',
};

async function traceSlice(page) {
  const snapshot = () => page.evaluate(() => window.contextSliceTrace.snapshot());
  const call = (method, argument) =>
    page.evaluate(
      ({ method, argument }) => {
        const trace = window.contextSliceTrace;
        return argument === undefined ? trace[method]() : trace[method](argument);
      },
      { method, argument }
    );

  assert.deepEqual(await snapshot(), initial, 'initial named keys and logical ancestry');

  await call('reorder');
  assert.deepEqual(await snapshot(), initial, 'reordering sibling providers preserves binding');

  await call('publishOther', 'other-next');
  assert.deepEqual(
    await snapshot(),
    initial,
    'a same-label OTHER provider does not feed LEVEL'
  );

  await call('publishOuter', 'outer-next');
  const outerChanged = await snapshot();
  assert.deepEqual(
    outerChanged,
    {
      ...initial,
      values: { ...initial.values, outer: ['outer', 'outer-next'] },
      text: { ...initial.text, outer: 'outer / outer-next' },
    },
    'the branch-local reader does not read an outer provider when a nearer provider supplies LEVEL'
  );

  await call('publishBranchA', 'branch-a-next');
  const branchChanged = await snapshot();
  assert.deepEqual(
    branchChanged,
    {
      ...outerChanged,
      values: { ...outerChanged.values, branchA: ['branch-a', 'branch-a-next'] },
      text: { ...outerChanged.text, branchA: 'branch-a / branch-a-next' },
    },
    'each descendant reads only its nearest LEVEL provider'
  );

  await call('switchProvider');
  assert.deepEqual(await snapshot(), branchChanged, 'equal-valued rebinding keeps the reader view');

  // Negative control: after the provider is replaced, the old provider changing its
  // snapshot must neither notify the rebound reader nor appear in its live read.
  await call('publishLeft', 'old-provider-update');
  const afterOld = await snapshot();
  assert.deepEqual(
    afterOld,
    {
      ...branchChanged,
      leftSnapshot: 'old-provider-update',
    },
    'the retired provider publication must not reach the rebound subscriber'
  );
  assert.notEqual(
    afterOld.values.replacement[1],
    afterOld.leftSnapshot,
    'a live read must not return the stale provider value'
  );

  await call('publishRight', 'new-provider-update');
  const afterNew = await snapshot();
  assert.deepEqual(
    afterNew,
    {
      ...afterOld,
      values: { ...afterOld.values, replacement: ['equal', 'new-provider-update'] },
      text: { ...afterOld.text, replacement: 'equal / new-provider-update' },
      rightSnapshot: 'new-provider-update',
    },
    'the replacement provider delivers to the new subscription'
  );
  assert.equal(
    afterNew.values.replacement[1],
    afterNew.rightSnapshot,
    'a live read must return the replacement provider value'
  );
}

async function bundleConsumer(t, options) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-context-slice-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const link = async (name, source) => {
    const destination = path.join(directory, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  for (const [name, source] of options.links) await link(name, source);
  await writeFile(path.join(directory, options.generatedName), options.generated);
  await writeFile(path.join(directory, options.clientName), options.client);
  const entry = path.join(directory, options.clientName);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([entry], options.tsOptions));
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );
  const output = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    ...options.buildOptions,
  });
  return output.outputFiles[0].text;
}

async function openPage(t, script) {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: script });
  await page.waitForFunction(() => window.contextSliceTrace !== undefined);
  return { page, errors };
}

const source = authoredContextSource();
assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));

test('React provider replacement and logical ancestry resolve only the live named provider', async (t) => {
  const script = await bundleConsumer(t, {
    generatedName: 'LevelOwner.tsx',
    generated: emitReact(source.component),
    clientName: 'context-slice.tsx',
    client: reactClient,
    links: [
      ['react', path.dirname(require.resolve('react/package.json'))],
      ['react-dom', path.dirname(require.resolve('react-dom/package.json'))],
      ['@types/react', path.dirname(require.resolve('@types/react/package.json'))],
      ['@types/react-dom', path.dirname(require.resolve('@types/react-dom/package.json'))],
    ],
    tsOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      types: [],
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
    },
    buildOptions: {
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"' },
    },
  });
  const { page, errors } = await openPage(t, script);
  await traceSlice(page);
  assert.deepEqual(errors, []);
});

for (const [label, runtime, emit] of [
  ['Vue 3', 'vue', emitVue3],
  ['Vue 2.6', 'vue2', emitVue2],
]) {
  test(`${label} provider replacement and logical ancestry resolve only the live named provider`, async (t) => {
    const script = await bundleConsumer(t, {
      generatedName: 'LevelOwner.ts',
      generated: emit(source.component),
      clientName: 'context-slice.ts',
      client: runtime === 'vue' ? vue3Client : vue2Client,
      links: [['vue', path.dirname(require.resolve(`${runtime}/package.json`))]],
      tsOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        types: [],
        allowImportingTsExtensions: true,
        strict: true,
        noEmit: true,
      },
      buildOptions: { define: { 'process.env.NODE_ENV': '"development"' } },
    });
    const { page, errors } = await openPage(t, script);
    await traceSlice(page);
    assert.deepEqual(errors, []);
  });
}

test('Web Components provider replacement and logical ancestry resolve only the live named provider', async (t) => {
  const script = await bundleConsumer(t, {
    generatedName: 'LevelOwner.ts',
    generated: emitWebComponents(source.component),
    clientName: 'context-slice.ts',
    client: webComponentsClient,
    links: [],
    tsOptions: {
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: [],
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
    },
    buildOptions: {},
  });
  const { page, errors } = await openPage(t, script);
  await traceSlice(page);
  assert.deepEqual(errors, []);
});
