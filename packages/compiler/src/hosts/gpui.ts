/** GPUI bindings for a lowered native Rust component: entity state, construction, props,
 * appearance, the actions facade and the render tree. Behaviors arrive already lowered. */
import {
  capabilityOf,
  viewNodes,
  type EventConnection,
  type HtmlView,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Stmt,
  type Type,
} from '../emit/rust-ast.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, rStr, rType } from '../emit/rust-data.ts';
import type { RustEnv, Val } from '../emit/rust-expr.ts';
import { NATIVE_POINTER_EVENTS, type RustBody, type RustHost } from '../emit/rust-local.ts';

const stmt = (expr: Expr): Stmt => ({ kind: 'expr', expr });
const assign = (left: Expr, right: Expr): Stmt => stmt({ kind: 'binary', op: '=', left, right });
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
const lt = (name: string) => ({ kind: 'lifetime' as const, name });
const cx = rPath('cx');
const cxType: Type = { kind: 'ref', mut: true, to: rType('Cx', [rType('Self')]) };
const sty: Type = { kind: 'ref', mut: true, to: rType('Sty') };
const fnBound = (params: Type[]) => ({
  kind: 'path' as const,
  path: { segments: [{ name: 'Fn', fn: { params } }] },
});
const outcome = rType('ActionOutcome');
const notify = stmt(rMethod(cx, 'notify'));
const node = rPath('node');
const setNode = (value: Expr) => assign(node, value);

function component(b: RustBody): Item[] {
  const { body, name: N, ty, x, types } = b;
  const projection = rType(`${N}Projection`);
  const appearance: Type = {
    kind: 'dyn',
    bounds: [fnBound([{ kind: 'ref', to: projection }, sty])],
  };
  const styled = [...viewNodes(body.view)].some((n) => n.kind === 'element' && n.style);
  const focus = Boolean(capabilityOf(body.capabilities, 'focus'));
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

  // Entity state.
  const fields = [
    { name: 'props', type: rType(`${N}Props`) },
    { name: 'appearance', type: rType('Option', [rType('Box', [appearance])]) },
    ...body.fields.map((f, i) => ({ name: `field_${i}`, type: ty(f.binding.type) })),
    ...(focus ? [{ name: 'focus_handle', type: rType('g::FocusHandle') }] : []),
    ...(styled
      ? [
          {
            name: 'resolve_token',
            type: rType('Box', [
              { kind: 'dyn', bounds: [fnBound([{ kind: 'ref', to: rType('str') }, sty])] },
            ]),
          },
        ]
      : []),
  ];
  items.push({ kind: 'struct', vis: 'pub', name: N, fields: { kind: 'named', fields } });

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
    pubFn(
      'new',
      [
        param('props', rType(`${N}Props`)),
        ...(styled
          ? [
              param('resolve_token', {
                kind: 'impl',
                bounds: [fnBound([{ kind: 'ref', to: rType('str') }, sty]), lt('static')],
              } as Type),
            ]
          : []),
        ...(focus ? [param('cx', cxType)] : []),
      ],
      rType('Self'),
      {
        stmts: b.fieldInits(),
        tail: {
          kind: 'struct',
          path: path('Self'),
          fields: [
            { name: 'props' },
            { name: 'appearance', value: rPath('None') },
            ...body.fields.map((_, i) => ({ name: `field_${i}` })),
            ...(focus ? [{ name: 'focus_handle', value: rMethod(cx, 'focus_handle') }] : []),
            ...(styled
              ? [{ name: 'resolve_token', value: rCall('Box::new', [rPath('resolve_token')]) }]
              : []),
          ],
        },
      }
    ),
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

  // Render tree: text values are read first, then the element builders in view order.
  // Text under a button is its bare label child and names it.
  const texts: Stmt[] = [];
  const labels: string[] = [];
  let seq = 0;
  const pointerButtons = (event: string): Expr =>
    event === 'pointer.move'
      ? {
          kind: 'if',
          cond: rMethod(rField(rPath('ev'), 'pressed_button'), 'is_some'),
          then: { stmts: [], tail: rStr('active') },
          else: { stmts: [], tail: rStr('none') },
        }
      : event === 'pointer.down'
        ? rStr('active')
        : event === 'pointer.up'
          ? rStr('unknown')
          : rField(rPath('ev'), 'buttons');
  const pointerRecord = (event: string, payloadType: ValueType): Expr => {
    const index = b.types.index(payloadType);
    const record = b.types.record(payloadType);
    const members = b.types.members[index]!;
    const pointerType =
      event === 'pointer.enter' || event === 'pointer.leave' ? 'unknown' : 'mouse';
    return {
      kind: 'struct',
      path: path(b.types.names[index]!),
      fields: record.fields.map((field, j) => ({
        name: members[j]!,
        value: rCall('String::from', [
          field.name === 'pointerButtons' ? pointerButtons(event) : rStr(pointerType),
        ]),
      })),
    };
  };
  const eventStatements = (
    event: string,
    connections: readonly EventConnection[],
    guard?: Expr
  ): Stmt[] => {
    const stmts: Stmt[] = [];
    if (guard)
      stmts.push(
        stmt({
          kind: 'if',
          cond: guard,
          then: { stmts: [stmt({ kind: 'return' })] },
        })
      );
    const inputs: (Val | undefined)[] = [];
    connections.forEach((connection, i) => {
      if (!connection.payload) {
        inputs.push(undefined);
        return;
      }
      const name = `input_${i}`;
      stmts.push({
        kind: 'let',
        pat: rIdent(name),
        init: pointerRecord(event, connection.payload),
      });
      inputs.push({ e: rPath(name), t: connection.payload, owned: true });
    });
    connections.forEach((connection, i) => {
      if (!connection.response) return;
      const when = b.body.behaviors.find((fn) => fn.binding.id === connection.response!.when);
      const arg = inputs[i];
      const args = when && when.params.length > 0 && arg ? [arg] : [];
      stmts.push(
        stmt({
          kind: 'if',
          cond: b.value(connection.response.when, 'view', args).e,
          then: { stmts: [stmt(rMethod(rPath('window'), 'prevent_default'))] },
        })
      );
    });
    connections.forEach((connection, i) => {
      const entry = b.entry(connection.fn);
      const input = inputs[i];
      stmts.push(dispatchEntry(connection.fn, input && entry.params.length > 0 ? [input.e] : []));
    });
    return stmts;
  };
  const element = (view: ViewNode, root: boolean, inButton: boolean): Block => {
    const i = seq++;
    const id = i === 0 ? body.name : `${body.name}/${i}`;
    const el = view as HtmlView;
    const rootConnections = root ? (body.connections ?? []) : [];
    const presses = rootConnections.filter((c) => c.event === 'press.commit');
    const pointerConnections = rootConnections.filter((c) => NATIVE_POINTER_EVENTS.has(c.event));
    const button = el.tag === 'button' || Boolean(el.disabled) || presses.length > 0;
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
    if (button || el.tag === 'section' || (root && (focus || rootConnections.length > 0))) {
      base = rMethod(base, 'id', [
        { kind: 'tuple', items: [x.text(id), rMethod(cx, 'entity_id')] },
      ]);
      if (button || el.tag === 'section')
        base = rMethod(base, 'role', [rPath(button ? 'g::Role::Button' : 'g::Role::Section')]);
    }
    const lines: Stmt[] = [{ kind: 'let', pat: rIdent('node', true), init: base }];
    if (button && label.length)
      lines.push(
        setNode(
          rMethod(node, 'aria_label', [
            label.length === 1
              ? rMethod(rPath(label[0]!), 'clone')
              : rMethod(
                  { kind: 'array', items: label.map((n) => rMethod(rPath(n), 'as_str')) },
                  'concat'
                ),
          ])
        )
      );
    if (el.style) {
      lines.push(
        { kind: 'let', pat: rIdent('tokens'), init: b.value(el.style, 'self').e },
        stmt({
          kind: 'for',
          pat: rIdent('t'),
          iter: rMethod(rPath('tokens'), 'iter'),
          body: {
            stmts: [
              stmt(
                rCall(rField(self, 'resolve_token'), [
                  rMethod(rPath('t'), 'as_str'),
                  rMethod(node, 'style'),
                ])
              ),
            ],
          },
        })
      );
    }
    const position = root ? capabilityOf(body.capabilities, 'positioning') : undefined;
    if (position) {
      lines.push(setNode(rMethod(node, 'absolute')));
      for (const [input, side] of [
        ['x', 'left'],
        ['y', 'top'],
      ] as const) {
        const fnId = position.inputs.find((p) => p.name === input)?.fn;
        if (fnId)
          lines.push(
            setNode(
              rMethod(node, side, [
                rCall('g::px', [{ kind: 'cast', expr: b.value(fnId, 'self').e, to: rType('f32') }]),
              ])
            )
          );
      }
    }
    if (root && focus)
      lines.push(setNode(rMethod(node, 'track_focus', [rBorrow(rField(self, 'focus_handle'))])));
    if (root)
      lines.push(
        stmt({
          kind: 'if',
          cond: {
            kind: 'let',
            pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('a')] },
            expr: rBorrow(rField(self, 'appearance')),
          },
          then: {
            stmts: [
              stmt(rCall('a', [rBorrow(rMethod(self, 'projection')), rMethod(node, 'style')])),
            ],
          },
        })
      );
    if (el.tabIndex)
      lines.push(
        setNode(
          rMethod(node, 'tab_index', [
            { kind: 'cast', expr: b.value(el.tabIndex, 'self').e, to: rType('isize') },
          ])
        )
      );
    // A button is focusable and commits on click unless its disabled value holds, which the
    // listener reads again from the view it is delivered to.
    const inputs: Stmt[] = [];
    if (button && !el.tabIndex)
      inputs.push(setNode(rMethod(node, 'tab_index', [{ kind: 'int', value: 0 }])));
    if (presses.length) {
      const guard: Stmt[] = el.disabled
        ? [
            stmt({
              kind: 'if',
              cond: b.value(el.disabled, 'view').e,
              then: { stmts: [stmt({ kind: 'return' })] },
            }),
          ]
        : [];
      const listener: Expr = {
        kind: 'closure',
        params: [
          { pat: rIdent('view') },
          { pat: { kind: 'wild' }, type: { kind: 'ref', to: rType('g::ClickEvent') } },
          { pat: { kind: 'wild' } },
          { pat: rIdent('cx') },
        ],
        body: {
          kind: 'block',
          block: { stmts: [...guard, ...presses.map((c) => dispatchEntry(c.fn))] },
        },
      };
      inputs.push(setNode(rMethod(node, 'on_click', [rMethod(cx, 'listener', [listener])])));
    }
    if (root && pointerConnections.length) {
      const guard = el.disabled ? b.value(el.disabled, 'view').e : undefined;
      const pointerListener = (
        event: string,
        eventType: Type,
        connections: readonly EventConnection[]
      ): Expr =>
        rMethod(cx, 'listener', [
          {
            kind: 'closure',
            params: [
              { pat: rIdent('view') },
              { pat: rIdent('ev'), type: { kind: 'ref', to: eventType } },
              { pat: rIdent('window') },
              { pat: rIdent('cx') },
            ],
            body: {
              kind: 'block',
              block: { stmts: eventStatements(event, connections, guard) },
            },
          },
        ]);
      for (const [event, method, eventType] of [
        ['pointer.down', 'on_any_mouse_down', 'g::MouseDownEvent'],
        ['pointer.move', 'on_mouse_move', 'g::MouseMoveEvent'],
      ] as const) {
        const connections = pointerConnections.filter((c) => c.event === event);
        if (connections.length)
          inputs.push(
            setNode(
              rMethod(node, method, [
                pointerListener(event, rType(eventType), connections),
              ])
            )
          );
      }
      const up = pointerConnections.filter((c) => c.event === 'pointer.up');
      if (up.length)
        inputs.push(
          stmt(
            rMethod(rMethod(node, 'interactivity'), 'on_any_mouse_up', [
              pointerListener('pointer.up', rType('g::MouseUpEvent'), up),
            ])
          )
        );
    }
    if (el.disabled) {
      lines.push({ kind: 'let', pat: rIdent('disabled'), init: b.value(el.disabled, 'self').e });
      if (inputs.length)
        lines.push(
          stmt({
            kind: 'if',
            cond: { kind: 'unary', op: '!', expr: rPath('disabled') },
            then: { stmts: inputs },
          })
        );
    } else lines.push(...inputs);
    for (const child of children) lines.push(setNode(rMethod(node, 'child', [child])));
    let tail: Expr = el.disabled ? rCall('p::button_availability', [node, rPath('disabled')]) : node;
    const enters = pointerConnections.filter((c) => c.event === 'pointer.enter');
    const leaves = pointerConnections.filter((c) => c.event === 'pointer.leave');
    if (enters.length || leaves.length) {
      const guard = el.disabled ? b.value(el.disabled, 'view').e : undefined;
      const boundary = rMethod(cx, 'listener', [
        {
          kind: 'closure',
          params: [
            { pat: rIdent('view') },
            {
              pat: rIdent('ev'),
              type: { kind: 'ref', to: rType('p::input_boundary::PointerBoundaryEvent') },
            },
            { pat: rIdent('window') },
            { pat: rIdent('cx') },
          ],
          body: {
            kind: 'block',
            block: {
              stmts: [
                ...(guard
                  ? [
                      stmt({
                        kind: 'if',
                        cond: guard,
                        then: { stmts: [stmt({ kind: 'return' })] },
                      }),
                    ]
                  : []),
                stmt({
                  kind: 'if',
                  cond: rField(rPath('ev'), 'entered'),
                  then: { stmts: eventStatements('pointer.enter', enters) },
                  else: { stmts: eventStatements('pointer.leave', leaves) },
                }),
              ],
            },
          },
        },
      ]);
      tail = rCall('p::input_boundary::pointer_boundary', [tail, boundary]);
    }
    return { stmts: lines, tail };
  };
  // One delivered commit with optional connection arguments: the entry runs now, or after
  // the delivery in progress.
  const dispatchEntry = (fnId: string, args: readonly Expr[] = []): Stmt => {
    const e = b.entry(fnId);
    const v = rPath('__pui_v'),
      c = rPath('__pui_c');
    const run: Expr =
      e.type === 'unit'
        ? rMethod(v, `__pui_action_${e.index}`, [c, ...args])
        : {
            kind: 'if',
            cond: {
              kind: 'let',
              pat: {
                kind: 'tupleStruct',
                path: path('p::ValueCompletion::Failed'),
                items: [rIdent('f')],
              },
              expr: rMethod(v, `__pui_value_${e.index}`, [c, ...args]),
            },
            then: { stmts: [], tail: rCall('ActionOutcome::Failed', [rPath('f')]) },
            else: { stmts: [], tail: rPath('ActionOutcome::Committed') },
          };
    const call = rCall('p::dispatch_action', [
      { kind: 'bool', value: true },
      rPath('view'),
      cx,
      closure(['__pui_v', '__pui_c'], run, true),
      report(e.mayFail),
    ]);
    return e.mayFail
      ? stmt({
          kind: 'if',
          cond: {
            kind: 'let',
            pat: { kind: 'tupleStruct', path: path('ActionOutcome::Failed'), items: [rIdent('f')] },
            expr: call,
          },
          then: { stmts: [stmt(rMethod(cx, 'emit', [rPath('f')]))] },
        })
      : stmt(call);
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
const closure = (params: string[], body: Expr, move = false): Expr => ({
  kind: 'closure',
  move,
  params: params.map((p) => ({ pat: p === '_' ? { kind: 'wild' } : rIdent(p) })),
  body,
});
/** A deferred entry's failure is emitted once it runs. */
const report = (mayFail: boolean): Expr =>
  mayFail
    ? closure(['f', 'c'], rMethod(rPath('c'), 'emit', [rPath('f')]))
    : closure(['_', '_'], { kind: 'block', block: { stmts: [] } });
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
  repaint: () => notify,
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
