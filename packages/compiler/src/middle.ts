/**
 * Single-pass structured middle-end analysis over HIR v6:
 * asHook inlining, controlled input lowering, transitive reads/writes/effects,
 * observedFields, needsSyncRecord, write-before-emit ordering, Vue publication
 * cells, observer planning, task split plans, and Rust GPUI last-use move analysis.
 */
import { CAPABILITY_REGISTRY } from './capabilities.ts';
import {
  rootBehaviorIds, walkStmts,
  type CapabilityKind, type ChangeObserver, type ComponentBody,
  type ComponentIR, type Expr, type ProtoTarget, type SourceSpan, type Stmt,
} from './ir.ts';
import { ComponentIRDiagnostic, validateComponent, type ReachedExtern } from './targets/validate.ts';

export interface TargetProfile {
  name: ProtoTarget;
  language: 'typescript' | 'rust' | 'dart';
  syncNotification: boolean;
  needsMoveAnalysis: boolean;
  signalListenerProps: boolean;
  eventStyle: 'onCamelCase' | 'camelCase' | 'kebab-case' | 'snake_case';
}

export const TARGET_PROFILES: Readonly<Record<ProtoTarget, TargetProfile>> = Object.freeze(
  Object.fromEntries(([
    ['react', 'typescript', false, false, true, 'onCamelCase'],
    ['vue3', 'typescript', true, false, false, 'camelCase'],
    ['vue2', 'typescript', true, false, false, 'kebab-case'],
    ['web-components', 'typescript', false, false, false, 'kebab-case'],
    ['gpui', 'rust', false, true, false, 'snake_case'],
    ['flutter', 'dart', false, false, true, 'onCamelCase'],
  ] as const).map(([name, language, syncNotification, needsMoveAnalysis, signalListenerProps, eventStyle]) => [
    name, { name, language, syncNotification, needsMoveAnalysis, signalListenerProps, eventStyle },
  ])) as Record<ProtoTarget, TargetProfile>,
);

export interface OrderingDiagnostic { code: 'write-after-emit'; behaviorId: string; source: SourceSpan; message: string }
export interface BehaviorFacts {
  reads: ReadonlySet<string>; writes: ReadonlySet<string>; calls: ReadonlySet<string>; emits: ReadonlySet<string>;
  starts: ReadonlySet<string>; cancels: ReadonlySet<string>; awaits: ReadonlySet<string>; capOps: ReadonlySet<string>;
  hasEffects: boolean; mayFail: boolean; readsInputs: boolean; touchesFields: boolean; lastUse: ReadonlySet<Expr>;
  task?: TaskPlan; // owned tasks only
}
/**
 * Where an owned task suspends; every printer that splits a task body at its awaits reads it.
 * Keyed by statement identity on the lowered IR the printers walk, so no pass may clone statements after it.
 */
export interface TaskPlan {
  /** `if`/`match` statements with an await in an arm: each arm resumes a join holding the statements after the branch. */
  splits: ReadonlySet<Stmt>;
  /** For each await, the local ids its continuation reads, in first-use order: what a suspended segment carries. */
  carried: ReadonlyMap<Stmt, readonly string[]>;
}
export interface ObserverPlan {
  observers: readonly ChangeObserver[]; reads: ReadonlyMap<string, ReadonlySet<string>>;
  fieldDependencies: ReadonlySet<string>; inputDependencies: readonly string[];
}
export interface BodyAnalysis {
  bodyId: string; behaviors: ReadonlyMap<string, BehaviorFacts>; reachedBehaviors: ReadonlySet<string>;
  writtenFields: ReadonlySet<string>; emittedSignals: ReadonlySet<string>; observedFields: ReadonlySet<string>;
  usedCapabilities: ReadonlySet<CapabilityKind>; needsSyncRecord: boolean;
  publicationCells: readonly (readonly string[])[]; observers: ObserverPlan;
  orderingDiagnostics: readonly OrderingDiagnostic[];
}
export interface MiddleOptions { enforceOrdering?: boolean; skipInline?: boolean }
export interface LoweredUnit {
  ir: ComponentIR; target: ProtoTarget; profile: TargetProfile;
  reachedExterns: readonly ReachedExtern[]; bodies: ReadonlyMap<string, BodyAnalysis>;
}

function childExprs(expr: Expr): readonly Expr[] {
  switch (expr.kind) {
    case 'bin': return [expr.left, expr.right];
    case 'unary': case 'field': case 'tag': case 'hasValue': return [expr.value];
    case 'record': return expr.fields.map((field) => field.value);
    case 'tagged': return [expr.payload];
    case 'list': return expr.items;
    case 'cond': return [expr.test, expr.then, expr.else];
    case 'call': case 'capOp': return expr.args;
    default: return [];
  }
}

function walkExpr(expr: Expr, visit: (node: Expr) => void): void {
  visit(expr);
  for (const child of childExprs(expr)) walkExpr(child, visit);
}

/** Rebuild `expr` with `f` applied to each direct child; the one structural walk that rewriting passes and printers share. */
export function mapExpr(expr: Expr, f: (node: Expr) => Expr): Expr {
  switch (expr.kind) {
    case 'bin': return { ...expr, left: f(expr.left), right: f(expr.right) };
    case 'unary': case 'field': case 'tag': case 'hasValue': return { ...expr, value: f(expr.value) };
    case 'record': return { ...expr, fields: expr.fields.map((field) => ({ ...field, value: f(field.value) })) };
    case 'tagged': return { ...expr, payload: f(expr.payload) };
    case 'list': return { ...expr, items: expr.items.map(f) };
    case 'cond': return { ...expr, test: f(expr.test), then: f(expr.then), else: f(expr.else) };
    case 'call': case 'capOp': return { ...expr, args: expr.args.map(f) };
    default: return expr;
  }
}

function substExpr(expr: Expr, env: ReadonlyMap<string, Expr>): Expr {
  if (env.size === 0) return expr;
  return expr.kind === 'ref' ? (env.get(expr.id) ?? expr) : mapExpr(expr, (node) => substExpr(node, env));
}

function hasEarlyReturn(stmts: readonly Stmt[], nested = false): boolean {
  return stmts.some((stmt, idx) =>
    (stmt.kind === 'return' && (nested || idx < stmts.length - 1))
    || (stmt.kind === 'if' && (hasEarlyReturn(stmt.then, true) || hasEarlyReturn(stmt.else, true)))
    || (stmt.kind === 'match' && stmt.cases.some((arm) => hasEarlyReturn(arm.body, true))),
  );
}

/** Inline asHook and small single-exit action helpers so cross-hook writes commit atomically. */
export function expandAsHooks(ir: ComponentIR): ComponentIR {
  let seq = 0;
  const rewriteBody = (body: ComponentBody): ComponentBody => {
    const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    const rewrite = (stmts: readonly Stmt[], active: Set<string>, env: Map<string, Expr>): Stmt[] => {
      const out: Stmt[] = [];
      for (const stmt of stmts) {
        const callee = stmt.kind === 'call' && (!stmt.effect || stmt.effect === 'invoke') ? byId.get(stmt.fn) : undefined;
        if (callee && callee.phase === 'action' && (callee.hookOrigin !== undefined || callee.body.length <= 8) && !hasEarlyReturn(callee.body) && !active.has(callee.binding.id)) {
          const callEnv = new Map<string, Expr>();
          const prefix = `hk${++seq}_`;
          const callArgs = (stmt as Extract<Stmt, { kind: 'call' }>).args;
          callee.params.forEach((param, idx) => {
            const argExpr = substExpr(callArgs[idx]!, env);
            if (/^(lit|ref|prop|state|capture)$/.test(argExpr.kind)) callEnv.set(param.id, argExpr);
            else {
              const tempId = `${prefix}${param.id}`;
              out.push({ kind: 'let', binding: { ...param, id: tempId }, value: argExpr, source: stmt.source });
              callEnv.set(param.id, { kind: 'ref', id: tempId });
            }
          });
          active.add(callee.binding.id);
          out.push(...rewrite(callee.body, active, callEnv).filter((item) => item.kind !== 'return'));
          active.delete(callee.binding.id);
          continue;
        }
        if (stmt.kind === 'let') {
          const nextId = env.size > 0 ? `hk${++seq}_${stmt.binding.id}` : stmt.binding.id;
          out.push({ ...stmt, binding: { ...stmt.binding, id: nextId }, value: substExpr(stmt.value, env) });
          if (nextId !== stmt.binding.id) env.set(stmt.binding.id, { kind: 'ref', id: nextId });
        } else if (stmt.kind === 'set' || stmt.kind === 'emit') out.push({ ...stmt, value: substExpr(stmt.value, env) });
        else if (stmt.kind === 'return') out.push(stmt.value ? { ...stmt, value: substExpr(stmt.value, env) } : stmt);
        else if (stmt.kind === 'if') out.push({ ...stmt, test: substExpr(stmt.test, env), then: rewrite(stmt.then, active, new Map(env)), else: rewrite(stmt.else, active, new Map(env)) });
        else if (stmt.kind === 'match') {
          out.push({
            ...stmt, value: substExpr(stmt.value, env),
            cases: stmt.cases.map((arm) => {
              const armEnv = new Map(env);
              let binding = arm.binding;
              if (binding && env.size > 0) { const nextId = `hk${++seq}_${binding.id}`; armEnv.set(binding.id, { kind: 'ref', id: nextId }); binding = { ...binding, id: nextId }; }
              return { ...arm, ...(binding ? { binding } : {}), body: rewrite(arm.body, active, armEnv) };
            }),
          });
        } else if (stmt.kind === 'call' || stmt.kind === 'await') out.push({ ...stmt, args: stmt.args.map((arg) => substExpr(arg, env)) });
        else out.push(stmt);
      }
      return out;
    };
    const behaviors = body.behaviors.map((fn) => (fn.phase === 'action' || fn.phase === 'task' ? { ...fn, body: rewrite(fn.body, new Set([fn.binding.id]), new Map()) } : fn));
    return { ...body, behaviors };
  };
  return { ...ir, ...rewriteBody(ir), components: ir.components.map(rewriteBody) };
}

/** Normalize controlled prop modes and lower dynamic controlled local state initializers. */
export function lowerControlledInputs(ir: ComponentIR): ComponentIR {
  const rewriteBody = (body: ComponentBody): ComponentBody => {
    if (!body.controlled?.length) return body;
    const paired = new Set(body.controlled.map((pair) => pair.prop));
    const props = body.props.map((prop) => (!prop.controlMode && paired.has(prop.id) ? { ...prop, controlMode: 'fixed-instance' as const } : prop));
    const dynamic = body.controlled.filter((pair) => pair.local);
    if (dynamic.length === 0) return { ...body, props };
    const fields = [...body.fields], behaviors = [...body.behaviors];
    for (const pair of dynamic) {
      const idx = fields.findIndex((field) => field.binding.id === pair.local);
      if (idx < 0) continue;
      const field = fields[idx]!;
      const origInit = behaviors.find((fn) => fn.binding.id === field.init);
      const initId = `${pair.prop}:initialize`;
      const accepted = { ...field.binding, id: `${initId}:accepted`, name: 'accepted', source: pair.source };
      behaviors.push({
        binding: { id: initId, name: `initialize_${field.binding.name}`, type: field.binding.type, source: pair.source },
        phase: 'init', params: [], dependencies: [...new Set([pair.prop, ...(origInit?.dependencies ?? [])])],
        body: [{
          kind: 'match', value: { kind: 'prop', id: pair.prop }, mode: 'presence', source: pair.source,
          cases: [
            { tag: 'present', binding: accepted, body: [{ kind: 'return', value: { kind: 'ref', id: accepted.id }, source: pair.source }] },
            { tag: 'omitted', body: [{ kind: 'return', value: { kind: 'call', fn: field.init, args: [] }, source: pair.source }] },
          ],
        }],
      });
      fields[idx] = { ...field, init: initId };
    }
    return { ...body, props, fields, behaviors };
  };
  return { ...ir, ...rewriteBody(ir), components: ir.components.map(rewriteBody) };
}

/** Backward liveness pass marking last-use local references for Rust move semantics. */
function computeLastUse(stmts: readonly Stmt[]): ReadonlySet<Expr> {
  const lastUses = new Set<Expr>();
  const mergeInto = (target: Set<string>, branches: Set<string>[]) => { target.clear(); for (const set of branches) for (const id of set) target.add(id); };
  const scanExpr = (expr: Expr, live: Set<string>): void => {
    if (expr.kind === 'ref') { if (!live.has(expr.id)) { lastUses.add(expr); live.add(expr.id); } return; }
    if (expr.kind === 'cond') {
      const thenLive = new Set(live), elseLive = new Set(live);
      scanExpr(expr.then, thenLive); scanExpr(expr.else, elseLive);
      mergeInto(live, [thenLive, elseLive]); scanExpr(expr.test, live); return;
    }
    const children = childExprs(expr);
    for (let i = children.length - 1; i >= 0; i--) scanExpr(children[i]!, live);
  };
  const scanStmts = (list: readonly Stmt[], live: Set<string>): void => {
    for (let i = list.length - 1; i >= 0; i--) {
      const stmt = list[i]!;
      if (stmt.kind === 'let') { live.delete(stmt.binding.id); scanExpr(stmt.value, live); }
      else if (stmt.kind === 'set' || stmt.kind === 'emit') scanExpr(stmt.value, live);
      else if (stmt.kind === 'return') { if (stmt.value) scanExpr(stmt.value, live); }
      else if (stmt.kind === 'call' || stmt.kind === 'await') {
        if (stmt.kind === 'await' && stmt.binding) live.delete(stmt.binding.id);
        for (let j = stmt.args.length - 1; j >= 0; j--) scanExpr(stmt.args[j]!, live);
      } else if (stmt.kind === 'if') {
        const thenLive = new Set(live), elseLive = new Set(live);
        scanStmts(stmt.then, thenLive); scanStmts(stmt.else, elseLive);
        mergeInto(live, [thenLive, elseLive]); scanExpr(stmt.test, live);
      } else if (stmt.kind === 'match') {
        const armLives = stmt.cases.map((arm) => { const armLive = new Set(live); scanStmts(arm.body, armLive); if (arm.binding) armLive.delete(arm.binding.id); return armLive; });
        mergeInto(live, armLives); scanExpr(stmt.value, live);
      }
    }
  };
  scanStmts(stmts, new Set());
  return lastUses;
}

/** Plan where a task body suspends: the branches that split at an await and the locals each continuation carries. */
export function planTask(stmts: readonly Stmt[]): TaskPlan {
  const splits = new Set<Stmt>(), carried = new Map<Stmt, readonly string[]>();
  const hasAwait = (list: readonly Stmt[]): boolean => list.some((s) => s.kind === 'await' || (s.kind === 'if' ? hasAwait(s.then) || hasAwait(s.else) : s.kind === 'match' && s.cases.some((arm) => hasAwait(arm.body))));
  const free = (list: readonly Stmt[], bound: Set<string>): string[] => {
    const out = new Set<string>();
    walkStmts(list, (s) => { if (s.kind === 'let' || (s.kind === 'await' && s.binding)) bound.add(s.binding!.id); else if (s.kind === 'match') s.cases.forEach((arm) => arm.binding && bound.add(arm.binding.id)); });
    const scan = (e: Expr) => walkExpr(e, (n) => { if (n.kind === 'ref' && !bound.has(n.id)) out.add(n.id); });
    walkStmts(list, (s) => { if ('value' in s && s.value) scan(s.value); else if (s.kind === 'if') scan(s.test); else if (s.kind === 'call' || s.kind === 'await') s.args.forEach(scan); });
    return [...out];
  };
  const walk = (list: readonly Stmt[], tail: readonly Stmt[]): void => list.forEach((s, i) => {
    const after = [...list.slice(i + 1), ...tail];
    if (s.kind === 'await') carried.set(s, free(after, new Set(s.binding ? [s.binding.id] : [])));
    else if ((s.kind === 'if' || s.kind === 'match') && hasAwait([s])) {
      splits.add(s);
      (s.kind === 'if' ? [s.then, s.else] : s.cases.map((arm) => arm.body)).forEach((arm) => walk(arm, after));
    }
  });
  walk(stmts, []);
  return { splits, carried };
}

/** Verify state writes precede emit/task/capability effects within each sync segment. */
export function checkWriteBeforeEmit(body: ComponentBody, facts: ReadonlyMap<string, BehaviorFacts>): OrderingDiagnostic[] {
  const diagnostics: OrderingDiagnostic[] = [];
  for (const fn of body.behaviors) {
    if (fn.phase !== 'action' && fn.phase !== 'task') continue;
    const walk = (stmts: readonly Stmt[], hadEffect: boolean): boolean => {
      for (const stmt of stmts) {
        if (stmt.kind === 'await') hadEffect = false;
        else if (stmt.kind === 'emit' || (stmt.kind === 'call' && (stmt.effect === 'start' || stmt.effect === 'cancel' || stmt.effect === 'cap'))) hadEffect = true;
        else if (stmt.kind === 'call') {
          const calleeFacts = facts.get(stmt.fn);
          if (hadEffect && calleeFacts?.writes.size) diagnostics.push({ code: 'write-after-emit', behaviorId: fn.binding.id, source: stmt.source, message: `Call ${stmt.fn} writes state after emit/task effect.` });
          if (calleeFacts?.hasEffects) hadEffect = true;
        } else if (stmt.kind === 'set' && hadEffect) diagnostics.push({ code: 'write-after-emit', behaviorId: fn.binding.id, source: stmt.source, message: 'State write must precede emit/task effects.' });
        else if (stmt.kind === 'if') hadEffect = walk(stmt.then, hadEffect) || walk(stmt.else, hadEffect);
        else if (stmt.kind === 'match') hadEffect = stmt.cases.reduce((seen, arm) => walk(arm.body, hadEffect) || seen, false);
      }
      return hadEffect;
    };
    walk(fn.body, false);
  }
  return diagnostics;
}

/** Group co-written observed fields into atomic publication cells for Vue targets. */
export function publicationCells(body: ComponentBody, facts: ReadonlyMap<string, BehaviorFacts>, observed: ReadonlySet<string>): readonly (readonly string[])[] {
  const ordered = body.fields.map((field) => field.binding.id).filter((id) => observed.has(id));
  if (ordered.length < 2) return [];
  const parent = new Map(ordered.map((id) => [id, id]));
  const find = (id: string): string => { let root = id; while (parent.get(root) !== root) root = parent.get(root)!; parent.set(id, root); return root; };
  const writeSets = body.behaviors.filter((fn) => fn.phase === 'action' || fn.phase === 'task').map((fn) => facts.get(fn.binding.id)?.writes).filter((set): set is ReadonlySet<string> => Boolean(set && set.size > 1));
  const dynamicLocals = body.controlled?.flatMap((pair) => (pair.local ? [pair.local] : [])) ?? [];
  if (dynamicLocals.length > 1) writeSets.push(new Set(dynamicLocals));
  for (const writes of writeSets) { const touched = ordered.filter((id) => writes.has(id)); for (const id of touched.slice(1)) parent.set(find(id), find(touched[0]!)); }
  const groups = new Map<string, string[]>();
  for (const id of ordered) { const root = find(id); (groups.get(root) ?? groups.set(root, []).get(root)!).push(id); }
  return [...groups.values()].filter((group) => group.length > 1);
}

export const affectedObservers = (plan: ObserverPlan, published: readonly string[]): ChangeObserver[] =>
  plan.observers.flatMap((obs) => { const matched = obs.watched.filter((fnId) => published.some((id) => plan.reads.get(fnId)?.has(id))); return matched.length > 0 ? [{ ...obs, watched: matched }] : []; });
/** Whether running a behavior that writes `writes` reads host inputs, itself or through an observer it wakes. */
export const runReadsInputs = (analysis: BodyAnalysis, facts: BehaviorFacts | undefined, writes: readonly string[]): boolean =>
  Boolean(facts?.readsInputs) || affectedObservers(analysis.observers, writes).some((o) => o.watched.some((id) => analysis.behaviors.get(id)?.readsInputs));

const ANATOMY_INPUT_OPS = new Set(['anatomy.partsOf', 'anatomy.parts', 'anatomy.indexOfSelf', 'anatomy.prevOfSelf', 'anatomy.nextOfSelf', 'anatomy.has', 'anatomy.descendantsOf']);

export function analyzeBody(body: ComponentBody, target: ProtoTarget = 'react'): BodyAnalysis {
  const profile = TARGET_PROFILES[target];
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const fieldIds = new Set(body.fields.map((field) => field.binding.id));
  const inputIds = new Set([...body.props.map((prop) => prop.id), ...body.consumes.map((ctx) => ctx.binding.id)]);
  const keys = ['reads', 'writes', 'emits', 'starts', 'cancels', 'awaits', 'capOps'] as const;
  type Raw = Record<(typeof keys)[number] | 'calls', Set<string>> & { mayFail: boolean; lastUse: ReadonlySet<Expr> };
  const rawMap = new Map<string, Raw>();

  for (const fn of body.behaviors) {
    const raw: Raw = { reads: new Set(), writes: new Set(), calls: new Set(), emits: new Set(), starts: new Set(), cancels: new Set(), awaits: new Set(), capOps: new Set(), mayFail: false, lastUse: computeLastUse(fn.body) };
    const scanExpr = (expr: Expr) => walkExpr(expr, (node) => {
      if (node.kind === 'prop' || node.kind === 'state' || node.kind === 'capture' || node.kind === 'context') raw.reads.add(node.id);
      else if (node.kind === 'derived') raw.calls.add(node.id);
      else if (node.kind === 'call') raw.calls.add(node.fn);
      else if (node.kind === 'capOp') {
        raw.capOps.add(`${node.cap}.${node.op}`);
        if (node.cap === 'anatomy' && (node.op === 'partsOf' || node.op === 'indexOfSelf') && node.args[0]?.kind === 'lit' && node.args[0].value.kind === 'text')
          raw.capOps.add(`anatomy:${node.args[0].value.value}`);
      }
    });
    const walkLive = (stmts: readonly Stmt[]): boolean => {
      for (const stmt of stmts) {
        if (stmt.kind === 'let' || stmt.kind === 'match') scanExpr(stmt.value);
        else if (stmt.kind === 'if') scanExpr(stmt.test);
        else if (stmt.kind === 'set') { raw.writes.add(stmt.target); scanExpr(stmt.value); }
        else if (stmt.kind === 'emit') { raw.emits.add(stmt.target); scanExpr(stmt.value); }
        else if (stmt.kind === 'return') { if (stmt.value) scanExpr(stmt.value); return true; }
        else if (stmt.kind === 'fail') { raw.mayFail = true; return true; }
        else if (stmt.kind === 'await') { raw.awaits.add(stmt.extern); stmt.args.forEach(scanExpr); }
        else if (stmt.kind === 'call') {
          const bucket = stmt.effect === 'start' ? raw.starts : stmt.effect === 'cancel' ? raw.cancels : stmt.effect === 'cap' ? raw.capOps : raw.calls;
          bucket.add(stmt.effect === 'cap' ? `${stmt.cap ?? 'cap'}.${stmt.op ?? stmt.fn}` : stmt.fn);
          stmt.args.forEach(scanExpr);
        }
        if (stmt.kind === 'if') { const tDone = walkLive(stmt.then), eDone = walkLive(stmt.else); if (tDone && eDone) return true; }
        if (stmt.kind === 'match') {
          const done = stmt.cases.map((arm) => walkLive(arm.body));
          if (done.length > 0 && done.every(Boolean)) return true;
        }
      }
      return false;
    };
    walkLive(fn.body);
    rawMap.set(fn.binding.id, raw);
  }

  for (let changed = true; changed; ) {
    changed = false;
    for (const raw of rawMap.values()) for (const calleeId of [...raw.calls]) {
      const callee = rawMap.get(calleeId);
      if (!callee) continue;
      for (const key of keys) for (const item of callee[key]) if (!raw[key].has(item)) { raw[key].add(item); changed = true; }
      if (callee.mayFail && !raw.mayFail) { raw.mayFail = true; changed = true; }
    }
  }

  const reachedBehaviors = new Set<string>();
  const queue: string[] = [];
  const enqueue = (id?: string) => { if (id && byId.has(id) && !reachedBehaviors.has(id)) { reachedBehaviors.add(id); queue.push(id); } };
  rootBehaviorIds(body).forEach(enqueue);
  for (let i = 0; i < queue.length; i++) { const facts = rawMap.get(queue[i]!); if (facts) { facts.calls.forEach(enqueue); facts.starts.forEach(enqueue); facts.cancels.forEach(enqueue); } }

  const behaviors = new Map<string, BehaviorFacts>(), writtenFields = new Set<string>(), emittedSignals = new Set<string>();
  for (const id of reachedBehaviors) {
    const raw = rawMap.get(id)!;
    behaviors.set(id, {
      ...raw,
      ...(byId.get(id)!.phase === 'task' ? { task: planTask(byId.get(id)!.body) } : {}),
      hasEffects: raw.emits.size + raw.starts.size + raw.cancels.size + raw.awaits.size + raw.capOps.size > 0,
      readsInputs: [...raw.reads].some((item) => inputIds.has(item)) || [...raw.capOps].some((operation) => ANATOMY_INPUT_OPS.has(operation)),
      touchesFields: [...raw.reads].some((item) => fieldIds.has(item)) || raw.writes.size > 0,
    });
    raw.writes.forEach((fieldId) => writtenFields.add(fieldId));
    raw.emits.forEach((sigId) => emittedSignals.add(sigId));
  }

  const obsList = body.observers ?? [];
  const obsReads = new Map(obsList.flatMap((obs) => obs.watched.map((fnId) => [fnId, behaviors.get(fnId)?.reads ?? new Set<string>()] as const)));
  const obsDeps = new Set([...obsReads.values()].flatMap((set) => [...set]));
  const dynamicProps = new Set(body.controlled?.filter((pair) => pair.local).map((pair) => pair.prop));
  const observers: ObserverPlan = {
    observers: obsList, reads: obsReads,
    fieldDependencies: new Set(body.fields.map((field) => field.binding.id).filter((id) => obsDeps.has(id))),
    inputDependencies: [...body.props.map((prop) => prop.id).filter((id) => obsDeps.has(id) || dynamicProps.has(id)), ...body.consumes.map((ctx) => ctx.binding.id).filter((id) => obsDeps.has(id))],
  };
  const observedFields = new Set<string>(observers.fieldDependencies);
  for (const fnId of [...body.projections.map((p) => p.fn), ...body.provides.map((p) => p.fn), ...(body.connections?.flatMap((c) => (c.response ? [c.response.when] : [])) ?? [])]) {
    for (const id of behaviors.get(fnId)?.reads ?? []) if (fieldIds.has(id)) observedFields.add(id);
  }
  const reachedTasks = body.tasks.filter((task) => reachedBehaviors.has(task.fn));
  const usedCapabilities = new Set<CapabilityKind>(body.capabilities.map((cap) => cap.kind));
  const needsSyncRecord = reachedTasks.length > 0 || obsList.length > 0 || body.provides.length > 0 || dynamicProps.size > 0
    || body.capabilities.some((cap) => CAPABILITY_REGISTRY[cap.kind].targets[target]?.needsSyncRecord === true)
    || [...behaviors.values()].some((facts) => [...facts.writes].filter((id) => observedFields.has(id)).length > 1 || (facts.mayFail && facts.writes.size > 0));

  return {
    bodyId: body.id, behaviors, reachedBehaviors, writtenFields, emittedSignals, observedFields, usedCapabilities, needsSyncRecord,
    publicationCells: profile.syncNotification ? publicationCells(body, behaviors, observedFields) : [], observers, orderingDiagnostics: checkWriteBeforeEmit(body, behaviors),
  };
}

export function analyzeComponent(ir: ComponentIR, target: ProtoTarget = 'react', options: MiddleOptions = {}): LoweredUnit {
  const reachedExterns = validateComponent(ir);
  const lowered = lowerControlledInputs(options.skipInline ? ir : expandAsHooks(ir));
  const bodies = new Map<string, BodyAnalysis>();
  const prune = <T extends ComponentBody>(body: T): T => {
    const analysis = analyzeBody(body, target);
    if (options.enforceOrdering && analysis.orderingDiagnostics.length > 0) {
      const diag = analysis.orderingDiagnostics[0]!;
      throw new ComponentIRDiagnostic(diag.code, diag.source, diag.message, [diag.behaviorId]);
    }
    bodies.set(body.id, analysis);
    const tasks = body.tasks.filter((task) => analysis.reachedBehaviors.has(task.fn));
    return tasks.length === body.tasks.length ? body : { ...body, tasks };
  };
  const root = prune(lowered);
  return { ir: { ...root, components: lowered.components.map(prune) }, target, profile: TARGET_PROFILES[target], reachedExterns, bodies };
}
