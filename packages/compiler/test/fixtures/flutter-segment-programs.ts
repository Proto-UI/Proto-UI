import type { Behavior, Binding, ComponentIR, Expr, SourceSpan, Stmt } from '../../src/ir.ts';
import { numberBits, PROTO_TARGETS } from '../../src/ir.ts';

const source: SourceSpan = { file: 'flutter-segments.proto.ts', start: 0, end: 1 };
const numberLiteral = (value: number) => ({ kind: 'number' as const, bits: numberBits(value) });
const bind = (id: string, type: Binding['type']): Binding => ({ id, name: id, type, source });
const text = (value: string): Expr => ({ kind: 'lit', value: { kind: 'text', value } });
const number = (value: number): Expr => ({ kind: 'lit', value: numberLiteral(value) });
const ref = (id: string): Expr => ({ kind: 'ref', id });
const state = (id: string): Expr => ({ kind: 'state', id });
const derived = (id: string): Expr => ({ kind: 'derived', id });
const ret = (value?: Expr): Stmt => ({ kind: 'return', ...(value ? { value } : {}), source });
const set = (target: string, value: Expr): Stmt => ({ kind: 'set', target, value, source });
const emit = (target: string, value: Expr): Stmt => ({ kind: 'emit', target, value, source });
const fail = (): Stmt => ({ kind: 'fail', reason: 'rejected-segment', source });
const add = (left: Expr, right: Expr): Expr => ({ kind: 'bin', op: 'add', left, right });
const concat = (left: Expr, right: Expr): Expr => ({ kind: 'bin', op: 'concat', left, right });
const behavior = (
  id: string,
  type: Binding['type'],
  phase: Behavior['phase'],
  body: Stmt[],
  dependencies: string[] = [],
  params: Binding[] = []
): Behavior => ({ binding: bind(id, type), phase, body, dependencies, params });
const read = (id: string, type: Binding['type'], value: Expr, dependencies: string[]) =>
  behavior(id, type, 'pure', [ret(value)], dependencies);

function base(name: string): ComponentIR {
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
    id: name,
    name,
    source,
    types: [],
    keys: [],
    externs: [],
    components: [],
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
    behaviors: [],
    view: { kind: 'element', tag: 'div', children: [], source },
  };
}

/** Effects capture operands at their source point and observe all published fields. */
export function flutterTransactionProbe(): ComponentIR {
  const fields = ['left', 'right', 'marker', 'observed', 'inputSeen'];
  return {
    ...base('FlutterTransactionProbe'),
    props: [{ ...bind('input', 'number'), default: numberLiteral(0) }],
    fields: fields.map((id) => ({ kind: 'state', binding: bind(id, 'number'), init: 'zero' })),
    signals: ['first', 'second', 'watched'].map((id) => bind(id, 'number')),
    projections: [
      ...fields.map((id) => ({ name: id, fn: `read_${id}` })),
      { name: 'sum', fn: 'sum' },
    ],
    actions: [
      { name: 'run', fn: 'run' },
      { name: 'mark', fn: 'mark' },
      { name: 'queuedFailure', fn: 'queuedFailure' },
    ],
    observers: [
      { watched: ['sum'], fn: 'observe', source },
      { watched: ['read_input'], fn: 'observeInput', source },
    ],
    behaviors: [
      behavior('zero', 'number', 'init', [ret(number(0))]),
      ...fields.map((id) => read(`read_${id}`, 'number', state(id), [id])),
      read('read_input', 'number', { kind: 'prop', id: 'input' }, ['input']),
      read('sum', 'number', add(state('left'), state('right')), ['left', 'right']),
      behavior(
        'run',
        'number',
        'action',
        [
          set('left', ref('amount')),
          {
            kind: 'if',
            test: ref('abort'),
            then: [emit('first', derived('sum')), fail()],
            else: [],
            source,
          },
          emit('first', derived('sum')),
          set('right', add(ref('amount'), number(1))),
          emit('second', derived('sum')),
          ret(derived('sum')),
        ],
        ['left', 'right', 'sum'],
        [bind('amount', 'number'), bind('abort', 'bool')]
      ),
      behavior('mark', 'unit', 'action', [set('marker', number(7)), ret()]),
      behavior('queuedFailure', 'unit', 'action', [set('marker', number(99)), fail()]),
      behavior(
        'observe',
        'unit',
        'action',
        [
          set('observed', add(state('observed'), number(1))),
          emit('watched', derived('sum')),
          ret(),
        ],
        ['observed', 'sum']
      ),
      behavior(
        'observeInput',
        'unit',
        'action',
        [set('inputSeen', add(state('inputSeen'), number(1))), ret()],
        ['inputSeen']
      ),
    ],
    view: { kind: 'element', tag: 'div', children: [], source },
  };
}

/** Same body under each policy; a branch can suspend before rejoining the second segment. */
export function flutterTaskProbe(policy: 'latest' | 'parallel' | 'serial'): ComponentIR {
  const name = `Flutter${policy[0]!.toUpperCase()}${policy.slice(1)}Probe`;
  const start: Stmt = {
    kind: 'call',
    fn: 'work',
    effect: 'start',
    args: [ref('prefix'), ref('skip')],
    source,
  };
  const cancel: Stmt = { kind: 'call', fn: 'work', effect: 'cancel', args: [], source };
  const awaitRead = (label: string, id: string): Stmt => ({
    kind: 'await',
    extern: 'read',
    args: [concat(text(label), ref('prefix'))],
    binding: bind(id, 'text'),
    source,
  });
  return {
    ...base(name),
    keys: [
      {
        binding: bind('environmentKey', 'number'),
        debugName: 'FlutterTaskContext',
        exportName: 'flutterTaskContext',
      },
    ],
    consumes: [{ binding: bind('environment', 'number'), key: 'environmentKey' }],
    fields: [
      ...['value', 'phase'].map((id) => ({
        kind: 'state' as const,
        binding: bind(id, 'text'),
        init: 'empty',
      })),
      ...['captured', 'fresh', 'observed'].map((id) => ({
        kind: 'state' as const,
        binding: bind(id, 'number'),
        init: 'zero',
      })),
    ],
    signals: [bind('changed', 'text')],
    projections: ['value', 'phase', 'captured', 'fresh', 'observed'].map((id) => ({
      name: id,
      fn: `read_${id}`,
    })),
    actions: ['begin', 'abortStart', 'abortCancel', 'cancel'].map((id) => ({ name: id, fn: id })),
    tasks: [{ fn: 'work', policy, source }],
    observers: [{ watched: ['read_value'], fn: 'observe', source }],
    externs: [
      {
        binding: bind('read', 'text'),
        name: 'fixture.flutter-read',
        params: [bind('label', 'text')],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['flutter'],
      },
    ],
    behaviors: [
      behavior('empty', 'text', 'init', [ret(text(''))]),
      behavior('zero', 'number', 'init', [ret(number(0))]),
      ...['value', 'phase'].map((id) => read(`read_${id}`, 'text', state(id), [id])),
      ...['captured', 'fresh', 'observed'].map((id) =>
        read(`read_${id}`, 'number', state(id), [id])
      ),
      behavior(
        'begin',
        'unit',
        'action',
        [start, ret()],
        [],
        [bind('prefix', 'text'), bind('skip', 'bool')]
      ),
      behavior(
        'abortStart',
        'unit',
        'action',
        [start, fail()],
        [],
        [bind('prefix', 'text'), bind('skip', 'bool')]
      ),
      behavior('abortCancel', 'unit', 'action', [cancel, fail()]),
      behavior('cancel', 'unit', 'action', [cancel, ret()]),
      behavior(
        'observe',
        'unit',
        'action',
        [set('observed', add(state('observed'), number(1))), ret()],
        ['observed']
      ),
      behavior(
        'work',
        'unit',
        'task',
        [
          {
            kind: 'let',
            binding: bind('initialEnvironment', 'number'),
            value: { kind: 'context', id: 'environment' },
            source,
          },
          set('phase', text('waiting-first')),
          emit('changed', concat(text('first:'), ref('prefix'))),
          {
            kind: 'if',
            test: ref('skip'),
            source,
            then: [set('value', concat(text('skip:'), ref('prefix')))],
            else: [awaitRead('first:', 'firstValue'), set('value', ref('firstValue'))],
          },
          set('phase', text('waiting-second')),
          emit('changed', concat(text('second:'), ref('prefix'))),
          awaitRead('second:', 'secondValue'),
          {
            kind: 'if',
            test: { kind: 'bin', op: 'eq', left: ref('secondValue'), right: text('fail') },
            then: [set('value', text('unpublished')), fail()],
            else: [],
            source,
          },
          set('value', concat(concat(ref('prefix'), text(':')), ref('secondValue'))),
          set('phase', text('complete')),
          set('captured', ref('initialEnvironment')),
          set('fresh', { kind: 'context', id: 'environment' }),
          emit('changed', concat(text('done:'), ref('prefix'))),
          ret(),
        ],
        ['environment'],
        [bind('prefix', 'text'), bind('skip', 'bool')]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      children: [{ kind: 'text', value: 'read_value', source }],
      source,
    },
  };
}

/** One retained State owns both view-scoped and instance-scoped asynchronous work. */
export function flutterViewTaskProbe(): ComponentIR {
  const program = flutterTaskProbe('serial');
  program.id = program.name = 'FlutterViewTaskProbe';
  program.tasks[0]!.lifetime = 'view';
  program.tasks = [...program.tasks, { fn: 'instanceWork', policy: 'parallel', source }];
  program.fields = [
    ...program.fields,
    { kind: 'state', binding: bind('instanceValue', 'text'), init: 'empty' },
    { kind: 'state', binding: bind('createdCount', 'number'), init: 'zero' },
    { kind: 'state', binding: bind('endedCount', 'number'), init: 'zero' },
  ];
  program.projections = [
    ...program.projections,
    ...['instanceValue', 'createdCount', 'endedCount'].map((id) => ({
      name: id,
      fn: `read_${id}`,
    })),
  ];
  program.actions = [...program.actions, { name: 'beginInstance', fn: 'beginInstance' }];
  program.created = ['created'];
  program.unmounted = ['unmounted'];
  program.props = [{ ...bind('present', 'bool'), default: { kind: 'bool', value: true } }];
  program.capabilities = [
    {
      kind: 'presence',
      mode: 'transition',
      inputs: [
        { name: 'present', fn: 'read_present', source },
        { name: 'duration', fn: 'zeroDuration', source },
      ],
      source,
    },
  ];
  program.behaviors = [
    ...program.behaviors,
    read('read_present', 'bool', { kind: 'prop', id: 'present' }, ['present']),
    read('zeroDuration', 'number', number(0), []),
    read('read_instanceValue', 'text', state('instanceValue'), ['instanceValue']),
    ...['createdCount', 'endedCount'].map((id) => read(`read_${id}`, 'number', state(id), [id])),
    behavior(
      'created',
      'unit',
      'action',
      [set('createdCount', add(state('createdCount'), number(1))), ret()],
      ['createdCount']
    ),
    behavior(
      'unmounted',
      'unit',
      'action',
      [
        set('endedCount', add(state('endedCount'), number(1))),
        {
          kind: 'call',
          fn: 'work',
          effect: 'start',
          args: [text('cleanup'), { kind: 'lit', value: { kind: 'bool', value: false } }],
          source,
        },
        ret(),
      ],
      ['endedCount']
    ),
    behavior(
      'beginInstance',
      'unit',
      'action',
      [{ kind: 'call', fn: 'instanceWork', effect: 'start', args: [ref('label')], source }, ret()],
      [],
      [bind('label', 'text')]
    ),
    behavior(
      'instanceWork',
      'unit',
      'task',
      [
        {
          kind: 'await',
          extern: 'read',
          args: [concat(text('instance:'), ref('label'))],
          binding: bind('answer', 'text'),
          source,
        },
        set('instanceValue', ref('answer')),
        ret(),
      ],
      [],
      [bind('label', 'text')]
    ),
  ];
  return program;
}

export function flutterGlobalPointerProbe(): ComponentIR {
  const events = ['pointer.down', 'pointer.move', 'pointer.up', 'pointer.cancel'] as const;
  return {
    ...base('FlutterGlobalPointerProbe'),
    types: [
      {
        kind: 'record',
        fields: ['pointerType', 'pointerButtons'].map((name) => ({ name, type: 'text', source })),
        source,
      },
    ],
    fields: [{ kind: 'state', binding: bind('count', 'number'), init: 'zero' }],
    signals: [bind('seen', 'text')],
    projections: [{ name: 'count', fn: 'read_count' }],
    connections: events.map((event, index) => ({
      event,
      scope: 'global',
      fn: `input${index}`,
      payload: 'data:0',
      source,
    })),
    behaviors: [
      behavior('zero', 'number', 'init', [ret(number(0))]),
      read('read_count', 'number', state('count'), ['count']),
      ...events.map((event, index) =>
        behavior(
          `input${index}`,
          'unit',
          'action',
          [
            set('count', add(state('count'), number(1))),
            emit(
              'seen',
              concat(
                concat(
                  concat(text(`${event}:`), {
                    kind: 'field',
                    value: ref('facts'),
                    field: 'pointerType',
                  }),
                  text(':')
                ),
                { kind: 'field', value: ref('facts'), field: 'pointerButtons' }
              )
            ),
            ret(),
          ],
          ['count'],
          [bind('facts', 'data:0')]
        )
      ),
    ],
  };
}

export function flutterDelayProbe(): ComponentIR {
  return {
    ...base('FlutterDelayProbe'),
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
    fields: [
      { kind: 'state', binding: bind('status', 'text'), init: 'idle' },
      ...['started', 'finished'].map((id) => ({
        kind: 'state' as const,
        binding: bind(id, 'number'),
        init: 'zero',
      })),
    ],
    projections: ['status', 'started', 'finished'].map((id) => ({ name: id, fn: `read_${id}` })),
    actions: ['begin', 'cancel'].map((id) => ({ name: id, fn: id })),
    tasks: [{ fn: 'wait', policy: 'latest', source }],
    externs: [
      {
        intrinsic: 'delay',
        binding: bind('delay', 'data:3'),
        name: 'delay',
        params: [bind('milliseconds', 'number')],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: PROTO_TARGETS,
      },
    ],
    behaviors: [
      behavior('idle', 'text', 'init', [ret(text('idle'))]),
      behavior('zero', 'number', 'init', [ret(number(0))]),
      read('read_status', 'text', state('status'), ['status']),
      ...['started', 'finished'].map((id) => read(`read_${id}`, 'number', state(id), [id])),
      behavior(
        'begin',
        'unit',
        'action',
        [{ kind: 'call', fn: 'wait', effect: 'start', args: [ref('duration')], source }, ret()],
        [],
        [bind('duration', 'number')]
      ),
      behavior('cancel', 'unit', 'action', [
        { kind: 'call', fn: 'wait', effect: 'cancel', args: [], source },
        ret(),
      ]),
      behavior(
        'wait',
        'unit',
        'task',
        [
          set('started', { kind: 'capOp', cap: 'clock', op: 'now', args: [] }),
          set('status', text('waiting')),
          {
            kind: 'await',
            extern: 'delay',
            args: [ref('duration')],
            binding: bind('result', 'data:3'),
            source,
          },
          {
            kind: 'match',
            mode: 'tagged',
            value: ref('result'),
            source,
            cases: [
              {
                tag: 'ok',
                binding: bind('success', 'data:1'),
                body: [
                  set('finished', { kind: 'field', value: ref('success'), field: 'value' }),
                  set('status', text('ok')),
                  ret(),
                ],
              },
              {
                tag: 'err',
                binding: bind('failure', 'data:2'),
                body: [set('status', text('err')), ret()],
              },
            ],
          },
        ],
        [],
        [bind('duration', 'number')]
      ),
    ],
  };
}

export function flutterFocusProbe(): ComponentIR {
  return {
    ...base('FlutterFocusProbe'),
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
    },
    props: [{ ...bind('disabled', 'bool'), default: { kind: 'bool', value: false } }],
    domains: [
      {
        kind: 'focus',
        focused: bind('focused', 'bool'),
        focusVisible: bind('visible', 'bool'),
        source,
      },
    ],
    capabilities: [
      {
        kind: 'focus',
        inputs: [{ name: 'disabled', fn: 'read_disabled', source }],
        meta: { command: 'focusSelf' },
        source,
      },
    ],
    projections: [
      { name: 'focused', fn: 'read_focused' },
      { name: 'visible', fn: 'read_visible' },
    ],
    behaviors: [
      read('read_disabled', 'bool', { kind: 'prop', id: 'disabled' }, ['disabled']),
      read('read_focused', 'bool', state('focused'), ['focused']),
      read('read_visible', 'bool', state('visible'), ['visible']),
      read('label', 'text', text('native focus target'), []),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      children: [{ kind: 'text', value: 'label', source }],
      source,
    },
  };
}

export function flutterRecordObserverProbe(): ComponentIR {
  const record = (value: Expr): Expr => ({
    kind: 'record',
    type: 'data:0',
    fields: [{ name: 'value', value }],
  });
  return {
    ...base('FlutterRecordObserverProbe'),
    types: [{ kind: 'record', fields: [{ name: 'value', type: 'number', source }], source }],
    fields: [
      { kind: 'state', binding: bind('record', 'data:0'), init: 'initialRecord' },
      { kind: 'state', binding: bind('changes', 'number'), init: 'zero' },
    ],
    actions: [{ name: 'apply', fn: 'apply' }],
    projections: [
      { name: 'value', fn: 'readRecord' },
      { name: 'changes', fn: 'readChanges' },
    ],
    observers: [{ watched: ['readRecord'], fn: 'observe', source }],
    behaviors: [
      behavior('initialRecord', 'data:0', 'init', [ret(record(number(-0)))]),
      behavior('zero', 'number', 'init', [ret(number(0))]),
      read('readRecord', 'data:0', state('record'), ['record']),
      read('readChanges', 'number', state('changes'), ['changes']),
      behavior(
        'apply',
        'unit',
        'action',
        [set('record', record(ref('value'))), ret()],
        [],
        [bind('value', 'number')]
      ),
      behavior(
        'observe',
        'unit',
        'action',
        [set('changes', add(state('changes'), number(1))), ret()],
        ['changes']
      ),
    ],
  };
}

export function flutterLocalCounter(): ComponentIR {
  const program = base('FlutterLocalCounter');
  return {
    ...program,
    // press.commit belongs to the declared button surface, not the template button child.
    rootSurface: { ...program.rootSurface, resolution: { kind: 'declared', tag: 'button' } },
    fields: [{ kind: 'state', binding: bind('count', 'number'), init: 'zero' }],
    connections: [{ event: 'press.commit', fn: 'increment', source }],
    behaviors: [
      behavior('zero', 'number', 'init', [ret(number(0))]),
      behavior(
        'increment',
        'unit',
        'action',
        [set('count', add(state('count'), number(1))), ret()],
        ['count']
      ),
      read(
        'caption',
        'text',
        {
          kind: 'cond',
          test: { kind: 'bin', op: 'eq', left: state('count'), right: number(0) },
          then: text('zero'),
          else: text('clicked'),
        },
        ['count']
      ),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      children: [{ kind: 'text', value: 'caption', source }],
      source,
    },
  };
}

export function flutterLifecycleProbe(): ComponentIR {
  return {
    ...base('FlutterLifecycleProbe'),
    fields: [{ kind: 'state', binding: bind('value', 'number'), init: 'zero' }],
    signals: [bind('lifecycle', 'text')],
    projections: [{ name: 'value', fn: 'read_value' }],
    actions: [{ name: 'change', fn: 'change' }],
    created: ['created'],
    unmounted: ['ended'],
    behaviors: [
      behavior('zero', 'number', 'init', [ret(number(0))]),
      read('read_value', 'number', state('value'), ['value']),
      behavior('change', 'unit', 'action', [set('value', number(99)), ret()]),
      behavior('created', 'unit', 'action', [
        set('value', number(1)),
        emit('lifecycle', text('created')),
        ret(),
      ]),
      behavior('ended', 'unit', 'action', [
        set('value', number(2)),
        emit('lifecycle', text('ended')),
        ret(),
      ]),
      read(
        'caption',
        'text',
        {
          kind: 'cond',
          test: { kind: 'bin', op: 'eq', left: state('value'), right: number(1) },
          then: text('live'),
          else: text('idle'),
        },
        ['value']
      ),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      children: [{ kind: 'text', value: 'caption', source }],
      source,
    },
  };
}

export function flutterListBoundaryProbe(): ComponentIR {
  return {
    ...base('FlutterListBoundaryProbe'),
    types: [
      { kind: 'text-list', source },
      { kind: 'presence', value: 'data:0', source },
    ],
    props: [bind('items', 'data:0'), bind('optionalItems', 'data:1')],
    fields: [
      { kind: 'state', binding: bind('stored', 'data:0'), init: 'initialItems' },
      { kind: 'state', binding: bind('optionalStored', 'data:1'), init: 'initialOptional' },
      { kind: 'state', binding: bind('asyncStored', 'data:0'), init: 'initialItems' },
    ],
    signals: [bind('request', 'text')],
    actions: ['store', 'storeOptional', 'reenter', 'begin'].map((id) => ({ name: id, fn: id })),
    projections: ['input', 'optionalInput', 'stored', 'optionalStored', 'asyncStored'].map(
      (id) => ({
        name: id,
        fn: `read_${id}`,
      })
    ),
    tasks: [{ fn: 'work', policy: 'latest', source }],
    externs: [
      {
        binding: bind('readList', 'data:0'),
        name: 'fixture.flutter-list',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['flutter'],
      },
    ],
    behaviors: [
      behavior('initialItems', 'data:0', 'init', [ret({ kind: 'prop', id: 'items' })], ['items']),
      behavior(
        'initialOptional',
        'data:1',
        'init',
        [ret({ kind: 'prop', id: 'optionalItems' })],
        ['optionalItems']
      ),
      read('read_input', 'data:0', { kind: 'prop', id: 'items' }, ['items']),
      read('read_optionalInput', 'data:1', { kind: 'prop', id: 'optionalItems' }, [
        'optionalItems',
      ]),
      read('read_stored', 'data:0', state('stored'), ['stored']),
      read('read_optionalStored', 'data:1', state('optionalStored'), ['optionalStored']),
      read('read_asyncStored', 'data:0', state('asyncStored'), ['asyncStored']),
      behavior(
        'store',
        'data:0',
        'action',
        [set('stored', ref('items')), ret(ref('items'))],
        [],
        [bind('items', 'data:0')]
      ),
      behavior(
        'storeOptional',
        'data:1',
        'action',
        [set('optionalStored', ref('items')), ret(ref('items'))],
        [],
        [bind('items', 'data:1')]
      ),
      behavior('reenter', 'unit', 'action', [emit('request', text('request')), ret()]),
      behavior('begin', 'unit', 'action', [
        { kind: 'call', fn: 'work', effect: 'start', args: [], source },
        ret(),
      ]),
      behavior('work', 'unit', 'task', [
        { kind: 'await', extern: 'readList', args: [], binding: bind('result', 'data:0'), source },
        set('asyncStored', ref('result')),
        ret(),
      ]),
    ],
  };
}

export function flutterPresenceProbe(): ComponentIR {
  return {
    ...base('FlutterPresenceProbe'),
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
    },
    props: [
      { ...bind('present', 'bool'), default: { kind: 'bool', value: true } },
      { ...bind('duration', 'number'), default: numberLiteral(0) },
    ],
    capabilities: [
      {
        kind: 'presence',
        mode: 'transition',
        inputs: [
          { name: 'present', fn: 'read_present', source },
          { name: 'duration', fn: 'read_duration', source },
        ],
        source,
      },
    ],
    behaviors: [
      read('read_present', 'bool', { kind: 'prop', id: 'present' }, ['present']),
      read('read_duration', 'number', { kind: 'prop', id: 'duration' }, ['duration']),
      read('caption', 'text', text('presence child'), []),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      children: [{ kind: 'text', value: 'caption', source }],
      source,
    },
  };
}
