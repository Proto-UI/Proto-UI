/** Target-local HIR v6 program fixtures for GPUI compiler and consumer tests. */
import assert from 'node:assert/strict';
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
const toks = (...values: string[]): Expr => ({ kind: 'lit', value: { kind: 'tokens', values } });
const ref = (kind: 'prop' | 'state' | 'capture' | 'ref' | 'context', id: string): Expr => ({
  kind,
  id,
});
const call = (fn: string, ...args: Expr[]): Expr => ({ kind: 'call', fn, args });
const bin = (op: 'add' | 'mul' | 'concat' | 'eq', left: Expr, right: Expr): Expr => ({
  kind: 'bin',
  op,
  left,
  right,
});
const ret = (value?: Expr): Stmt =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };
const set = (target: string, value: Expr): Stmt => ({ kind: 'set', target, value, source });
const emit = (target: string, value: Expr): Stmt => ({ kind: 'emit', target, value, source });
const invoke = (fn: string, ...args: Expr[]): Stmt => ({
  kind: 'call',
  fn,
  args,
  effect: 'invoke',
  source,
});
const fail = (reason: string): Stmt => ({ kind: 'fail', reason, source });
const beh = (
  id: string,
  type: ValueType,
  phase: Behavior['phase'],
  dependencies: string[],
  body: Stmt[],
  params: Binding[] = []
): Behavior => ({ binding: bind(id, type), phase, dependencies, body, params });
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
const base = (id: string, name: string) => ({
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
  id,
  name,
  source,
  externs: [],
  created: [],
  tasks: [],
  keys: [],
  consumes: [],
  provides: [],
  components: [],
  types: [],
  capabilities: [],
});

export function readonlyBadge(): ComponentIR {
  return {
    ...base('delivery-badge', 'DeliveryBadge'),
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

export function controlledSelection(): ComponentIR {
  const mode = 'controlled',
    owner = 'accepted',
    local = 'chosen',
    attempts = 'editCount',
    prefix = 'capturedPrefix';
  const actualDeps = [mode, owner, local];
  const actionDeps = [mode, owner, local, 'candidate', 'disabled', attempts];
  return {
    ...base('selection-control', 'SelectionControl'),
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
          source,
          then: [ret(ref('prop', owner))],
          else: [ret(ref('state', local))],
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
            source,
            then: [],
            else: [set(local, ref('ref', 'nextArg'))],
          },
          emit('requested', ref('ref', 'nextArg')),
        ],
        [bind('nextArg', 'text')]
      ),
      beh('activate', 'unit', 'action', actionDeps, [
        {
          kind: 'if',
          test: call('locked'),
          source,
          then: [ret()],
          else: [invoke('update', ref('prop', 'candidate'))],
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
    ...base('settled-ledger', 'Ledger'),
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
    actions: ['apply', 'bump', 'reset', 'silent', 'guarded', 'rename'].map((n) => ({
      name: n,
      fn: n,
    })),
    behaviors: [
      read('idleTone', 'tokens', [], toks('ledger', 'ledger-idle'), 'init'),
      read('currentTone', 'tokens', ['tone'], ref('state', 'tone')),
      beh(
        'rename',
        'unit',
        'action',
        [],
        [set('value', ref('ref', 'label')), set('tone', toks('ledger', 'ledger-renamed'))],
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
            test: bin('eq', ref('prop', 'next'), ref('prop', 'allowed')),
            source,
            then: [emit('changed', call('currentValue'))],
            else: [fail('not-allowed')],
          },
        ]
      ),
      beh(
        'note',
        'unit',
        'action',
        ['count'],
        [set('shadow', ref('ref', 'noted')), counted],
        [bind('noted', 'text')]
      ),
      beh(
        'bump',
        'unit',
        'action',
        ['next', 'count', 'shadow'],
        [invoke('note', ref('prop', 'next')), emit('changed', ref('state', 'shadow'))]
      ),
      beh('reset', 'unit', 'action', [], [set('value', text('never')), fail('never')]),
      beh('silent', 'unit', 'action', ['count'], [counted]),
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
            else: [set('value', ref('prop', 'next')), emit('changed', ref('prop', 'next'))],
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
  const one = num('3ff0000000000000');
  const ordered = beh(
    'ordered',
    'unit',
    'action',
    ['next', 'allowed', 'value', 'count'],
    [
      set('value', ref('prop', 'next')),
      set('count', bin('add', call('currentCount'), one)),
      {
        kind: 'if',
        test: bin('eq', ref('prop', 'next'), ref('prop', 'allowed')),
        source,
        then: [emit('changed', call('currentValue')), emit('audit', ref('state', 'count'))],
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

export function mixedLedger(): ComponentIR {
  const ledger = orderedSignalLedger();
  return {
    ...ledger,
    actions: [...ledger.actions, { name: 'mixed', fn: 'mixed' }],
    behaviors: [
      ...ledger.behaviors,
      beh(
        'mixed',
        'unit',
        'action',
        ['next', 'allowed', 'value', 'count'],
        [emit('changed', text('first')), invoke('apply'), invoke('silent')]
      ),
    ],
  };
}

export function localCounter(): ComponentIR {
  return {
    ...base('local-counter', 'LocalCounter'),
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
        [set('count', bin('add', ref('state', 'count'), num('3ff0000000000000')))]
      ),
    ],
  };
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
            test: bin('eq', ref('state', 'count'), ref('ref', 'expected')),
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
  const expected = ref('context', 'expected');
  return {
    ...base('failure-reader', 'FailureReader'),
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
        [{ kind: 'call', fn: 'readItem', effect: 'start', args: [ref('ref', 'document')], source }],
        [bind('document', 'text')]
      ),
      beh(
        'cancelAndFail',
        'unit',
        'action',
        [],
        [
          { kind: 'call', fn: 'readItem', effect: 'cancel', args: [], source },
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
            effect: 'start',
            args: [ref('ref', 'requestedId')],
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
            binding: bind('body', 'text'),
            extern: 'readDocument',
            args: [ref('ref', 'id')],
            source,
          },
          set('stage', ref('ref', 'body')),
          set('accepted', bin('add', call('count'), num('3ff0000000000000'))),
          {
            kind: 'if',
            test: bin('eq', call('label'), expected),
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
  const dpSource: SourceSpan = {
    file: 'packages/compiler/test/fixtures/gpui-v6-programs.ts',
    start: 0,
    end: 0,
  };
  const authored = authoredPairSource();
  assert.equal(authored.status, 'produced', JSON.stringify(authored.diagnostics));
  const component = authored.component!;
  const taskId = component.tasks[0]!.fn;
  const task = component.behaviors.find((fn: Behavior) => fn.binding.id === taskId)!;
  const [firstId, label] = task.params;
  const extId = component.externs[0]!.binding.id;
  const nextTask: Behavior = {
    ...task,
    body: [
      {
        kind: 'await',
        binding: { id: 'firstResult', name: 'firstResult', type: 'text', source: dpSource },
        extern: extId,
        args: [{ kind: 'ref', id: firstId!.id }],
        source: dpSource,
      },
      {
        kind: 'await',
        binding: { id: 'secondResult', name: 'secondResult', type: 'text', source: dpSource },
        extern: extId,
        args: [{ kind: 'lit', value: { kind: 'text', value: 'B' } }],
        source: dpSource,
      },
      {
        kind: 'let',
        binding: { id: 'result', name: 'result', type: 'text', source: dpSource },
        value: { kind: 'ref', id: 'secondResult' },
        source: dpSource,
      },
      {
        kind: 'set',
        target: component.fields[0]!.binding.id,
        source: dpSource,
        value: {
          kind: 'bin',
          op: 'concat',
          left: { kind: 'ref', id: label!.id },
          right: { kind: 'ref', id: 'result' },
        },
      },
      { kind: 'return', source: dpSource },
    ],
  };
  return {
    status: 'produced' as const,
    inputKind: 'direct-ir' as const,
    component: {
      ...component,
      behaviors: component.behaviors.map((fn: Behavior) =>
        fn.binding.id === taskId ? nextTask : fn
      ),
    },
  };
}
