import type { Binding, ComponentIR, Expr, SourceSpan, Stmt } from '../../src/ir.ts';

const source: SourceSpan = { file: 'native-semantics.proto.ts', start: 0, end: 1 };
const binding = (id: string, type: Binding['type']): Binding => ({ id, name: id, type, source });
const text = (value: string): Expr => ({ kind: 'lit', value: { kind: 'text', value } });
const ref = (id: string): Expr => ({ kind: 'ref', id });
const ret = (value?: Expr): Stmt => ({ kind: 'return', ...(value ? { value } : {}), source });

/** Two same-typed parameters remain live across both suspension boundaries. */
export function capturedPair(): ComponentIR {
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
    id: 'captured-pair',
    name: 'CapturedPair',
    source,
    types: [],
    keys: [],
    components: [],
    consumes: [],
    provides: [],
    props: [],
    capabilities: [],
    signals: [],
    created: [],
    fields: ['first', 'second'].map((id) => ({
      kind: 'state',
      binding: binding(id, 'text'),
      init: 'empty',
    })),
    projections: [
      { name: 'first', fn: 'readFirst' },
      { name: 'second', fn: 'readSecond' },
    ],
    actions: [{ name: 'begin', fn: 'begin' }],
    tasks: [{ fn: 'capture', policy: 'latest', source }],
    externs: [
      {
        binding: binding('load', 'text'),
        name: 'fixture.capture-step',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['gpui', 'flutter'],
      },
    ],
    behaviors: [
      {
        binding: binding('empty', 'text'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [ret(text(''))],
      },
      {
        binding: binding('readFirst', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['first'],
        body: [ret({ kind: 'state', id: 'first' })],
      },
      {
        binding: binding('readSecond', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['second'],
        body: [ret({ kind: 'state', id: 'second' })],
      },
      {
        binding: binding('begin', 'unit'),
        phase: 'action',
        params: [binding('left', 'text'), binding('right', 'text')],
        dependencies: [],
        body: [
          {
            kind: 'call',
            fn: 'capture',
            effect: 'start',
            args: [ref('left'), ref('right')],
            source,
          },
        ],
      },
      {
        binding: binding('capture', 'unit'),
        phase: 'task',
        params: [binding('a', 'text'), binding('b', 'text')],
        dependencies: [],
        body: [
          { kind: 'await', extern: 'load', args: [], source },
          { kind: 'await', extern: 'load', args: [], source },
          { kind: 'set', target: 'first', value: ref('a'), source },
          { kind: 'set', target: 'second', value: ref('b'), source },
          ret(),
        ],
      },
    ],
    view: { kind: 'element', tag: 'div', children: [], source },
  };
}
