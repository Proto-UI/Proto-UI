import type {
  Behavior,
  Binding,
  Block,
  ComponentIR,
  ElementView,
  Instruction,
  SourceSpan,
  Terminator,
  Value,
  ValueType,
} from '../../src/targets/component-ir.ts';

// These cases enter at checked IR. Positions identify this fixture, not a
// purported frontend translation of an author module.
const source: SourceSpan = {
  file: 'packages/compiler/test/fixtures/backend-programs.ts',
  start: 0,
  end: 0,
};
const bind = (id: string, type: ValueType, name = id): Binding => ({ id, name, type, source });
const text = (value: string): Value => ({ kind: 'text', value });
const number = (bits: string): Value => ({ kind: 'number', bits });
const tokens = (...values: string[]): Value => ({ kind: 'tokens', values });
const ref = (kind: 'prop' | 'state' | 'capture' | 'local', id: string): Value => ({ kind, id });
const call = (fn: string, ...args: Value[]): Value => ({ kind: 'call', fn, args });
const binary = (op: 'add' | 'multiply' | 'concat' | 'equal', left: Value, right: Value): Value => ({
  kind: 'binary',
  op,
  left,
  right,
});
const ret = (value?: Value): Terminator =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', source, value };
const block = (
  id: string,
  end: Terminator,
  instructions: Instruction[] = [],
  params: Binding[] = []
): Block => ({ id, end, instructions, params });
const branch = (condition: Value, yes: string, no: string): Terminator => ({
  kind: 'branch',
  condition,
  yes: { block: yes, args: [] },
  no: { block: no, args: [] },
  source,
});
const behavior = (
  id: string,
  type: ValueType,
  phase: Behavior['phase'],
  dependencies: string[],
  blocks: Block[],
  params: Binding[] = []
): Behavior => ({
  binding: bind(id, type),
  phase,
  dependencies,
  blocks,
  params,
  entry: blocks[0].id,
});
const read = (
  id: string,
  type: ValueType,
  deps: string[],
  value: Value,
  phase: Behavior['phase'] = 'pure'
): Behavior => behavior(id, type, phase, deps, [block('entry', ret(value))]);

function textView(tag: ElementView['tag'], value: string): ElementView {
  return { kind: 'element', tag, source, children: [{ kind: 'text', value, source }] };
}

/** Residual branch on current props, plus a pure helper with a parameter. */
export function readonlyBadge(): ComponentIR {
  return {
    version: 5,
    id: 'delivery-badge',
    externs: [],
    created: [],
    tasks: [],
    keys: [],
    consumes: [],
    provides: [],
    components: [],
    types: [],
    name: 'DeliveryBadge',
    source,
    props: [bind('connected', 'bool'), bind('caption', 'text')],
    fields: [],
    signals: [],
    actions: [],
    projections: [{ name: 'available', fn: 'availableValue' }],
    behaviors: [
      read('availableValue', 'bool', ['connected'], ref('prop', 'connected')),
      behavior(
        'suffix',
        'text',
        'pure',
        [],
        [block('entry', ret(binary('concat', ref('local', 'labelArg'), text(' ✓'))))],
        [bind('labelArg', 'text')]
      ),
      behavior(
        'badgeLabel',
        'text',
        'pure',
        ['connected', 'caption'],
        [
          block('entry', branch(call('availableValue'), 'online', 'offline')),
          block('online', {
            kind: 'jump',
            to: { block: 'done', args: [call('suffix', ref('prop', 'caption'))] },
            source,
          }),
          block('offline', {
            kind: 'jump',
            to: { block: 'done', args: [text('Offline')] },
            source,
          }),
          block('done', ret(ref('local', 'resultArg')), [], [bind('resultArg', 'text')]),
        ]
      ),
    ],
    view: textView('span', 'badgeLabel'),
  };
}

/** A source-independent lowering fixture for the compiler's A/B/C controlled
 * selection trace. Its text domain is distinct from Base Toggle's bool active. */
export function controlledSelection(): ComponentIR {
  const mode = 'controlled';
  const owner = 'accepted';
  const local = 'chosen';
  const attempts = 'editCount';
  const prefix = 'capturedPrefix';
  const actualDeps = [mode, owner, local];
  const actionDeps = [mode, owner, local, 'candidate', 'disabled', attempts];
  const effect = (kind: 'write' | 'emit', target: string, value: Value): Instruction => ({
    kind,
    target,
    value,
    source,
  });
  return {
    version: 5,
    id: 'selection-control',
    externs: [],
    created: [],
    tasks: [],
    keys: [],
    consumes: [],
    provides: [],
    components: [],
    types: [],
    name: 'SelectionControl',
    source,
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
      read('zero', 'number', [], number('0000000000000000'), 'init'),
      read('initialPrefix', 'text', ['prefix'], ref('prop', 'prefix'), 'init'),
      read('locked', 'bool', ['disabled'], ref('prop', 'disabled')),
      read('count', 'number', [attempts], ref('state', attempts)),
      behavior('actual', 'text', 'pure', actualDeps, [
        block('entry', branch(ref('prop', mode), 'external', 'internal')),
        block('external', ret(ref('prop', owner))),
        block('internal', ret(ref('state', local))),
      ]),
      behavior(
        'decorate',
        'text',
        'pure',
        [prefix],
        [
          block(
            'entry',
            ret(binary('concat', ref('capture', prefix), ref('local', 'selectionArg')))
          ),
        ],
        [bind('selectionArg', 'text')]
      ),
      read('label', 'text', [prefix, ...actualDeps], call('decorate', call('actual'))),
      behavior(
        'update',
        'unit',
        'action',
        [mode, attempts],
        [
          block('entry', branch(ref('prop', mode), 'notify', 'assign'), [
            effect('write', attempts, binary('add', call('count'), number('3ff0000000000000'))),
          ]),
          block('assign', { kind: 'jump', to: { block: 'notify', args: [] }, source }, [
            effect('write', local, ref('local', 'nextArg')),
          ]),
          block('notify', ret(), [effect('emit', 'requested', ref('local', 'nextArg'))]),
        ],
        [bind('nextArg', 'text')]
      ),
      behavior('activate', 'unit', 'action', actionDeps, [
        block('entry', branch(call('locked'), 'skip', 'apply')),
        block('skip', ret()),
        block('apply', ret(), [
          { kind: 'invoke', fn: 'update', args: [ref('prop', 'candidate')], source },
        ]),
      ]),
      behavior(
        'rejectSegment',
        'unit',
        'action',
        [attempts],
        [
          block('entry', { kind: 'fail', reason: 'selection-refused', source }, [
            effect('write', local, text('unpublished')),
            effect('write', attempts, number('4022000000000000')),
            effect('emit', 'requested', text('unpublished')),
          ]),
        ]
      ),
    ],
    view: { ...textView('button', 'label'), disabled: 'locked', activate: 'activate' },
  };
}

/**
 * Synchronous segments in the shapes a compile-time transaction has to settle:
 * a failure that can follow writes, a helper that shares its caller's segment,
 * a segment that always fails, one that only writes, and an early return.
 * `shadow` is written and read by actions and never displayed.
 */
export function settledLedger(): ComponentIR {
  const one = number('3ff0000000000000');
  const write = (target: string, value: Value): Instruction => ({
    kind: 'write',
    target,
    value,
    source,
  });
  const emit = (value: Value): Instruction => ({ kind: 'emit', target: 'changed', value, source });
  const counted = write('count', binary('add', call('currentCount'), one));
  return {
    version: 5,
    id: 'settled-ledger',
    externs: [],
    created: [],
    tasks: [],
    keys: [],
    consumes: [],
    provides: [],
    components: [],
    types: [],
    name: 'Ledger',
    source,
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
      // A host argument enters the segment, and a composite field is published.
      behavior(
        'rename',
        'unit',
        'action',
        [],
        [
          block('entry', ret(), [
            write('value', ref('local', 'label')),
            write('tone', tokens('ledger', 'ledger-renamed')),
          ]),
        ],
        [bind('label', 'text')]
      ),
      read('initialValue', 'text', ['initial'], ref('prop', 'initial'), 'init'),
      read('zero', 'number', [], number('0000000000000000'), 'init'),
      read('emptyShadow', 'text', [], text(''), 'init'),
      read('currentValue', 'text', ['value'], ref('state', 'value')),
      read('currentCount', 'number', ['count'], ref('state', 'count')),
      read('isLocked', 'bool', ['locked'], ref('prop', 'locked')),
      // The failure follows both writes, so neither may be published before it is ruled out.
      behavior(
        'apply',
        'unit',
        'action',
        ['next', 'allowed', 'value', 'count'],
        [
          block(
            'entry',
            branch(binary('equal', ref('prop', 'next'), ref('prop', 'allowed')), 'ok', 'reject'),
            [write('value', ref('prop', 'next')), counted]
          ),
          block('ok', ret(), [emit(call('currentValue'))]),
          block('reject', { kind: 'fail', reason: 'not-allowed', source }),
        ]
      ),
      behavior(
        'note',
        'unit',
        'action',
        ['count'],
        [block('entry', ret(), [write('shadow', ref('local', 'noted')), counted])],
        [bind('noted', 'text')]
      ),
      // The caller reads what its helper wrote in the same segment.
      behavior(
        'bump',
        'unit',
        'action',
        ['next', 'count', 'shadow'],
        [
          block('entry', ret(), [
            { kind: 'invoke', fn: 'note', args: [ref('prop', 'next')], source },
            emit(ref('state', 'shadow')),
          ]),
        ]
      ),
      behavior(
        'reset',
        'unit',
        'action',
        [],
        [block('entry', { kind: 'fail', reason: 'never', source }, [write('value', text('never'))])]
      ),
      behavior('silent', 'unit', 'action', ['count'], [block('entry', ret(), [counted])]),
      behavior(
        'guarded',
        'unit',
        'action',
        ['locked', 'next'],
        [
          block('entry', branch(call('isLocked'), 'skip', 'go')),
          block('skip', ret()),
          block('go', ret(), [write('value', ref('prop', 'next')), emit(ref('prop', 'next'))]),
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

export function localCounter(): ComponentIR {
  return {
    version: 5,
    id: 'local-counter',
    name: 'LocalCounter',
    source,
    types: [],
    externs: [],
    keys: [],
    consumes: [],
    provides: [],
    components: [],
    tasks: [],
    created: [],
    signals: [],
    props: [
      { ...bind('initial', 'number'), default: { kind: 'number', bits: '0000000000000000' } },
    ],
    fields: [{ kind: 'state', binding: bind('count', 'number'), init: 'initialCount' }],
    projections: [{ name: 'count', fn: 'currentCount' }],
    actions: [{ name: 'increment', fn: 'increment' }],
    view: { kind: 'element', tag: 'span', children: [], source },
    behaviors: [
      read('initialCount', 'number', ['initial'], ref('prop', 'initial'), 'init'),
      read('currentCount', 'number', ['count'], ref('state', 'count')),
      behavior(
        'increment',
        'unit',
        'action',
        ['count'],
        [
          block('entry', ret(), [
            {
              kind: 'write',
              target: 'count',
              value: binary('add', ref('state', 'count'), number('3ff0000000000000')),
              source,
            },
          ]),
        ]
      ),
    ],
  };
}

// Latches the initial value into instance state; verify checks whether the caller still holds that version.
export function latchedVersion(): ComponentIR {
  const counter = localCounter();
  return {
    ...counter,
    id: 'latched-version',
    name: 'LatchedVersion',
    actions: [{ name: 'verify', fn: 'verify' }],
    behaviors: [
      ...counter.behaviors.filter((fn) => fn.binding.id !== 'increment'),
      behavior(
        'verify',
        'unit',
        'action',
        ['count'],
        [
          block(
            'entry',
            branch(binary('equal', ref('state', 'count'), ref('local', 'expected')), 'ok', 'stale')
          ),
          block('ok', ret()),
          block('stale', { kind: 'fail', reason: 'stale', source }),
        ],
        [bind('expected', 'number')]
      ),
    ],
  };
}

/** Use the ledger's existing success and rollback paths with two distinct signals. */
export function orderedSignalLedger(): ComponentIR {
  const ledger = settledLedger();
  const apply = ledger.behaviors.find((fn) => fn.binding.id === 'apply')!;
  const ordered = {
    ...apply,
    binding: bind('ordered', 'unit'),
    blocks: apply.blocks.map((block) => ({
      ...block,
      instructions: block.instructions.flatMap((instruction): Instruction[] =>
        instruction.kind === 'emit'
          ? [instruction, { kind: 'emit', target: 'audit', value: ref('state', 'count'), source }]
          : [instruction]
      ),
    })),
  };
  return {
    ...ledger,
    signals: [...ledger.signals, bind('audit', 'number')],
    actions: [...ledger.actions, { name: 'ordered', fn: 'ordered' }],
    behaviors: [...ledger.behaviors, ordered],
  };
}

/** Exercises failures during a read and in actions that request a task start or cancellation. */
export function resumedFailure(): ComponentIR {
  const expected: Value = { kind: 'context', id: 'expected' };
  const write = (target: string, value: Value): Instruction => ({
    kind: 'write',
    target,
    value,
    source,
  });
  return {
    version: 5,
    id: 'failure-reader',
    name: 'FailureReader',
    source,
    components: [],
    types: [],
    props: [],
    provides: [],
    signals: [],
    created: [],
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
      read('zero', 'number', [], number('0000000000000000'), 'init'),
      read('label', 'text', ['stage'], ref('state', 'stage')),
      read('count', 'number', ['accepted'], ref('state', 'accepted')),
      read('currentDocument', 'text', ['expected'], expected),
      behavior(
        'begin',
        'unit',
        'action',
        [],
        [
          block('entry', ret(), [
            { kind: 'start', task: 'readItem', args: [ref('local', 'document')], source },
          ]),
        ],
        [bind('document', 'text')]
      ),
      behavior(
        'cancelAndFail',
        'unit',
        'action',
        [],
        [
          block('entry', { kind: 'fail', reason: 'cancel-refused', source }, [
            { kind: 'cancel', task: 'readItem', source },
          ]),
        ]
      ),
      behavior(
        'startAndFail',
        'unit',
        'action',
        [],
        [
          block('entry', { kind: 'fail', reason: 'start-refused', source }, [
            { kind: 'start', task: 'readItem', args: [ref('local', 'requestedId')], source },
          ]),
        ],
        [bind('requestedId', 'text')]
      ),
      behavior(
        'readItem',
        'unit',
        'task',
        ['expected', 'stage', 'accepted'],
        [
          block(
            'entry',
            {
              kind: 'await',
              extern: 'readDocument',
              args: [ref('local', 'id')],
              resume: { block: 'resume', args: [] },
              source,
            },
            [write('stage', binary('concat', text('checking@'), expected))]
          ),
          block(
            'resume',
            branch(binary('equal', call('label'), expected), 'accept', 'reject'),
            [
              write('stage', ref('local', 'body')),
              write('accepted', binary('add', call('count'), number('3ff0000000000000'))),
            ],
            [bind('body', 'text')]
          ),
          block('accept', ret()),
          block('reject', { kind: 'fail', reason: 'document-changed', source }),
        ],
        [bind('id', 'text')]
      ),
    ],
    view: textView('span', 'label'),
  };
}
