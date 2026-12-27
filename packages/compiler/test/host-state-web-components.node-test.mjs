import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import {
  authoredCreatedSource,
  authoredSource,
  authoredTransitionSource,
} from './fixtures/authoring-source.mjs';
import { assertTransitionTaskLifetime } from './fixtures/authored-transition-task-host.mjs';
import { numberBits } from '@proto.ui/compiler/ir';
import { assertOrderedLedger } from './fixtures/ordered-ledger-host.mjs';

const fixtureSource = {
  file: 'packages/compiler/test/host-state-web-components.node-test.mjs',
  start: 0,
  end: 0,
};
const bind = (id, type, name = id) => ({ id, name, type, source: fixtureSource });
const lit = (value) => ({ kind: 'lit', value });
const num = (n) => lit({ kind: 'number', bits: numberBits(n) });
const txt = (value) => lit({ kind: 'text', value });
const toks = (...values) => lit({ kind: 'tokens', values });
const beh = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  params,
  body,
  dependencies,
});
const ret = (value) =>
  value
    ? { kind: 'return', value, source: fixtureSource }
    : { kind: 'return', source: fixtureSource };

function controlledSelection() {
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source: fixtureSource,
    },
    version: 6,
    id: 'selection-control',
    name: 'SelectionControl',
    source: fixtureSource,
    types: [],
    keys: [],
    externs: [],
    components: [],
    consumes: [],
    provides: [],
    capabilities: [],
    tasks: [],
    created: [],
    signals: [bind('requested', 'text')],
    actions: [],
    projections: [],
    props: [
      bind('controlled', 'bool'),
      bind('accepted', 'text'),
      bind('candidate', 'text'),
      bind('initial', 'text'),
      bind('disabled', 'bool'),
      bind('prefix', 'text'),
    ],
    fields: [],
    behaviors: [
      beh('label', 'text', 'pure', ['accepted'], [ret({ kind: 'prop', id: 'accepted' })]),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      source: fixtureSource,
      children: [{ kind: 'text', value: 'label', source: fixtureSource }],
    },
  };
}

function orderedSignalLedger() {
  const counted = {
    kind: 'set',
    target: 'count',
    source: fixtureSource,
    value: {
      kind: 'bin',
      op: 'add',
      left: { kind: 'call', fn: 'currentCount', args: [] },
      right: num(1),
    },
  };
  const emitChanged = (value) => ({
    kind: 'emit',
    target: 'changed',
    value,
    source: fixtureSource,
  });
  const applyBody = (withAudit) => [
    { kind: 'set', target: 'value', value: { kind: 'prop', id: 'next' }, source: fixtureSource },
    counted,
    {
      kind: 'if',
      source: fixtureSource,
      test: {
        kind: 'bin',
        op: 'eq',
        operandType: 'text',
        left: { kind: 'prop', id: 'next' },
        right: { kind: 'prop', id: 'allowed' },
      },
      then: [
        emitChanged({ kind: 'call', fn: 'currentValue', args: [] }),
        ...(withAudit
          ? [
              {
                kind: 'emit',
                target: 'audit',
                value: { kind: 'state', id: 'count' },
                source: fixtureSource,
              },
            ]
          : []),
      ],
      else: [{ kind: 'fail', reason: 'not-allowed', source: fixtureSource }],
    },
  ];
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source: fixtureSource,
    },
    version: 6,
    id: 'settled-ledger',
    name: 'Ledger',
    source: fixtureSource,
    types: [],
    keys: [],
    externs: [],
    components: [],
    consumes: [],
    provides: [],
    capabilities: [],
    // The settled action belongs to the Root Surface; the native child keeps its
    // own disabled/style projection rather than standing in for that surface.
    connections: [{ event: 'press.commit', fn: 'guarded', source: fixtureSource }],
    tasks: [],
    created: [],
    props: [
      bind('allowed', 'text'),
      bind('next', 'text'),
      bind('locked', 'bool'),
      bind('initial', 'text'),
    ],
    fields: [
      { kind: 'state', binding: bind('value', 'text'), init: 'initialValue' },
      { kind: 'state', binding: bind('count', 'number'), init: 'zero' },
      { kind: 'state', binding: bind('shadow', 'text'), init: 'emptyShadow' },
      { kind: 'state', binding: bind('tone', 'tokens'), init: 'idleTone' },
    ],
    signals: [bind('changed', 'text'), bind('audit', 'number')],
    projections: [
      { name: 'value', fn: 'currentValue' },
      { name: 'count', fn: 'currentCount' },
    ],
    actions: [
      { name: 'apply', fn: 'apply' },
      { name: 'bump', fn: 'bump' },
      { name: 'reset', fn: 'reset' },
      { name: 'silent', fn: 'silent' },
      { name: 'guarded', fn: 'guarded' },
      { name: 'rename', fn: 'rename' },
      { name: 'ordered', fn: 'ordered' },
    ],
    behaviors: [
      beh('idleTone', 'tokens', 'init', [], [ret(toks('ledger', 'ledger-idle'))]),
      beh('currentTone', 'tokens', 'pure', ['tone'], [ret({ kind: 'state', id: 'tone' })]),
      beh(
        'rename',
        'unit',
        'action',
        [],
        [
          {
            kind: 'set',
            target: 'value',
            value: { kind: 'ref', id: 'label' },
            source: fixtureSource,
          },
          {
            kind: 'set',
            target: 'tone',
            value: toks('ledger', 'ledger-renamed'),
            source: fixtureSource,
          },
        ],
        [bind('label', 'text')]
      ),
      beh('initialValue', 'text', 'init', ['initial'], [ret({ kind: 'prop', id: 'initial' })]),
      beh('zero', 'number', 'init', [], [ret(num(0))]),
      beh('emptyShadow', 'text', 'init', [], [ret(txt(''))]),
      beh('currentValue', 'text', 'pure', ['value'], [ret({ kind: 'state', id: 'value' })]),
      beh('currentCount', 'number', 'pure', ['count'], [ret({ kind: 'state', id: 'count' })]),
      beh('isLocked', 'bool', 'pure', ['locked'], [ret({ kind: 'prop', id: 'locked' })]),
      beh('apply', 'unit', 'action', ['next', 'allowed', 'value', 'count'], applyBody(false)),
      beh('ordered', 'unit', 'action', ['next', 'allowed', 'value', 'count'], applyBody(true)),
      beh(
        'note',
        'unit',
        'action',
        ['count'],
        [
          {
            kind: 'set',
            target: 'shadow',
            value: { kind: 'ref', id: 'noted' },
            source: fixtureSource,
          },
          counted,
        ],
        [bind('noted', 'text')]
      ),
      beh(
        'bump',
        'unit',
        'action',
        ['next', 'count', 'shadow'],
        [
          {
            kind: 'call',
            fn: 'note',
            effect: 'invoke',
            args: [{ kind: 'prop', id: 'next' }],
            source: fixtureSource,
          },
          emitChanged({ kind: 'state', id: 'shadow' }),
        ]
      ),
      beh(
        'reset',
        'unit',
        'action',
        [],
        [
          { kind: 'set', target: 'value', value: txt('never'), source: fixtureSource },
          { kind: 'fail', reason: 'never', source: fixtureSource },
        ]
      ),
      beh('silent', 'unit', 'action', ['count'], [counted]),
      beh(
        'guarded',
        'unit',
        'action',
        ['locked', 'next'],
        [
          {
            kind: 'if',
            source: fixtureSource,
            test: { kind: 'call', fn: 'isLocked', args: [] },
            then: [ret()],
            else: [
              {
                kind: 'set',
                target: 'value',
                value: { kind: 'prop', id: 'next' },
                source: fixtureSource,
              },
              emitChanged({ kind: 'prop', id: 'next' }),
            ],
          },
        ]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      source: fixtureSource,
      style: 'currentTone',
      disabled: 'isLocked',
      children: [{ kind: 'text', value: 'currentValue', source: fixtureSource }],
    },
  };
}

const compiler = fileURLToPath(new URL('../', import.meta.url));
const trace = JSON.parse(
  await readFile(new URL('./fixtures/ledger-trace.json', import.meta.url), 'utf8')
);

test('Web Components print resolved segments on private fields and observe the shared ledger trace', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-host-state-web-components-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const linked = path.join(directory, 'node_modules/@proto.ui/compiler');
  await mkdir(path.dirname(linked), { recursive: true });
  await symlink(compiler, linked, 'dir');
  const ledger = emitWebComponents(orderedSignalLedger());
  // A custom element class with private state and no framework at all.
  assert.match(ledger, /class Ledger extends HTMLElement/);
  assert.doesNotMatch(
    ledger,
    /FieldStore|FieldDraft|SignalQueue|support\/owned-tasks|from "react"|from "vue"|support\/react/
  );
  await writeFile(path.join(directory, 'Ledger.ts'), ledger);
  // The authored Toggle prints and type-checks too.
  const toggle = authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle');
  await writeFile(path.join(directory, 'ControlledToggle.ts'), emitWebComponents(toggle.component));
  const reflectBadge = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url)),
      'compile',
      fileURLToPath(
        new URL('../../../internal/compiler/examples/readonly-badge.proto.ts.txt', import.meta.url)
      ),
      '--target',
      'web-components',
      '--name',
      'Reflect',
      '--out',
      path.join(directory, 'AuthoringBadge.ts'),
    ],
    { encoding: 'utf8' }
  );
  assert.equal(reflectBadge.status, 0, reflectBadge.stderr);
  const created = authoredCreatedSource();
  assert.equal(created.status, 'produced', JSON.stringify(created.diagnostics));
  await writeFile(
    path.join(directory, 'SynchronousCreated.ts'),
    emitWebComponents(created.component)
  );
  const transition = authoredTransitionSource();
  assert.equal(transition.status, 'produced', JSON.stringify(transition.diagnostics));
  await writeFile(
    path.join(directory, 'AuthoringTransition.ts'),
    emitWebComponents(transition.component, {
      bindings: {
        'fixture.transition-timer': { module: './transition-timer', export: 'waitTransitionTimer' },
      },
    })
  );
  for (const [source, destination] of [
    ['web-components/transition-client.ts.in', 'transition-client.ts'],
    ['react/transition-timer.ts.in', 'transition-timer.ts'],
  ]) {
    await copyFile(
      new URL(`./consumers/${source}`, import.meta.url),
      path.join(directory, destination)
    );
  }
  // An element shares its namespace with the platform. `prefix` is already a
  // member of every Element, so a prop of that name is refused, not overwritten.
  assert.throws(
    () => emitWebComponents(controlledSelection()),
    (error) => error.code === 'host-name' && /cannot expose "prefix"/.test(error.message)
  );
  const app = path.join(directory, 'host-state.ts');
  await copyFile(new URL('./consumers/web-components/host-state.ts.in', import.meta.url), app);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([app, path.join(directory, 'ControlledToggle.ts')], {
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: [],
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
    })
  );
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );
  const bundle = await build({
    entryPoints: [app],
    bundle: true,
    write: false,
    metafile: true,
    define: { LEDGER_PROPS: JSON.stringify(trace.props) },
  });
  // Nothing of a framework is bundled.
  assert.deepEqual(
    Object.keys(bundle.metafile.inputs).filter((input) =>
      /[\\/](react(-dom)?|vue|@vue)[\\/]/.test(input)
    ),
    []
  );
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'warning' || message.type() === 'error') errors.push(message.text());
  });
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const seen = [];
  for (const [kind, argument, extra] of trace.steps) {
    seen.push(
      await page.evaluate(
        ([kind, argument, extra]) => {
          const ledger = window.ledgerTrace;
          if (kind === 'props') return ledger.props(argument);
          if (kind === 'reenter') return ledger.reenter();
          if (kind === 'call') return ledger.call(argument, extra);
          return kind === 'click' ? ledger.click() : ledger.snapshot();
        },
        [kind, argument, extra]
      )
    );
  }
  assert.deepEqual(JSON.parse(JSON.stringify(seen)), trace.expected);
  assert.deepEqual(errors, []);
  await t.test('ordered signals observe committed state before a queued reentry', () =>
    assertOrderedLedger(page)
  );
  await t.test('Web Components run authored creation actions in order per owner', async () => {
    const actual = await page.evaluate(() => window.ledgerTrace.creationActions());
    const events = (seed) => [
      { before: seed, after: 'ready', phase: 'ready', view: seed },
      { before: 'ready', after: 'settled', phase: 'settled', view: seed },
    ];
    const first = { phase: 'settled', view: 'settled', events: events('first input') };
    assert.deepEqual(actual, {
      first,
      moved: first,
      reconnected: {
        phase: 'settled',
        view: 'settled',
        events: [...first.events, ...events('replacement input')],
      },
    });
    assert.deepEqual(errors, []);
  });
  await t.test('CLI-generated Web Components keep typed inputs across native upgrade', async () => {
    const { detachedOwn, first, later } = await page.evaluate(() =>
      window.ledgerTrace.propertyUpgrade()
    );
    assert.equal(detachedOwn, false);
    assert.deepEqual(first, [
      { own: false, text: 'before definition', color: 'red' },
      { own: false, text: 'before explicit upgrade', color: '' },
      { own: false, text: 'after definition', color: 'red' },
      { own: false, text: 'before accessor upgrade', color: '' },
    ]);
    assert.deepEqual(later, [
      { own: false, text: 'updated after definition', color: 'red' },
      { own: false, text: 'updated after explicit upgrade', color: '' },
      { own: false, text: 'updated control', color: 'red' },
      { own: false, text: 'updated after accessor upgrade', color: '' },
    ]);
    assert.deepEqual(errors, []);
  });
  assert.deepEqual(errors, []);

  await t.test('the authored Toggle bubbles outward signals without undoing a commit', async () => {
    assert.deepEqual(await page.evaluate(() => window.ledgerTrace.toggleDelegation()), {
      action: 'committed',
      active: true,
      text: 'On',
      events: [
        { active: true, committed: true },
        {
          owner: true,
          active: true,
          bubbles: true,
          cancelable: true,
          composed: false,
          defaultPrevented: true,
        },
      ],
    });
    assert.deepEqual(errors, []);
  });

  await t.test(
    'adopted elements build fresh views in the current document and retain moved views',
    async () => {
      assert.deepEqual(await page.evaluate(() => window.ledgerTrace.toggleAdoption()), {
        initial: { button: true, text: true },
        moved: { same: true, text: 'On' },
        rebuilt: { fresh: true, button: true, text: true, active: false },
        changes: [true, true],
        events: [true, true],
        reconnected: { button: true, text: true, label: 'On' },
      });
      assert.deepEqual(errors, []);
    }
  );

  await t.test(
    'Web Components retain a synchronous move and retire only the current disconnect',
    async () => {
      assert.deepEqual(await page.evaluate(() => window.ledgerTrace.toggleLifetime()), {
        staleConnection: { rendered: false, paints: [] },
        beforeFirstConnection: true,
        firstConnection: {
          action: 'committed',
          active: true,
          connections: [false, true],
          paints: [true],
        },
        moved: { active: true, sameButton: true, changes: [true] },
        checkpointAction: 'committed',
        retiredAction: 'disposed',
        retiredActive: 'disposed',
        retiredChanges: [true, false],
        detachedPatches: 0,
        reconnected: { active: true, newButton: true },
        active: false,
        controlledReconnect: true,
        changes: [true, false, false],
      });
      assert.deepEqual(errors, []);
    }
  );

  await t.test('a same-turn move retains one pending Web Components patch', async () => {
    const observed = await page.evaluate(() => window.ledgerTrace.moveWithPendingPatch());
    assert.deepEqual(observed.beforePatch, {
      label: 'after',
      text: 'before',
      patches: ['before'],
    });
    assert.deepEqual(observed.afterPatch, {
      text: 'after',
      sameView: true,
      patches: ['before', 'after'],
    });
    assert.deepEqual(errors, []);
  });

  await t.test(
    'Web Components revoke projected reads even without an input read or action lease',
    async () => {
      const actual = await page.evaluate(() => window.ledgerTrace.projectionRetirement());
      assert.ok(actual.before.count > 0);
      assert.equal(actual.before.label, 'working');
      assert.deepEqual(actual.retired, { count: 'disposed', label: 'disposed' });
      assert.deepEqual(actual.reconnected, { count: 0, label: 'reconnected' });
      assert.deepEqual(errors, []);
    }
  );

  await t.test(
    'authored Transition retains and retires task ownership with the element',
    async () => {
      await assertTransitionTaskLifetime(page);
      assert.deepEqual(await page.evaluate(() => window.transitionTrace.starts()[0]), {
        generation: 1,
        phase: 'entering',
        text: 'entering',
        timers: 0,
      });
      const moved = await page.evaluate(async () => {
        const trace = window.transitionTrace;
        trace.enqueueTimer(false);
        await trace.mount(true, 'moving');
        const original = trace.timers().at(-1);
        const sameView = await trace.move();
        return { original, sameView, current: trace.timers().at(-1), view: trace.snapshot() };
      });
      assert.equal(moved.sameView, true);
      assert.deepEqual(moved.current, moved.original);
      assert.equal(moved.original.aborted, false);
      assert.deepEqual(moved.view, { phase: 'entering', generation: 1, text: 'entering' });

      const reconnect = await page.evaluate(async () => {
        const trace = window.transitionTrace;
        const owner = await trace.retireAndReconnect();
        return { owner, timers: trace.timers().slice(-2), view: trace.snapshot() };
      });
      assert.deepEqual(reconnect.owner, {
        retired: { enter: 'disposed', readPhase: 'disposed' },
        connected: true,
        newView: true,
      });
      assert.deepEqual(reconnect.timers[0].reason, { status: 'owner-ended' });
      assert.equal(reconnect.timers[0].generation, reconnect.timers[1].generation);
      assert.equal(reconnect.timers[1].aborted, false);
      assert.deepEqual(reconnect.view, { phase: 'entering', generation: 1, text: 'entering' });
      const settle = async (id) => {
        assert.equal(await page.evaluate((id) => window.transitionTrace.settleTimer(id), id), true);
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
        return page.evaluate(() => window.transitionTrace.snapshot());
      };
      assert.deepEqual(await settle(reconnect.timers[0].id), reconnect.view);
      assert.deepEqual(await settle(reconnect.timers[1].id), {
        phase: 'entered',
        generation: 1,
        text: 'entered',
      });
      assert.deepEqual(errors, []);
    }
  );

  await t.test('an authored creation observes the latest view after reconnecting', async () => {
    const observed = await page.evaluate(() => window.transitionTrace.reconnectBeforeActivation());
    assert.deepEqual(observed, { beforeReconnect: [], afterReconnect: ['red'], colors: ['red'] });
    assert.deepEqual(errors, []);
  });
});
