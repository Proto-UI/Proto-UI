/**
 * Capability operation expressions, anatomy lookups, extern await operations,
 * and committed effect delivery for native Dart lowering.
 */
import {
  bitsToNumber,
  capabilityOf,
  type CommitEffect,
  type ComponentBody,
  type DataType,
  type Expr as IrExpr,
  type Stmt as IrStmt,
  type ValueType,
  recordFields,
} from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import type { NameAllocator } from './names.ts';
import type { Expr, Stmt, Type } from './dart-ast.ts';
import type { DartData } from './dart-data.ts';
import { dartMemberName } from './dart-names.ts';
import { bin, call, forkEnv, member, name, type DartEnv, type DartHost } from './dart-values.ts';

type CommitCall = Extract<CommitEffect, { kind: 'call' }>;

export interface DartCapsContext {
  readonly unit: LoweredUnit;
  readonly body: ComponentBody;
  readonly host: DartHost;
  readonly data: DartData;
  dataOf(t: ValueType | undefined): DataType | undefined;
  type(t: ValueType, generic?: boolean): Type;
  sameHelper(t: ValueType): string;
  methodName(id: string): string;
  locals(): NameAllocator;
  markTaskRequested(fnId: string): void;
  markActionRequested(fnId: string): void;
  expr(e: IrExpr, env: DartEnv | undefined): Expr;
  typeOf(e: IrExpr, env: DartEnv | undefined): ValueType | undefined;
  constBool(e: IrExpr, env: DartEnv | undefined): boolean | undefined;
}

export const textOf = (e: IrExpr | undefined): string => {
  if (e?.kind !== 'lit' || e.value.kind !== 'text')
    throw new Error('an anatomy operation reached Dart lowering without its static name');
  return e.value.value;
};

export const wholeOf = (e: IrExpr): number | undefined => {
  const value = e.kind === 'lit' && e.value.kind === 'number' ? bitsToNumber(e.value.bits) : NaN;
  return Number.isSafeInteger(value) && !Object.is(value, -0) ? value : undefined;
};

/** One look at the parts of a family. Admission has refused every other operation. */
export function lowerAnatomyExpr(
  ctx: DartCapsContext,
  e: Extract<IrExpr, { kind: 'capOp' }>,
  env: DartEnv | undefined
): Expr {
  const [first, second, third, fourth] = e.args;
  const parts = (role: string) => member(member(ctx.host.family!(textOf(first)), role), 'ordered');
  const double = (value: Expr) => call(member(value, 'toDouble'));
  if (e.op === 'partsOf') return parts(ctx.host.role!(textOf(first), textOf(second)));
  if (e.op === 'descendantsOf') {
    const role = member(
      ctx.host.family!(textOf(first)),
      ctx.host.role!(textOf(first), textOf(second))
    );
    return call(member(role, 'within'), [ctx.expr(third!, env)]);
  }
  if (e.op === 'indexOfSelf')
    return double(
      call(member(parts(ctx.host.role!(textOf(first))), 'indexOf'), [ctx.host.self!(textOf(first))])
    );
  if (e.op === 'idOfSelf') {
    const own = ctx.host.idOfSelf?.(textOf(first));
    if (!own) throw new Error('anatomy.idOfSelf reached Dart lowering without a host binding');
    return own;
  }
  if (e.op === 'indexOfId')
    return call(name(ctx.host.support('protoPartsIndexOfId')), [
      ctx.expr(first!, env),
      ctx.expr(second!, env),
    ]);
  if (e.op === 'partId')
    return call(name(ctx.host.support('protoPartId')), [ctx.expr(first!, env)]);
  const on = ctx.expr(first!, env);
  if (e.op === 'length') return double(member(on, 'length'));
  if (e.op === 'step')
    return call(name(ctx.host.support('protoPartsStep')), [
      on,
      ctx.expr(second!, env),
      ctx.expr(third!, env),
      ctx.expr(fourth!, env),
    ]);
  if (e.op === 'values') {
    const state = textOf(second);
    const item = (env ? env.names.scope() : ctx.locals()).take('part');
    return call(name(ctx.host.support('protoPartsValues')), [
      on,
      {
        kind: 'closure',
        params: [{ name: item }],
        body: member(name(item), dartMemberName(state)),
      },
    ]);
  }
  if (e.op === 'record') {
    const item = (env ? env.names.scope() : ctx.locals()).take('part');
    const read = (state: IrExpr | undefined): Expr => ({
      kind: 'closure',
      params: [{ name: item }],
      body: member(name(item), dartMemberName(textOf(state))),
    });
    return call(name(ctx.host.support('protoPartsRecord')), [on, read(second), read(third)]);
  }
  if (e.op === 'matchPrefix') {
    const item = (env ? env.names.scope() : ctx.locals()).take('part');
    const body = member(name(item), dartMemberName(textOf(second)));
    return call(name(ctx.host.support('protoPartsMatchPrefix')), [
      on,
      { kind: 'closure', params: [{ name: item }], body },
      ctx.expr(third!, env),
      ctx.expr(fourth!, env),
    ]);
  }
  if (e.op === 'get') return member(on, dartMemberName(textOf(second)));
  if (e.op === 'at') {
    const index = wholeOf(second!);
    if (index === 0) return member(on, 'first');
    return call(member(on, 'elementAt'), [
      index === undefined || index < 0
        ? call(member(ctx.expr(second!, env), 'toInt'))
        : { kind: 'int', value: index },
    ]);
  }
  if (e.op === 'whereIn') {
    const state = textOf(second);
    const item = (env ? env.names.scope() : ctx.locals()).take('part');
    return call(name(ctx.host.support('protoPartsWhereIn')), [
      on,
      ctx.expr(third!, env),
      {
        kind: 'closure',
        params: [{ name: item }],
        body: member(name(item), dartMemberName(state)),
      },
    ]);
  }
  // `where` and `indexOfState` compare one state of each part.
  const state = textOf(second);
  const receiver = ctx.dataOf(ctx.typeOf(first!, env));
  const stateType =
    receiver?.kind === 'parts'
      ? ctx.unit.ir.families
          ?.find((family) => family.id === receiver.family)
          ?.roles.find((role) => role.name === receiver.role)
          ?.states.find((item) => item.name === state)?.type
      : undefined;
  if (!stateType) throw new Error(`state ${state} of an unknown role reached Dart lowering`);
  const item = (env ? env.names.scope() : ctx.locals()).take('part');
  const read = member(name(item), dartMemberName(state));
  const flag = ctx.constBool(third!, env);
  const test: Expr =
    flag === undefined
      ? call(name(ctx.sameHelper(stateType)), [read, ctx.expr(third!, env)])
      : flag
        ? read
        : { kind: 'unary', op: '!', expr: read };
  const matches = (method: string) =>
    call(member(on, method), [{ kind: 'closure', params: [{ name: item }], body: test }]);
  return e.op === 'where'
    ? call(member(matches('where'), 'toList'))
    : double(matches('indexWhere'));
}

export function lowerCapOpExpr(
  ctx: DartCapsContext,
  e: Extract<IrExpr, { kind: 'capOp' }>,
  env: DartEnv | undefined
): Expr {
  const sub = (x: IrExpr) => ctx.expr(x, env);
  if (e.cap === 'clock' && e.op === 'now') return call(name(ctx.host.support('protoNow')));
  if (e.cap === 'value')
    return e.op === 'null' ? { kind: 'null' } : bin('??', sub(e.args[0]!), sub(e.args[1]!));
  if (e.cap === 'data' && e.op === 'none') return { kind: 'null' };
  if (e.cap === 'data' && e.op === 'of') return sub(e.args[0]!);
  if (e.cap === 'data' && (e.op === 'isEmpty' || e.op === 'textLength'))
    return call(
      name(ctx.host.support(e.op === 'isEmpty' ? 'protoIsEmptyPlain' : 'protoPlainTextLength')),
      [sub(e.args[0]!)]
    );
  if (e.cap === 'view' && e.op === 'isCurrent') return ctx.host.alive();
  if (e.cap === 'date') {
    const options = e.args[2]!;
    if (options.kind !== 'record') throw new Error('date options reached Dart lowering unstated');
    return call(name(ctx.host.support('protoFormatDate')), [
      sub(e.args[0]!),
      sub(e.args[1]!),
      call(
        name(ctx.host.support('ProtoDateOptions')),
        options.fields.map((f) => ({ kind: 'named', name: f.name, value: sub(f.value) }))
      ),
    ]);
  }
  if (e.cap === 'number') {
    const helper = { format: 'protoNumberText', parse: 'protoNumberFrom' }[e.op];
    const options = e.args.at(-1)!;
    return call(name(ctx.host.support(helper ?? 'protoCanFormat')), [
      ...e.args.slice(0, -1).map(sub),
      call(
        name(ctx.host.support('ProtoNumberOptions')),
        recordFields(options, ctx.dataOf(ctx.typeOf(options, env))).map(({ name, value }) => ({
          kind: 'named',
          name,
          value: sub(value),
        }))
      ),
    ]);
  }
  if (e.cap === 'text' && e.op === 'contains')
    return call(member(sub(e.args[0]!), 'contains'), [sub(e.args[1]!)]);
  if (e.cap === 'text' && e.op === 'utf16Length')
    return call(member(member(sub(e.args[0]!), 'length'), 'toDouble'));
  if (e.cap === 'text' && e.op === 'sliceUtf16')
    return call(name(ctx.host.support('protoSliceUtf16')), e.args.map(sub));
  if (e.cap === 'text' && e.op === 'trim')
    return call(name(ctx.host.support('protoTrimText')), [sub(e.args[0]!)]);
  if (e.cap === 'text' && e.op === 'keep')
    return call(name(ctx.host.support('protoKeepText')), e.args.map(sub));
  if (e.cap === 'text' && e.op === 'fold')
    return call(name(ctx.host.support('protoFoldText')), [sub(e.args[0]!)]);
  if (e.cap === 'text' && e.op === 'fromNumber')
    return call(name(ctx.host.support('protoFormatNumber')), [sub(e.args[0]!)]);
  if (e.cap === 'list') {
    const values = sub(e.args[0]!);
    if (e.op === 'contains' || e.op === 'join')
      return call(member(values, e.op), [sub(e.args[1]!)]);
    if (e.op === 'length') return call(member(member(values, 'length'), 'toDouble'));
    if (e.op === 'indexOf')
      return call(member(call(member(values, 'indexOf'), [sub(e.args[1]!)]), 'toDouble'));
    const helper = `protoList${e.op[0]!.toUpperCase()}${e.op.slice(1)}`;
    return call(name(ctx.host.support(helper)), [values, ...e.args.slice(1).map(sub)]);
  }
  if (e.cap === 'preferences')
    return call(name(ctx.host.support('protoPreference')), [
      name('context'),
      { kind: 'string', value: e.op },
    ]);
  if (e.cap === 'anatomy') return lowerAnatomyExpr(ctx, e, env);
  throw new Error(`${e.cap}.${e.op} is not admitted to Dart lowering`);
}

export function lowerAwaitOperation(
  ctx: DartCapsContext,
  s: Extract<IrStmt, { kind: 'await' }>,
  env: DartEnv
): Expr {
  const external = ctx.unit.ir.externs.find((entry) => entry.binding.id === s.extern)!;
  const args = s.args.map((value) => ctx.expr(value, env));
  if (external.intrinsic !== 'delay') {
    if (!ctx.host.extern) throw new Error(`extern ${s.extern} has no Dart host binding`);
    return call(ctx.host.extern(s.extern), args);
  }
  const delay = call(name(ctx.host.support('protoDelay')), [
    args[0] ?? { kind: 'double', value: 0 },
  ]);
  if (external.binding.type === 'unit') {
    return call(
      member(delay, 'map'),
      [{ kind: 'closure', params: [{ name: '_' }], body: [] }],
      [{ name: 'void' }]
    );
  }
  const schema = ctx.dataOf(external.binding.type) as Extract<DataType, { kind: 'tagged' }>;
  const ok = schema.cases.find((entry) => entry.tag === 'ok')!;
  const err = schema.cases.find((entry) => entry.tag === 'err')!;
  const time = env.names.take('time');
  return call(
    member(delay, 'map'),
    [
      {
        kind: 'closure',
        params: [{ name: time }],
        body: {
          kind: 'cond',
          test: bin('==', name(time), { kind: 'null' }),
          then: call(name(ctx.data.variant(external.binding.type, 'err').name), [
            call(name(ctx.type(err.payload).name), [
              {
                kind: 'named',
                name: 'error',
                value: { kind: 'string', value: 'invalid-duration' },
              },
            ]),
          ]),
          else: call(name(ctx.data.variant(external.binding.type, 'ok').name), [
            call(name(ctx.type(ok.payload).name), [
              { kind: 'named', name: 'value', value: name(time) },
            ]),
          ]),
        },
      },
    ],
    [ctx.type(external.binding.type)]
  );
}

/** Asks another part, and runs the action that takes its answer. */
function requestPart(ctx: DartCapsContext, effect: CommitCall, on: Expr, env: DartEnv): Expr {
  const joined = ctx.body.capabilities.find((cap) => cap.kind === 'anatomy' && cap.meta?.role)!;
  const [, action, ...args] = effect.args;
  ctx.markActionRequested(effect.fn);
  const answer = ctx.body.behaviors.find((fn) => fn.binding.id === effect.fn)!.params[0]!.type;
  const { cases } = ctx.dataOf(answer) as Extract<DataType, { kind: 'tagged' }>;
  const answered = (tag: string, value?: Expr): Expr => ({
    kind: 'closure',
    params: value ? [{ name: 'value' }] : [],
    body: call(name(ctx.methodName(effect.fn)), [
      call(name(ctx.data.variant(answer, tag).name), [
        call(
          name(ctx.type(cases.find((each) => each.tag === tag)!.payload).name),
          value ? [{ kind: 'named', name: 'value', value }] : []
        ),
      ]),
    ]),
  });
  return call(name(ctx.host.support('protoRequest')), [
    ctx.host.self!((joined.meta as { family: string }).family),
    on,
    {
      kind: 'closure',
      params: [{ name: 'part' }],
      body: call(
        member(name('part'), dartMemberName(textOf(action))),
        args.map((arg) => ctx.expr(arg, env))
      ),
    },
    { kind: 'named', name: 'ok', value: answered('ok', name('value')) },
    { kind: 'named', name: 'invalid', value: answered('invalid') },
    { kind: 'named', name: 'cancelled', value: answered('cancelled') },
  ]);
}

/** The answer of a host that lines up no target. */
function unaligned(ctx: DartCapsContext): Expr {
  const report = capabilityOf(ctx.body.capabilities, 'positioning')!.meta!.targetAlignment!;
  ctx.markActionRequested(report);
  const status = ctx.body.behaviors.find((fn) => fn.binding.id === report)!.params[0]?.type;
  if (!status) return { kind: 'closure', body: call(name(ctx.methodName(report))) };
  const { cases } = ctx.dataOf(status) as Extract<DataType, { kind: 'tagged' }>;
  const { payload } = cases.find((each) => each.tag === 'unavailable')!;
  return {
    kind: 'closure',
    body: call(name(ctx.methodName(report)), [
      call(name(ctx.data.variant(status, 'unavailable').name), [
        call(name(ctx.type(payload).name), [
          { kind: 'named', name: 'reason', value: { kind: 'string', value: 'unsupported-host' } },
        ]),
      ]),
    ]),
  };
}

/** One committed effect through the dispatcher; a guarded one only when its slot was filled. */
export function deliverCommitEffect(
  ctx: DartCapsContext,
  effect: CommitEffect,
  env: DartEnv
): void {
  const send = (innerEnv: DartEnv): Stmt => {
    if (effect.kind === 'emit') {
      const signal = ctx.body.signals.find((x) => x.id === effect.target)!;
      return ctx.host.emit(
        signal.name,
        signal.type === 'unit' ? undefined : ctx.expr(effect.value, innerEnv)
      );
    }
    if (effect.effect === 'start') {
      ctx.markTaskRequested(effect.fn);
      const startCall = call(
        name(ctx.methodName(effect.fn)),
        effect.args.map((a) => ctx.expr(a, innerEnv))
      );
      if (!ctx.host.scheduleEffect)
        throw new Error('task start effect requires a Flutter host scheduler');
      return ctx.host.scheduleEffect(startCall);
    }
    if (effect.effect === 'cancel') {
      const group = ctx.host.taskGroup?.(effect.fn);
      if (!group || !ctx.host.scheduleEffect)
        throw new Error('task cancel effect requires a Flutter task group');
      return ctx.host.scheduleEffect(call(member(name(group), 'cancel')));
    }
    if (
      effect.effect === 'cap' &&
      effect.cap === 'focus' &&
      effect.op === 'focusSelf' &&
      ctx.host.requestFocus &&
      ctx.host.scheduleEffect
    )
      return ctx.host.scheduleEffect(call(name(ctx.host.requestFocus)));
    if (effect.effect === 'cap' && effect.cap === 'focusRoving' && ctx.host.scheduleEffect)
      return ctx.host.scheduleEffect(call(member(ctx.host.roving!(), effect.op!)));
    if (effect.effect === 'cap' && effect.cap === 'presence' && ctx.host.scheduleEffect)
      return ctx.host.scheduleEffect(call(member(ctx.host.asked!('presence'), effect.op!)));
    if (effect.effect === 'cap' && effect.cap === 'scroll' && ctx.host.scheduleEffect)
      return ctx.host.scheduleEffect(
        call(
          member(ctx.host.asked!('scroll'), effect.op!),
          effect.args.map((a) => ctx.expr(a, innerEnv))
        )
      );
    if (effect.effect === 'cap' && effect.cap === 'positioning' && ctx.host.scheduleEffect) {
      const asked = ctx.host.asked!('positioning');
      return ctx.host.scheduleEffect(
        effect.args.length
          ? call(member(asked, 'ask'), [unaligned(ctx)])
          : call(member(asked, 'withdraw'))
      );
    }
    if (effect.effect === 'cap' && effect.cap === 'anatomy' && ctx.host.scheduleEffect) {
      const [part, detail, ...args] = effect.args;
      const on = ctx.expr(part!, innerEnv);
      if (effect.op === 'request')
        return ctx.host.scheduleEffect(requestPart(ctx, effect, on, innerEnv));
      if (effect.op === 'call')
        return ctx.host.scheduleEffect(
          call(
            member(on, dartMemberName(textOf(detail))),
            args.map((a) => ctx.expr(a, innerEnv))
          )
        );
      const options = detail ? JSON.parse(textOf(detail)) : {};
      return ctx.host.scheduleEffect(
        call(
          member(on, 'focusSelf'),
          options.preventScroll
            ? [{ kind: 'named', name: 'preventScroll', value: { kind: 'bool', value: true } }]
            : []
        )
      );
    }
    throw new Error(`${effect.effect} committed effects are not admitted to Dart lowering`);
  };
  if (!effect.guard) {
    env.out.push(send(env));
    return;
  }
  const slot = env.slots.get(effect.guard);
  if (!slot?.name) throw new Error('a guarded effect reached Dart lowering without its slot');
  const operands = slot.operands.map(() => env.names.take('prepared'));
  const inner = forkEnv(env, []);
  inner.prepared.set(effect.guard, operands);
  let subject: Expr = name(slot.name);
  if (env.task) {
    const snapshot = env.names.take('effectSnapshot');
    env.out.push(
      { kind: 'final', name: snapshot, init: name(slot.name) },
      { kind: 'expr', expr: bin('=', name(slot.name), { kind: 'null' }) }
    );
    subject = name(snapshot);
  }
  env.out.push({
    kind: 'if',
    cond: subject,
    ...(operands.length ? { destructure: operands } : { pattern: { kind: 'emptyRecord' } }),
    then: [send(inner)],
  });
}
