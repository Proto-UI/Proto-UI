/**
 * Native Rust lowering of one unscoped component body: no context, children or tasks, no input
 * event but a plain press commit or element activation, and no committed effect but a signal.
 * Change observers compare typed baselines across commits and accepted inputs.
 * Entries commit directly or through staged writes; a serialized body (middle-end fact) runs
 * them behind its host's publication queue. A host binds the lowered pieces to its framework;
 * behaviors and data stay plain Rust.
 */
import { componentBodies, viewNodes, type ComponentBody, type ValueType } from '../ir.ts';
import {
  affectedObservers,
  trivialPureValue,
  type BodyAnalysis,
  type LoweredUnit,
} from '../middle.ts';
import {
  path,
  type Block,
  type Expr,
  type Item,
  type Param,
  type Stmt,
  type Type,
} from './rust-ast.ts';
import { rustExprs, type RustEnv, type RustExprs, type Val } from './rust-expr.ts';
import { finishBlock, rustFlow, type FlowMode, type RustFlowHost } from './rust-flow.ts';
import { rBorrow, rCall, rField, rIdent, rMethod, rPath, RustTypes } from './rust-data.ts';
import { argument, rustName } from './rust-names.ts';

/** Capability realizations a body may use here; every other kind stays with its old printer. */
const CAPABILITIES = new Set(['focus', 'positioning']);
const OPERATIONS = new Set(['text.contains', 'clock.now']);

/** Whether a GPUI unit is inside the native Rust cohort; decided from structure and facts only. */
export function supportsRustModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  const valueEntry = (id: string) =>
    ir.behaviors.some((fn) => fn.binding.id === id && fn.binding.type !== 'unit');
  const paramsOf = (id: string) =>
    ir.behaviors.some((fn) => fn.binding.id === id && fn.params.length);
  if (
    componentBodies(ir).length !== 1 ||
    ir.keys.length ||
    ir.families?.length ||
    ir.domains?.length ||
    unit.reachedExterns.length ||
    ir.tasks.length ||
    ir.created.length ||
    ir.unmounted?.length ||
    ir.observers?.some((o) => !info.serialized || valueEntry(o.fn) || o.watched.some(paramsOf)) ||
    ir.connections?.some(
      (c) =>
        c.event !== 'press.commit' ||
        c.scope ||
        c.payload ||
        c.response ||
        paramsOf(c.fn) ||
        (info.serialized && valueEntry(c.fn))
    ) ||
    ir.types.some((t) => t.kind === 'part' || t.kind === 'parts') ||
    ir.capabilities.some((c) => !CAPABILITIES.has(c.kind) || c.callback)
  )
    return false;
  for (const node of viewNodes(ir.view)) {
    if (node.kind === 'text') continue;
    if (node.kind !== 'element' || node.tag === 'native-control') return false;
    if (
      node.activate &&
      (paramsOf(node.activate) || (info.serialized && valueEntry(node.activate)))
    )
      return false;
  }
  return ir.behaviors.every((fn) => {
    const facts = info.behaviors.get(fn.binding.id);
    if (!facts) return true;
    if (![...facts.capOps].every((op) => OPERATIONS.has(op))) return false;
    if (fn.phase === 'pure' || fn.phase === 'init') return true;
    // Committed effects are signals only: no task starts or cancellations, and every
    // capability operation is an expression site rather than a capability statement.
    const sites = new Set(facts.capOpSites.map((site) => `${site.cap}.${site.op}`));
    return (
      fn.phase === 'action' &&
      facts.execution.resolved &&
      !facts.starts.size &&
      !facts.cancels.size &&
      [...facts.capOps].every((op) => sites.has(op))
    );
  });
}

/** One private entry method; public actions and input connections may share it. */
export interface RustEntry {
  index: number;
  params: Param[];
  args: Expr[];
  type: ValueType;
  mayFail: boolean;
  /** The method body in direct or value mode. */
  body: Block;
}

export interface RustAction extends RustEntry {
  /** Public facade name. */
  name: string;
}

/** Where storage is read: the instance, a listener's view, or the new props at construction. */
export type Receiver = 'self' | 'view' | 'new';

/** One lowered component, read by its host. */
export interface RustBody {
  readonly unit: LoweredUnit;
  readonly body: ComponentBody;
  readonly info: BodyAnalysis;
  readonly name: string;
  readonly types: RustTypes;
  readonly x: RustExprs;
  readonly propIds: readonly string[];
  readonly projectionIds: readonly string[];
  readonly signalIds: readonly string[];
  readonly actions: readonly RustAction[];
  /** Every private entry, once per behavior: actions, connections, activations and observers. */
  readonly entries: readonly RustEntry[];
  readonly observerFields: readonly { name: string; type: Type }[];
  readonly mayFail: boolean;
  /** The private entry of an action behavior. */
  entry(fn: string): RustEntry;
  ty(t: ValueType): Type;
  /** A root behavior's value, reading storage from a receiver or, at construction, from the
   * new props and the fields initialized before it. */
  value(fn: string, at: Receiver): Val;
  fieldInits(): Stmt[];
  observerInits(): Stmt[];
  /** Whether a new props value changes anything a host repaints; undefined: nothing can. */
  propsChanged(): Expr | undefined;
  /** Supplied controlled inputs replace their locals. */
  acceptInputs(): Stmt[];
  /** Observers affected by accepted inputs compare baselines and reserve callbacks. */
  observeInputs(): Stmt[];
  /** Private helpers every lowered piece reached; call after the host lowered its own. */
  helpers(): Item[];
}

export interface RustHost {
  /** Statement that publishes a repaint after a commit. */
  repaint(): Stmt;
  /** Statements opening and closing one delivered publication of a serialized body. */
  delivery(): [open: Stmt[], close: Stmt[]];
  /** Delivery of a committed signal value. */
  emit(signal: Expr): Stmt;
  /** Reservation of a nullary observer entry behind the current publication. */
  reserve(component: string, entry: number): Stmt;
  failure(reason: Expr, file: Expr, start: number, end: number): Expr;
  component(body: RustBody): Item[];
  module(name: string, items: Item[]): Item[];
}

type Place = { kind: 'p' | 'f'; index: number; type: ValueType };
const orChanged = (changed: Expr, test: Expr): Stmt => ({
  kind: 'expr',
  expr: { kind: 'binary', op: '|=', left: changed, right: test },
});

function lowerBody(unit: LoweredUnit, host: RustHost, types: RustTypes): RustBody {
  const body: ComponentBody = unit.ir;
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
  const call = (id: string, args: Expr[], env: RustEnv): Val => {
    const fn = beh(id);
    const leaf = args.length ? undefined : trivialPureValue(fn);
    if (leaf) return x.expr(leaf, env);
    requested.add(behIdx.get(id)!);
    return {
      e: {
        kind: 'call',
        fn: rPath(`Self::__pui_fn_${behIdx.get(id)!}`),
        args: [...args, ...reads(id).map((r) => x.bor(env.read(r)))],
      },
      t: fn.binding.type,
      owned: true,
    };
  };
  const x = rustExprs(types, body.source, call);

  const storage = (id: string, at: Receiver): Expr => {
    const p = places.get(id)!,
      on = at === 'new' ? '' : `${at}.`;
    if (p.kind === 'p') return rField(rPath(`${on}props`), propIds[p.index]!);
    return rPath(`${on}field_${p.index}`);
  };
  const pending = (id: string) => rPath(`pending_${places.get(id)!.index}`);
  /** Storage reads; a staged field reads its pending value. */
  const env = (
    at: Receiver,
    lastUse: RustEnv['lastUse'] = new Set(),
    staged: ReadonlySet<string> = new Set()
  ): RustEnv => ({
    locals: new Map(),
    narrowed: new Map(),
    read: (id) => {
      const t = places.get(id)!.type;
      if (!staged.has(id)) return asInput(storage(id, at), t);
      const e = rMethod(pending(id), 'read');
      return copy(t)
        ? { e: { kind: 'unary', op: '*', expr: e }, t, owned: true }
        : { e: t === 'text' ? rMethod(e, 'as_str') : e, t, owned: false };
    },
    lastUse,
  });
  const value = (fn: string, at: Receiver) => call(fn, [], env(at));
  const watched = [...new Set(info.observers.observers.flatMap((o) => o.watched))];
  const watchedIdx = new Map(watched.map((id, i) => [id, i]));
  const observerValue = (id: string, at: Receiver): Expr => {
    const v = value(id, at);
    return beh(id).binding.type === 'text' && types.data(v.t)?.kind === 'text-literal'
      ? rCall('String::from', [rMethod(v.e, 'as_str')])
      : x.own(v);
  };
  const orExprs = (exprs: readonly Expr[]): Expr =>
    exprs.reduce((a, b) => ({ kind: 'binary', op: '||', left: a, right: b }));
  const prepareObservers = (published: readonly string[]) => {
    const matched = affectedObservers(info.observers, published);
    const affected = [...new Set(matched.flatMap((o) => o.watched))];
    const flag = (id: string) => rPath(`observer_changed_${watchedIdx.get(id)!}`);
    const checks: Stmt[] = affected.map((id) => {
      const pos = watchedIdx.get(id)!;
      const slot = rField(rPath('self'), `observer_value_${pos}`);
      const next = rPath('next');
      return {
        kind: 'let',
        pat: rIdent(`observer_changed_${pos}`),
        init: {
          kind: 'block',
          block: {
            stmts: [
              { kind: 'let', pat: rIdent('next'), init: observerValue(id, 'self') },
              {
                kind: 'let',
                pat: rIdent('changed'),
                init: types.differs(beh(id).binding.type, slot, next),
              },
              { kind: 'expr', expr: { kind: 'binary', op: '=', left: slot, right: next } },
            ],
            tail: rPath('changed'),
          },
        },
      };
    });
    const schedule: Stmt[] = matched.map((obs) => ({
      kind: 'expr',
      expr: {
        kind: 'if',
        cond: orExprs([...new Set(obs.watched)].map(flag)),
        then: { stmts: [host.reserve(name, behIdx.get(obs.fn)!)] },
      },
    }));
    const flags = affected.map(flag);
    return { checks, schedule, flags };
  };

  const [open, close] = info.serialized ? host.delivery() : [[], []];
  const flowHost = (
    observed: ReadonlySet<string>,
    staged: ReadonlySet<string> = new Set()
  ): RustFlowHost => ({
    write: (field, v) =>
      staged.has(field)
        ? rMethod(pending(field), 'write', [v])
        : { kind: 'binary', op: '=', left: storage(field, 'self'), right: v },
    commit: (fields, effects) => {
      const changed = rPath('changed');
      const stagedObserved = fields.some((id) => staged.has(id) && observed.has(id));
      const out: Stmt[] = stagedObserved
        ? [{ kind: 'let', pat: rIdent('changed', true), init: { kind: 'bool', value: false } }]
        : [];
      const tests: Expr[] = [];
      for (const id of fields) {
        const p = places.get(id)!;
        const field = storage(id, 'self');
        if (staged.has(id)) {
          const next = rPath('next');
          out.push({
            kind: 'expr',
            expr: {
              kind: 'if',
              cond: {
                kind: 'let',
                pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('next')] },
                expr: rMethod(pending(id), 'finish'),
              },
              then: {
                stmts: [
                  ...(observed.has(id)
                    ? [orChanged(changed, types.differs(p.type, field, next))]
                    : []),
                  { kind: 'expr', expr: { kind: 'binary', op: '=', left: field, right: next } },
                ],
              },
            },
          });
        } else if (observed.has(id)) {
          const test = types.differs(p.type, rPath(`__prev_${p.index}`), field);
          if (stagedObserved) out.push(orChanged(changed, test));
          else tests.push(test);
        }
      }
      const test = stagedObserved ? changed : tests.length ? orExprs(tests) : undefined;
      const obs = prepareObservers(fields);
      out.push(...obs.checks);
      const publish = (cond: Expr, stmts: Stmt[]): Stmt => ({
        kind: 'expr',
        expr: { kind: 'if', cond, then: { stmts } },
      });
      if (effects.length)
        return [
          ...out,
          ...open,
          ...obs.schedule,
          ...(test ? [publish(test, [host.repaint()])] : []),
          ...effects,
          ...close,
        ];
      if (!obs.flags.length)
        return test ? [...out, publish(test, [...open, host.repaint(), ...close])] : out;
      const any = orExprs([...(test ? [test] : []), ...obs.flags]);
      return [
        ...out,
        publish(any, [
          ...open,
          ...obs.schedule,
          ...(test ? [publish(test, [host.repaint()])] : []),
          ...close,
        ]),
      ];
    },
    emit: (signal, v) =>
      host.emit(
        rCall(`${name}Signal::${signalIds[body.signals.findIndex((s) => s.id === signal)]!}`, [v])
      ),
    failure: (reason, source) =>
      host.failure(x.text(reason), x.text(source.file), source.start, source.end),
  });
  const fnInfo = (id: string) => ({ phase: beh(id).phase, type: beh(id).binding.type });
  const lowerFlow = (
    id: string,
    mode: FlowMode,
    observed: ReadonlySet<string>,
    base: RustEnv,
    staged?: ReadonlySet<string>
  ) => rustFlow(types, x, flowHost(observed, staged), facts(id), fnInfo)(beh(id).body, mode, base);

  const lowered = new Map<number, RustEntry>();
  const entry = (id: string): RustEntry => {
    const index = behIdx.get(id)!;
    let e = lowered.get(index);
    if (!e) lowered.set(index, (e = lowerEntry(id, index)));
    return e;
  };
  const lowerEntry = (id: string, index: number): RustEntry => {
    const fn = beh(id),
      f = facts(id);
    const observed = new Set([...f.writes].filter((w) => info.viewReads.has(w)));
    // Staged writes become visible at their commit only; otherwise the previous values of
    // observed fields decide the repaint.
    const written = [...f.writes].filter((w) => places.get(w)?.kind === 'f');
    const staged = new Set(f.execution.stageWrites ? written : []);
    const prev: Stmt[] = staged.size
      ? written.map((w) => ({
          kind: 'let',
          pat: rIdent(`pending_${places.get(w)!.index}`, true),
          init: rCall('p::PendingWrite::new', [rBorrow(storage(w, 'self'))]),
        }))
      : [...observed].map((w) => {
          const p = places.get(w)!;
          const current = storage(w, 'self');
          return {
            kind: 'let',
            pat: rIdent(`__prev_${p.index}`),
            init: copy(p.type) ? current : rMethod(current, 'clone'),
          };
        });
    const mode: FlowMode = fn.binding.type === 'unit' ? 'direct' : 'value';
    const base = env('self', f.lastUse, staged);
    const locals = base.locals as Map<string, Val>;
    fn.params.forEach((p, j) =>
      locals.set(p.id, { e: rPath(argument(j)), t: p.type, owned: true })
    );
    const { stmts, terminal } = lowerFlow(id, mode, observed, base, staged);
    return {
      index,
      params: fn.params.map((p, j) => ({
        kind: 'param',
        pat: rIdent(argument(j)),
        type: ty(p.type),
      })),
      args: fn.params.map((_, j) => rPath(argument(j))),
      type: fn.binding.type,
      mayFail: f.mayFail,
      body: finishBlock(
        [...prev, ...stmts],
        terminal ? undefined : rPath('ActionOutcome::Committed')
      ),
    };
  };
  const actions = body.actions.map((a, i): RustAction => ({ name: actionIds[i]!, ...entry(a.fn) }));
  for (const c of body.connections ?? []) entry(c.fn);
  for (const node of viewNodes(body.view))
    if (node.kind === 'element' && node.activate) entry(node.activate);
  for (const o of body.observers ?? []) entry(o.fn);
  const entries = [...lowered.values()];

  const helper = (i: number): Item => {
    const fn = body.behaviors[i]!;
    const id = fn.binding.id;
    const readParams = reads(id).map((r) => {
      const p = places.get(r)!;
      return { name: `${p.kind}${p.index}`, type: p.type };
    });
    const base: RustEnv = {
      locals: new Map(
        fn.params.map((p, j) => [p.id, { e: rPath(argument(j)), t: p.type, owned: copy(p.type) }])
      ),
      narrowed: new Map(),
      read: (r) => {
        const p = places.get(r)!;
        return { e: rPath(`${p.kind}${p.index}`), t: p.type, owned: copy(p.type) };
      },
      lastUse: facts(id).lastUse,
    };
    const { stmts } = lowerFlow(id, 'pure', new Set(), base);
    return {
      kind: 'fn',
      name: `__pui_fn_${i}`,
      params: [
        ...fn.params.map((p, j) => ({
          kind: 'param' as const,
          pat: rIdent(argument(j)),
          type: input(p.type),
        })),
        ...readParams.map((p) => ({
          kind: 'param' as const,
          pat: rIdent(p.name),
          type: input(p.type),
        })),
      ],
      ret: ty(fn.binding.type),
      body: finishBlock(stmts),
    };
  };

  return {
    unit,
    body,
    info,
    name,
    types,
    x,
    propIds,
    projectionIds,
    signalIds,
    actions,
    entries,
    observerFields: watched.map((id, i) => ({
      name: `observer_value_${i}`,
      type: ty(beh(id).binding.type),
    })),
    mayFail: entries.some((e) => e.mayFail),
    entry,
    ty,
    value,
    fieldInits: () =>
      body.fields.map((f, i) => ({
        kind: 'let',
        pat: rIdent(`field_${i}`),
        init: x.own(value(f.init, 'new')),
      })),
    observerInits: () =>
      watched.map((id, i) => ({
        kind: 'let',
        pat: rIdent(`observer_value_${i}`),
        init: observerValue(id, 'new'),
      })),
    propsChanged: () => {
      const tests = body.props.flatMap((p, i) =>
        info.viewReads.has(p.id)
          ? [
              types.differs(
                p.type,
                rField(rPath('self.props'), propIds[i]!),
                rField(rPath('props'), propIds[i]!)
              ),
            ]
          : []
      );
      return tests.length ? orExprs(tests) : undefined;
    },
    acceptInputs: () =>
      info.inputPublication.controlled.map((pair): Stmt => {
        const v = rPath('value');
        const local = places.get(pair.local)!;
        return {
          kind: 'expr',
          expr: {
            kind: 'if',
            cond: {
              kind: 'let',
              pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('value')] },
              expr: rBorrow(storage(pair.prop, 'self')),
            },
            then: {
              stmts: [
                {
                  kind: 'expr',
                  expr: {
                    kind: 'binary',
                    op: '=',
                    left: storage(pair.local, 'self'),
                    right: copy(local.type)
                      ? { kind: 'unary', op: '*', expr: v }
                      : rMethod(v, 'clone'),
                  },
                },
              ],
            },
          },
        };
      }),
    observeInputs: () => {
      const obs = prepareObservers(info.inputPublication.bindings);
      return [...obs.checks, ...obs.schedule];
    },
    helpers: () => {
      const out = new Map<number, Item>();
      for (
        let pending = [...requested];
        pending.length;
        pending = [...requested].filter((i) => !out.has(i))
      )
        for (const i of pending) out.set(i, helper(i));
      return [...out.keys()].sort((a, b) => a - b).map((i) => out.get(i)!);
    },
  };
}

/** The unit as Rust items; undefined when it is outside the native cohort. */
export function lowerRustModule(unit: LoweredUnit, host: RustHost): Item[] {
  const name = rustName(unit.ir.name);
  const types = new RustTypes(unit.ir, name);
  const items = [...types.items(), ...host.component(lowerBody(unit, host, types))];
  let mod = '__pui_generated';
  while (mod === name) mod += '_';
  return host.module(mod, items);
}
