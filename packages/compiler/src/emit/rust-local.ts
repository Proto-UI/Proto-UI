/**
 * Native Rust lowering of one or more component bodies whose entries commit directly: no
 * context keys, tasks, lifecycle hooks, observers, staged writes or delivery queue, and no
 * input event but a plain press commit. Multi-body units share data types and compose keyed
 * child components through a host's scoped lifecycle; behaviors and data stay plain Rust.
 */
import {
  componentBodies,
  lookupDataType,
  viewNodes,
  type ChildView,
  type ComponentBody,
  type SourceSpan,
  type ValueType,
} from '../ir.ts';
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

/** Whether a GPUI unit is inside the native Rust cohort; decided from structure and facts only. */
export function supportsRustModule(unit: LoweredUnit): boolean {
  const ir = unit.ir;
  const bodies = componentBodies(ir);
  if (
    ir.keys.length ||
    ir.families?.length ||
    ir.domains?.length ||
    unit.reachedExterns.length ||
    ir.types.some((t) => t.kind === 'part' || t.kind === 'parts')
  )
    return false;
  const byId = new Map(bodies.map((b) => [b.id, b]));
  return bodies.every((body) => {
    const info = unit.bodies.get(body.id);
    if (!info) return false;
    if (
      body.consumes.length ||
      body.provides.length ||
      body.tasks.length ||
      body.created.length ||
      body.unmounted?.length ||
      body.observers?.length ||
      body.connections?.some(
        (c) =>
          c.event !== 'press.commit' ||
          c.scope ||
          c.payload ||
          c.response ||
          body.behaviors.some((fn) => fn.binding.id === c.fn && fn.params.length)
      ) ||
      body.props.some((p) => p.controlMode === 'fixed-instance') ||
      body.capabilities.some((c) => !CAPABILITIES.has(c.kind) || c.callback)
    )
      return false;
    for (const node of viewNodes(body.view)) {
      if (node.kind === 'text') continue;
      if (node.kind === 'child') {
        if (bodies.length === 1) return false;
        const child = byId.get(node.component);
        if (!child) return false;
        for (const prop of child.props) {
          if (
            !prop.default &&
            lookupDataType(ir.types, prop.type)?.kind !== 'presence' &&
            !node.props.some((supplied) => supplied.name === prop.name)
          )
            return false;
        }
        continue;
      }
      if (node.kind !== 'element' || node.tag === 'native-control' || node.activate) return false;
    }
    return body.behaviors.every((fn) => {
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
  readonly index: number;
  readonly info: BodyAnalysis;
  readonly name: string;
  readonly types: RustTypes;
  readonly x: RustExprs;
  readonly propIds: readonly string[];
  readonly projectionIds: readonly string[];
  readonly signalIds: readonly string[];
  readonly actions: readonly RustAction[];
  /** Every private entry, once per behavior: public actions first, then input connections. */
  readonly entries: readonly RustEntry[];
  readonly childSites: readonly ChildView[];
  readonly reactiveChildren: boolean;
  readonly styled: boolean;
  readonly reqStyle: SourceSpan | undefined;
  readonly mayFail: boolean;
  /** The private entry of an action behavior. */
  entry(fn: string): RustEntry;
  ty(t: ValueType): Type;
  /** A root behavior's value, reading storage from a receiver or, at construction, from the
   * new props and the fields initialized before it. */
  value(fn: string, at: Receiver): Val;
  fieldInits(): Stmt[];
  /** Whether a new props value changes anything a host repaints; undefined: nothing can. */
  propsChanged(): Expr | undefined;
  /** Supplied controlled inputs replace their locals. */
  acceptInputs(): Stmt[];
  /** Private helpers every lowered piece reached; call after the host lowered its own. */
  helpers(): Item[];
}

/** Unit-level native Rust lowering context shared across all component bodies. */
export interface RustModule {
  readonly unit: LoweredUnit;
  readonly name: string;
  readonly mod: string;
  readonly types: RustTypes;
  readonly scoped: boolean;
  readonly unitStyled: boolean;
  readonly hasMultiChild: boolean;
  readonly bodies: readonly RustBody[];
  body(id: string): RustBody;
}

export interface RustHost {
  /** Statements that publish a repaint after a commit. */
  repaint(scoped: boolean): Stmt[];
  failure(reason: Expr, file: Expr, start: number, end: number): Expr;
  scope?(mod: RustModule): Item[];
  component(body: RustBody, mod: RustModule): Item[];
  module(name: string, items: Item[], mod: RustModule): Item[];
}

type Place = { kind: 'p' | 'f'; index: number; type: ValueType };

function lowerBody(
  unit: LoweredUnit,
  body: ComponentBody,
  index: number,
  host: RustHost,
  types: RustTypes,
  scoped: boolean,
  childSites: readonly ChildView[],
  styled: boolean,
  reqStyle: SourceSpan | undefined
): RustBody {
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

  const storage = (id: string, at: Receiver): Expr => {
    const p = places.get(id)!,
      on = at === 'new' ? '' : `${at}.`;
    if (p.kind === 'p') return rField(rPath(`${on}props`), propIds[p.index]!);
    return rPath(`${on}field_${p.index}`);
  };
  const env = (at: Receiver, lastUse: RustEnv['lastUse'] = new Set()): RustEnv => ({
    locals: new Map(),
    narrowed: new Map(),
    read: (id) => asInput(storage(id, at), places.get(id)!.type),
    lastUse,
  });
  const value = (fn: string, at: Receiver) => call(fn, [], env(at));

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
            then: { stmts: host.repaint(scoped) },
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
    const prev: Stmt[] = [...observed].map((w) => {
      const p = places.get(w)!;
      const current = storage(w, 'self');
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
    const { stmts, terminal } = lowerFlow(id, mode, observed, base);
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

  const reactiveChildren = childSites.some((site) =>
    [site.key, ...site.props.map((p) => p.fn)].some((id) =>
      Boolean(info.behaviors.get(id)?.reads.size)
    )
  );

  return {
    unit,
    body,
    index,
    info,
    name,
    types,
    x,
    propIds,
    projectionIds,
    signalIds,
    actions,
    entries,
    childSites,
    reactiveChildren,
    styled,
    reqStyle,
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

/** The unit as Rust items; every body shares one RustTypes table and host scope. */
export function lowerRustModule(unit: LoweredUnit, host: RustHost): Item[] {
  const rawBodies = componentBodies(unit.ir);
  const scoped = rawBodies.length > 1;
  const rootName = publicIdent(unit.ir.name, unit.ir.id, unit.ir.source);
  const types = new RustTypes(unit.ir, rootName);
  const sitesByBody = rawBodies.map((body) =>
    [...viewNodes(body.view)].filter((n): n is ChildView => n.kind === 'child')
  );
  const styleSpans = rawBodies.map((body) => {
    let span = body.capabilities.find((c) => c.kind === 'style-rule')?.source;
    for (const node of viewNodes(body.view)) {
      if (node.kind === 'element' && node.style) {
        span ??=
          body.behaviors.find((fn) => fn.binding.id === node.style)?.binding.source ?? node.source;
      }
    }
    return span;
  });
  const bodyIdx = new Map(rawBodies.map((b, i) => [b.id, i]));
  const reqStyles = [...styleSpans];
  for (let pass = 0; pass < rawBodies.length; pass++) {
    rawBodies.forEach((_, i) => {
      for (const site of sitesByBody[i]!) {
        const ci = bodyIdx.get(site.component);
        if (ci !== undefined && !reqStyles[i] && reqStyles[ci]) reqStyles[i] = reqStyles[ci];
      }
    });
  }
  const loweredBodies = rawBodies.map((body, index) =>
    lowerBody(
      unit,
      body,
      index,
      host,
      types,
      scoped,
      sitesByBody[index]!,
      Boolean(styleSpans[index]),
      reqStyles[index]
    )
  );
  const byId = new Map(loweredBodies.map((b) => [b.body.id, b]));
  const bodyNames = loweredBodies.map((b) => b.name);
  let mod = '__pui_generated';
  while (bodyNames.includes(mod)) mod += '_';
  const moduleInfo: RustModule = {
    unit,
    name: rootName,
    mod,
    types,
    scoped,
    unitStyled: styleSpans.some(Boolean),
    hasMultiChild: sitesByBody.some((sites) => sites.length > 1),
    bodies: loweredBodies,
    body: (id) => {
      const found = byId.get(id);
      if (!found) throw new Error(`Unknown lowered Rust body ${id}`);
      return found;
    },
  };
  const items = [
    ...types.items(),
    ...(host.scope?.(moduleInfo) ?? []),
    ...loweredBodies.flatMap((b) => host.component(b, moduleInfo)),
  ];
  return host.module(mod, items, moduleInfo);
}
