/** Storage places, input/optional-context readers and call environment for Rust body lowering. */
import { trivialPureValue, type ValueType } from '../../ir.ts';
import { path, withRustOrigin, type Expr, type Type } from '../rust-ast.ts';
import { rustExprs, type RustEnv, type Val } from '../rust-expr.ts';
import { rBorrow, rCall, rDeref, rIdent, rMethod, rPath } from '../rust-data.ts';
import { rustName } from '../rust-names.ts';
import { rustBodyParts, rustLookups } from '../rust-anatomy.ts';
import type { DataType } from '../../ir.ts';
import type { LowerBodyInput, Place, Receiver } from './types.ts';

export type BodyStorageContext = ReturnType<typeof createBodyStorageContext>;

export function createBodyStorageContext(params: LowerBodyInput) {
  const { unit, body, host, types, partRoles } = params;
  const parts = rustBodyParts(body, partRoles);
  const info = unit.bodies.get(body.id)!;
  const name = rustName(body.name);
  const behIdx = new Map(body.behaviors.map((fn, i) => [fn.binding.id, i]));
  const beh = (id: string) => body.behaviors[behIdx.get(id)!]!;
  const facts = (id: string) => info.behaviors.get(id)!;
  const propIds = body.props.map((p) => rustName(p.name));
  const projectionIds = body.projections.map((p) => rustName(p.name));
  const actionIds = body.actions.map((a) => rustName(a.name));
  const signalIds = body.signals.map((s) => rustName(s.name));
  const places = new Map<string, Place>();
  body.props.forEach((p, index) => places.set(p.id, { kind: 'p', index, type: p.type }));
  body.fields.forEach((f, index) =>
    places.set(f.binding.id, { kind: 'f', index, type: f.binding.type })
  );
  const keyIdx = new Map(unit.ir.keys.map((k, i) => [k.binding.id, i]));
  const requirements = (unit.contextRequirements.get(body.id) ?? []).map((r) => ({
    ...r,
    index: keyIdx.get(r.key)!,
  }));
  const requiredContextIdx = new Set(requirements.map((r) => r.index));
  const contexts: number[] = [];
  for (const c of body.consumes) {
    const index = keyIdx.get(c.key)!;
    if (!contexts.includes(index)) contexts.push(index);
    places.set(c.binding.id, {
      kind: 'c',
      index,
      type: c.binding.type,
      optional: Boolean(c.optional),
    });
  }
  const optionalContexts = new Set<number>(contexts.filter((k) => !requiredContextIdx.has(k)));
  const reads = (id: string) => [...facts(id).reads].filter((r) => places.has(r));
  const ty = (t: ValueType) => types.type(t);
  const copy = (t: ValueType) => types.copy(t);
  /** Parameter type of a borrowed input. */
  const input = (t: ValueType): Type =>
    t === 'text'
      ? { kind: 'ref', to: { kind: 'path', path: path('str') } }
      : copy(t)
        ? ty(t)
        : { kind: 'ref', to: ty(t) };
  const asInput = (place: Expr, t: ValueType): Val =>
    copy(t)
      ? { e: place, t, owned: true }
      : { e: t === 'text' ? rMethod(place, 'as_str') : rBorrow(place), t, owned: false };

  const requested = new Set<number>();
  /** Whether a pure helper reads the registered parts, which only the instance can reach. */
  const looksUp = (id: string) =>
    beh(id).phase === 'pure' && [...facts(id).capOps].some((op) => op.startsWith('anatomy'));
  const call = (id: string, args: readonly Val[], env: RustEnv): Val => {
    const fn = beh(id);
    const leaf = args.length ? undefined : trivialPureValue(fn);
    if (leaf) {
      const val = x.expr(leaf, env);
      withRustOrigin(val.e, fn.binding.source, fn.binding.name);
      return val;
    }
    requested.add(behIdx.get(id)!);
    const operands = [
      ...args.map((arg, i) => x.pass(arg, fn.params[i]!.type)),
      ...reads(id).map((r) => x.bor(env.read(r))),
    ];
    const at = behIdx.get(id)!;
    return {
      e: withRustOrigin(
        looksUp(id)
          ? env.found!(rMethod(rPath('self'), `__pui_find_${at}`, [...operands, rPath('cx')]))
          : rCall(`Self::__pui_fn_${at}`, operands),
        fn.binding.source,
        fn.binding.name
      ),
      t: fn.binding.type,
      owned: true,
    };
  };
  const x = rustExprs(types, body.source, call, rustLookups(types, partRoles, body, parts));

  const storage = (id: string, at: Receiver): Expr => {
    const p = places.get(id)!;
    if (p.kind === 'p') return host.storage.prop(propIds[p.index]!, at);
    if (p.kind === 'c') return host.storage.context(p.index, at);
    return host.storage.field(p.index, at);
  };
  const readOptionalContext = (p: Place, at: Receiver): Val => {
    const i = types.index(p.type);
    const dt = types.ir.types[i] as Extract<DataType, { kind: 'tagged' }>;
    const noneIdx = dt.cases.findIndex((c) => c.tag === 'none');
    const someIdx = dt.cases.findIndex((c) => c.tag === 'some');
    const nonePi = types.index(dt.cases[noneIdx]!.payload);
    const somePi = types.index(dt.cases[someIdx]!.payload);
    const valField = types.members[somePi]![0]!;
    const someCtor = (valExpr: Expr): Expr =>
      rCall(`${types.names[i]!}::Case${someIdx}`, [
        {
          kind: 'struct',
          path: path(types.names[somePi]!),
          fields: [{ name: valField, value: valExpr }],
        },
      ]);
    const noneCtor: Expr = rCall(`${types.names[i]!}::Case${noneIdx}`, [
      { kind: 'struct', path: path(types.names[nonePi]!), fields: [] },
    ]);
    if (!optionalContexts.has(p.index)) {
      return {
        e: someCtor(rMethod(host.storage.context(p.index, at), 'clone')),
        t: p.type,
        owned: true,
      };
    }
    return {
      e: {
        kind: 'match',
        on: rBorrow(host.storage.optionalContext(p.index, at)),
        arms: [
          {
            pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('c')] },
            body: someCtor(rMethod(rDeref(rMethod(rPath('c'), 'read')), 'clone')),
          },
          { pat: { kind: 'path', path: path('None') }, body: noneCtor },
        ],
      },
      t: p.type,
      owned: true,
    };
  };
  const pending = (id: string) => rPath(`pending_${places.get(id)!.index}`);
  /** Storage reads; a staged field reads its pending value. */
  const env = (
    at: Receiver,
    lastUse: RustEnv['lastUse'] = new Set(),
    staged: ReadonlySet<string> = new Set()
  ): RustEnv => ({
    locals: new Map(),
    read: (id) => {
      const p = places.get(id)!;
      const t = p.type;
      if (!staged.has(id)) {
        if (p.kind === 'c' && p.optional) return readOptionalContext(p, at);
        return asInput(storage(id, at), t);
      }
      const e = rMethod(pending(id), 'read');
      return copy(t)
        ? { e: { kind: 'unary', op: '*', expr: e }, t, owned: true }
        : { e: t === 'text' ? rMethod(e, 'as_str') : e, t, owned: false };
    },
    lastUse,
  });
  const value = (fn: string, at: Receiver, args: readonly Val[] = []) =>
    x.read(call(fn, args, env(at)));
  return {
    ...params,
    parts,
    info,
    name,
    behIdx,
    beh,
    facts,
    propIds,
    projectionIds,
    actionIds,
    signalIds,
    places,
    keyIdx,
    requirements,
    contexts,
    optionalContexts,
    reads,
    ty,
    copy,
    input,
    asInput,
    requested,
    looksUp,
    call,
    x,
    storage,
    readOptionalContext,
    pending,
    env,
    value,
  };
}
