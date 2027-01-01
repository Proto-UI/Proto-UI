/** Flutter StatefulWidget class, Handle class, and empty-fallback prop resolver emission. */
import { viewNodes, type InputBinding, type SourceSpan } from '../../ir.ts';
import type { Class, Expr, Member, Param, Stmt, Type } from '../../emit/dart-ast.ts';
import {
  checkDartName,
  dartMemberName,
  OBJECT_MEMBERS,
  WIDGET_MEMBERS,
} from '../../emit/dart-names.ts';
import { eventPropName } from '../../targets/host-props.ts';
import { unsupportedHostName } from '../../targets/validate.ts';
import { associationsField, associationsParam } from '../flutter-control-label.ts';
import { checkHiddenTypes } from '../flutter-parts.ts';
import { bin, call, member, name, type FlutterBodyContext } from './ast.ts';
import { requestFocusBody } from './events.ts';

export function buildWidgetClass(ctx: FlutterBodyContext): Class {
  const {
    lib: { fw, omittedSentinel, sharedData },
    body,
    widget,
    stateCls,
    host,
    lowered,
  } = ctx;
  const { type } = lowered;
  // Widget: inputs and listeners in declaration order.
  const widgetFields = new Set<string>();
  const ctor: Param[] = [{ name: 'key', formal: 'super' }];
  const inits: { field: string; value: Expr }[] = [];
  const fields: Member[] = [];
  for (const p of body.props) {
    checkDartName(p.name, WIDGET_MEMBERS, 'Reserved Widget member.', p.source, [p.id]);
    widgetFields.add(p.name);
    const t = type(p.type);
    const isFallback = Boolean(p.empty);
    const fieldType: Type = isFallback ? { name: 'Object', nullable: true } : t;
    const listKind = sharedData.listKind(p.type);
    const optional = fieldType.nullable || p.default;
    const param: Param = listKind
      ? { name: p.name, type: fieldType }
      : { name: p.name, formal: 'this' };
    if (isFallback) param.default = name(omittedSentinel);
    else if (p.default) param.default = lowered.literal(p.default);
    if (!optional) param.required = true;
    ctor.push(param);
    if (listKind) {
      const elemType = sharedData.listElementType(p.type);
      if (isFallback) {
        const itemName = p.name === 'item' ? 'el' : 'item';
        const isNumberList = elemType.name === 'double';
        const elemCheck: Type = isNumberList ? { name: 'num' } : elemType;
        const itemsExpr: Expr = isNumberList
          ? call(member(name(p.name), 'map'), [
              {
                kind: 'closure',
                params: [{ name: itemName }],
                body: call(
                  member({ kind: 'as', expr: name(itemName), type: { name: 'num' } }, 'toDouble'),
                  []
                ),
              },
            ])
          : {
              kind: 'call',
              fn: member(name(p.name), 'cast'),
              types: [elemType],
              args: [],
            };
        inits.push({
          field: p.name,
          value: {
            kind: 'cond',
            test: bin(
              '&&',
              {
                kind: 'is',
                expr: name(p.name),
                type: { name: 'List', args: [{ name: 'Object', nullable: true }] },
              },
              call(member(name(p.name), 'every'), [
                {
                  kind: 'closure',
                  params: [{ name: itemName }],
                  body: { kind: 'is', expr: name(itemName), type: elemCheck },
                },
              ])
            ),
            then: {
              kind: 'call',
              fn: member({ kind: 'name', name: 'List', types: [elemType] }, 'unmodifiable'),
              args: [itemsExpr],
            },
            else: name(p.name),
          },
        });
      } else {
        const copy: Expr = {
          kind: 'call',
          fn: member({ kind: 'name', name: 'List', types: [elemType] }, 'unmodifiable'),
          args: [name(p.name)],
        };
        inits.push({
          field: p.name,
          value:
            listKind === 'opt'
              ? {
                  kind: 'cond',
                  test: bin('==', name(p.name), { kind: 'null' }),
                  then: { kind: 'null' },
                  else: copy,
                }
              : copy,
        });
      }
    }
    fields.push({ kind: 'field', final: true, type: fieldType, name: p.name });
  }
  for (const s of body.signals) {
    const cb = eventPropName(s.name);
    checkDartName(cb, WIDGET_MEMBERS, 'Reserved Widget member.', s.source, [s.id]);
    if (widgetFields.has(cb))
      unsupportedHostName(
        'Flutter',
        s.name,
        s.source,
        `Listener ${cb} conflicts with Widget member.`,
        [s.id]
      );
    widgetFields.add(cb);
    ctor.push({ name: cb, formal: 'this' });
    const t: Type =
      s.type === 'unit'
        ? { name: fw('VoidCallback'), nullable: true }
        : { name: fw('ValueChanged'), args: [type(s.type)], nullable: true };
    fields.push({ kind: 'field', final: true, type: t, name: cb });
  }
  const { controlLabel } = lowered.info;
  // A pair finds its association in the family.
  if (controlLabel && !controlLabel.pair) {
    ctor.push(associationsParam);
    fields.push(associationsField(host.support));
  }
  const slotNode = [...viewNodes(body.view)].find((n) => n.kind === 'slot');
  if (slotNode) {
    if (widgetFields.has('child'))
      unsupportedHostName(
        'Flutter',
        'child',
        slotNode.source,
        'Slot child conflicts with Widget member.',
        [body.id]
      );
    widgetFields.add('child');
    ctor.push({ name: 'child', formal: 'this' });
    fields.push({
      kind: 'field',
      final: true,
      type: { name: fw('Widget'), nullable: true },
      name: 'child',
    });
  }
  return {
    kind: 'class',
    name: widget,
    extends: { name: fw('StatefulWidget') },
    members: [
      { kind: 'ctor', const: !inits.length, params: [], named: ctor, inits },
      ...(fields.length ? [undefined, ...fields] : []),
      undefined,
      {
        kind: 'method',
        override: true,
        ret: { name: fw('State'), args: [{ name: widget }] },
        name: 'createState',
        body: call(name(stateCls)),
      },
    ],
  };
}

export function buildHandleDecls(ctx: FlutterBodyContext): {
  handleMembers: Member[];
  partTypes: Type[];
} {
  const { body, joined, retiring, focusCommand, blurCommand, focusNode, syncFocus, lowered } = ctx;
  const { type } = lowered;
  const { sharedData } = ctx.lib;
  // Handle: projections, then actions, guarded by the State's lifetime.
  const seen = new Map<string, { source: SourceSpan; bindings: string[] }>();
  const roleMembers = new Set(
    joined.flatMap(({ family, role }) => {
      const spec = family.ir.roles.find(({ name: n }) => family.roles.get(n) === role)!;
      return [
        ...spec.states.map((state) => state.name),
        ...spec.actions.map((action) => action.name),
        ...(spec.focusSelf ? ['focusSelf'] : []),
      ].map(dartMemberName);
    })
  );
  /** A member of the handle, marked when a part interface asks for it. */
  const claim = (exposed: string, fn: string) => {
    const n = dartMemberName(exposed);
    const source = body.behaviors.find((b) => b.binding.id === fn)?.binding.source ?? body.source;
    checkDartName(n, OBJECT_MEMBERS, 'Reserved Object member.', source, [fn]);
    if (seen.has(n)) unsupportedHostName('Flutter', n, source, 'Duplicate Handle member.', [fn]);
    seen.set(n, { source, bindings: [fn] });
    return { name: n, ...(roleMembers.has(n) ? { override: true } : {}) };
  };
  const state = name('_state');
  const guard: Stmt = {
    kind: 'if',
    cond: { kind: 'unary', op: '!', expr: member(state, 'mounted') },
    then: [
      {
        kind: 'expr',
        expr: {
          kind: 'throw',
          expr: call(name('StateError'), [{ kind: 'string', value: 'Disposed.' }]),
        },
      },
    ],
  };
  const actionGuard: Stmt = retiring
    ? {
        kind: 'if',
        cond: bin(
          '||',
          { kind: 'unary', op: '!', expr: member(state, 'mounted') },
          member(state, retiring)
        ),
        then: [guard.then[0]!],
      }
    : guard;
  const handleMembers: Member[] = [];
  for (const p of body.projections) {
    const exposed = claim(p.name, p.fn);
    const fn = body.behaviors.find((b) => b.binding.id === p.fn)!;
    handleMembers.push({
      kind: 'method',
      getter: true,
      ret: type(fn.binding.type),
      ...exposed,
      body: [guard, { kind: 'return', value: lowered.value(p.fn, state) }],
    });
  }
  for (const a of lowered.actions) {
    const action = body.actions.find((x) => x.name === a.name)!.fn;
    const exposed = claim(a.name, action);
    const defaults = body.behaviors.find((b) => b.binding.id === action)!.params;
    // Dart takes optional parameters only at the end. A default before a required
    // parameter stays required, so the public order is the authored one.
    const optionalFrom =
      defaults.findLastIndex((p) => !p.default && sharedData.data(p.type)?.kind !== 'optional') + 1;
    const optional = a.params.slice(optionalFrom).map((p, i) => {
      const value = defaults[optionalFrom + i]!.default;
      return value ? { ...p, default: lowered.literal(value) } : p;
    });
    handleMembers.push({
      kind: 'method',
      ret: a.ret,
      ...exposed,
      params: a.params.slice(0, optionalFrom),
      ...(optional.length ? { optionalParams: optional } : {}),
      body: [
        actionGuard,
        {
          kind: 'return',
          value: call(
            member(state, a.member),
            a.params.map((p) => name(p.name))
          ),
        },
      ],
    });
  }
  if (focusCommand) {
    const exposed = claim(focusCommand, body.id);
    handleMembers.push({
      kind: 'method',
      ret: { name: 'void' },
      ...exposed,
      namedParams: [
        {
          name: 'preventScroll',
          type: { name: 'bool' },
          default: { kind: 'bool', value: false },
        },
      ],
      body: [actionGuard, ...requestFocusBody(ctx, state)],
    });
  }
  if (blurCommand) {
    const exposed = claim(blurCommand, body.id);
    handleMembers.push({
      kind: 'method',
      ret: { name: 'void' },
      ...exposed,
      body: [
        actionGuard,
        { kind: 'expr', expr: call(member(member(state, focusNode), 'unfocus')) },
        ...(syncFocus ? [{ kind: 'expr' as const, expr: call(member(state, syncFocus)) }] : []),
      ],
    });
  }
  const textCommand = (
    command: string,
    method: 'resetValue' | 'setSelection',
    params: Pick<Extract<Member, { kind: 'method' }>, 'params' | 'optionalParams'>,
    args: Expr[]
  ) => {
    const exposed = claim(command, body.id);
    handleMembers.push({
      kind: 'method',
      ret: { name: 'bool' },
      ...exposed,
      ...params,
      body: [
        guard,
        ...(retiring
          ? [
              {
                kind: 'if' as const,
                cond: member(state, retiring),
                then: [{ kind: 'return' as const, value: { kind: 'bool' as const, value: false } }],
              },
            ]
          : []),
        { kind: 'return', value: call(member(member(state, ctx.textCtrl!), method), args) },
      ],
    });
  };
  const textMeta = ctx.textCap?.meta;
  if (textMeta?.reset && ctx.textCtrl)
    textCommand(
      textMeta.reset,
      'resetValue',
      { optionalParams: [{ name: 'value', type: { name: 'String', nullable: true } }] },
      [name('value')]
    );
  if (textMeta?.select && ctx.textCtrl)
    textCommand(
      textMeta.select,
      'setSelection',
      { params: ['anchor', 'focus'].map((param) => ({ name: param, type: { name: 'double' } })) },
      [name('anchor'), name('focus')]
    );
  checkHiddenTypes(handleMembers, seen);
  const partTypes = joined.map(({ role }): Type => ({ name: role.type }));
  return { handleMembers, partTypes };
}

export function buildFallbackPropSupport(ctx: FlutterBodyContext): {
  fallbackInitStmts: Stmt[];
  fallbackUpdateStmts: Stmt[];
  fallbackMethods: Member[];
} {
  const {
    lib: { omittedSentinel, sharedData },
    fallbackProps,
    fallbackFields,
    fallbackResolvers,
    lowered,
  } = ctx;
  const { type } = lowered;
  /** What the prop is when the host leaves it out. */
  const base = (p: InputBinding): Expr =>
    p.default ? lowered.literal(p.default) : { kind: 'null' };
  const fallbackInitStmts: Stmt[] = fallbackProps.map((p) => ({
    kind: 'expr',
    expr: bin(
      '=',
      name(fallbackFields.get(p.name)!),
      call(name(fallbackResolvers.get(p.name)!), [member(name('widget'), p.name), base(p)])
    ),
  }));
  const fallbackUpdateStmts: Stmt[] = fallbackProps.map((p) => ({
    kind: 'expr',
    expr: bin('=', name(fallbackFields.get(p.name)!), {
      kind: 'cond',
      test: call(name('identical'), [member(name('widget'), p.name), name(omittedSentinel)]),
      then: base(p),
      else: call(name(fallbackResolvers.get(p.name)!), [
        member(name('widget'), p.name),
        name(fallbackFields.get(p.name)!),
      ]),
    }),
  }));
  const fallbackMethods: Member[] = fallbackProps.map((p) => {
    const t = type(p.type);
    const data = sharedData.data(p.type);
    const inner = data?.kind === 'presence' ? data.value : p.type;
    const v = name('v');
    const params: Param[] = [
      { name: 'v', type: { name: 'Object', nullable: true } },
      { name: 'fallback', type: t },
    ];
    if (inner === 'number' || p.empty === 'accept') {
      const n = name('n');
      /** What an optional prop that may be null holds: a record, so that null is not left out. */
      const held = (value: Expr): Expr =>
        p.empty === 'accept' && data?.kind === 'presence' ? sharedData.boxed(value) : value;
      const validCond: Expr = p.constraints
        ? { kind: 'unary', op: '!', expr: lowered.numberInvalid(n, p.constraints) }
        : member(n, 'isFinite');
      return {
        kind: 'method',
        ret: t,
        name: fallbackResolvers.get(p.name)!,
        params,
        body: [
          ...(p.empty === 'accept'
            ? [
                {
                  kind: 'if' as const,
                  cond: bin('==', v, { kind: 'null' }),
                  then: [{ kind: 'return' as const, value: held({ kind: 'null' }) }],
                },
              ]
            : []),
          {
            kind: 'if',
            cond: { kind: 'is', expr: v, type: { name: 'num' } },
            then: [
              {
                kind: 'final',
                name: 'n',
                type: { name: 'double' },
                init: call(member(v, 'toDouble'), []),
              },
              { kind: 'if', cond: validCond, then: [{ kind: 'return', value: held(n) }] },
            ],
          },
          { kind: 'return', value: name('fallback') },
        ],
      };
    }
    if (sharedData.data(inner)?.kind === 'number-list') {
      const list = name('list');
      const validCond: Expr = p.constraints
        ? { kind: 'unary', op: '!', expr: lowered.numberListInvalid(list, p.constraints) }
        : {
            kind: 'unary',
            op: '!',
            expr: call(member(list, 'any'), [
              {
                kind: 'closure',
                params: [{ name: 'item' }],
                body: [
                  {
                    kind: 'return',
                    value: { kind: 'unary', op: '!', expr: member(name('item'), 'isFinite') },
                  },
                ],
              },
            ]),
          };
      return {
        kind: 'method',
        ret: t,
        name: fallbackResolvers.get(p.name)!,
        params,
        body: [
          {
            kind: 'if',
            cond: bin(
              '&&',
              {
                kind: 'is',
                expr: v,
                type: { name: 'List', args: [{ name: 'Object', nullable: true }] },
              },
              call(member(v, 'every'), [
                {
                  kind: 'closure',
                  params: [{ name: 'item' }],
                  body: { kind: 'is', expr: name('item'), type: { name: 'num' } },
                },
              ])
            ),
            then: [
              {
                kind: 'final',
                name: 'list',
                type: type(inner),
                init: {
                  kind: 'call',
                  fn: member(
                    { kind: 'name', name: 'List', types: [{ name: 'double' }] },
                    'unmodifiable'
                  ),
                  args: [
                    call(member(v, 'map'), [
                      {
                        kind: 'closure',
                        params: [{ name: 'item' }],
                        body: call(
                          member(
                            { kind: 'as', expr: name('item'), type: { name: 'num' } },
                            'toDouble'
                          ),
                          []
                        ),
                      },
                    ]),
                  ],
                },
              },
              { kind: 'if', cond: validCond, then: [{ kind: 'return', value: list }] },
            ],
          },
          { kind: 'return', value: name('fallback') },
        ],
      };
    }
    if (sharedData.listKind(p.type)) {
      const elemType = sharedData.listElementType(p.type);
      return {
        kind: 'method',
        ret: t,
        name: fallbackResolvers.get(p.name)!,
        params,
        body: [
          {
            kind: 'if',
            cond: bin(
              '&&',
              {
                kind: 'is',
                expr: v,
                type: { name: 'List', args: [{ name: 'Object', nullable: true }] },
              },
              call(member(v, 'every'), [
                {
                  kind: 'closure',
                  params: [{ name: 'item' }],
                  body: { kind: 'is', expr: name('item'), type: elemType },
                },
              ])
            ),
            then: [
              {
                kind: 'return',
                value: {
                  kind: 'call',
                  fn: member({ kind: 'name', name: 'List', types: [elemType] }, 'unmodifiable'),
                  args: [
                    {
                      kind: 'call',
                      fn: member(v, 'cast'),
                      types: [elemType],
                      args: [],
                    },
                  ],
                },
              },
            ],
          },
          { kind: 'return', value: name('fallback') },
        ],
      };
    }
    let validCond: Expr = { kind: 'is', expr: v, type: type(inner) };
    if (p.options) {
      validCond = bin(
        '&&',
        validCond,
        call(
          member(
            {
              kind: 'list',
              const: true,
              type: { name: 'String' },
              items: p.options.map((opt) => ({ kind: 'string', value: opt })),
            },
            'contains'
          ),
          [v]
        )
      );
    }
    return {
      kind: 'method',
      ret: t,
      name: fallbackResolvers.get(p.name)!,
      params,
      body: [
        { kind: 'if', cond: validCond, then: [{ kind: 'return', value: v }] },
        { kind: 'return', value: name('fallback') },
      ],
    };
  });
  return { fallbackInitStmts, fallbackUpdateStmts, fallbackMethods };
}
