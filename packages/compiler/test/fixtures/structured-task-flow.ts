import type { Behavior, Binding, ComponentIR, Expr, Stmt } from '../../src/ir.ts';
import { capturedPair } from './native-semantics.ts';

/** Semantic HIR stresses guarded effect sites across skipped and resumed task branches. */
export function structuredTaskFlow(routeDepth = 0): ComponentIR {
  const ir = capturedPair(),
    source = ir.source;
  ir.id = 'structured-task-flow';
  ir.name = 'StructuredTaskFlow';
  const binding = (id: string, type: Binding['type']): Binding => ({ id, name: id, type, source });
  const ref = (id: string): Expr => ({ kind: 'ref', id });
  const state = (id: string): Expr => ({ kind: 'state', id });
  const text = (value: string): Expr => ({ kind: 'lit', value: { kind: 'text', value } });
  const set = (target: string, value: Expr): Stmt => ({ kind: 'set', target, value, source });
  const emit = (value: Expr): Stmt => ({ kind: 'emit', target: 'snapshot', value, source });
  const fail: Stmt = { kind: 'fail', reason: 'rejected-flow', source };
  ir.signals = [{ id: 'snapshot', name: 'snapshot', type: 'text', source }];
  const begin = ir.behaviors.find((fn) => fn.binding.id === 'begin')!;
  begin.params = [...begin.params, binding('shouldWait', 'bool'), binding('shouldFail', 'bool')];
  const start: Stmt = {
    kind: 'call',
    fn: 'capture',
    effect: 'start',
    args: ['left', 'right', 'shouldWait', 'shouldFail'].map(ref),
    source,
  };
  begin.body = [
    {
      kind: 'if',
      test: ref('shouldWait'),
      then: [start],
      else: [start],
      source,
    },
  ];
  const task = ir.behaviors.find((fn) => fn.binding.id === 'capture')!;
  task.params = [...task.params, binding('waitFirst', 'bool'), binding('rejectLater', 'bool')];
  task.body = [
    set('first', ref('a')),
    emit(state('first')),
    {
      kind: 'if',
      test: ref('waitFirst'),
      source,
      then: [
        { kind: 'await', extern: 'load', args: [], source },
        set('second', text('branch')),
        emit(state('second')),
      ],
      else: [],
    },
    { kind: 'if', test: ref('rejectLater'), then: [fail], else: [], source },
    { kind: 'await', extern: 'load', args: [], source },
    set('first', ref('a')),
    set('second', ref('b')),
    emit({
      kind: 'bin',
      op: 'concat',
      left: { kind: 'bin', op: 'concat', left: state('first'), right: text('/') },
      right: state('second'),
    }),
    { kind: 'return', source },
  ];
  ir.actions = [...ir.actions, { name: 'cancel', fn: 'cancel' }];
  ir.behaviors = [
    ...ir.behaviors,
    {
      binding: binding('cancel', 'unit'),
      phase: 'action',
      dependencies: [],
      params: [binding('cancelNow', 'bool'), binding('cancelFails', 'bool')],
      body: [
        {
          kind: 'if',
          test: ref('cancelNow'),
          source,
          then: [{ kind: 'call', fn: 'capture', effect: 'cancel', args: [], source }],
          else: [],
        },
        { kind: 'if', test: ref('cancelFails'), then: [fail], else: [], source },
      ],
    },
  ];
  if (routeDepth) {
    // Both arms call the same helper. Recording every choice distinguishes a dropped
    // pair of inversions from a correct route even when the final flag agrees.
    const bool = (value: boolean): Expr => ({ kind: 'lit', value: { kind: 'bool', value } });
    const append = (left: Expr, suffix: string): Expr => ({
      kind: 'bin',
      op: 'concat',
      left,
      right: text(suffix),
    });
    const invoke = (level: number, flag: Expr, path: Expr): Stmt => ({
      kind: 'call',
      fn: `route${level}`,
      args: [flag, path],
      effect: 'invoke',
      source,
    });
    const routes: Behavior[] = [];
    for (let i = 0; i <= routeDepth; i++) {
      const flag = binding(`flag${i}`, 'bool');
      const path = binding(`path${i}`, 'text');
      const next = (taken: boolean) =>
        invoke(i - 1, bool(!taken), append(ref(path.id), taken ? 'T' : 'F'));
      const branch = (then: Stmt[], otherwise: Stmt[] = []): Stmt => ({
        kind: 'if',
        test: ref(flag.id),
        then,
        else: otherwise,
        source,
      });
      routes.push({
        binding: binding(`route${i}`, 'unit'),
        phase: 'action',
        params: [flag, path],
        dependencies: [],
        body: i
          ? [branch([next(true)], [next(false)])]
          : [
              set('first', ref(path.id)),
              branch([{ kind: 'return', source }]),
              set('first', append(state('first'), '!')),
            ],
      });
    }
    ir.actions = [...ir.actions, { name: 'choose', fn: 'choose' }];
    ir.behaviors = [
      ...ir.behaviors,
      ...routes,
      {
        binding: binding('choose', 'unit'),
        phase: 'action',
        params: [binding('initialFlag', 'bool')],
        dependencies: [],
        body: [invoke(routeDepth, ref('initialFlag'), text('')), set('second', state('first'))],
      },
    ];
  }
  return ir;
}

/** Repeated optional awaits share their suffix while carrying unpublished writes and effects. */
export function conditionalTaskFlow(count = 4, nested = true): ComponentIR {
  const ir = structuredTaskFlow(),
    source = ir.source;
  ir.id = 'conditional-task-flow';
  ir.name = 'ConditionalTaskFlow';
  const binding = (id: string, type: Binding['type']): Binding => ({ id, name: id, type, source });
  const ref = (id: string): Expr => ({ kind: 'ref', id });
  const state = (id: string): Expr => ({ kind: 'state', id });
  const text = (value: string): Expr => ({ kind: 'lit', value: { kind: 'text', value } });
  const cat = (left: Expr, right: Expr): Expr => ({ kind: 'bin', op: 'concat', left, right });
  const set = (target: string, value: Expr): Stmt => ({ kind: 'set', target, value, source });
  const emit = (value: Expr): Stmt => ({ kind: 'emit', target: 'snapshot', value, source });
  const branch = (test: Expr, then: readonly Stmt[], otherwise: readonly Stmt[] = []): Stmt => ({
    kind: 'if',
    test,
    then,
    else: otherwise,
    source,
  });
  const begin = ir.behaviors.find((fn) => fn.binding.id === 'begin')!;
  begin.params = [...begin.params, binding('allowInner', 'bool')];
  begin.body = [
    {
      kind: 'call',
      fn: 'capture',
      effect: 'start',
      source,
      args: ['left', 'right', 'shouldWait', 'shouldFail', 'allowInner'].map(ref),
    },
  ];
  const task = ir.behaviors.find((fn) => fn.binding.id === 'capture')!;
  task.params = [...task.params, binding('waitInner', 'bool')];
  const steps: Stmt[] = [set('first', ref('a')), emit(state('first'))];
  for (let i = 0; i < count; i++) {
    const reply = binding(`reply_${i}`, 'text');
    const receive: Stmt[] = [
      { kind: 'await', extern: 'load', args: [], binding: reply, source },
      set('first', cat(ref(reply.id), text(`:${i}`))),
    ];
    const skipped = [set('first', cat(state('first'), text(`:${i}`)))];
    steps.push(
      branch(
        ref('waitFirst'),
        nested
          ? [
              branch(ref('waitInner'), receive, skipped),
              set(
                'first',
                cat(
                  state('first'),
                  cat(text(':'), { kind: 'field', value: ref('choice'), field: 'label' })
                )
              ),
            ]
          : receive,
        skipped
      ),
      set('second', state('first'))
    );
  }
  steps.push(
    branch(ref('rejectLater'), [{ kind: 'fail', reason: 'rejected-flow', source }]),
    emit(state('second')),
    { kind: 'return', source }
  );
  if (nested) {
    // Both variants deliberately share a field name. A continuation must carry
    // the lexical tag fact, not choose the first variant or retain a Rust arm name.
    ir.types = [
      { kind: 'record', fields: [{ name: 'label', type: 'text', source }], source },
      {
        kind: 'tagged',
        discriminant: 'kind',
        cases: [
          { tag: 'other', payload: 'data:0', source },
          { tag: 'ready', payload: 'data:0', source },
        ],
        source,
      },
    ];
    task.body = [
      {
        kind: 'let',
        binding: binding('choice', 'data:1'),
        source,
        value: {
          kind: 'tagged',
          type: 'data:1',
          tag: 'ready',
          payload: {
            kind: 'record',
            type: 'data:0',
            fields: [{ name: 'label', value: text('inner') }],
          },
        },
      },
      {
        kind: 'match',
        mode: 'tagged',
        value: ref('choice'),
        source,
        cases: [
          { tag: 'other', body: [{ kind: 'return', source }] },
          { tag: 'ready', body: steps },
        ],
      },
    ];
  } else task.body = steps;
  return ir;
}
