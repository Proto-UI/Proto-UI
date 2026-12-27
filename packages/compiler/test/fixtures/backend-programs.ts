import assert from 'node:assert/strict';
import { PROTO_TARGETS } from '../../src/ir.ts';
import type {
  Behavior,
  Binding,
  ComponentIR,
  Expr,
  HtmlView,
  SourceSpan,
  Stmt,
  ValueType,
} from '../../src/ir.ts';
import { authoredPairSource } from './authoring-source.mjs';

const source: SourceSpan = {
  file: 'packages/compiler/test/fixtures/backend-programs.ts',
  start: 0,
  end: 0,
};
const bind = (id: string, type: ValueType, name = id): Binding => ({ id, name, type, source });
const text = (value: string): Expr => ({ kind: 'lit', value: { kind: 'text', value } });
const num = (bits: string): Expr => ({ kind: 'lit', value: { kind: 'number', bits } });
const tokens = (...values: string[]): Expr => ({ kind: 'lit', value: { kind: 'tokens', values } });
const ref = (kind: 'prop' | 'state' | 'capture' | 'ref', id: string): Expr => ({ kind, id });
const context = (id: string): Expr => ({ kind: 'context', id });
const call = (fn: string, ...args: Expr[]): Expr => ({ kind: 'call', fn, args });
const bin = (
  op: 'add' | 'mul' | 'concat' | 'eq',
  left: Expr,
  right: Expr,
  operandType?: ValueType
): Expr => ({
  kind: 'bin',
  op,
  left,
  right,
  ...(operandType ? { operandType } : {}),
});
const ret = (value?: Expr): Stmt =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const set = (target: string, value: Expr): Stmt => ({ kind: 'set', target, value, source });
const emit = (target: string, value: Expr): Stmt => ({ kind: 'emit', target, value, source });
const fail = (reason: string): Stmt => ({ kind: 'fail', reason, source });
const beh = (
  id: string,
  type: ValueType,
  phase: Behavior['phase'],
  dependencies: string[],
  body: Stmt[],
  params: Binding[] = []
): Behavior => ({
  binding: bind(id, type),
  phase,
  dependencies,
  body,
  params,
});
const read = (
  id: string,
  type: ValueType,
  deps: string[],
  value: Expr,
  phase: Behavior['phase'] = 'pure'
): Behavior => beh(id, type, phase, deps, [ret(value)]);
const textView = (tag: HtmlView['tag'], value: string): HtmlView => ({
  kind: 'element',
  tag,
  source,
  children: [{ kind: 'text', value, source }],
});

const emptyBase = {
  version: 6 as const,
  rootSurface: {
    resolution: { kind: 'materialized' },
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
  } as const,
  externs: [],
  created: [],
  tasks: [],
  keys: [],
  consumes: [],
  provides: [],
  components: [],
  types: [],
  capabilities: [],
  source,
};

export function readonlyBadge(): ComponentIR {
  return {
    ...emptyBase,
    id: 'delivery-badge',
    name: 'DeliveryBadge',
    props: [bind('connected', 'bool'), bind('caption', 'text')],
    fields: [],
    signals: [],
    actions: [],
    projections: [{ name: 'available', fn: 'availableValue' }],
    behaviors: [
      read('availableValue', 'bool', ['connected'], ref('prop', 'connected')),
      beh(
        'suffix',
        'text',
        'pure',
        [],
        [ret(bin('concat', ref('ref', 'labelArg'), text(' ✓')))],
        [bind('labelArg', 'text')]
      ),
      beh(
        'badgeLabel',
        'text',
        'pure',
        ['connected', 'caption'],
        [
          {
            kind: 'if',
            test: call('availableValue'),
            source,
            then: [ret(call('suffix', ref('prop', 'caption')))],
            else: [ret(text('Offline'))],
          },
        ]
      ),
    ],
    view: textView('span', 'badgeLabel'),
  };
}

// Only the owner supplies new values here. No action, observer or fixed prop
// can incidentally supply mutable storage or an input owner.
export function passiveSelection(): ComponentIR {
  return {
    ...emptyBase,
    id: 'passive-selection',
    name: 'PassiveSelection',
    types: [{ kind: 'presence', value: 'text', source }],
    props: [{ ...bind('selection', 'data:0'), controlMode: 'dynamic' }],
    fields: [{ kind: 'state', binding: bind('accepted', 'text'), init: 'initial' }],
    signals: [bind('request', 'text')],
    controlled: [{ prop: 'selection', local: 'accepted', signal: 'request', source }],
    behaviors: [
      read('initial', 'text', [], text('initial'), 'init'),
      read('label', 'text', ['accepted'], ref('state', 'accepted')),
    ],
    actions: [],
    projections: [],
    view: textView('span', 'label'),
  };
}

export function dynamicSelection(): ComponentIR {
  const passive = passiveSelection();
  return {
    ...passive,
    id: 'dynamic-selection',
    name: 'DynamicSelection',
    projections: [{ name: 'current', fn: 'label' }],
    actions: [
      { name: 'choose', fn: 'choose' },
      { name: 'discard', fn: 'discard' },
    ],
    behaviors: [
      ...passive.behaviors,
      beh(
        'choose',
        'text',
        'action',
        ['accepted'],
        [emit('request', ref('ref', 'candidate')), ret(call('label'))],
        [bind('candidate', 'text')]
      ),
      beh(
        'discard',
        'unit',
        'action',
        [],
        [
          set('accepted', text('unpublished')),
          emit('request', text('unpublished')),
          fail('selection-refused'),
        ]
      ),
    ],
  };
}

export function controlledSelection(): ComponentIR {
  const mode = 'controlled',
    owner = 'accepted',
    local = 'chosen',
    attempts = 'editCount',
    prefix = 'capturedPrefix';
  const actualDeps = [mode, owner, local];
  const actionDeps = [mode, owner, local, 'candidate', 'disabled', attempts];
  return {
    ...emptyBase,
    id: 'selection-control',
    name: 'SelectionControl',
    props: [
      bind(mode, 'bool'),
      bind(owner, 'text'),
      bind('candidate', 'text'),
      bind('initial', 'text'),
      bind('disabled', 'bool'),
      bind('prefix', 'text'),
    ],
    fields: [
      { kind: 'state', binding: bind(local, 'text'), init: 'initialChoice' },
      { kind: 'state', binding: bind(attempts, 'number'), init: 'zero' },
      { kind: 'capture', binding: bind(prefix, 'text'), init: 'initialPrefix' },
    ],
    signals: [bind('requested', 'text')],
    projections: [
      { name: 'selection', fn: 'actual' },
      { name: 'attempts', fn: 'count' },
    ],
    actions: [
      { name: 'choose', fn: 'activate' },
      { name: 'discard', fn: 'rejectSegment' },
    ],
    behaviors: [
      read('initialChoice', 'text', ['initial'], ref('prop', 'initial'), 'init'),
      read('zero', 'number', [], num('0000000000000000'), 'init'),
      read('initialPrefix', 'text', ['prefix'], ref('prop', 'prefix'), 'init'),
      read('locked', 'bool', ['disabled'], ref('prop', 'disabled')),
      read('count', 'number', [attempts], ref('state', attempts)),
      beh('actual', 'text', 'pure', actualDeps, [
        {
          kind: 'if',
          test: ref('prop', mode),
          then: [ret(ref('prop', owner))],
          else: [ret(ref('state', local))],
          source,
        },
      ]),
      beh(
        'decorate',
        'text',
        'pure',
        [prefix],
        [ret(bin('concat', ref('capture', prefix), ref('ref', 'selectionArg')))],
        [bind('selectionArg', 'text')]
      ),
      read('label', 'text', [prefix, ...actualDeps], call('decorate', call('actual'))),
      beh(
        'update',
        'unit',
        'action',
        [mode, attempts],
        [
          set(attempts, bin('add', call('count'), num('3ff0000000000000'))),
          {
            kind: 'if',
            test: ref('prop', mode),
            then: [],
            else: [set(local, ref('ref', 'nextArg'))],
            source,
          },
          emit('requested', ref('ref', 'nextArg')),
          ret(),
        ],
        [bind('nextArg', 'text')]
      ),
      beh('activate', 'unit', 'action', actionDeps, [
        {
          kind: 'if',
          test: call('locked'),
          source,
          then: [ret()],
          else: [
            {
              kind: 'call',
              fn: 'update',
              args: [ref('prop', 'candidate')],
              effect: 'invoke',
              source,
            },
            ret(),
          ],
        },
      ]),
      beh(
        'rejectSegment',
        'unit',
        'action',
        [attempts],
        [
          set(local, text('unpublished')),
          set(attempts, num('4022000000000000')),
          emit('requested', text('unpublished')),
          fail('selection-refused'),
        ]
      ),
    ],
    view: { ...textView('button', 'label'), disabled: 'locked', activate: 'activate' },
  };
}

export function settledLedger(): ComponentIR {
  const one = num('3ff0000000000000');
  const counted = set('count', bin('add', call('currentCount'), one));
  return {
    ...emptyBase,
    id: 'settled-ledger',
    name: 'Ledger',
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
    signals: [bind('changed', 'text')],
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
    ],
    behaviors: [
      read('idleTone', 'tokens', [], tokens('ledger', 'ledger-idle'), 'init'),
      read('currentTone', 'tokens', ['tone'], ref('state', 'tone')),
      beh(
        'rename',
        'unit',
        'action',
        [],
        [set('value', ref('ref', 'label')), set('tone', tokens('ledger', 'ledger-renamed')), ret()],
        [bind('label', 'text')]
      ),
      read('initialValue', 'text', ['initial'], ref('prop', 'initial'), 'init'),
      read('zero', 'number', [], num('0000000000000000'), 'init'),
      read('emptyShadow', 'text', [], text(''), 'init'),
      read('currentValue', 'text', ['value'], ref('state', 'value')),
      read('currentCount', 'number', ['count'], ref('state', 'count')),
      read('isLocked', 'bool', ['locked'], ref('prop', 'locked')),
      beh(
        'apply',
        'unit',
        'action',
        ['next', 'allowed', 'value', 'count'],
        [
          set('value', ref('prop', 'next')),
          counted,
          {
            kind: 'if',
            test: bin('eq', ref('prop', 'next'), ref('prop', 'allowed'), 'text'),
            source,
            then: [emit('changed', call('currentValue')), ret()],
            else: [fail('not-allowed')],
          },
        ]
      ),
      beh(
        'note',
        'unit',
        'action',
        ['count'],
        [set('shadow', ref('ref', 'noted')), counted, ret()],
        [bind('noted', 'text')]
      ),
      beh(
        'bump',
        'unit',
        'action',
        ['next', 'count', 'shadow'],
        [
          { kind: 'call', fn: 'note', args: [ref('prop', 'next')], effect: 'invoke', source },
          emit('changed', ref('state', 'shadow')),
          ret(),
        ]
      ),
      beh('reset', 'unit', 'action', [], [set('value', text('never')), fail('never')]),
      beh('silent', 'unit', 'action', ['count'], [counted, ret()]),
      beh(
        'guarded',
        'unit',
        'action',
        ['locked', 'next'],
        [
          {
            kind: 'if',
            test: call('isLocked'),
            source,
            then: [ret()],
            else: [set('value', ref('prop', 'next')), emit('changed', ref('prop', 'next')), ret()],
          },
        ]
      ),
    ],
    view: {
      ...textView('button', 'currentValue'),
      style: 'currentTone',
      disabled: 'isLocked',
      activate: 'guarded',
    },
  };
}

export function orderedSignalLedger(): ComponentIR {
  const ledger = settledLedger();
  const ordered = beh(
    'ordered',
    'unit',
    'action',
    ['next', 'allowed', 'value', 'count'],
    [
      set('value', ref('prop', 'next')),
      set('count', bin('add', call('currentCount'), num('3ff0000000000000'))),
      {
        kind: 'if',
        test: bin('eq', ref('prop', 'next'), ref('prop', 'allowed'), 'text'),
        source,
        then: [emit('changed', call('currentValue')), emit('audit', ref('state', 'count')), ret()],
        else: [fail('not-allowed')],
      },
    ]
  );
  return {
    ...ledger,
    signals: [...ledger.signals, bind('audit', 'number')],
    actions: [...ledger.actions, { name: 'ordered', fn: 'ordered' }],
    behaviors: [...ledger.behaviors, ordered],
  };
}

export function localCounter(): ComponentIR {
  return {
    ...emptyBase,
    id: 'local-counter',
    name: 'LocalCounter',
    props: [
      { ...bind('initial', 'number'), default: { kind: 'number', bits: '0000000000000000' } },
    ],
    fields: [{ kind: 'state', binding: bind('count', 'number'), init: 'initialCount' }],
    signals: [],
    projections: [{ name: 'count', fn: 'currentCount' }],
    actions: [{ name: 'increment', fn: 'increment' }],
    view: { kind: 'element', tag: 'span', children: [], source },
    behaviors: [
      read('initialCount', 'number', ['initial'], ref('prop', 'initial'), 'init'),
      read('currentCount', 'number', ['count'], ref('state', 'count')),
      beh(
        'increment',
        'unit',
        'action',
        ['count'],
        [set('count', bin('add', ref('state', 'count'), num('3ff0000000000000'))), ret()]
      ),
    ],
  };
}

export function contextReader(): ComponentIR {
  const key = bind('levelKey', 'text', 'LEVEL'),
    level = bind('level', 'text');
  return {
    ...emptyBase,
    id: 'context-reader',
    name: 'ContextReader',
    props: [],
    fields: [],
    signals: [],
    projections: [],
    actions: [],
    keys: [{ binding: key, debugName: 'level', exportName: 'LEVEL' }],
    consumes: [{ key: key.id, binding: level }],
    behaviors: [read('visibleLevel', 'text', [level.id], context(level.id))],
    view: textView('span', 'visibleLevel'),
  };
}

export function contextProvider(): ComponentIR {
  const key = bind('levelKey', 'text', 'LEVEL'),
    value = bind('value', 'text');
  return {
    ...emptyBase,
    id: 'context-provider',
    name: 'ContextProvider',
    props: [value],
    fields: [],
    signals: [],
    projections: [],
    actions: [],
    keys: [{ binding: key, debugName: 'level', exportName: 'LEVEL' }],
    provides: [{ key: key.id, fn: 'providedLevel', source }],
    behaviors: [read('providedLevel', 'text', [value.id], ref('prop', value.id))],
    view: { kind: 'slot', source },
  };
}

export function lifecycleCounter(): ComponentIR {
  return {
    ...emptyBase,
    id: 'lifecycle-counter',
    name: 'LifecycleCounter',
    props: [],
    fields: [{ kind: 'state', binding: bind('count', 'text'), init: 'initialCount' }],
    signals: [bind('ended', 'text')],
    projections: [{ name: 'count', fn: 'currentCount' }],
    actions: [],
    created: ['created'],
    unmounted: ['unmounted'],
    view: textView('span', 'currentCount'),
    behaviors: [
      read('initialCount', 'text', [], text('initial'), 'init'),
      read('currentCount', 'text', ['count'], ref('state', 'count')),
      beh('created', 'unit', 'action', ['count'], [set('count', text('mounted')), ret()]),
      beh('unmounted', 'unit', 'action', [], [emit('ended', text('ended')), ret()]),
    ],
  };
}

export function nativeTaskCounter(): ComponentIR {
  return {
    ...emptyBase,
    id: 'native-task-counter',
    name: 'NativeTaskCounter',
    types: [
      { kind: 'text-literal', value: 'invalid-duration', source },
      { kind: 'record', fields: [{ name: 'value', type: 'number', source }], source },
      { kind: 'record', fields: [{ name: 'error', type: 'data:0', source }], source },
      {
        kind: 'tagged',
        discriminant: 'kind',
        cases: [
          { tag: 'ok', payload: 'data:1', source },
          { tag: 'err', payload: 'data:2', source },
        ],
        source,
      },
    ],
    props: [],
    fields: [{ kind: 'state', binding: bind('status', 'text'), init: 'initialStatus' }],
    signals: [bind('finished', 'text')],
    projections: [{ name: 'status', fn: 'currentStatus' }],
    actions: [{ name: 'begin', fn: 'begin' }],
    tasks: [{ fn: 'load', policy: 'latest', lifetime: 'view', source }],
    externs: [
      {
        intrinsic: 'delay',
        binding: bind('delay', 'data:3'),
        name: 'native.delay',
        params: [bind('milliseconds', 'number')],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: PROTO_TARGETS,
      },
    ],
    view: {
      kind: 'element',
      tag: 'button',
      activate: 'begin',
      children: [{ kind: 'text', value: 'currentStatus', source }],
      source,
    },
    behaviors: [
      read('initialStatus', 'text', [], text('idle'), 'init'),
      read('currentStatus', 'text', ['status'], ref('state', 'status')),
      beh(
        'begin',
        'unit',
        'action',
        [],
        [
          {
            kind: 'call',
            fn: 'load',
            effect: 'start',
            args: [],
            source,
          },
          ret(),
        ]
      ),
      beh(
        'load',
        'unit',
        'task',
        ['status'],
        [
          {
            kind: 'await',
            extern: 'delay',
            args: [num('0000000000000000')],
            source,
          },
          set('status', text('done')),
          emit('finished', text('done')),
          ret(),
        ]
      ),
    ],
  };
}

export function nativeTaskResult(): ComponentIR {
  const ir = nativeTaskCounter();
  ir.id = 'native-task-result';
  ir.name = 'NativeTaskResult';
  ir.signals = [bind('finished', 'number')];
  const begin = ir.behaviors.find((fn) => fn.binding.id === 'begin')!,
    load = ir.behaviors.find((fn) => fn.binding.id === 'load')!;
  begin.body = [
    {
      kind: 'call',
      fn: 'load',
      effect: 'start',
      args: [num('401c000000000000')],
      source,
    },
    ret(),
  ];
  load.binding = bind('load', 'number');
  load.params = [bind('amount', 'number')];
  load.body = [
    {
      kind: 'await',
      extern: 'delay',
      args: [num('0000000000000000')],
      source,
    },
    set('status', text('done')),
    emit('finished', ref('ref', 'amount')),
    ret(ref('ref', 'amount')),
  ];
  return ir;
}

export function nativeTaskMultiAwait(): ComponentIR {
  const ir = nativeTaskResult();
  ir.id = 'native-task-multi-await';
  ir.name = 'NativeTaskMultiAwait';
  const load = ir.behaviors.find((fn) => fn.binding.id === 'load')!,
    firstAwait = load.body[0]!;
  load.body = [
    firstAwait,
    set('status', text('first')),
    emit('finished', num('401c000000000000')),
    { ...firstAwait },
    set('status', text('done')),
    emit('finished', num('4020000000000000')),
    ret(num('4020000000000000')),
  ];
  return ir;
}

export function latchedVersion(): ComponentIR {
  const counter = localCounter();
  return {
    ...counter,
    id: 'latched-version',
    name: 'LatchedVersion',
    actions: [{ name: 'verify', fn: 'verify' }],
    behaviors: [
      ...counter.behaviors.filter((fn) => fn.binding.id !== 'increment'),
      beh(
        'verify',
        'unit',
        'action',
        ['count'],
        [
          {
            kind: 'if',
            test: bin('eq', ref('state', 'count'), ref('ref', 'expected'), 'number'),
            source,
            then: [ret()],
            else: [fail('stale')],
          },
        ],
        [bind('expected', 'number')]
      ),
    ],
  };
}

export function resumedFailure(): ComponentIR {
  const expected: Expr = { kind: 'context', id: 'expected' };
  return {
    ...emptyBase,
    id: 'failure-reader',
    name: 'FailureReader',
    props: [],
    signals: [],
    keys: [
      {
        binding: bind('documentKey', 'text'),
        debugName: 'expected document',
        exportName: 'EXPECTED_DOCUMENT',
      },
    ],
    consumes: [{ key: 'documentKey', binding: bind('expected', 'text') }],
    externs: [
      {
        binding: bind('readDocument', 'text'),
        name: 'fixture.load-keyed-item',
        params: [bind('fileId', 'text')],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['react', 'gpui'],
      },
    ],
    fields: [
      { kind: 'state', binding: bind('stage', 'text'), init: 'idle' },
      { kind: 'state', binding: bind('accepted', 'number'), init: 'zero' },
    ],
    projections: [
      { name: 'stage', fn: 'label' },
      { name: 'accepted', fn: 'count' },
      { name: 'expected', fn: 'currentDocument' },
    ],
    actions: [
      { name: 'begin', fn: 'begin' },
      { name: 'cancelAndFail', fn: 'cancelAndFail' },
      { name: 'startAndFail', fn: 'startAndFail' },
    ],
    tasks: [{ fn: 'readItem', policy: 'serial', source }],
    behaviors: [
      read('idle', 'text', [], text('idle'), 'init'),
      read('zero', 'number', [], num('0000000000000000'), 'init'),
      read('label', 'text', ['stage'], ref('state', 'stage')),
      read('count', 'number', ['accepted'], ref('state', 'accepted')),
      read('currentDocument', 'text', ['expected'], expected),
      beh(
        'begin',
        'unit',
        'action',
        [],
        [
          { kind: 'call', fn: 'readItem', args: [ref('ref', 'document')], effect: 'start', source },
          ret(),
        ],
        [bind('document', 'text')]
      ),
      beh(
        'cancelAndFail',
        'unit',
        'action',
        [],
        [
          { kind: 'call', fn: 'readItem', args: [], effect: 'cancel', source },
          fail('cancel-refused'),
        ]
      ),
      beh(
        'startAndFail',
        'unit',
        'action',
        [],
        [
          {
            kind: 'call',
            fn: 'readItem',
            args: [ref('ref', 'requestedId')],
            effect: 'start',
            source,
          },
          fail('start-refused'),
        ],
        [bind('requestedId', 'text')]
      ),
      beh(
        'readItem',
        'unit',
        'task',
        ['expected', 'stage', 'accepted'],
        [
          set('stage', bin('concat', text('checking@'), expected)),
          {
            kind: 'await',
            extern: 'readDocument',
            args: [ref('ref', 'id')],
            binding: bind('body', 'text'),
            source,
          },
          set('stage', ref('ref', 'body')),
          set('accepted', bin('add', call('count'), num('3ff0000000000000'))),
          {
            kind: 'if',
            test: bin('eq', call('label'), expected, 'text'),
            source,
            then: [ret()],
            else: [fail('document-changed')],
          },
        ],
        [bind('id', 'text')]
      ),
    ],
    view: textView('span', 'label'),
  };
}

export function directPair() {
  const pairSrc: SourceSpan = {
    file: 'packages/compiler/test/fixtures/direct-pair.mjs',
    start: 0,
    end: 0,
  };
  const authored = authoredPairSource();
  assert.equal(authored.status, 'produced', JSON.stringify(authored.diagnostics));
  const component = authored.component;
  const task = component.behaviors.find(
    (fn: Behavior) => fn.binding.id === component.tasks[0]!.fn
  )!;
  const [firstId, label] = task.params;
  task.body = [
    {
      kind: 'await',
      extern: component.externs[0]!.binding.id,
      args: [{ kind: 'ref', id: firstId!.id }],
      binding: { id: 'firstResult', name: 'firstResult', type: 'text', source: pairSrc },
      source: pairSrc,
    },
    {
      kind: 'await',
      extern: component.externs[0]!.binding.id,
      args: [{ kind: 'lit', value: { kind: 'text', value: 'B' } }],
      binding: { id: 'secondResult', name: 'secondResult', type: 'text', source: pairSrc },
      source: pairSrc,
    },
    {
      kind: 'set',
      target: component.fields[0]!.binding.id,
      value: {
        kind: 'bin',
        op: 'concat',
        left: { kind: 'ref', id: label!.id },
        right: { kind: 'ref', id: 'secondResult' },
      },
      source: pairSrc,
    },
    { kind: 'return', source: pairSrc },
  ];
  return { status: 'produced', inputKind: 'direct-ir', component };
}
