import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { PreferenceObserver } from '@proto.ui/compiler/support/preferences';
import { bindContentSlot } from '@proto.ui/compiler/support/elements';
import { WindowCoordinator } from '@proto.ui/compiler/support/viewport';
import { bindAxis } from '@proto.ui/compiler/support/axis-gesture';

const require = createRequire(import.meta.url);
const compilerRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

async function produceInline(t, sourceText, publicName) {
  const dir = await mkdtemp(path.join(tmpdir(), `proto-compiler-reg-${publicName}-`));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const entry = path.join(dir, `${publicName}.proto.ts`);
  const tsconfig = path.join(dir, 'tsconfig.json');
  await writeFile(entry, sourceText, 'utf8');
  await writeFile(
    tsconfig,
    JSON.stringify({
      compilerOptions: {
        paths: {
          '@proto.ui/core/authoring': [path.join(compilerRoot, 'prelude/authoring.d.ts')],
        },
      },
      files: [entry],
    }),
    'utf8'
  );
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    project: tsconfig,
  });
  const result = produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return { dir, component: result.component };
}

function typecheckEmitted(dir, fileName) {
  const program = ts.createProgram([path.join(dir, fileName)], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.deepEqual(
    diagnostics.map(
      (d) =>
        `${d.file?.fileName}:${d.start} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`
    ),
    []
  );
}

test('Web Components declares private field for non-root element with tabIndex and type-checks cleanly', async (t) => {
  const { dir, component } = await produceInline(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'tab-child',
      setup() {
        return (r) => r.el('div', {}, [r.el('span', { tabIndex: 0 }, ['focusable'])]);
      },
    });
    `,
    'TabChild'
  );
  const emitted = emitWebComponents(component);
  assert.match(emitted, /#span:\s*HTMLSpanElement\s*\|\s*undefined;/);
  const linked = path.join(dir, 'node_modules/@proto.ui/compiler');
  await mkdir(path.dirname(linked), { recursive: true });
  await symlink(compilerRoot, linked, 'dir');
  await writeFile(path.join(dir, 'TabChild.ts'), emitted, 'utf8');
  typecheckEmitted(dir, 'TabChild.ts');
});

test('Vue 2 avoids shadowing a user helper function named h inside render(h: CreateElement)', async (t) => {
  const { dir, component } = await produceInline(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    function h(n: number): string {
      if (n === 0) return 'zero';
      return 'nonzero';
    }
    export default definePrototype({
      name: 'helper-h',
      setup(def) {
        const props = def.props.define({ n: { type: 'number', default: 0 } });
        return (r) => r.el('div', {}, [h(r.get(props.n))]);
      },
    });
    `,
    'HelperH'
  );
  const emitted = emitVue2(component);
  assert.doesNotMatch(emitted, /function h\(/);
  for (const [name, src] of [
    ['@proto.ui/compiler', compilerRoot],
    ['vue', path.dirname(require.resolve('vue2/package.json'))],
  ]) {
    const dest = path.join(dir, 'node_modules', name);
    await mkdir(path.dirname(dest), { recursive: true });
    await symlink(src, dest, 'dir');
  }
  await writeFile(path.join(dir, 'HelperH.ts'), emitted, 'utf8');
  typecheckEmitted(dir, 'HelperH.ts');
});

test('Web Components defers preference teardown in disconnectedCallback so same-turn moves keep preference listeners', async (t) => {
  const { component } = await produceInline(
    t,
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'pref-only',
      setup(def) {
        const motion = def.meta.preference('preference.reducedMotion');
        return (r) => r.el('div', {}, [r.get(motion)]);
      },
    });
    `,
    'PrefOnly'
  );
  const emitted = emitWebComponents(component);
  const discMatch = emitted.match(/disconnectedCallback\(\): void \{([\s\S]*?)queueMicrotask\(/);
  assert.ok(
    discMatch,
    'expected disconnectedCallback with microtask checkpoint in emitted Web Component'
  );
  // #bindInputs(null) must not run synchronously before the microtask checkpoint
  // when preference observation is active.
  assert.doesNotMatch(discMatch[1], /#bindInputs\(null\)/);
  assert.match(emitted, /queueMicrotask\(\(\) => \{[\s\S]*?#bindInputs\(null\)/);
});

test('PreferenceObserver resets #last on teardown/reconnect and preserves newer #last on reentrant update', () => {
  const observer = new PreferenceObserver(['preference.reducedMotion']);
  const root = /** @type {HTMLElement} */ ({ ownerDocument: undefined });

  const published = [];
  const sourceA = {
    get: () => 'reduce',
    subscribe: () => () => {},
  };
  const sourceB = {
    get: () => 'no-preference',
    subscribe: () => () => {},
  };

  // Initial attach publishes 'reduce'.
  const ac1 = new AbortController();
  observer.attach(root, ac1.signal, (vals) => published.push([...vals]), sourceA);
  assert.deepEqual(published, [['reduce']]);

  // Abort (teardown) then re-attach with the same preference value must re-publish.
  ac1.abort();
  const ac2 = new AbortController();
  observer.attach(root, ac2.signal, (vals) => published.push([...vals]), sourceA);
  assert.deepEqual(published, [['reduce'], ['reduce']]);

  // Reentrant update during publish must not be clobbered by outer stale #last.
  ac2.abort();
  published.length = 0;
  let switched = false;
  const ac3 = new AbortController();
  observer.attach(
    root,
    ac3.signal,
    (vals) => {
      published.push([...vals]);
      if (!switched) {
        switched = true;
        observer.update(sourceB);
      }
    },
    sourceA
  );
  // Now updating back to sourceA must observe a real change from 'no-preference' -> 'reduce'.
  observer.update(sourceA);
  assert.deepEqual(published, [['reduce'], ['no-preference'], ['reduce']]);
  ac3.abort();
});

test('bindContentSlot preserves append order when overlay portals root out of host', async () => {
  // Minimal DOM node stand-in to exercise bindContentSlot without needing a browser.
  const makeNode = (name) => {
    const node = {
      name,
      parentNode: null,
      childNodes: [],
      get nextSibling() {
        if (!this.parentNode) return null;
        const idx = this.parentNode.childNodes.indexOf(this);
        return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
      },
      insertBefore(child, ref) {
        if (child.parentNode) {
          const oldIdx = child.parentNode.childNodes.indexOf(child);
          if (oldIdx >= 0) child.parentNode.childNodes.splice(oldIdx, 1);
        }
        child.parentNode = this;
        const idx = ref ? this.childNodes.indexOf(ref) : -1;
        if (idx >= 0) this.childNodes.splice(idx, 0, child);
        else this.childNodes.push(child);
        return child;
      },
      append(child) {
        return this.insertBefore(child, null);
      },
    };
    return node;
  };

  let observerCallback = null;
  const OriginalMutationObserver = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    constructor(cb) {
      observerCallback = cb;
    }
    observe() {}
    disconnect() {}
  };
  try {
    const body = makeNode('body');
    const host = makeNode('host');
    const root = makeNode('root');
    const start = makeNode('start');
    const end = makeNode('end');
    const x = makeNode('X');
    const c = makeNode('C');
    const d = makeNode('D');
    root.append(start);
    root.append(end);
    host.append(x);
    host.append(root);

    const stop = bindContentSlot(host, root, start, end);
    assert.deepEqual(
      root.childNodes.map((n) => n.name),
      ['start', 'X', 'end']
    );

    // Simulate overlay portaling root out of host into document.body.
    body.append(root);
    host.append(c);
    observerCallback();
    host.append(d);
    observerCallback();

    assert.deepEqual(
      root.childNodes.map((n) => n.name),
      ['start', 'X', 'C', 'D', 'end']
    );
    stop();
  } finally {
    globalThis.MutationObserver = OriginalMutationObserver;
  }
});

test('WindowCoordinator does not corrupt scroll anchor during negative overscroll when items prepend', () => {
  const coordinator = new WindowCoordinator();
  let listener = null;
  let scrollHandler = null;
  const root = {
    scrollTop: 0,
    clientHeight: 200,
    addEventListener(name, fn) {
      if (name === 'scroll') scrollHandler = fn;
    },
  };
  let revision = 1;
  const geometry = {
    current: () => ({
      root,
      generation: 1,
      revision,
      measurable: true,
      bounds: { left: 0, top: 0, width: 100, height: 200 },
    }),
    listen(_signal, fn) {
      listener = fn;
    },
  };
  let inputs = {
    keys: ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
    itemExtent: 50,
    overscan: 0,
    preserveAnchor: true,
  };
  const ac = new AbortController();
  coordinator.attach(
    geometry,
    root,
    ac.signal,
    'vertical',
    () => inputs,
    () => {}
  );

  // First layout establishes #keys and #extent.
  listener();
  const initialReq = coordinator.request;
  assert.ok(initialReq);
  coordinator.commit(initialReq, initialReq.keys);

  // Simulate rubber-band overscroll (scrollTop = -150 -> first = -3) and prepend an item.
  root.scrollTop = -150;
  revision += 1;
  inputs = {
    ...inputs,
    keys: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
  };
  scrollHandler();
  const nextReq = coordinator.request;
  assert.ok(nextReq);
  coordinator.commit(nextReq, nextReq.keys);

  // Negative overscroll must not jump scrollTop to a bogus offset (-150 + 2*50 = -50).
  assert.equal(root.scrollTop, -150);
  ac.abort();
});

test('bindAxis reports configuration-changed when reverse toggles before geometry listener runs', () => {
  const listeners = new Map();
  const root = {
    ownerDocument: { defaultView: { addEventListener() {} } },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    setPointerCapture() {},
    hasPointerCapture() {
      return true;
    },
    releasePointerCapture() {},
  };
  const geometry = {
    current: () => ({
      generation: 1,
      revision: 1,
      measurable: true,
      bounds: { left: 0, top: 0, width: 100, height: 20 },
    }),
    listen() {},
  };
  let reverse = false;
  const reports = [];
  const ac = new AbortController();
  bindAxis(
    geometry,
    root,
    ac.signal,
    'horizontal',
    () => ({ disabled: false, reverse }),
    (facts) => reports.push(facts)
  );

  listeners.get('pointerdown')({
    pointerId: 1,
    button: 0,
    isPrimary: true,
    clientX: 25,
    clientY: 10,
  });
  reverse = true;
  listeners.get('pointermove')({
    pointerId: 1,
    button: 0,
    isPrimary: true,
    clientX: 50,
    clientY: 10,
  });

  assert.equal(reports.length, 2);
  assert.equal(reports[1].phase, 'cancel');
  assert.equal(reports[1].reason, 'configuration-changed');
  ac.abort();
});
