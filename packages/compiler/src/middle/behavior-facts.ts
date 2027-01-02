import type { ComponentBody, ControlledPair, Expr, Stmt } from '../ir.ts';
import type { TargetDescription } from '../target-description.ts';
import { accessibleKeys, childExprs, viewNodes, walkExpr } from '../ir.ts';

type BehaviorScanOptions = {
  description: TargetDescription;
  returnsFailures: boolean;
  constrainedFields: ReadonlySet<string>;
  lookupMayFail: (node: Extract<Expr, { kind: 'capOp' }>) => boolean;
};

const keys = [
  'reads',
  'writes',
  'publishedFields',
  'emits',
  'starts',
  'cancels',
  'awaits',
  'capOps',
  'replies',
] as const;
type Raw = Record<(typeof keys)[number] | 'calls', Set<string>> & {
  mayFail: boolean;
  usedLocals: Set<string>;
  exitedScopes: Set<string>;
  capOpSites: Extract<Expr, { kind: 'capOp' }>[];
  lastUse: ReadonlySet<Expr>;
};
export type RawBehaviorFacts = Raw;

const usesAnatomyRoot = (op: string) =>
  op === 'partsOf' || op === 'descendantsOf' || op === 'indexOfSelf' || op === 'idOfSelf';

export function collectRawBehaviorFacts(body: ComponentBody, description: TargetDescription) {
  const returnsFailures = description.ownership === 'move';
  const ownRoots = new Set(
    body.capabilities.flatMap((cap) =>
      cap.kind === 'anatomy' && cap.meta?.role === 'root' ? [cap.meta.family] : []
    )
  );
  const lookupMayFail = ({ op, args: [family] }: Extract<Expr, { kind: 'capOp' }>) =>
    op === 'at' ||
    (usesAnatomyRoot(op) &&
      !(
        family?.kind === 'lit' &&
        family.value.kind === 'text' &&
        ownRoots.has(family.value.value)
      ));
  const constrainedFields = new Set(
    body.fields.filter((field) => field.constraints !== undefined).map((field) => field.binding.id)
  );
  const rawMap = new Map<string, Raw>();
  for (const fn of body.behaviors) {
    rawMap.set(
      fn.binding.id,
      scanBehaviorRaw(fn, { description, returnsFailures, constrainedFields, lookupMayFail })
    );
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const raw of rawMap.values())
      for (const calleeId of raw.calls) {
        const callee = rawMap.get(calleeId);
        if (!callee) continue;
        for (const key of keys)
          for (const item of callee[key])
            if (!raw[key].has(item)) {
              raw[key].add(item);
              changed = true;
            }
        for (const site of callee.capOpSites)
          if (!raw.capOpSites.includes(site)) {
            raw.capOpSites.push(site);
            changed = true;
          }
        if (callee.mayFail && !raw.mayFail) {
          raw.mayFail = true;
          changed = true;
        }
      }
  }
  return rawMap;
}

function scanBehaviorRaw(
  fn: ComponentBody['behaviors'][number],
  options: BehaviorScanOptions
): Raw {
  const { description, returnsFailures, constrainedFields, lookupMayFail } = options;
  const raw: Raw = {
    reads: new Set(),
    writes: new Set(),
    publishedFields: new Set(),
    calls: new Set(),
    emits: new Set(),
    starts: new Set(),
    cancels: new Set(),
    awaits: new Set(),
    capOps: new Set(),
    replies: new Set(),
    mayFail: false,
    usedLocals: new Set(),
    exitedScopes: new Set(),
    capOpSites: [],
    lastUse: description.ownership === 'move' ? computeLastUse(fn.body) : new Set(),
  };
  // Arguments before their operation, matching evaluation order.
  const capOpSites = (expr: Expr): void => {
    childExprs(expr).forEach(capOpSites);
    if (expr.kind === 'capOp') raw.capOpSites.push(expr);
  };
  const scanExpr = (expr: Expr) => {
    capOpSites(expr);
    walkExpr(expr, (node) => {
      if (
        node.kind === 'prop' ||
        node.kind === 'state' ||
        node.kind === 'capture' ||
        node.kind === 'context'
      )
        raw.reads.add(node.id);
      else if (node.kind === 'ref') raw.usedLocals.add(node.id);
      else if (node.kind === 'prepared') raw.usedLocals.add(node.slot);
      else if (node.kind === 'derived') raw.calls.add(node.id);
      else if (node.kind === 'call') raw.calls.add(node.fn);
      else if (node.kind === 'capOp') {
        raw.capOps.add(`${node.cap}.${node.op}`);
        if (
          node.cap === 'anatomy' &&
          usesAnatomyRoot(node.op) &&
          node.args[0]?.kind === 'lit' &&
          node.args[0].value.kind === 'text'
        )
          raw.capOps.add(`anatomy:${node.args[0].value.value}`);
        if (node.cap === 'anatomy' && returnsFailures && lookupMayFail(node)) raw.mayFail = true;
      }
    });
  };
  const walkLive = (stmts: readonly Stmt[]): boolean => {
    for (const stmt of stmts) {
      if (stmt.kind === 'let' || stmt.kind === 'match') scanExpr(stmt.value);
      else if (stmt.kind === 'if') scanExpr(stmt.test);
      else if (stmt.kind === 'set') {
        raw.writes.add(stmt.target);
        if (constrainedFields.has(stmt.target)) raw.mayFail = true;
        scanExpr(stmt.value);
      } else if (stmt.kind === 'emit') {
        raw.emits.add(stmt.target);
        scanExpr(stmt.value);
      } else if (stmt.kind === 'return') {
        if (stmt.value) scanExpr(stmt.value);
        return true;
      } else if (stmt.kind === 'fail') {
        raw.mayFail = true;
        return true;
      } else if (stmt.kind === 'commit') {
        stmt.fields.forEach((field) => raw.publishedFields.add(field));
        for (const effect of stmt.effects) if (effect.guard) raw.usedLocals.add(effect.guard);
        walkLive(stmt.effects);
      } else if (stmt.kind === 'prepare') {
        stmt.values.forEach(scanExpr);
      } else if (stmt.kind === 'scope') {
        walkLive(stmt.body);
      } else if (stmt.kind === 'exit') {
        raw.exitedScopes.add(stmt.label);
        return true;
      } else if (stmt.kind === 'await') {
        raw.awaits.add(stmt.extern);
        stmt.args.forEach(scanExpr);
      } else if (stmt.kind === 'call') {
        if (stmt.cap === 'anatomy' && stmt.op === 'request') raw.replies.add(stmt.fn);
        const bucket =
          stmt.effect === 'start'
            ? raw.starts
            : stmt.effect === 'cancel'
              ? raw.cancels
              : stmt.effect === 'cap'
                ? raw.capOps
                : raw.calls;
        bucket.add(stmt.effect === 'cap' ? `${stmt.cap ?? 'cap'}.${stmt.op ?? stmt.fn}` : stmt.fn);
        if (
          stmt.cap === 'scroll' &&
          stmt.op === 'reveal' &&
          stmt.args[0]?.kind === 'lit' &&
          stmt.args[0].value.kind === 'text'
        )
          raw.capOps.add(`anatomy:${stmt.args[0].value.value}`);
        stmt.args.forEach(scanExpr);
      }
      if (stmt.kind === 'if') {
        const tDone = walkLive(stmt.then),
          eDone = walkLive(stmt.else);
        if (tDone && eDone) return true;
      }
      if (stmt.kind === 'match') {
        // Partial matches fall through; typed normalization removes exhaustive dead tails.
        stmt.cases.forEach((arm) => walkLive(arm.body));
      }
    }
    return false;
  };
  walkLive(fn.body);
  return raw;
}

/** Backward liveness pass marking last-use local references for Rust move semantics. */
function computeLastUse(stmts: readonly Stmt[]): ReadonlySet<Expr> {
  const lastUses = new Set<Expr>();
  const exits = new Map<string, Set<string>>();
  const borrowedFrom = new Map<string, ReadonlySet<string>>();
  const borrowedLocals = (expr: Expr, out = new Set<string>()): Set<string> => {
    if (expr.kind === 'ref') {
      out.add(expr.id);
      const roots = borrowedFrom.get(expr.id);
      if (roots) for (const root of roots) out.add(root);
    } else if (expr.kind === 'field') borrowedLocals(expr.value, out);
    else if (expr.kind === 'cond') {
      borrowedLocals(expr.then, out);
      borrowedLocals(expr.else, out);
    }
    return out;
  };
  const mergeInto = (target: Set<string>, branches: Set<string>[]) => {
    target.clear();
    for (const set of branches) for (const id of set) target.add(id);
  };
  const scanExpr = (expr: Expr, live: Set<string>): void => {
    if (expr.kind === 'ref') {
      const borrowed = borrowedFrom.get(expr.id);
      if (borrowed) {
        for (const root of borrowed) live.add(root);
        live.add(expr.id);
        return;
      }
      if (!live.has(expr.id)) {
        lastUses.add(expr);
        live.add(expr.id);
      }
      return;
    }
    if (expr.kind === 'prepared') {
      live.add(expr.slot);
      return;
    }
    if (expr.kind === 'cond') {
      const thenLive = new Set(live),
        elseLive = new Set(live);
      scanExpr(expr.then, thenLive);
      scanExpr(expr.else, elseLive);
      mergeInto(live, [thenLive, elseLive]);
      scanExpr(expr.test, live);
      return;
    }
    const children = childExprs(expr);
    for (let i = children.length - 1; i >= 0; i--) scanExpr(children[i]!, live);
  };
  const scanStmts = (list: readonly Stmt[], live: Set<string>): void => {
    for (let i = list.length - 1; i >= 0; i--) {
      const stmt = list[i]!;
      if (stmt.kind === 'let') {
        live.delete(stmt.binding.id);
        scanExpr(stmt.value, live);
      } else if (stmt.kind === 'effect-slot') live.delete(stmt.id);
      else if (stmt.kind === 'prepare') {
        live.delete(stmt.slot);
        for (let j = stmt.values.length - 1; j >= 0; j--) scanExpr(stmt.values[j]!, live);
      } else if (stmt.kind === 'scope') {
        exits.set(stmt.label, new Set(live));
        scanStmts(stmt.body, live);
        exits.delete(stmt.label);
      } else if (stmt.kind === 'exit') mergeInto(live, [exits.get(stmt.label) ?? new Set()]);
      else if (stmt.kind === 'set' || stmt.kind === 'emit') scanExpr(stmt.value, live);
      else if (stmt.kind === 'return' || stmt.kind === 'fail') {
        // Nothing after a completed path uses a local.
        live.clear();
        if (stmt.kind === 'return' && stmt.value) scanExpr(stmt.value, live);
      } else if (stmt.kind === 'commit') {
        scanStmts(stmt.effects, live);
        for (const effect of stmt.effects) if (effect.guard) live.add(effect.guard);
      } else if (stmt.kind === 'call' || stmt.kind === 'await') {
        if (stmt.kind === 'await' && stmt.binding) live.delete(stmt.binding.id);
        for (let j = stmt.args.length - 1; j >= 0; j--) scanExpr(stmt.args[j]!, live);
      } else if (stmt.kind === 'if') {
        const thenLive = new Set(live),
          elseLive = new Set(live);
        scanStmts(stmt.then, thenLive);
        scanStmts(stmt.else, elseLive);
        mergeInto(live, [thenLive, elseLive]);
        scanExpr(stmt.test, live);
      } else if (stmt.kind === 'match') {
        const borrowed = borrowedLocals(stmt.value);
        const armLives = stmt.cases.map((arm) => {
          const armLive = new Set(live);
          if (arm.binding) borrowedFrom.set(arm.binding.id, borrowed);
          scanStmts(arm.body, armLive);
          if (arm.binding) {
            borrowedFrom.delete(arm.binding.id);
            armLive.delete(arm.binding.id);
          }
          return armLive;
        });
        mergeInto(live, armLives);
        scanExpr(stmt.value, live);
      }
    }
  };
  scanStmts(stmts, new Set());
  return lastUses;
}

export function collectObservationAndViewReads(
  body: ComponentBody,
  rawMap: ReadonlyMap<string, RawBehaviorFacts>,
  controlled: readonly (ControlledPair & { local: string })[]
) {
  const fieldIds = new Set(body.fields.map((field) => field.binding.id));
  // Observers, projections, providers and response predicates are all behavior roots.
  const obsList = body.observers ?? [];
  const obsReads = new Map(
    obsList.flatMap((obs) =>
      obs.watched.map((fnId) => [fnId, rawMap.get(fnId)?.reads ?? new Set<string>()] as const)
    )
  );
  const obsDeps = new Set([...obsReads.values()].flatMap((set) => [...set]));
  const dynamicProps = new Set(controlled.map((pair) => pair.prop));
  const observers = {
    observers: obsList,
    reads: obsReads,
    fieldDependencies: new Set(
      body.fields.map((field) => field.binding.id).filter((id) => obsDeps.has(id))
    ),
    inputDependencies: [
      ...body.props.map((prop) => prop.id).filter((id) => obsDeps.has(id) || dynamicProps.has(id)),
      ...body.consumes.map((ctx) => ctx.binding.id).filter((id) => obsDeps.has(id)),
    ],
  };
  const observedFields = new Set<string>(observers.fieldDependencies);
  for (const fnId of [
    ...body.projections.map((p) => p.fn),
    ...body.provides.map((p) => p.fn),
    ...(body.connections?.flatMap((c) => (c.response ? [c.response.when] : [])) ?? []),
  ]) {
    for (const id of rawMap.get(fnId)?.reads ?? []) if (fieldIds.has(id)) observedFields.add(id);
  }

  const renderRoots = [
    ...body.provides.map((p) => p.fn),
    ...body.capabilities.flatMap((cap) => cap.inputs.map((input) => input.fn)),
    ...accessibleKeys(body),
  ];
  for (const node of viewNodes(body.view)) {
    if (node.kind === 'text') renderRoots.push(node.value);
    else if (node.kind === 'child') renderRoots.push(node.key, ...node.props.map((p) => p.fn));
    else if (node.kind === 'element') {
      for (const id of [node.style, node.disabled, node.tabIndex]) if (id) renderRoots.push(id);
    } else if (node.kind === 'view-choice') renderRoots.push(node.selector);
    else if (node.kind === 'geometry-choice') renderRoots.push(node.selector);
  }
  const readsOf = (roots: readonly string[]) =>
    new Set(roots.flatMap((id) => [...(rawMap.get(id)?.reads ?? [])]));
  const renderReads = readsOf(renderRoots);
  const viewReads = readsOf([
    ...body.projections.map((p) => p.fn),
    ...obsList.flatMap((obs) => obs.watched),
    ...(body.connections?.flatMap((c) => (c.response ? [c.response.when] : [])) ?? []),
    ...renderRoots,
  ]);
  for (const id of dynamicProps) viewReads.add(id);
  return { obsList, dynamicProps, observers, observedFields, renderReads, viewReads };
}
