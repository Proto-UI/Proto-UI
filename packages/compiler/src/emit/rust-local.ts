/**
 * Native Rust lowering of one unscoped component body whose entries commit directly: no
 * context, children, tasks, observers, input events, staged writes or delivery queue. A host
 * binds the lowered pieces to its framework; behaviors and data stay plain Rust.
 */
import { componentBodies, viewNodes, type ComponentBody, type ValueType } from '../ir.ts';
import { trivialPureValue, type BodyAnalysis, type LoweredUnit } from '../middle.ts';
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
import { rBorrow, rField, rIdent, rMethod, rPath, RustTypes } from './rust-data.ts';
import { argument, publicIdent } from './rust-names.ts';

/** Capability realizations a body may use here; every other kind stays with its old printer. */
const CAPABILITIES = new Set(['focus', 'positioning']);
const OPERATIONS = new Set(['text.contains', 'clock.now']);

/** Whether this unit is inside the native Rust cohort; decided from structure and facts only. */
export function supportsRustModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  if (
    unit.target !== 'gpui' ||
    componentBodies(ir).length !== 1 ||
    ir.keys.length ||
    ir.families?.length ||
    ir.domains?.length ||
    unit.reachedExterns.length ||
    ir.tasks.length ||
    ir.created.length ||
    ir.unmounted?.length ||
    ir.observers?.length ||
    ir.connections?.length ||
    ir.types.some((t) => t.kind === 'part' || t.kind === 'parts') ||
    ir.props.some((p) => p.controlMode === 'fixed-instance') ||
    ir.capabilities.some((c) => !CAPABILITIES.has(c.kind) || c.callback)
  )
    return false;
  for (const node of viewNodes(ir.view)) {
    if (node.kind === 'text') continue;
    if (
      node.kind !== 'element' ||
      node.tag === 'native-control' ||
      node.tag === 'button' ||
      node.activate ||
      node.disabled
    )
      return false;
  }
  return ir.behaviors.every((fn) => {
    const facts = info.behaviors.get(fn.binding.id);
    if (!facts) return true;
    if (![...facts.capOps].every((op) => OPERATIONS.has(op))) return false;
    if (fn.phase === 'pure' || fn.phase === 'init') return true;
    return (
      fn.phase === 'action' &&
      facts.execution.resolved &&
      !facts.execution.reenter &&
      !facts.execution.stageWrites &&
      !facts.execution.effects
    );
  });
}

export interface RustAction {
  /** Public facade name and the private method index. */
  name: string;
  index: number;
  params: Param[];
  args: Expr[];
  type: ValueType;
  mayFail: boolean;
  /** The method body in direct or value mode. */
  body: Block;
}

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
  readonly mayFail: boolean;
  ty(t: ValueType): Type;
  /** A root behavior's value, reading storage from the instance or, at construction, from
   * the new props and the fields initialized before it. */
  value(fn: string, at: 'self' | 'new'): Val;
  fieldInits(): Stmt[];
  /** Whether a new props value changes anything a host repaints; undefined: nothing can. */
  propsChanged(): Expr | undefined;
  /** Supplied controlled inputs replace their locals. */
  acceptInputs(): Stmt[];
  /** Private helpers every lowered piece reached; call after the host lowered its own. */
  helpers(): Item[];
}

export interface RustHost {
  /** Statement that publishes a repaint after a commit. */
  repaint(): Stmt;
  failure(reason: Expr, file: Expr, start: number, end: number): Expr;
  component(body: RustBody): Item[];
  module(name: string, items: Item[]): Item[];
}

type Place = { kind: 'p' | 'f'; index: number; type: ValueType };

function lowerBody(unit: LoweredUnit, host: RustHost, types: RustTypes): RustBody {
  const body: ComponentBody = unit.ir;
  const info = unit.bodies.get(body.id)!;
  const name = publicIdent(body.name, body.id, body.source);
  const behIdx = new Map(body.behaviors.map((fn, i) => [fn.binding.id, i]));
  const beh = (id: string) => body.behaviors[behIdx.get(id)!]!;
  const facts = (id: string) => info.behaviors.get(id)!;
  const propIds = body.props.map((p) => publicIdent(p.name, p.id, p.source));
  const projectionIds = body.projections.map((p) =>
    publicIdent(p.name, p.fn, beh(p.fn).binding.source)
  );
  const actionIds = body.actions.map((a) => publicIdent(a.name, a.fn, beh(a.fn).binding.source));
  const signalIds = body.signals.map((s) => publicIdent(s.name, s.id, s.source));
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

  const storage = (id: string, at: 'self' | 'new'): Expr => {
    const p = places.get(id)!;
    if (p.kind === 'p')
      return rField(rPath(at === 'self' ? 'self.props' : 'props'), propIds[p.index]!);
    return at === 'self' ? rPath(`self.field_${p.index}`) : rPath(`field_${p.index}`);
  };
  const env = (at: 'self' | 'new', lastUse: RustEnv['lastUse'] = new Set()): RustEnv => ({
    locals: new Map(),
    narrowed: new Map(),
    read: (id) => asInput(storage(id, at), places.get(id)!.type),
    lastUse,
  });
  const value = (fn: string, at: 'self' | 'new') => call(fn, [], env(at));

  const flowHost = (observed: ReadonlySet<string>): RustFlowHost => ({
    write: (field, v) => ({ kind: 'binary', op: '=', left: storage(field, 'self'), right: v }),
    commit: (fields) => {
      const tests = fields.flatMap((id) => {
        const p = places.get(id)!;
        return observed.has(id)
          ? [types.differs(p.type, rPath(`__prev_${p.index}`), storage(id, 'self'))]
          : [];
      });
      if (!tests.length) return [];
      return [
        {
          kind: 'expr',
          expr: {
            kind: 'if',
            cond: tests.reduce((a, b) => ({ kind: 'binary', op: '||', left: a, right: b })),
            then: { stmts: [host.repaint()] },
          },
        },
      ];
    },
    failure: (reason, source) =>
      host.failure(x.text(reason), x.text(source.file), source.start, source.end),
  });
  const fnInfo = (id: string) => ({ phase: beh(id).phase, type: beh(id).binding.type });
  const lowerFlow = (id: string, mode: FlowMode, observed: ReadonlySet<string>, base: RustEnv) =>
    rustFlow(types, x, flowHost(observed), facts(id), fnInfo)(beh(id).body, mode, base);

  const actions = body.actions.map((a, i): RustAction => {
    const fn = beh(a.fn),
      f = facts(a.fn),
      index = behIdx.get(a.fn)!;
    const observed = new Set([...f.writes].filter((w) => info.viewReads.has(w)));
    const prev: Stmt[] = [...observed].map((id) => {
      const p = places.get(id)!;
      const current = storage(id, 'self');
      return {
        kind: 'let',
        pat: rIdent(`__prev_${p.index}`),
        init: copy(p.type) ? current : rMethod(current, 'clone'),
      };
    });
    const mode: FlowMode = fn.binding.type === 'unit' ? 'direct' : 'value';
    const base = env('self', f.lastUse);
    const locals = base.locals as Map<string, Val>;
    fn.params.forEach((p, j) =>
      locals.set(p.id, { e: rPath(argument(j)), t: p.type, owned: true })
    );
    const { stmts, terminal } = lowerFlow(a.fn, mode, observed, base);
    return {
      name: actionIds[i]!,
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
  });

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
    mayFail: actions.some((a) => a.mayFail),
    ty,
    value,
    fieldInits: () =>
      body.fields.map((f, i) => ({
        kind: 'let',
        pat: rIdent(`field_${i}`),
        init: x.own(value(f.init, 'new')),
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
      return tests.length
        ? tests.reduce((a, b) => ({ kind: 'binary', op: '||', left: a, right: b }))
        : undefined;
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
  const name = publicIdent(unit.ir.name, unit.ir.id, unit.ir.source);
  const types = new RustTypes(unit.ir, name);
  const items = [...types.items(), ...host.component(lowerBody(unit, host, types))];
  let mod = '__pui_generated';
  while (mod === name) mod += '_';
  return host.module(mod, items);
}
