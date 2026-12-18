import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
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
import { CodeWriter } from '../src/emit/code-writer.ts';
import { lowerLocalModule, supportsLocalModule } from '../src/emit/typescript-local.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
import { printFile } from '../src/emit/typescript-ast.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const resolveDir = fileURLToPath(new URL('../', import.meta.url));
const presentationFixture = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);

const transitionSource = `
import { definePrototype, type PresenceSample } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'transition-box',
  setup(def) {
    const props = def.props.define({
      shown: { type: 'boolean', default: true },
      ms: { type: 'number', default: 200 },
    });
    const samples = def.expose.event<PresenceSample>('sampled');
    def.view.presence({
      mode: 'transition',
      present: props.shown,
      duration: props.ms,
      onSample: def.action<[PresenceSample], void>('sample', (run, s) => run.emit(samples, s)),
    });
    return (v) => v.el('section', {}, [v.el('span', {}, [v.slot()])]);
  },
});
`;

const immediateSource = `
import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'immediate-box',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => true });
    const ended = def.expose.event<string>('ended');
    def.view.presence({ mode: 'immediate', present: open });
    def.expose.state('open', open);
    def.expose.action('close', def.action('close', (run) => run.set(open, false)));
    def.expose.action('reopen', def.action('reopen', (run) => run.set(open, true)));
    def.lifecycle.onUnmounted(
      def.action('cleanup', (run) => {
        run.set(open, false);
        run.emit(ended, 'unmounted');
      })
    );
    return (v) => v.el('section', {}, [v.el('i', {}, ['body'])]);
  },
});
`;

const contextStateSource = `
import { createContextKey, definePrototype, type PresenceSample } from '@proto.ui/core/authoring';
export const OPEN = createContextKey<boolean>('open');
export default definePrototype({
  name: 'context-box',
  setup(def) {
    const open = def.context.consume(OPEN);
    const ms = def.state.define<number>('ms', { initialize: () => 150 });
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const lastPhase = def.state.define<string>('lastPhase', { initialize: () => 'none' });
    def.view.presence({
      mode: 'transition',
      present: open,
      duration: ms,
      onSample: def.action<[PresenceSample], void>('record', (run, s) => {
        run.set(count, run.get(count) + 1);
        run.set(lastPhase, s.phase);
      }),
    });
    def.expose.state('count', count);
    def.expose.state('lastPhase', lastPhase);
    def.expose.action(
      'setDuration',
      def.action<[next: number], void>('setDuration', (run, next) => {
        run.set(ms, next);
      })
    );
    return (v) => v.el('section', {}, [v.el('i', {}, [v.get(lastPhase)])]);
  },
});
`;

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-presence-'));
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

function producePresentation(name) {
  const result = authoredSource(presentationFixture, name, name);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function assertSyntheticTree(file) {
  let statements = 0;
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source position`);
    assert.equal(node.end, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source end`);
    assert.ok(
      node.flags & ts.NodeFlags.Synthesized,
      `${ts.SyntaxKind[node.kind]} is not a synthetic target node`
    );
    if (ts.isStatement(node)) statements++;
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(statements > 10, 'Expected a complete synthetic TypeScript module');
}

async function bundleGenerated(modules) {
  const lines = [
    'export { createElement, Fragment } from "react";',
    'export { createRoot } from "react-dom/client";',
    'export { flushSync } from "react-dom";',
    ...Object.keys(modules).map((name) => `export * as ${name} from "generated:${name}";`),
  ];
  const result = await build({
    stdin: { contents: lines.join('\n'), loader: 'ts', resolveDir },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'harness',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'generated-presence-modules',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path: specifier }) => ({
            path: specifier.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path: name }) => ({
            contents: modules[name],
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

let cachedReactTarget;
async function loadTrappedReactTarget() {
  if (cachedReactTarget) return cachedReactTarget;
  const legacyUrl = new URL('../src/emit/react.ts', import.meta.url).href;
  const targetUrl = new URL('../src/targets/react.ts', import.meta.url).href;
  let wired = false;
  const shim =
    'data:text/javascript,' +
    encodeURIComponent(`
      export let calls = 0;
      export function supportsEarlierReact(minimum) {
        if (minimum === undefined) return true;
        const match = /^(\\d+)\\.(\\d+)$/.exec(minimum);
        if (!match) throw new TypeError('Invalid minimumReact: ' + JSON.stringify(minimum));
        const major = Number(match[1]);
        const minor = Number(match[2]);
        if (major < 18 || (major === 18 && minor < 3)) {
          throw new RangeError('minimumReact ' + minimum + ' is before React 18.3.');
        }
        return major < 19 || (major === 19 && minor < 2);
      }
      export function emitReactModule() {
        calls++;
        throw new Error('unexpected legacy React emission');
      }
    `);
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (result.url === legacyUrl) {
        if (context.parentURL === targetUrl) wired = true;
        return { url: shim, shortCircuit: true };
      }
      return result;
    },
  });
  const trap = await import(legacyUrl);
  const { emitReact } = await import('@proto.ui/compiler/targets/react');
  assert.equal(wired, true, 'Expected targets/react.ts to import the trapped legacy emitter');
  cachedReactTarget = { emitReact, trap };
  return cachedReactTarget;
}

test('native React presence lowers via synthetic TS AST without legacy emit or CodeWriter and respects target contracts', async (t) => {
  const { emitReact, trap } = await loadTrappedReactTarget();
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('CodeWriter was reached by native React presence lowering');
    });
  }

  const quiet = producePresentation('Quiet');
  const fade = producePresentation('Fade');
  const transition = await authored(t, transitionSource, 'TransitionBox');
  const immediate = await authored(t, immediateSource, 'ImmediateBox');
  const contextBox = await authored(t, contextStateSource, 'ContextBox');

  const beforeTrap = trap.calls;
  const generatedModules = [];
  for (const ir of [quiet, transition, immediate, contextBox]) {
    const unit = analyzeComponent(ir, 'react');
    assert.equal(
      supportsLocalModule(unit, { keyedChildren: true, capabilities: ['presence'] }),
      true,
      `${ir.name} should be admitted natively with presence capability`
    );
    assert.equal(
      supportsLocalModule(unit),
      false,
      `${ir.name} must remain unadmitted when caller does not declare presence capability`
    );
    const file = lowerLocalModule(unit, reactLocalBinding, {
      keyedChildren: true,
      capabilities: ['presence'],
    });
    assert.ok(file, `${ir.name} should produce a native ts.SourceFile`);
    assertSyntheticTree(file);
    const printed = printFile(file);
    assert.equal(emitReact(ir), printed, `${ir.name} emitReact output must match native AST`);
    const modern = emitReact(ir, { minimumReact: '19.2' });
    assert.ok(!modern.includes('support/react/earlier'), `${ir.name} 19.2 must omit earlier shim`);
    generatedModules.push(printed, modern);
  }
  assert.equal(trap.calls, beforeTrap, 'Admitted presence components must never hit legacy emit');
  typecheckNativeModule(generatedModules, 'react');

  // Negative controls on admission & target descriptions:
  // 1. Fade pairs geometry + presence; both capability opt-ins are required.
  const fadeUnit = analyzeComponent(fade, 'react');
  assert.equal(
    supportsLocalModule(fadeUnit, { keyedChildren: true, capabilities: ['presence'] }),
    false
  );
  assert.equal(
    supportsLocalModule(fadeUnit, {
      keyedChildren: true,
      capabilities: ['geometry', 'presence'],
    }),
    true
  );
  assert.doesNotMatch(emitReact(fade), /\bbindInputView\b/);
  assert.equal(trap.calls, beforeTrap);

  // 2. Vue 2 and Vue 3 do not opt into native presence yet.
  for (const target of ['vue2', 'vue3']) {
    assert.equal(supportsLocalModule(analyzeComponent(quiet, target)), false, target);
  }

  // 3. A host binding that lacks viewCommit fails closed instead of silently dropping presence.
  const noViewCommitHost = (ctx) => {
    const binding = reactLocalBinding(ctx);
    return { ...binding, viewCommit: undefined };
  };
  assert.throws(
    () =>
      lowerLocalModule(analyzeComponent(quiet, 'react'), noViewCommitHost, {
        capabilities: ['presence'],
      }),
    { code: 'host-lowering', category: 'backend-missing' }
  );

  // 4. GPUI target description marks presence as unsupported and rejects at target analysis.
  assert.throws(() => emitGpui(quiet), { code: 'host-lowering', category: 'backend-missing' });
});

test('native React presence preserves exit retention, reversal, invalid duration, and unmount teardown in Chromium', async (t) => {
  const { emitReact, trap } = await loadTrappedReactTarget();
  const quiet = producePresentation('Quiet');
  const fade = producePresentation('Fade');
  const transition = await authored(t, transitionSource, 'TransitionBox');
  const beforeTrap = trap.calls;
  const content = await bundleGenerated({
    Quiet: emitReact(quiet),
    Fade: emitReact(fade),
    TransitionBox: emitReact(transition),
  });
  assert.equal(trap.calls, beforeTrap);

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));

  await page.clock.install();
  await page.setContent(
    '<style>section{display:block;width:120px;height:40px}</style><div id="quiet"></div><div id="fade"></div><div id="transition"></div>'
  );
  await page.addScriptTag({ content });

  await page.evaluate(() => {
    const { createElement: h, createRoot, flushSync, Quiet, Fade, TransitionBox } = window.harness;
    const quietRoot = createRoot(document.getElementById('quiet'));
    const fadeRoot = createRoot(document.getElementById('fade'));
    const transRoot = createRoot(document.getElementById('transition'));
    window.samples = [];
    const onSampled = (sample) => window.samples.push(sample);
    window.fadeSamples = [];
    const onChanged = (sample) => window.fadeSamples.push(sample);
    window.renderQuiet = (props) =>
      flushSync(() => quietRoot.render(h(Quiet.Quiet, props)));
    window.renderFade = (props) =>
      flushSync(() => fadeRoot.render(h(Fade.Fade, { ...props, onChanged }, h('i'))));
    window.renderTrans = (props) =>
      flushSync(() =>
        transRoot.render(h(TransitionBox.TransitionBox, { ...props, onSampled }, h('input')))
      );
    window.unmountTrans = () => flushSync(() => transRoot.unmount());
    window.unmountQuiet = () => flushSync(() => quietRoot.unmount());
    window.unmountFade = () => flushSync(() => fadeRoot.unmount());
    window.renderQuiet({ shown: true, ms: 200 });
    window.renderFade({ shown: true, ms: 200, noise: 7 });
    window.renderTrans({ shown: true, ms: 200 });
  });

  assert.equal(await page.locator('#quiet section i').count(), 1);
  assert.equal(await page.locator('#fade section span i').count(), 1);
  assert.equal(await page.locator('#transition section span input').count(), 1);
  assert.deepEqual(
    await page.evaluate(() => window.fadeSamples.map((s) => [s.generation, s.revision, s.phase])),
    [[1, 7, 'mounting']]
  );
  assert.deepEqual(
    await page.evaluate(() => window.samples.map((s) => [s.generation, s.revision, s.phase])),
    [[1, 0, 'mounting']]
  );

  await page.clock.runFor(250);
  await page.clock.runFor(32);
  assert.deepEqual(
    await page.evaluate(() => window.fadeSamples.map((s) => [s.generation, s.revision, s.phase])),
    [
      [1, 7, 'mounting'],
      [1, 7, 'present'],
    ]
  );
  assert.deepEqual(
    await page.evaluate(() => window.samples.map((s) => [s.generation, s.revision, s.phase])),
    [
      [1, 0, 'mounting'],
      [1, 0, 'present'],
    ]
  );

  // Exit retains children until the transition delay finishes.
  await page.evaluate(() => {
    window.savedQuiet = document.querySelector('#quiet section i');
    window.savedFade = document.querySelector('#fade section span i');
    window.savedInput = document.querySelector('#transition section span input');
    window.renderQuiet({ shown: false, ms: 200 });
    window.renderFade({ shown: false, ms: 200, noise: 7 });
    window.renderTrans({ shown: false, ms: 200 });
  });
  assert.equal(await page.evaluate(() => window.samples.at(-1).phase), 'unmounting');
  assert.equal(await page.evaluate(() => window.fadeSamples.at(-1).phase), 'unmounting');
  assert.equal(await page.evaluate(() => document.querySelector('#quiet section i') === window.savedQuiet), true);
  assert.equal(
    await page.evaluate(
      () => document.querySelector('#fade section span i') === window.savedFade
    ),
    true
  );
  assert.equal(
    await page.evaluate(
      () => document.querySelector('#transition section span input') === window.savedInput
    ),
    true
  );

  await page.clock.runFor(100);
  assert.equal(await page.locator('#quiet section i').count(), 1);
  assert.equal(await page.locator('#transition section span input').count(), 1);

  await page.clock.runFor(150);
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => window.samples.at(-1).phase), 'absent');
  assert.equal(await page.evaluate(() => window.fadeSamples.at(-1).phase), 'absent');
  assert.equal(await page.locator('#quiet section i').count(), 0);
  assert.equal(await page.locator('#fade section span i').count(), 0);
  assert.equal(await page.locator('#transition section span input').count(), 0);

  // Re-enter and reverse mid-exit: superseded exit wait must not unmount the child.
  await page.evaluate(() => {
    window.renderQuiet({ shown: true, ms: 200 });
    window.renderTrans({ shown: true, ms: 200 });
  });
  await page.clock.runFor(250);
  await page.clock.runFor(32);
  await page.evaluate(() => {
    window.reversedQuiet = document.querySelector('#quiet section i');
    window.reversedInput = document.querySelector('#transition section span input');
    window.renderQuiet({ shown: false, ms: 200 });
    window.renderTrans({ shown: false, ms: 200 });
  });
  await page.clock.runFor(80);
  await page.evaluate(() => {
    window.beforeReverse = window.samples.length;
    window.renderQuiet({ shown: true, ms: 200 });
    window.renderTrans({ shown: true, ms: 200 });
  });
  await page.clock.runFor(260);
  await page.clock.runFor(32);
  assert.deepEqual(
    await page.evaluate(() => window.samples.slice(window.beforeReverse).map((s) => s.phase)),
    ['mounting', 'present']
  );
  assert.equal(
    await page.evaluate(() => document.querySelector('#quiet section i') === window.reversedQuiet),
    true
  );
  assert.equal(
    await page.evaluate(
      () => document.querySelector('#transition section span input') === window.reversedInput
    ),
    true
  );

  // Negative duration completes immediately without waiting.
  await page.evaluate(() => {
    window.renderTrans({ shown: false, ms: -1 });
  });
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => window.samples.at(-1).phase), 'absent');
  assert.equal(await page.locator('#transition section span input').count(), 0);

  // Unmounting during an active exit cancels the pending timer with zero late callbacks.
  await page.evaluate(() => {
    window.renderTrans({ shown: true, ms: 200 });
  });
  await page.clock.runFor(250);
  await page.clock.runFor(32);
  const countBeforeUnmount = await page.evaluate(() => {
    window.renderTrans({ shown: false, ms: 200 });
    const count = window.samples.length;
    window.unmountTrans();
    window.unmountQuiet();
    return count;
  });
  await page.clock.runFor(500);
  assert.equal(await page.evaluate(() => window.samples.length), countBeforeUnmount);
  assert.deepEqual(errors, []);
});

test('native React presence supports state/action commits, Context inputs, immediate mode, cleanup ordering, and keyed remounts', async (t) => {
  const { emitReact, trap } = await loadTrappedReactTarget();
  const immediate = await authored(t, immediateSource, 'ImmediateBox');
  const contextBox = await authored(t, contextStateSource, 'ContextBox');
  const beforeTrap = trap.calls;
  const content = await bundleGenerated({
    ImmediateBox: emitReact(immediate),
    ContextBox: emitReact(contextBox),
  });
  assert.equal(trap.calls, beforeTrap);

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));

  await page.clock.install();
  await page.setContent(
    '<style>section{display:block;width:120px;height:40px}</style><div id="imm"></div><div id="ctx"></div>'
  );
  await page.addScriptTag({ content });

  await page.evaluate(() => {
    const { createElement: h, createRoot, flushSync, ImmediateBox, ContextBox } = window.harness;
    const immRoot = createRoot(document.getElementById('imm'));
    const ctxRoot = createRoot(document.getElementById('ctx'));
    window.ended = [];
    window.immRef = { current: null };
    window.ctxRef = { current: null };
    window.openProvider = ContextBox.OPEN.createProvider(true);
    window.renderImm = (key = 'a') =>
      flushSync(() =>
        immRoot.render(
          h(ImmediateBox.ImmediateBox, {
            key,
            ref: window.immRef,
            onEnded: (msg) => window.ended.push(msg),
          })
        )
      );
    window.unmountImm = () => flushSync(() => immRoot.unmount());
    window.renderCtx = (key = 'a') =>
      flushSync(() =>
        ctxRoot.render(
          h(
            ContextBox.OPEN.Provider,
            { value: window.openProvider },
            h(ContextBox.ContextBox, { key, ref: window.ctxRef })
          )
        )
      );
    window.unmountCtx = () => flushSync(() => ctxRoot.unmount());
    window.renderImm('a');
    window.renderCtx('a');
  });

  // Immediate state-driven presence removes children right on commit without delay.
  assert.equal(await page.locator('#imm section i').count(), 1);
  await page.evaluate(() => {
    window.harness.flushSync(() => {
      window.immRef.current.close();
    });
  });
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => window.immRef.current.open), false);
  assert.equal(await page.locator('#imm section i').count(), 0);

  // Unmount runs onUnmounted while $owner is active, then retires the handle.
  const afterUnmountStatus = await page.evaluate(() => {
    const handle = window.immRef.current;
    window.unmountImm();
    return handle.reopen().status;
  });
  assert.deepEqual(await page.evaluate(() => window.ended), ['unmounted']);
  assert.equal(afterUnmountStatus, 'disposed');

  // Context-driven transition + state-driven duration + re-entrant onSample state writes.
  await page.clock.runFor(200);
  await page.clock.runFor(32);
  assert.deepEqual(
    await page.evaluate(() => [window.ctxRef.current.count, window.ctxRef.current.lastPhase]),
    [2, 'present']
  );
  assert.equal(await page.locator('#ctx section i').textContent(), 'present');

  await page.evaluate(() => {
    window.harness.flushSync(() => {
      window.openProvider.publish(false);
    });
  });
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => window.ctxRef.current.lastPhase), 'unmounting');
  assert.equal(await page.locator('#ctx section i').count(), 1);

  // Keyed remount mid-exit retires the old instance's exit wait cleanly.
  const oldHandle = await page.evaluate(() => {
    window.oldCtx = window.ctxRef.current;
    window.openProvider.publish(true);
    window.renderCtx('b');
    return window.oldCtx.setDuration(50).status;
  });
  assert.equal(oldHandle, 'disposed');
  await page.clock.runFor(200);
  await page.clock.runFor(32);
  assert.deepEqual(
    await page.evaluate(() => [window.ctxRef.current.count, window.ctxRef.current.lastPhase]),
    [2, 'present']
  );

  // State-driven duration update via $publishView switches next exit to immediate removal.
  await page.evaluate(() => {
    window.harness.flushSync(() => {
      window.ctxRef.current.setDuration(-1);
    });
  });
  await page.clock.runFor(32);
  assert.equal(await page.evaluate(() => window.ctxRef.current.count), 2);
  await page.evaluate(() => {
    window.harness.flushSync(() => {
      window.openProvider.publish(false);
    });
  });
  await page.clock.runFor(32);
  assert.deepEqual(
    await page.evaluate(() => [window.ctxRef.current.count, window.ctxRef.current.lastPhase]),
    [3, 'absent']
  );
  assert.equal(await page.locator('#ctx section i').count(), 0);

  await page.evaluate(() => window.unmountCtx());
  assert.deepEqual(errors, []);
});

test('negative controls: mutating generated presence gating, layout commit, or early view retirement breaks observed behavior', async (t) => {
  const { emitReact } = await loadTrappedReactTarget();
  const transition = await authored(t, transitionSource, 'TransitionBox');
  const immediate = await authored(t, immediateSource, 'ImmediateBox');

  const realTransition = emitReact(transition);
  const realImmediate = emitReact(immediate);

  // Mutant A: replace $presence.keepsContent(shown) with raw intent `shown`.
  const keepsPattern = /\$presence\.keepsContent\(([^)]+)\)/;
  assert.match(realTransition, keepsPattern);
  const droppedRetention = realTransition.replace(keepsPattern, '$1');

  // Mutant B: drop $geometry.commit($revision); from useLayoutEffect.
  const commitPattern = /\$geometry\.commit\(\$revision\);/;
  assert.match(realTransition, commitPattern);
  const droppedCommit = realTransition.replace(commitPattern, '');

  // Mutant C: drop early useInsertionEffect(() => () => $bindView(null), [$bindView]);
  const earlyRetirePattern = /useInsertionEffect\(\(\) => \(\) => \$bindView\(null\), \[\$bindView\]\);/;
  assert.match(realImmediate, earlyRetirePattern);
  const droppedEarlyRetire = realImmediate.replace(earlyRetirePattern, '');

  const content = await bundleGenerated({
    RealTrans: realTransition,
    DroppedRetention: droppedRetention,
    DroppedCommit: droppedCommit,
    RealImm: realImmediate,
    DroppedEarlyRetire: droppedEarlyRetire,
  });

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  t.after(() => page.close());

  await page.clock.install();
  await page.setContent(
    '<style>section{display:block;width:120px;height:40px}</style><div id="a"></div><div id="b"></div><div id="c"></div><div id="d"></div><div id="e"></div>'
  );
  await page.addScriptTag({ content });

  const results = await page.evaluate(() => {
    const {
      createElement: h,
      createRoot,
      flushSync,
      RealTrans,
      DroppedRetention,
      DroppedCommit,
      RealImm,
      DroppedEarlyRetire,
    } = window.harness;

    const runTrans = (id, Comp) => {
      const host = document.getElementById(id);
      const root = createRoot(host);
      const samples = [];
      flushSync(() =>
        root.render(h(Comp, { shown: true, ms: 200, onSampled: (s) => samples.push(s.phase) }, h('input')))
      );
      flushSync(() =>
        root.render(h(Comp, { shown: false, ms: 200, onSampled: (s) => samples.push(s.phase) }, h('input')))
      );
      const retainedDuringExit = host.querySelectorAll('input').length;
      return { root, host, samples, retainedDuringExit };
    };

    const realT = runTrans('a', RealTrans.TransitionBox);
    const mutA = runTrans('b', DroppedRetention.TransitionBox);
    const mutB = runTrans('c', DroppedCommit.TransitionBox);

    const runImm = (id, Comp) => {
      const host = document.getElementById(id);
      const root = createRoot(host);
      const ended = [];
      flushSync(() => root.render(h(Comp, { onEnded: (msg) => ended.push(msg) })));
      flushSync(() => root.unmount());
      return ended;
    };

    const realI = runImm('d', RealImm.ImmediateBox);
    const mutC = runImm('e', DroppedEarlyRetire.ImmediateBox);

    window.mutCleanup = () => {
      flushSync(() => realT.root.unmount());
      flushSync(() => mutA.root.unmount());
      flushSync(() => mutB.root.unmount());
    };
    return {
      realRetained: realT.retainedDuringExit,
      mutARetained: mutA.retainedDuringExit,
      realSamples: realT.samples,
      mutBSamples: mutB.samples,
      realCleanup: realI,
      mutCCleanup: mutC,
    };
  });

  // Positive vs negative controls:
  assert.equal(results.realRetained, 1, 'Real output retains children during exit');
  assert.equal(results.mutARetained, 0, 'Dropping keepsContent loses exit retention');
  assert.deepEqual(results.realSamples, ['mounting', 'unmounting']);
  assert.deepEqual(results.mutBSamples, [], 'Dropping layout commit suppresses presence samples');
  assert.deepEqual(results.realCleanup, ['unmounted']);
  assert.deepEqual(
    results.mutCCleanup,
    [],
    'Dropping early useInsertionEffect teardown lets $owner release before onUnmounted runs'
  );

  await page.evaluate(() => window.mutCleanup());
});
