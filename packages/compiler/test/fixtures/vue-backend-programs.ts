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

const source: SourceSpan = {
  file: 'packages/compiler/test/fixtures/vue-backend-programs.ts',
  start: 0,
  end: 0,
};
const bind = (id: string, type: ValueType, name = id): Binding => ({ id, name, type, source });
const text = (value: string): Expr => ({ kind: 'lit', value: { kind: 'text', value } });
const num = (bits: string): Expr => ({ kind: 'lit', value: { kind: 'number', bits } });
const toks = (...values: string[]): Expr => ({ kind: 'lit', value: { kind: 'tokens', values } });
const prop = (id: string): Expr => ({ kind: 'prop', id });
const state = (id: string): Expr => ({ kind: 'state', id });
const capture = (id: string): Expr => ({ kind: 'capture', id });
const local = (id: string): Expr => ({ kind: 'ref', id });
const call = (fn: string, ...args: Expr[]): Expr => ({ kind: 'call', fn, args });
const bin = (
  op: 'add' | 'concat' | 'eq',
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
  value ? { kind: 'return', value, source } : { kind: 'return', source };
const set = (target: string, value: Expr): Stmt => ({ kind: 'set', target, value, source });
const emit = (target: string, value: Expr): Stmt => ({ kind: 'emit', target, value, source });
const fail = (reason: string): Stmt => ({ kind: 'fail', reason, source });
const branch = (test: Expr, thenBody: Stmt[], elseBody: Stmt[] = []): Stmt => ({
  kind: 'if',
  test,
  then: thenBody,
  else: elseBody,
  source,
});
const beh = (
  id: string,
  type: ValueType,
  phase: Behavior['phase'],
  dependencies: string[],
  body: Stmt[],
  params: Binding[] = []
): Behavior => ({ binding: bind(id, type), phase, params, body, dependencies });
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

const ZERO = num('0000000000000000');
const ONE = num('3ff0000000000000');
const NINE = num('4022000000000000');

/** Structured HIR v6 fixture matching controlled selection semantics. */
export function controlledSelection(): ComponentIR {
  const mode = 'controlled';
  const owner = 'accepted';
  const localField = 'chosen';
  const attempts = 'editCount';
  const prefix = 'capturedPrefix';
  const actualDeps = [mode, owner, localField];
  return {
    version: 6,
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
    id: 'selection-control',
    name: 'SelectionControl',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    consumes: [],
    provides: [],
    capabilities: [],
    tasks: [],
    created: [],
    props: [
      bind(mode, 'bool'),
      bind(owner, 'text'),
      bind('candidate', 'text'),
      bind('initial', 'text'),
      bind('disabled', 'bool'),
      bind('prefix', 'text'),
    ],
    fields: [
      { kind: 'state', binding: bind(localField, 'text'), init: 'initialChoice' },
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
      read('initialChoice', 'text', ['initial'], prop('initial'), 'init'),
      read('zero', 'number', [], ZERO, 'init'),
      read('initialPrefix', 'text', ['prefix'], prop('prefix'), 'init'),
      read('locked', 'bool', ['disabled'], prop('disabled')),
      read('count', 'number', [attempts], state(attempts)),
      beh('actual', 'text', 'pure', actualDeps, [
        branch(prop(mode), [ret(prop(owner))], [ret(state(localField))]),
      ]),
      beh(
        'decorate',
        'text',
        'pure',
        [prefix],
        [ret(bin('concat', capture(prefix), local('selectionArg')))],
        [bind('selectionArg', 'text')]
      ),
      read('label', 'text', [prefix, ...actualDeps], call('decorate', call('actual'))),
      beh(
        'update',
        'unit',
        'action',
        [mode, attempts],
        [
          set(attempts, bin('add', call('count'), ONE)),
          branch(prop(mode), [], [set(localField, local('nextArg'))]),
          emit('requested', local('nextArg')),
        ],
        [bind('nextArg', 'text')]
      ),
      beh(
        'activate',
        'unit',
        'action',
        [...actualDeps, 'candidate', 'disabled', attempts],
        [
          branch(
            call('locked'),
            [ret()],
            [{ kind: 'call', fn: 'update', effect: 'invoke', args: [prop('candidate')], source }]
          ),
        ]
      ),
      beh(
        'rejectSegment',
        'unit',
        'action',
        [attempts],
        [
          set(localField, text('unpublished')),
          set(attempts, NINE),
          emit('requested', text('unpublished')),
          fail('selection-refused'),
        ]
      ),
    ],
    view: { ...textView('button', 'label'), disabled: 'locked', activate: 'activate' },
  };
}

/** Structured HIR v6 fixture matching ordered signal ledger semantics. */
export function orderedSignalLedger(): ComponentIR {
  const counted = set('count', bin('add', call('currentCount'), ONE));
  return {
    version: 6,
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
    id: 'settled-ledger',
    name: 'Ledger',
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
    consumes: [],
    provides: [],
    capabilities: [],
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
      read('idleTone', 'tokens', [], toks('ledger', 'ledger-idle'), 'init'),
      read('currentTone', 'tokens', ['tone'], state('tone')),
      beh(
        'rename',
        'unit',
        'action',
        [],
        [set('value', local('label')), set('tone', toks('ledger', 'ledger-renamed'))],
        [bind('label', 'text')]
      ),
      read('initialValue', 'text', ['initial'], prop('initial'), 'init'),
      read('zero', 'number', [], ZERO, 'init'),
      read('emptyShadow', 'text', [], text(''), 'init'),
      read('currentValue', 'text', ['value'], state('value')),
      read('currentCount', 'number', ['count'], state('count')),
      read('isLocked', 'bool', ['locked'], prop('locked')),
      beh(
        'apply',
        'unit',
        'action',
        ['next', 'allowed', 'value', 'count'],
        [
          set('value', prop('next')),
          counted,
          branch(
            bin('eq', prop('next'), prop('allowed'), 'text'),
            [emit('changed', call('currentValue'))],
            [fail('not-allowed')]
          ),
        ]
      ),
      beh(
        'note',
        'unit',
        'action',
        ['count'],
        [set('shadow', local('noted')), counted],
        [bind('noted', 'text')]
      ),
      beh(
        'bump',
        'unit',
        'action',
        ['next', 'count', 'shadow'],
        [
          { kind: 'call', fn: 'note', effect: 'invoke', args: [prop('next')], source },
          emit('changed', state('shadow')),
        ]
      ),
      beh('reset', 'unit', 'action', [], [set('value', text('never')), fail('never')]),
      beh('silent', 'unit', 'action', ['count'], [counted]),
      beh(
        'guarded',
        'unit',
        'action',
        ['locked', 'next'],
        [
          branch(
            call('isLocked'),
            [ret()],
            [set('value', prop('next')), emit('changed', prop('next'))]
          ),
        ]
      ),
      beh(
        'ordered',
        'unit',
        'action',
        ['next', 'allowed', 'value', 'count'],
        [
          set('value', prop('next')),
          counted,
          branch(
            bin('eq', prop('next'), prop('allowed'), 'text'),
            [emit('changed', call('currentValue')), emit('audit', state('count'))],
            [fail('not-allowed')]
          ),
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
