/** GPUI owner shell for a lowered native Rust component: Props, Projection, EventEmitter,
 * Actions facade, Entity construction/lifecycle and Render impl. Storage, event and capability
 * bindings live in `./gpui-bindings.ts`; behaviors arrive already lowered. */
import type { HtmlView, ViewNode } from '../ir.ts';
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Stmt,
  type Type,
} from '../emit/rust-ast.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rType } from '../emit/rust-data.ts';
import type { RustEnv } from '../emit/rust-expr.ts';
import type { RustBody, RustHost } from '../emit/rust-local.ts';
import {
  applyGpuiPostChildCapabilities,
  applyGpuiPreChildCapabilities,
  bindGpuiElementEvents,
  gpuiAssign as assign,
  gpuiClosure as closure,
  gpuiCx as cx,
  gpuiCxType as cxType,
  gpuiDisabledFn,
  gpuiElementButtonRole,
  gpuiEntityStorage,
  gpuiFnBound as fnBound,
  gpuiLifetime as lt,
  gpuiNeedsStatefulId,
  gpuiNotify as notify,
  gpuiOutcomeType as outcome,
  gpuiReportFailure as report,
  gpuiStmt as stmt,
  gpuiStorage,
  gpuiStyType as sty,
  resolveGpuiCapabilities,
  wrapGpuiElement,
} from './gpui-bindings.ts';

const param = (name: string, type: Type): Param => ({ kind: 'param', pat: rIdent(name), type });
const selfRef = (mut = false): Param => ({ kind: 'self', ref: true, mut });
const fn = (
  name: string,
  params: Param[],
  ret: Type | undefined,
  body: Block,
  extra: Partial<Extract<Item, { kind: 'fn' }>> = {}
): Item => ({ kind: 'fn', name, params, ret, body, ...extra });
const pubFn: typeof fn = (...args) => ({ ...fn(...args), vis: 'pub' });
const derive = (...names: string[]) => [
  { meta: { path: path('derive'), args: names.map((n) => ({ path: path(n) })) } },
];
const node = rPath('node');
const setNode = (value: Expr) => assign(node, value);

function component(b: RustBody): Item[] {
  const { body, name: N, ty, x, types } = b;
  const projection = rType(`${N}Projection`);
  const appearance: Type = {
    kind: 'dyn',
    bounds: [fnBound([{ kind: 'ref', to: projection }, sty])],
  };
  const caps = resolveGpuiCapabilities(body, b.info);
  const self = rPath('self');
  const items: Item[] = [];

  // Props and their constructor.
  const required: Param[] = [];
  const inits = body.props.map((p, i) => {
    const id = b.propIds[i]!;
    if (p.default)
      return { name: id, value: x.own(x.expr({ kind: 'lit', value: p.default }, emptyEnv)) };
    if (types.data(p.type)?.kind === 'presence') return { name: id, value: rPath('None') };
    required.push(param(`arg_${i}`, ty(p.type)));
    return { name: id, value: rPath(`arg_${i}`) };
  });
  items.push(
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Debug'),
      name: `${N}Props`,
      fields: {
        kind: 'named',
        fields: body.props.map((p, i) => ({ vis: 'pub', name: b.propIds[i]!, type: ty(p.type) })),
      },
    },
    {
      kind: 'impl',
      self: rType(`${N}Props`),
      items: [
        pubFn('new', required, rType('Self'), {
          stmts: [],
          tail: { kind: 'struct', path: path('Self'), fields: inits.map(shorthand) },
        }),
      ],
    }
  );
  if (!required.length)
    items.push({
      kind: 'impl',
      trait: path('Default'),
      self: rType(`${N}Props`),
      items: [fn('default', [], rType('Self'), { stmts: [], tail: rCall('Self::new') })],
    });

  // Projection snapshot and its getters.
  const projected = body.projections.map((p, i) => ({
    name: b.projectionIds[i]!,
    type: body.behaviors.find((fn) => fn.binding.id === p.fn)!.binding.type,
    fn: p.fn,
  }));
  items.push(
    {
      kind: 'struct',
      vis: 'pub',
      attrs: derive('Clone', 'Debug'),
      name: `${N}Projection`,
      fields: { kind: 'named', fields: projected.map((p) => ({ name: p.name, type: ty(p.type) })) },
    },
    {
      kind: 'impl',
      self: projection,
      items: projected.map((p) => {
        const field = rField(self, p.name);
        const [ret, value]: [Type, Expr] =
          p.type === 'text'
            ? [{ kind: 'ref', to: rType('str') }, rMethod(field, 'as_str')]
            : p.type === 'tokens'
              ? [{ kind: 'ref', to: { kind: 'slice', of: rType('Str') } }, rMethod(field, 'as_ref')]
              : types.copy(p.type)
                ? [ty(p.type), field]
                : [{ kind: 'ref', to: ty(p.type) }, rBorrow(field)];
        return pubFn(p.name, [selfRef()], ret, { stmts: [], tail: value });
      }),
    }
  );

  if (body.signals.length) {
    items.push(
      {
        kind: 'enum',
        vis: 'pub',
        attrs: derive('Clone', 'Debug'),
        name: `${N}Signal`,
        variants: body.signals.map((s, i) => ({
          name: b.signalIds[i]!,
          fields: { kind: 'tuple', fields: [{ type: ty(s.type) }] },
        })),
      },
      emitter(rType(`${N}Signal`), N)
    );
  }
  if (b.mayFail) items.push(emitter(rType('p::SegmentFailure'), N));

  // Entity state (delegated to GPUI storage & capability binding layer).
  const storage = gpuiEntityStorage(b, appearance, caps);
  items.push({
    kind: 'struct',
    vis: 'pub',
    name: N,
    fields: { kind: 'named', fields: storage.fields },
  });

  // Actions facade.
  const methods: Item[] = [];
  if (b.actions.length) {
    const owner = rField(self, 'owner'),
      ctx = rField(self, 'cx');
    items.push(
      {
        kind: 'struct',
        vis: 'pub',
        name: `${N}Actions`,
        generics: [lt('a'), lt('app')],
        fields: {
          kind: 'named',
          fields: [
            { name: 'owner', type: { kind: 'ref', lifetime: 'a', mut: true, to: rType(N) } },
            {
              name: 'cx',
              type: {
                kind: 'ref',
                lifetime: 'a',
                mut: true,
                to: rType('Cx', [lt('app'), rType(N)]),
              },
            },
          ],
        },
      },
      {
        kind: 'impl',
        self: rType(`${N}Actions`, [lt('_'), lt('_')]),
        items: b.actions.map((a) => {
          const ps = [selfRef(true), ...a.params];
          if (a.type === 'unit') {
            const run = rMethod(rPath('__pui_v'), `__pui_action_${a.index}`, [
              rPath('__pui_c'),
              ...a.args,
            ]);
            return pubFn(a.name, ps, outcome, {
              stmts: [],
              tail: rCall('p::dispatch_action', [
                { kind: 'bool', value: true },
                owner,
                ctx,
                closure(['__pui_v', '__pui_c'], run, true),
                report(a.mayFail),
              ]),
            });
          }
          const direct = rMethod(
            rMethod(owner, `__pui_value_${a.index}`, [ctx, ...a.args]),
            'into'
          );
          const submit = rMethod(rPath('owner'), `__pui_submit_value_${a.index}`, [
            cx,
            ...a.args,
            rPath('reply'),
          ]);
          return pubFn(a.name, ps, rType('p::ValueOutcome', [ty(a.type)]), {
            stmts: [
              stmt({
                kind: 'if',
                cond: { kind: 'unary', op: '!', expr: rCall('p::is_delivering', [ctx]) },
                then: { stmts: [stmt({ kind: 'return', value: direct })] },
              }),
            ],
            tail: rCall('p::queue_value', [
              { kind: 'bool', value: true },
              owner,
              ctx,
              closure(['owner', 'cx', 'reply'], submit, true),
            ]),
          });
        }),
      }
    );
  }

  // Construction, appearance, projection and props.
  methods.push(
    pubFn('new', storage.ctorParams, rType('Self'), {
      stmts: b.fieldInits(),
      tail: { kind: 'struct', path: path('Self'), fields: storage.ctorFields },
    }),
    pubFn(
      'with_appearance',
      [
        { kind: 'self', mut: true },
        param('s', { kind: 'impl', bounds: [...appearance.bounds, lt('static')] } as Type),
      ],
      rType('Self'),
      {
        stmts: [
          assign(rField(self, 'appearance'), rCall('Some', [rCall('Box::new', [rPath('s')])])),
        ],
        tail: self,
      }
    ),
    pubFn('projection', [selfRef()], projection, {
      stmts: [],
      tail: {
        kind: 'struct',
        path: path(`${N}Projection`),
        fields: projected.map((p) => ({ name: p.name, value: x.own(b.value(p.fn, 'self')) })),
      },
    })
  );
  const changed = b.propsChanged();
  const setProps: Stmt[] = changed
    ? [
        { kind: 'let', pat: rIdent('changed'), init: changed },
        assign(rField(self, 'props'), rPath('props')),
        stmt({
          kind: 'if',
          cond: rPath('changed'),
          then: { stmts: [...b.acceptInputs(), notify] },
        }),
      ]
    : [assign(rField(self, 'props'), rPath('props'))];
  const hasEntries = b.entries.length > 0;
  methods.push(
    pubFn(
      'set_props',
      [selfRef(true), param('props', rType(`${N}Props`)), param('cx', cxType)],
      hasEntries ? outcome : undefined,
      { stmts: setProps, tail: hasEntries ? rPath('ActionOutcome::Committed') : undefined }
    )
  );
  if (b.actions.length)
    methods.push(
      pubFn(
        'actions',
        [
          { kind: 'self', ref: true, mut: true, lifetime: 'a' },
          param('cx', {
            kind: 'ref',
            lifetime: 'a',
            mut: true,
            to: rType('Cx', [lt('app'), rType('Self')]),
          }),
        ],
        rType(`${N}Actions`, [lt('a'), lt('app')]),
        {
          stmts: [],
          tail: {
            kind: 'struct',
            path: path(`${N}Actions`),
            fields: [{ name: 'owner', value: self }, { name: 'cx' }],
          },
        },
        { generics: [lt('a'), lt('app')] }
      )
    );
  for (const a of b.entries) {
    const ps = [selfRef(true), param('cx', cxType), ...a.params];
    if (a.type === 'unit') {
      methods.push(fn(`__pui_action_${a.index}`, ps, outcome, a.body));
      continue;
    }
    const completion = rType('p::ValueCompletion', [ty(a.type)]);
    methods.push(
      fn(`__pui_value_${a.index}`, ps, completion, a.body),
      fn(
        `__pui_submit_value_${a.index}`,
        [...ps, param('reply', rType('p::ValueReply', [ty(a.type)]))],
        undefined,
        {
          stmts: [
            stmt(
              rMethod(rPath('reply'), 'complete', [
                rMethod(self, `__pui_value_${a.index}`, [cx, ...a.args]),
              ])
            ),
          ],
        }
      )
    );
  }

  // Render tree: text values are read first, then element builders in view order.
  // Text under a button is its bare label child and names it unless `accessible.name` overrides.
  const texts: Stmt[] = [];
  const labels: string[] = [];
  let seq = 0;
  const element = (view: ViewNode, root: boolean, inButton: boolean): Block => {
    const i = seq++;
    const id = i === 0 ? body.name : `${body.name}/${i}`;
    const el = view as HtmlView;
    const presses = root ? (body.connections ?? []) : [];
    const button = gpuiElementButtonRole(el, root, presses, caps);
    const disabledFn = gpuiDisabledFn(el, root, caps);
    const named = labels.length;
    const children = el.children.map((child): Expr => {
      if (child.kind === 'text') {
        const t = seq++;
        const name = `text_${t}`;
        texts.push({
          kind: 'let',
          pat: rIdent(name),
          init: rCall('Str::from', [b.value(child.value, 'self').e]),
        });
        if (button || inButton) {
          labels.push(name);
          return rPath(name);
        }
        return rCall('g::Text::new', [elementId(x.text(`${body.name}/${t}`)), rPath(name)]);
      }
      return { kind: 'block', block: element(child, false, button || inButton) };
    });
    const label = labels.slice(named);
    if (!inButton) labels.length = named;
    let base: Expr = rCall('g::div');
    if (el.tag === 'span' || el.tag === 'i') base = rMethod(rMethod(base, 'flex'), 'flex_row');
    if (gpuiNeedsStatefulId(el, root, button, caps)) {
      base = rMethod(base, 'id', [
        { kind: 'tuple', items: [x.text(id), rMethod(cx, 'entity_id')] },
      ]);
      if (button || el.tag === 'section')
        base = rMethod(base, 'role', [rPath(button ? 'g::Role::Button' : 'g::Role::Section')]);
    }
    const lines: Stmt[] = [
      { kind: 'let', pat: rIdent('node', true), init: base },
      ...applyGpuiPreChildCapabilities(b, el, root, button, label, caps),
      ...bindGpuiElementEvents(b, el, root, button, disabledFn, presses, caps),
    ];
    for (const child of children) lines.push(setNode(rMethod(node, 'child', [child])));
    lines.push(...applyGpuiPostChildCapabilities(b, root, caps));
    return {
      stmts: lines,
      tail: wrapGpuiElement(b, root, disabledFn, caps),
    };
  };

  const root = element(body.view, true, false);
  const traits = [
    'InteractiveElement',
    'IntoElement',
    'ParentElement',
    'StatefulInteractiveElement',
    'Styled',
  ];
  const render: Item = {
    kind: 'impl',
    trait: path('g::Render'),
    self: rType(N),
    items: [
      fn(
        'render',
        [
          selfRef(true),
          param('_window', { kind: 'ref', mut: true, to: rType('g::Window') }),
          param('cx', cxType),
        ],
        { kind: 'impl', bounds: [{ kind: 'path', path: path('g::IntoElement') }] },
        {
          stmts: [
            ...traits.map(
              (t): Stmt => ({
                kind: 'item',
                item: { kind: 'use', tree: { path: ['g', t], alias: '_' } },
              })
            ),
            ...texts,
            ...root.stmts,
          ],
          tail: root.tail,
        }
      ),
    ],
  };
  items.push({ kind: 'impl', self: rType(N), items: [...methods, ...b.helpers()] }, render);
  return items;
}

const emptyEnv: RustEnv = {
  locals: new Map(),
  narrowed: new Map(),
  read: () => {
    throw new Error('a default reads no storage');
  },
  lastUse: new Set(),
};
const shorthand = ({ name, value }: { name: string; value: Expr }) =>
  value.kind === 'path' && value.path.segments.length === 1 && value.path.segments[0]!.name === name
    ? { name }
    : { name, value };
const elementId = (id: Expr) =>
  rMethod({ kind: 'tuple', items: [id, rMethod(cx, 'entity_id')] }, 'into');
const emitter = (event: Type, owner: string): Item => ({
  kind: 'impl',
  trait: { segments: [{ name: 'g' }, { name: 'EventEmitter', args: [event] }] },
  self: rType(owner),
  items: [],
});

const ALLOW = [
  'non_snake_case',
  'non_camel_case_types',
  'non_upper_case_globals',
  'unused_variables',
  'unused_mut',
  'unused_imports',
  'unused_parens',
  'dead_code',
  'unreachable_code',
  'unreachable_patterns',
];

export const gpuiHost: RustHost = {
  storage: gpuiStorage,
  repaint: () => notify,
  committed: () => rPath('ActionOutcome::Committed'),
  failure: (reason, file, start, end) => ({
    kind: 'struct',
    path: path('p::SegmentFailure'),
    fields: [
      { name: 'reason', value: reason },
      { name: 'file', value: file },
      { name: 'start', value: { kind: 'int', value: start } },
      { name: 'end', value: { kind: 'int', value: end } },
    ],
  }),
  component,
  module: (name, items) => [
    {
      kind: 'mod',
      attrs: [{ meta: { path: path('allow'), args: ALLOW.map((a) => ({ path: path(a) })) } }],
      name,
      items: [
        { kind: 'use', global: true, tree: { path: ['gpui'], alias: 'g' } },
        {
          kind: 'use',
          global: true,
          tree: {
            path: ['proto_ui_gpui_support'],
            group: [{ path: ['self'], alias: 'p' }, { path: ['ActionOutcome'] }],
          },
        },
        {
          kind: 'type',
          name: 'Cx',
          generics: [lt('a'), { kind: 'type', name: 'T' }],
          type: rType('g::Context', [lt('a'), rType('T')]),
        },
        { kind: 'type', name: 'Str', type: rType('g::SharedString') },
        { kind: 'type', name: 'Sty', type: rType('g::StyleRefinement') },
        ...items,
      ],
    },
    { kind: 'use', vis: 'pub', tree: { path: ['self', name], glob: true } },
  ],
};
