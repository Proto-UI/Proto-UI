import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { numberBits } from '../src/ir.ts';
import { analyzeComponent } from '../src/middle.ts';
import { printFile } from '../src/emit/typescript-ast.ts';
import { lowerLocalModule } from '../src/emit/typescript-local.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';
import { emitReact } from '../src/targets/react.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { loadGenerated as load } from './fixtures/load-generated.mjs';

const require = createRequire(import.meta.url);
const source = { file: 'react-element-activate.proto.ts', start: 0, end: 1 };
const bind = (id, type, name = id) => ({ id, name, type, source });
const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const litBool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const litNum = (value) => ({ kind: 'lit', value: { kind: 'number', bits: numberBits(value) } });
const ref = (kind, id) => ({ kind, id });
const bin = (op, left, right, operandType) => ({
  kind: 'bin',
  op,
  left,
  right,
  ...(operandType ? { operandType } : {}),
});
const ret = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const set = (target, value) => ({ kind: 'set', target, value, source });
const emit = (target, value) => ({ kind: 'emit', target, value, source });
const fail = (reason) => ({ kind: 'fail', reason, source });
const beh = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  dependencies,
  body,
  params,
});
const read = (id, type, dependencies, value, phase = 'pure') =>
  beh(id, type, phase, dependencies, [ret(value)]);

const emptyBase = {
  version: 6,
  source,
  props: [],
  consumes: [],
  provides: [],
  fields: [],
  signals: [],
  capabilities: [],
  tasks: [],
  created: [],
  projections: [],
  actions: [],
  types: [],
  keys: [],
  externs: [],
  components: [],
};

function propSignalActivate() {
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
      source,
    },
    ...emptyBase,
    id: 'prop-signal-activate',
    name: 'PropSignalActivate',
    props: [
      { ...bind('label', 'text'), default: { kind: 'text', value: 'alpha' } },
      { ...bind('locked', 'bool'), default: { kind: 'bool', value: false } },
    ],
    fields: [{ kind: 'state', binding: bind('selected', 'text'), init: 'initialSelected' }],
    signals: [bind('chosen', 'text')],
    behaviors: [
      read('initialSelected', 'text', [], litText('initial'), 'init'),
      read('isLocked', 'bool', ['locked'], ref('prop', 'locked')),
      read('currentSelected', 'text', ['selected'], ref('state', 'selected')),
      read('buttonText', 'text', ['label'], ref('prop', 'label')),
      beh(
        'choose',
        'unit',
        'action',
        ['label'],
        [set('selected', ref('prop', 'label')), emit('chosen', ref('prop', 'label')), ret()]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [
        {
          kind: 'element',
          tag: 'button',
          disabled: 'isLocked',
          activate: 'choose',
          source,
          children: [{ kind: 'text', value: 'buttonText', source }],
        },
        {
          kind: 'element',
          tag: 'span',
          source,
          children: [{ kind: 'text', value: 'currentSelected', source }],
        },
      ],
    },
  };
}

function signalOnlyActivate() {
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
      source,
    },
    ...emptyBase,
    id: 'signal-only-activate',
    name: 'SignalOnlyActivate',
    signals: [bind('ping', 'text')],
    behaviors: [
      read('buttonLabel', 'text', [], litText('Ping')),
      beh('sendPing', 'unit', 'action', [], [emit('ping', litText('pong')), ret()]),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      activate: 'sendPing',
      source,
      children: [{ kind: 'text', value: 'buttonLabel', source }],
    },
  };
}

function transactionalFailActivate() {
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
      source,
    },
    ...emptyBase,
    id: 'transactional-fail-activate',
    name: 'TransactionalFailActivate',
    props: [{ ...bind('reject', 'bool'), default: { kind: 'bool', value: false } }],
    fields: [
      { kind: 'state', binding: bind('status', 'text'), init: 'initialStatus' },
      { kind: 'state', binding: bind('count', 'number'), init: 'initialCount' },
    ],
    signals: [bind('committed', 'text')],
    behaviors: [
      read('initialStatus', 'text', [], litText('start'), 'init'),
      read('initialCount', 'number', [], litNum(0), 'init'),
      read(
        'summary',
        'text',
        ['status', 'count'],
        bin('concat', ref('state', 'status'), {
          kind: 'cond',
          test: bin('eq', ref('state', 'count'), litNum(0), 'number'),
          then: litText(':0'),
          else: litText(':1'),
        })
      ),
      beh(
        'attempt',
        'unit',
        'action',
        ['reject', 'count'],
        [
          set('status', litText('updated')),
          set('count', bin('add', ref('state', 'count'), litNum(1))),
          {
            kind: 'if',
            test: ref('prop', 'reject'),
            then: [fail('refused')],
            else: [emit('committed', litText('updated')), ret()],
            source,
          },
        ]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      activate: 'attempt',
      source,
      children: [{ kind: 'text', value: 'summary', source }],
    },
  };
}

function contextRelayActivate() {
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
      source,
    },
    ...emptyBase,
    id: 'context-relay-activate',
    name: 'ContextRelayActivate',
    keys: [
      { binding: bind('zoneKey', 'text', 'ZONE'), debugName: 'zone', exportName: 'ZONE' },
      { binding: bind('statusKey', 'text', 'STATUS'), debugName: 'status', exportName: 'STATUS' },
    ],
    consumes: [{ key: 'zoneKey', binding: bind('zone', 'text') }],
    provides: [{ key: 'statusKey', fn: 'statusValue', source }],
    fields: [{ kind: 'state', binding: bind('mode', 'text'), init: 'initialMode' }],
    behaviors: [
      read('initialMode', 'text', [], litText('idle'), 'init'),
      read(
        'isLocked',
        'bool',
        ['zone'],
        bin('eq', ref('context', 'zone'), litText('locked'), 'text')
      ),
      read(
        'statusValue',
        'text',
        ['zone', 'mode'],
        bin('concat', bin('concat', ref('context', 'zone'), litText(':')), ref('state', 'mode'))
      ),
      beh(
        'activate',
        'unit',
        'action',
        ['zone'],
        [set('mode', bin('concat', litText('active@'), ref('context', 'zone'))), ret()]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [
        {
          kind: 'element',
          tag: 'button',
          disabled: 'isLocked',
          activate: 'activate',
          source,
          children: [{ kind: 'text', value: 'statusValue', source }],
        },
        { kind: 'slot', source },
      ],
    },
  };
}

function accessibleActivate() {
  return {
    rootSurface: {
      resolution: { kind: 'declared', tag: 'button' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'inline-block',
          vue3: 'inline-block',
          vue2: 'inline-block',
          'web-components': 'inline-block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    ...emptyBase,
    id: 'accessible-activate',
    name: 'AccessibleActivate',
    capabilities: [
      {
        kind: 'accessible',
        meta: { role: 'button' },
        inputs: [
          { name: 'name', fn: 'accName', source },
          { name: 'pressed', fn: 'isPressed', source },
        ],
        callback: 'toggle',
        source,
      },
    ],
    fields: [{ kind: 'state', binding: bind('pressed', 'bool'), init: 'initialPressed' }],
    behaviors: [
      read('initialPressed', 'bool', [], litBool(false), 'init'),
      read('accName', 'text', [], litText('Toggle')),
      read('isPressed', 'bool', ['pressed'], ref('state', 'pressed')),
      read('label', 'text', ['pressed'], {
        kind: 'cond',
        test: ref('state', 'pressed'),
        then: litText('on'),
        else: litText('off'),
      }),
      beh(
        'toggle',
        'unit',
        'action',
        ['pressed'],
        [set('pressed', { kind: 'unary', op: 'not', value: ref('state', 'pressed') }), ret()]
      ),
      beh('childActivate', 'unit', 'action', [], [ret()]),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      activate: 'childActivate',
      source,
      children: [{ kind: 'text', value: 'label', source }],
    },
  };
}

function composedActivate() {
  const leaf = {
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
      source,
    },
    id: 'activate-leaf',
    name: 'ActivateLeaf',
    source,
    props: [],
    consumes: [],
    provides: [],
    fields: [{ kind: 'state', binding: bind('leafLabel', 'text'), init: 'initLeaf' }],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [],
    actions: [],
    behaviors: [
      read('initLeaf', 'text', [], litText('leaf:0'), 'init'),
      read('readLeaf', 'text', ['leafLabel'], ref('state', 'leafLabel')),
      beh('bumpLeaf', 'unit', 'action', [], [set('leafLabel', litText('leaf:1')), ret()]),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      activate: 'bumpLeaf',
      source,
      children: [{ kind: 'text', value: 'readLeaf', source }],
    },
  };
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
      source,
    },
    ...emptyBase,
    id: 'composed-activate',
    name: 'ComposedActivate',
    fields: [{ kind: 'state', binding: bind('parentLabel', 'text'), init: 'initParent' }],
    behaviors: [
      read('initParent', 'text', [], litText('parent:0'), 'init'),
      read('readParent', 'text', ['parentLabel'], ref('state', 'parentLabel')),
      beh('bumpParent', 'unit', 'action', [], [set('parentLabel', litText('parent:1')), ret()]),
      read('leafKey', 'text', [], litText('leaf')),
    ],
    components: [leaf],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [
        {
          kind: 'element',
          tag: 'button',
          activate: 'bumpParent',
          source,
          children: [{ kind: 'text', value: 'readParent', source }],
        },
        { kind: 'child', component: 'activate-leaf', key: 'leafKey', props: [], source },
      ],
    },
  };
}

function valueReturnActivate() {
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
      source,
    },
    ...emptyBase,
    id: 'value-return-activate',
    name: 'ValueReturnActivate',
    fields: [{ kind: 'state', binding: bind('label', 'text'), init: 'initLabel' }],
    behaviors: [
      read('initLabel', 'text', [], litText('before'), 'init'),
      read('readLabel', 'text', ['label'], ref('state', 'label')),
      beh('compute', 'number', 'action', [], [set('label', litText('after')), ret(litNum(42))]),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      activate: 'compute',
      source,
      children: [{ kind: 'text', value: 'readLabel', source }],
    },
  };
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
  assert.ok(statements > 5, 'expected synthetic statements for the lowered React module');
}

function setupDom(t) {
  const window = new Window({ url: 'http://localhost/' });
  const globals = [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'SVGElement',
    'Node',
    'navigator',
  ];
  const previous = new Map(
    globals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  for (const name of globals)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? window : window[name],
    });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  t.after(async () => {
    await window.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  return window;
}

test('element-activate admission is synthetic and fail-closed on React', () => {
  const ir = propSignalActivate();
  const unit = analyzeComponent(ir, 'react');
  assert.equal(unit.bodies.get(ir.id).localOnly, false);

  assert.equal(localModuleBlocker(unit), undefined);

  const composed = composedActivate();
  const composedUnit = analyzeComponent(composed, 'react');
  assert.equal(localModuleBlocker(composedUnit), undefined);

  // Negative controls stay fail-closed.
  const withPreferences = {
    ...propSignalActivate(),
    capabilities: [{ kind: 'preferences', inputs: [], source }],
  };
  assert.equal(
    localModuleBlocker(analyzeComponent(withPreferences, 'react')),
    'preferences without a publisher'
  );

  const withAccessibleCallback = accessibleActivate();
  assert.equal(withAccessibleCallback.capabilities[0].callback, 'toggle');
  assert.equal(withAccessibleCallback.view.activate, 'childActivate');
  assert.notEqual(
    withAccessibleCallback.capabilities[0].callback,
    withAccessibleCallback.view.activate,
    'the Root Surface callback and template child activation have separate owners'
  );
  assert.equal(
    localModuleBlocker(analyzeComponent(withAccessibleCallback, 'react')),
    undefined,
    'the declared button Root Surface and its template child are distinct activation owners'
  );

  const withNativeControl = {
    ...withAccessibleCallback,
    rootSurface: {
      ...withAccessibleCallback.rootSurface,
      resolution: { kind: 'declared', tag: 'input' },
    },
    view: { kind: 'empty', source },
  };
  assert.equal(
    localModuleBlocker(analyzeComponent(withNativeControl, 'react')),
    'accessible on a native control',
    'accessible callbacks remain fail-closed on declared native controls'
  );

  const withSvgChild = propSignalActivate();
  withSvgChild.behaviors.push(read('svgBox', 'text', [], litText('0 0 8 8')));
  withSvgChild.view.children.push({
    kind: 'svg',
    tag: 'svg',
    attributes: [{ name: 'viewBox', fn: 'svgBox', source }],
    children: [],
    source,
  });
  // #2727 admits SVG view nodes in the shared lowering for every TypeScript host; React's
  // native markup for this body matched the legacy emitter's when checked.
  assert.equal(localModuleBlocker(analyzeComponent(withSvgChild, 'react')), undefined);

  const file = lowerLocalModule(unit, reactLocalBinding, {
    identifierExports: true,
  });
  assert.ok(file);
  assertSyntheticTree(file);
  assert.equal(emitReact(ir), printFile(file));
});

test('admitted element-activate React modules typecheck strictly across shapes and profiles', () => {
  const programs = [
    propSignalActivate(),
    signalOnlyActivate(),
    transactionalFailActivate(),
    contextRelayActivate(),
    accessibleActivate(),
    composedActivate(),
    valueReturnActivate(),
  ];
  for (const ir of programs) {
    for (const options of [
      {},
      { minimumReact: '19.2' },
      { trustedHostTypes: true },
      { minimumReact: '19.2', trustedHostTypes: true },
    ]) {
      const output = emitReact(ir, options);
      assert.doesNotMatch(output, /^  [^ ]/m, `${ir.name} should use synthetic TS printer output`);
      typecheckNativeModule(output, 'react');
    }
  }
});

test('element-activate React modules enforce disabled guards, props, signals, and profiles at runtime', async (t) => {
  const window = setupDom(t);
  const React = require('react');
  const { createRoot } = require('react-dom/client');

  for (const options of [{}, { minimumReact: '19.2' }]) {
    const generated = emitReact(propSignalActivate(), options);
    const { PropSignalActivate } = load(generated);
    const host = window.document.createElement('main');
    window.document.body.append(host);
    const root = createRoot(host);
    const events = [];
    const render = (props) =>
      React.act(() => {
        root.render(
          React.createElement(PropSignalActivate, {
            ...props,
            onChosen: (value) => events.push(value),
          })
        );
      });
    try {
      await render({ label: 'alpha', locked: false });
      const button = host.querySelector('button');
      const span = host.querySelector('span');
      assert.equal(button.type, 'button');
      assert.equal(button.textContent, 'alpha');
      assert.equal(span.textContent, 'initial');
      assert.equal(button.disabled, false);

      await React.act(() => {
        button.click();
      });
      assert.equal(span.textContent, 'alpha');
      assert.deepEqual(events, ['alpha']);

      await render({ label: 'beta', locked: true });
      assert.equal(button.disabled, true);
      await React.act(() => {
        button.click();
      });
      assert.equal(span.textContent, 'alpha');
      assert.deepEqual(events, ['alpha']);

      await render({ label: 'gamma', locked: false });
      assert.equal(button.disabled, false);
      await React.act(() => {
        button.click();
      });
      assert.equal(span.textContent, 'gamma');
      assert.deepEqual(events, ['alpha', 'gamma']);
    } finally {
      await React.act(() => {
        root.unmount();
      });
      host.remove();
    }
  }

  const { SignalOnlyActivate } = load(emitReact(signalOnlyActivate()));
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const root = createRoot(host);
  const pings = [];
  try {
    await React.act(() => {
      root.render(
        React.createElement(SignalOnlyActivate, { onPing: (value) => pings.push(value) })
      );
    });
    await React.act(() => {
      host.querySelector('button').click();
    });
    assert.deepEqual(pings, ['pong']);
  } finally {
    await React.act(() => {
      root.unmount();
    });
    host.remove();
  }
});

test('element-activate transactions roll back staged multi-field writes on failure and commit atomically on success', async (t) => {
  const window = setupDom(t);
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const actions = require('@proto.ui/compiler/support/actions');
  const caught = [];
  const outcomes = [];
  const generated = emitReact(transactionalFailActivate());
  const { TransactionalFailActivate } = load(generated, {
    '@proto.ui/compiler/support/actions': {
      ...actions,
      observeNativeAction: (outcome) => {
        outcomes.push(outcome);
        try {
          actions.observeNativeAction(outcome);
        } catch (error) {
          caught.push(error);
        }
      },
    },
  });
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const root = createRoot(host);
  const emitted = [];
  const render = (reject) =>
    React.act(() => {
      root.render(
        React.createElement(TransactionalFailActivate, {
          reject,
          onCommitted: (value) => emitted.push(value),
        })
      );
    });
  try {
    await render(true);
    const button = host.querySelector('button');
    assert.equal(button.textContent, 'start:0');

    await React.act(() => {
      button.click();
    });
    assert.equal(button.textContent, 'start:0');
    assert.deepEqual(emitted, []);
    assert.equal(outcomes.length, 1);
    assert.equal(outcomes[0].status, 'failed');
    assert.equal(outcomes[0].reason, 'refused');
    assert.equal(caught.length, 1);
    assert.ok(caught[0] instanceof actions.ActionFailure);
    assert.equal(caught[0].reason, 'refused');

    await render(false);
    await React.act(() => {
      button.click();
    });
    assert.equal(button.textContent, 'updated:1');
    assert.deepEqual(emitted, ['updated']);
    assert.equal(outcomes.length, 2);
    assert.equal(outcomes[1].status, 'committed');
    assert.equal(caught.length, 1);
  } finally {
    await React.act(() => {
      root.unmount();
    });
    host.remove();
  }
});

test('element-activate reads live Context values and publishes live Context snapshots', async (t) => {
  const window = setupDom(t);
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { ZONE, STATUS, ContextRelayActivate } = load(emitReact(contextRelayActivate()));
  const host = window.document.createElement('main');
  window.document.body.append(host);
  const root = createRoot(host);
  const zone = ZONE.createProvider('west');
  let providedStatus = null;
  function Probe() {
    providedStatus = React.useContext(STATUS);
    return null;
  }
  try {
    await React.act(() => {
      root.render(
        React.createElement(
          ZONE.Provider,
          { value: zone },
          React.createElement(ContextRelayActivate, null, React.createElement(Probe))
        )
      );
    });
    const button = host.querySelector('button');
    assert.equal(button.textContent, 'west:idle');
    assert.equal(providedStatus?.getSnapshot(), 'west:idle');

    // Update Context and click in the same synchronous turn before React re-renders.
    await React.act(() => {
      zone.publish('east');
      button.click();
    });
    assert.equal(button.textContent, 'east:active@east');
    assert.equal(providedStatus?.getSnapshot(), 'east:active@east');

    // Live disabled guard also reads the updated Context value before re-render.
    await React.act(() => {
      zone.publish('locked');
      button.click();
    });
    assert.equal(button.disabled, true);
    assert.equal(button.textContent, 'locked:active@east');
    assert.equal(providedStatus?.getSnapshot(), 'locked:active@east');
  } finally {
    await React.act(() => {
      root.unmount();
    });
    host.remove();
  }
});

test('element-activate composes with admitted accessible roots, keyed leaves, and value-returning actions', async (t) => {
  const window = setupDom(t);
  const React = require('react');
  const { createRoot } = require('react-dom/client');

  const { AccessibleActivate } = load(emitReact(accessibleActivate()));
  const a11yHost = window.document.createElement('main');
  window.document.body.append(a11yHost);
  const a11yRoot = createRoot(a11yHost);
  try {
    await React.act(() => {
      a11yRoot.render(React.createElement(AccessibleActivate));
    });
    const button = a11yHost.querySelector('button');
    assert.equal(button.getAttribute('role'), 'button');
    assert.equal(button.getAttribute('aria-label'), 'Toggle');
    assert.equal(button.getAttribute('aria-pressed'), 'false');
    assert.equal(button.textContent, 'off');

    await React.act(() => {
      button.click();
    });
    assert.equal(button.getAttribute('aria-pressed'), 'true');
    assert.equal(button.textContent, 'on');
  } finally {
    await React.act(() => {
      a11yRoot.unmount();
    });
    a11yHost.remove();
  }

  const { ComposedActivate } = load(emitReact(composedActivate()));
  const compHost = window.document.createElement('main');
  window.document.body.append(compHost);
  const compRoot = createRoot(compHost);
  try {
    await React.act(() => {
      compRoot.render(React.createElement(ComposedActivate));
    });
    const buttons = compHost.querySelectorAll('button');
    assert.equal(buttons.length, 2);
    assert.equal(buttons[0].textContent, 'parent:0');
    assert.equal(buttons[1].textContent, 'leaf:0');

    await React.act(() => {
      buttons[0].click();
    });
    assert.equal(buttons[0].textContent, 'parent:1');
    assert.equal(buttons[1].textContent, 'leaf:0');

    await React.act(() => {
      buttons[1].click();
    });
    assert.equal(buttons[0].textContent, 'parent:1');
    assert.equal(buttons[1].textContent, 'leaf:1');
  } finally {
    await React.act(() => {
      compRoot.unmount();
    });
    compHost.remove();
  }

  const { ValueReturnActivate } = load(emitReact(valueReturnActivate()));
  const valueHost = window.document.createElement('main');
  window.document.body.append(valueHost);
  const valueRoot = createRoot(valueHost);
  try {
    await React.act(() => {
      valueRoot.render(React.createElement(ValueReturnActivate));
    });
    const button = valueHost.querySelector('button');
    assert.equal(button.textContent, 'before');
    await React.act(() => {
      button.click();
    });
    assert.equal(button.textContent, 'after');
  } finally {
    await React.act(() => {
      valueRoot.unmount();
    });
    valueHost.remove();
  }
});
