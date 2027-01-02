/** Compile-time style-rule folding, mutual-exclusion analysis, factoring, and pure-expression inlining. */
import { getSemanticGroupKeyV0, mergeTwTokensV0 } from '@proto.ui/core';
import {
  bitsToNumber,
  rootBehaviorIds,
  stmtExprs,
  trivialPureValue,
  walkExpr,
  walkStmts,
  type Behavior,
  type CapabilityUse,
  type ComponentBody,
  type Expr,
  type LiteralValue,
  type ValueType,
} from '../ir.ts';

export type StylePlanNode =
  | { readonly kind: 'static'; readonly tokens: readonly string[] }
  | { readonly kind: 'dynamic'; readonly fn: string }
  | { readonly kind: 'guard'; readonly test: Expr; readonly body: readonly StylePlanNode[] }
  | {
      readonly kind: 'exclusive';
      readonly branches: readonly StyleExclusiveBranch[];
      readonly switchOn?: StyleSwitchTable;
    };

export interface StyleExclusiveBranch {
  /** Undefined for an unconditional fallback `else` branch whose guard is implied by earlier branches failing. */
  readonly test?: Expr;
  readonly body: readonly StylePlanNode[];
}

export interface StyleSwitchTable {
  readonly expr: Expr;
  readonly cases: readonly { readonly key: string; readonly tokens: readonly string[] }[];
}

export interface StyleRulePlan {
  /** True when two co-active rules may touch the same Tailwind semantic group, or a rule has dynamic tokens. */
  readonly needsMerge: boolean;
  /** Pre-merged static class string when the entire root style resolves at compile time. */
  readonly staticClassName?: string;
  /** Ordered, factored rule tree preserving exact authored merge order. */
  readonly nodes: readonly StylePlanNode[];
  /** Pure derived behavior IDs referenced >= 2 times across the plan (CSE hoist candidates). */
  readonly hoistedDerived: readonly string[];
  /** Style-rule input behavior IDs consumed directly by this plan. */
  readonly consumedFns: ReadonlySet<string>;
}

/** Extract the single returned expression from a nullary pure/init behavior, if any. */
export function pureReturnExpr(fn: Behavior | undefined): Expr | undefined {
  if (
    !fn ||
    (fn.phase !== 'pure' && fn.phase !== 'init') ||
    fn.params.length !== 0 ||
    fn.body.length !== 1
  )
    return undefined;
  const [stmt] = fn.body;
  return stmt?.kind === 'return' ? stmt.value : undefined;
}

function literalKey(value: LiteralValue): string {
  switch (value.kind) {
    case 'unit':
      return 'u';
    case 'bool':
      return value.value ? 'b:1' : 'b:0';
    case 'number':
      return `n:${value.bits}`;
    case 'text':
      return `t:${JSON.stringify(value.value)}`;
    case 'tokens':
      return `k:${JSON.stringify(value.values)}`;
    case 'texts':
      return `ts:${JSON.stringify(value.values)}`;
    case 'numbers':
      return `ns:${JSON.stringify(value.values)}`;
  }
}

/** Deterministic structural key for side-effect-free IR expressions. */
function exprKey(expr: Expr): string {
  switch (expr.kind) {
    case 'lit':
      return `lit(${literalKey(expr.value)})`;
    case 'ref':
    case 'prop':
    case 'state':
    case 'capture':
    case 'context':
    case 'derived':
      return `${expr.kind}:${expr.id}`;
    case 'prepared':
      return `prep:${expr.slot}:${expr.index}`;
    case 'unary':
      return `u(${expr.op},${exprKey(expr.value)})`;
    case 'bin':
      return `b(${expr.op},${exprKey(expr.left)},${exprKey(expr.right)})`;
    case 'field':
      return `f(${exprKey(expr.value)},${expr.field})`;
    case 'tag':
      return `tag(${exprKey(expr.value)},${expr.discriminant ?? ''})`;
    case 'hasValue':
      return `hv(${exprKey(expr.value)})`;
    case 'cond':
      return `c(${exprKey(expr.test)},${exprKey(expr.then)},${exprKey(expr.else)})`;
    case 'call':
      return `call(${expr.fn},${expr.args.map(exprKey).join(',')})`;
    case 'capOp':
      return `cap(${expr.cap}.${expr.op},${expr.args.map(exprKey).join(',')})`;
    case 'list':
      return `list(${expr.items.map(exprKey).join(',')})`;
    case 'record':
      return `rec(${expr.type},${expr.fields.map((f) => `${f.name}:${exprKey(f.value)}`).join(',')})`;
    case 'tagged':
      return `tgd(${expr.type},${expr.tag},${exprKey(expr.payload)})`;
  }
}

const TRUE_EXPR: Expr = { kind: 'lit', value: { kind: 'bool', value: true } };
const FALSE_EXPR: Expr = { kind: 'lit', value: { kind: 'bool', value: false } };

/** Simplify constant and redundant boolean IR expressions while preserving exact semantics and Expr identity. */
function simplifyBoolExpr(
  expr: Expr,
  expressionTypes: ReadonlyMap<Expr, ValueType>,
  propOptions: ReadonlyMap<string, ReadonlySet<string>>
): Expr {
  const rec = (node: Expr): Expr => {
    let mapped = node;
    if (node.kind === 'unary') {
      const value = rec(node.value);
      if (value !== node.value) mapped = { ...node, value };
    } else if (node.kind === 'bin') {
      const left = rec(node.left);
      const right = rec(node.right);
      if (left !== node.left || right !== node.right) mapped = { ...node, left, right };
    }
    if (mapped.kind === 'unary' && mapped.op === 'not') {
      const inner = mapped.value;
      if (inner.kind === 'lit' && inner.value.kind === 'bool')
        return inner.value.value ? FALSE_EXPR : TRUE_EXPR;
      if (inner.kind === 'bin' && (inner.op === 'eq' || inner.op === 'neq')) {
        const operandType = inner.operandType ?? expressionTypes.get(inner.left);
        return rec({
          ...inner,
          op: inner.op === 'eq' ? 'neq' : 'eq',
          ...(operandType !== undefined ? { operandType } : {}),
        });
      }
      if (inner.kind === 'unary' && inner.op === 'not') return inner.value;
      return mapped;
    }
    if (mapped.kind === 'bin' && (mapped.op === 'eq' || mapped.op === 'neq')) {
      const isEq = mapped.op === 'eq';
      const lit = mapped.right.kind === 'lit' ? mapped.right : mapped.left;
      const subject = lit === mapped.right ? mapped.left : mapped.right;
      // Checked equality with a boolean literal requires a boolean on the other side.
      if (lit.kind === 'lit' && lit.value.kind === 'bool')
        return lit.value.value === isEq
          ? subject
          : rec({ kind: 'unary', op: 'not', value: subject });
      if (subject.kind === 'prop' && lit.kind === 'lit' && lit.value.kind === 'text') {
        const choices = propOptions.get(subject.id);
        if (choices) {
          if (!choices.has(lit.value.value)) return isEq ? FALSE_EXPR : TRUE_EXPR;
          if (choices.size === 1) return isEq ? TRUE_EXPR : FALSE_EXPR;
        }
      }
    }
    if (mapped.kind === 'bin' && mapped.op === 'and') {
      if (mapped.left.kind === 'lit' && mapped.left.value.kind === 'bool')
        return mapped.left.value.value ? mapped.right : FALSE_EXPR;
      if (mapped.right.kind === 'lit' && mapped.right.value.kind === 'bool')
        return mapped.right.value.value ? mapped.left : FALSE_EXPR;
      if (mapped.left.kind === mapped.right.kind && exprKey(mapped.left) === exprKey(mapped.right))
        return mapped.left;
    }
    if (mapped.kind === 'bin' && mapped.op === 'or') {
      if (mapped.left.kind === 'lit' && mapped.left.value.kind === 'bool')
        return mapped.left.value.value ? TRUE_EXPR : mapped.right;
      if (mapped.right.kind === 'lit' && mapped.right.value.kind === 'bool')
        return mapped.right.value.value ? TRUE_EXPR : mapped.left;
      if (mapped.left.kind === mapped.right.kind && exprKey(mapped.left) === exprKey(mapped.right))
        return mapped.left;
    }
    return mapped;
  };
  return rec(expr);
}

type ConjAtom =
  | { readonly kind: 'eq' | 'neq'; readonly targetKey: string; readonly litKey: string | number }
  | { readonly kind: 'bool'; readonly targetKey: string; readonly boolVal: boolean };

type Conjunction = readonly ConjAtom[];
/** Disjunctive normal form (null when too large / unknown to prove disjointness). */
type Dnf = readonly Conjunction[] | null;

/** Equality treats signed zeros alike, even in lists. Structural keys keep the bits for arithmetic. */
function equalityKey(value: LiteralValue): string | number {
  if (value.kind === 'number') return bitsToNumber(value.bits);
  if (value.kind === 'numbers') return `ns:${value.values.map(bitsToNumber).join(',')}`;
  return literalKey(value);
}

function atomFromExpr(expr: Expr): ConjAtom | undefined {
  if (expr.kind === 'bin' && (expr.op === 'eq' || expr.op === 'neq')) {
    const isEq = expr.op === 'eq';
    let subject: Expr | undefined;
    let lit: LiteralValue | undefined;
    if (expr.right.kind === 'lit') {
      subject = expr.left;
      lit = expr.right.value;
    } else if (expr.left.kind === 'lit') {
      subject = expr.right;
      lit = expr.left.value;
    }
    if (subject && lit) {
      if (lit.kind === 'bool') {
        return {
          kind: 'bool',
          targetKey: exprKey(subject),
          boolVal: isEq ? lit.value : !lit.value,
        };
      }
      return {
        kind: isEq ? 'eq' : 'neq',
        targetKey: exprKey(subject),
        litKey: equalityKey(lit),
      };
    }
  }
  if (expr.kind === 'unary' && expr.op === 'not') {
    const inner = expr.value;
    if (inner.kind === 'bin' && (inner.op === 'eq' || inner.op === 'neq')) {
      const flipped: Expr = { ...inner, op: inner.op === 'eq' ? 'neq' : 'eq' };
      return atomFromExpr(flipped);
    }
    return { kind: 'bool', targetKey: exprKey(inner), boolVal: false };
  }
  if (
    expr.kind === 'prop' ||
    expr.kind === 'state' ||
    expr.kind === 'capture' ||
    expr.kind === 'context' ||
    expr.kind === 'derived' ||
    expr.kind === 'field' ||
    expr.kind === 'hasValue'
  ) {
    return { kind: 'bool', targetKey: exprKey(expr), boolVal: true };
  }
}

/** Flatten top-level `and` conjunctions into ordered atomic expressions. */
function flattenAnd(expr: Expr): Expr[] {
  if (expr.kind === 'bin' && expr.op === 'and')
    return [...flattenAnd(expr.left), ...flattenAnd(expr.right)];
  return [expr];
}

function joinAnd(exprs: readonly Expr[]): Expr {
  if (exprs.length === 0) return TRUE_EXPR;
  return exprs.reduce((left, right) => ({ kind: 'bin', op: 'and', left, right }));
}

const MAX_DNF_TERMS = 16;

function extractDnf(expr: Expr): Dnf {
  if (expr.kind === 'lit' && expr.value.kind === 'bool') return expr.value.value ? [[]] : [];
  if (expr.kind === 'bin' && expr.op === 'or') {
    const l = extractDnf(expr.left);
    const r = extractDnf(expr.right);
    if (!l || !r || l.length + r.length > MAX_DNF_TERMS) return null;
    return [...l, ...r];
  }
  if (expr.kind === 'bin' && expr.op === 'and') {
    const l = extractDnf(expr.left);
    const r = extractDnf(expr.right);
    if (!l || !r || l.length * r.length > MAX_DNF_TERMS) return null;
    const out: Conjunction[] = [];
    for (const a of l) for (const b of r) out.push([...a, ...b]);
    return out;
  }
  const atom = atomFromExpr(expr);
  // An unrecognized test imposes no constraint we can use to prove disjointness.
  return atom ? [[atom]] : [[]];
}

function conjunctionsContradict(a: Conjunction, b: Conjunction): boolean {
  for (const x of a) {
    for (const y of b) {
      if (x.targetKey !== y.targetKey) continue;
      if (x.kind === 'eq' && y.kind === 'eq' && x.litKey !== y.litKey) return true;
      if (x.kind === 'eq' && y.kind === 'neq' && x.litKey === y.litKey) return true;
      if (x.kind === 'neq' && y.kind === 'eq' && x.litKey === y.litKey) return true;
      if (x.kind === 'bool' && y.kind === 'bool' && x.boolVal !== y.boolVal) return true;
    }
  }
  return false;
}

/** True when `a && b` is provably unsatisfiable for every runtime state. */
function areDisjointDnf(a: Dnf, b: Dnf): boolean {
  if (!a || !b) return false;
  for (const ca of a) for (const cb of b) if (!conjunctionsContradict(ca, cb)) return false;
  return true;
}

function needsStyleMerge(
  entries: readonly RawStyleEntry[],
  nodes: readonly StylePlanNode[]
): boolean {
  if (entries.length < 2) return false;
  const only = nodes.length === 1 ? nodes[0] : undefined;
  if (only?.kind === 'exclusive' && only.branches.length === entries.length)
    return entries.some((entry) => !entry.tokens);
  const byGroup = new Map<string, number[]>();
  const comparedWith: number[] = [];
  for (const [index, { tokens, dnf }] of entries.entries()) {
    if (!tokens) return true;
    for (const token of tokens) {
      const group = getSemanticGroupKeyV0(token);
      const prior = byGroup.get(group);
      if (!prior) byGroup.set(group, [index]);
      else {
        for (const other of prior) {
          if (comparedWith[other] === index) continue;
          if (!areDisjointDnf(entries[other]!.dnf, dnf)) return true;
          comparedWith[other] = index;
        }
        prior.push(index);
      }
    }
  }
  return false;
}

const unconditional = { conjuncts: [], dnf: [[]] } as const;

function styleGuard(
  when: Expr,
  conjuncts = flattenAnd(when).map((expr) => ({ expr, key: exprKey(expr) }))
) {
  return { when, conjuncts, dnf: extractDnf(when) };
}

interface RawStyleEntry {
  readonly conjuncts: readonly { readonly expr: Expr; readonly key: string }[];
  readonly when?: Expr;
  readonly dnf: Dnf;
  readonly tokens?: readonly string[];
  readonly dynamicFn?: string;
}

function extractTextEqualityCase(
  expr: Expr
): { subject: Expr; subjectKey: string; text: string } | undefined {
  if (expr.kind !== 'bin' || expr.op !== 'eq') return undefined;
  if (expr.right.kind === 'lit' && expr.right.value.kind === 'text')
    return { subject: expr.left, subjectKey: exprKey(expr.left), text: expr.right.value.value };
  if (expr.left.kind === 'lit' && expr.left.value.kind === 'text')
    return { subject: expr.right, subjectKey: exprKey(expr.right), text: expr.left.value.value };
  return undefined;
}

function isNegationOf(a: Expr, b: Expr): boolean {
  if (a.kind === 'unary' && a.op === 'not' && exprKey(a.value) === exprKey(b)) return true;
  if (b.kind === 'unary' && b.op === 'not' && exprKey(b.value) === exprKey(a)) return true;
  if (
    a.kind === 'bin' &&
    b.kind === 'bin' &&
    ((a.op === 'eq' && b.op === 'neq') || (a.op === 'neq' && b.op === 'eq'))
  ) {
    const al = exprKey(a.left),
      ar = exprKey(a.right),
      bl = exprKey(b.left),
      br = exprKey(b.right);
    return (al === bl && ar === br) || (al === br && ar === bl);
  }
  return false;
}

function flattenOr(expr: Expr): Expr[] {
  if (expr.kind === 'bin' && expr.op === 'or')
    return [...flattenOr(expr.left), ...flattenOr(expr.right)];
  return [expr];
}

/** Simplify an exclusive branch list by stripping conjuncts guaranteed true when prior branches failed. */
function simplifyExclusiveBranches(
  branches: readonly StyleExclusiveBranch[]
): StyleExclusiveBranch[] {
  const out: StyleExclusiveBranch[] = [];
  const priorFalseAtoms: Expr[] = [];
  for (const branch of branches) {
    if (!branch.test) {
      out.push(branch);
      break;
    }
    const conjuncts = flattenAnd(branch.test);
    const remaining = conjuncts.filter(
      (c) => !priorFalseAtoms.some((prior) => isNegationOf(prior, c))
    );
    if (remaining.length === 0) {
      out.push({ body: branch.body });
      break;
    }
    const nextTest = remaining.length === conjuncts.length ? branch.test : joinAnd(remaining);
    out.push({ test: nextTest, body: branch.body });
    // If the whole branch test is a disjunction of atomic tests (including a single atom),
    // entering the else branch implies every disjunct is false by De Morgan's law.
    if (remaining.length === 1) {
      for (const disjunct of flattenOr(nextTest)) {
        if (!(disjunct.kind === 'bin' && (disjunct.op === 'and' || disjunct.op === 'or'))) {
          priorFalseAtoms.push(disjunct);
        }
      }
    }
  }
  return out;
}

/** Try to build a static string lookup table for an exclusive group testing one subject against distinct text literals. */
function tryBuildSwitchTable(
  branches: readonly StyleExclusiveBranch[]
): StyleSwitchTable | undefined {
  if (branches.length < 3) return undefined;
  let subject: Expr | undefined;
  let subjectKey: string | undefined;
  const seen = new Set<string>();
  const cases: { key: string; tokens: readonly string[] }[] = [];
  for (const branch of branches) {
    if (!branch.test) return undefined;
    const eq = extractTextEqualityCase(branch.test);
    if (!eq) return undefined;
    if (subjectKey === undefined) {
      subject = eq.subject;
      subjectKey = eq.subjectKey;
    } else if (eq.subjectKey !== subjectKey) {
      return undefined;
    }
    if (seen.has(eq.text)) return undefined;
    if (branch.body.length !== 1 || branch.body[0]!.kind !== 'static') return undefined;
    seen.add(eq.text);
    cases.push({ key: eq.text, tokens: branch.body[0]!.tokens });
  }
  return subject ? { expr: subject, cases } : undefined;
}

/** Structure an ordered list of entries into factored guards and mutually-exclusive chains while preserving exact order. */
function structureEntries(entries: readonly RawStyleEntry[]): StylePlanNode[] {
  if (
    entries.length >= 3 &&
    entries.every((entry) => entry.tokens && entry.when?.kind === 'bin' && entry.when.op === 'eq')
  ) {
    const branches: StyleExclusiveBranch[] = entries.map((entry) => ({
      test: entry.when,
      body: [{ kind: 'static', tokens: entry.tokens! }],
    }));
    const switchOn = tryBuildSwitchTable(branches);
    if (switchOn) return [{ kind: 'exclusive', branches, switchOn }];
  }

  // Step 1: Factor maximal contiguous runs that share a common top-level conjunct atom.
  interface IntermediateItem {
    readonly dnf: Dnf;
    readonly test?: Expr;
    readonly node: StylePlanNode;
  }

  const factored: IntermediateItem[] = [];
  let i = 0;
  while (i < entries.length) {
    const current = entries[i]!;
    if (!current.when) {
      factored.push({
        dnf: [[]],
        node: current.dynamicFn
          ? { kind: 'dynamic', fn: current.dynamicFn }
          : { kind: 'static', tokens: current.tokens! },
      });
      i++;
      continue;
    }

    // Find the best shared top-level conjunct across a contiguous run starting at i (length >= 2).
    let bestAtomKey: string | undefined;
    let bestAtomExpr: Expr | undefined;
    let bestEnd = i;
    let bestScore = 0;

    for (const { expr: atom, key } of current.conjuncts) {
      let end = i + 1;
      while (end < entries.length) {
        if (!entries[end]!.conjuncts.some((c) => c.key === key)) break;
        end++;
      }
      const runLen = end - i;
      if (runLen >= 2) {
        // Prefer longer runs; tie-break by preferring equality checks over general expressions.
        const bonus = atom.kind === 'bin' && (atom.op === 'eq' || atom.op === 'neq') ? 0.5 : 0;
        const score = runLen + bonus;
        if (score > bestScore) {
          bestScore = score;
          bestAtomKey = key;
          bestAtomExpr = atom;
          bestEnd = end;
        }
      }
    }

    if (bestAtomKey && bestAtomExpr && bestEnd > i + 1) {
      const subEntries: RawStyleEntry[] = [];
      for (let k = i; k < bestEnd; k++) {
        const entry = entries[k]!;
        const rest = entry.conjuncts.filter((c) => c.key !== bestAtomKey);
        const guard = rest.length
          ? styleGuard(joinAnd(rest.map((c) => c.expr)), rest)
          : unconditional;
        subEntries.push({ ...guard, tokens: entry.tokens, dynamicFn: entry.dynamicFn });
      }
      const inner = structureEntries(subEntries);
      factored.push({
        dnf: extractDnf(bestAtomExpr),
        test: bestAtomExpr,
        node: { kind: 'guard', test: bestAtomExpr, body: inner },
      });
      i = bestEnd;
      continue;
    }

    const leaf: StylePlanNode = current.dynamicFn
      ? { kind: 'dynamic', fn: current.dynamicFn }
      : { kind: 'static', tokens: current.tokens! };
    factored.push({
      dnf: current.dnf,
      test: current.when,
      node: { kind: 'guard', test: current.when, body: [leaf] },
    });
    i++;
  }

  // Step 2: Collapse contiguous runs of pairwise mutually-exclusive conditional items into `exclusive` nodes.
  const out: StylePlanNode[] = [];
  let j = 0;
  while (j < factored.length) {
    const first = factored[j]!;
    if (!first.test) {
      out.push(first.node);
      j++;
      continue;
    }
    const run: IntermediateItem[] = [first];
    let k = j + 1;
    while (k < factored.length) {
      const candidate = factored[k]!;
      if (!candidate.test) break;
      if (run.every((prev) => areDisjointDnf(prev.dnf, candidate.dnf))) {
        run.push(candidate);
        k++;
      } else {
        break;
      }
    }
    if (run.length >= 2) {
      const rawBranches: StyleExclusiveBranch[] = run.map((item) => ({
        test: item.test!,
        body: item.node.kind === 'guard' ? item.node.body : [item.node],
      }));
      const branches = simplifyExclusiveBranches(rawBranches);
      const switchOn = tryBuildSwitchTable(branches);
      out.push({
        kind: 'exclusive',
        branches,
        ...(switchOn ? { switchOn } : {}),
      });
      j = k;
    } else {
      out.push(first.node);
      j++;
    }
  }

  return out;
}

function collectHoistedDerived(nodes: readonly StylePlanNode[]): string[] {
  const counts = new Map<string, number>();
  const order: string[] = [];
  const countExpr = (expr: Expr) => {
    walkExpr(expr, (node) => {
      if (node.kind === 'derived') {
        const next = (counts.get(node.id) ?? 0) + 1;
        if (next === 1) order.push(node.id);
        counts.set(node.id, next);
      }
    });
  };
  const visit = (list: readonly StylePlanNode[]) => {
    for (const node of list) {
      if (node.kind === 'guard') {
        countExpr(node.test);
        visit(node.body);
      } else if (node.kind === 'exclusive') {
        if (node.switchOn) {
          countExpr(node.switchOn.expr);
        } else {
          for (const branch of node.branches) {
            if (branch.test) countExpr(branch.test);
            visit(branch.body);
          }
        }
      }
    }
  };
  visit(nodes);
  return order.filter((id) => (counts.get(id) ?? 0) >= 2);
}

/** Select only the authored style contributions of one root or owned decoration,
 * in declaration order. The undefined target is the root, never every target. */
export function styleRulesForTarget(
  capabilities: ComponentBody['capabilities'],
  target?: string
): CapabilityUse<'style-rule'>[] {
  return capabilities.filter(
    (cap): cap is CapabilityUse<'style-rule'> =>
      cap.kind === 'style-rule' && cap.meta?.target === target
  );
}

/** Analyze root element/slot style rules for a body, producing a target-independent StyleRulePlan. */
export function analyzeBodyStyleRules(
  body: ComponentBody,
  byId: ReadonlyMap<string, Behavior>,
  expressionTypes: ReadonlyMap<Expr, ValueType>
): StyleRulePlan | undefined {
  const rules = styleRulesForTarget(body.capabilities);
  if (!rules.length) return undefined;

  const nodeStyleFn = body.view.kind === 'element' ? body.view.style : undefined;
  const consumedFns = new Set<string>();
  const folded: RawStyleEntry[] = [];
  const pending: string[] = [];
  const flushStatic = () => {
    if (!pending.length) return;
    const { tokens } = mergeTwTokensV0(pending);
    pending.length = 0;
    if (tokens.length) folded.push({ ...unconditional, tokens });
  };

  if (nodeStyleFn) {
    const expr = pureReturnExpr(byId.get(nodeStyleFn));
    if (expr?.kind === 'lit' && expr.value.kind === 'tokens') {
      for (const token of expr.value.values) pending.push(token);
    } else {
      folded.push({ ...unconditional, dynamicFn: nodeStyleFn });
    }
  }

  const propOptions = new Map<string, ReadonlySet<string>>();
  for (const prop of body.props) {
    if (prop.options?.length && prop.type === 'text') {
      propOptions.set(prop.id, new Set(prop.options));
    }
  }

  for (const rule of rules) {
    const whenId = rule.inputs.find((item) => item.name === 'when')!.fn;
    const styleId = rule.inputs.find((item) => item.name === 'style')!.fn;
    const whenBehavior = byId.get(whenId);
    const styleBehavior = byId.get(styleId);
    const rawWhen = pureReturnExpr(whenBehavior);
    const whenExpr = rawWhen
      ? simplifyBoolExpr(rawWhen, expressionTypes, propOptions)
      : ({ kind: 'call', fn: whenId, args: [] } satisfies Expr);
    if (rawWhen) consumedFns.add(whenId);

    // Drop statically-false rules completely.
    if (whenExpr.kind === 'lit' && whenExpr.value.kind === 'bool' && !whenExpr.value.value) {
      const rawStyle = pureReturnExpr(styleBehavior);
      if (rawStyle) consumedFns.add(styleId);
      continue;
    }

    const alwaysTrue =
      whenExpr.kind === 'lit' && whenExpr.value.kind === 'bool' && whenExpr.value.value;

    const rawStyle = pureReturnExpr(styleBehavior);
    if (rawStyle?.kind === 'lit' && rawStyle.value.kind === 'tokens') {
      consumedFns.add(styleId);
      if (alwaysTrue) {
        for (const token of rawStyle.value.values) pending.push(token);
        continue;
      }
      const { tokens } = mergeTwTokensV0([...rawStyle.value.values]);
      if (!tokens.length) continue;
      flushStatic();
      folded.push({ ...styleGuard(whenExpr), tokens });
    } else {
      flushStatic();
      folded.push({ ...(alwaysTrue ? unconditional : styleGuard(whenExpr)), dynamicFn: styleId });
    }
  }
  flushStatic();

  if (folded.length === 0) {
    return {
      needsMerge: false,
      staticClassName: '',
      nodes: [],
      hoistedDerived: [],
      consumedFns,
    };
  }
  if (folded.length === 1 && !folded[0]!.when && folded[0]!.tokens) {
    return {
      needsMerge: false,
      staticClassName: folded[0]!.tokens.join(' '),
      nodes: [{ kind: 'static', tokens: folded[0]!.tokens }],
      hoistedDerived: [],
      consumedFns,
    };
  }

  const nodes = structureEntries(folded);
  const hoistedDerived = collectHoistedDerived(nodes);

  return {
    needsMerge: needsStyleMerge(folded, nodes),
    nodes,
    hoistedDerived,
    consumedFns,
  };
}

/**
 * Determine nullary pure behaviors whose single-return expression can be inlined at call sites
 * instead of emitting standalone helper function declarations.
 */
export function collectInlinedPureBehaviors(
  body: ComponentBody,
  reachedBehaviors: ReadonlySet<string>,
  styleRulePlan: StyleRulePlan | undefined
): ReadonlySet<string> {
  const inlined = new Set<string>();
  const refCounts = new Map<string, number>();
  const bump = (id: string, delta = 1) => refCounts.set(id, (refCounts.get(id) ?? 0) + delta);

  const forwards = new Map<string, string>();
  for (const id of rootBehaviorIds(body)) bump(id);

  for (const fn of body.behaviors) {
    if (!reachedBehaviors.has(fn.binding.id)) continue;
    const value = pureReturnExpr(fn);
    if (fn.phase === 'pure' && value?.kind === 'derived') forwards.set(fn.binding.id, value.id);
    walkStmts(fn.body, (stmt) => {
      if (stmt.kind === 'call' && (!stmt.effect || stmt.effect === 'invoke')) bump(stmt.fn);
      for (const value of stmtExprs(stmt))
        walkExpr(value, (expr) => {
          if (expr.kind === 'derived') bump(expr.id);
          else if (expr.kind === 'call') bump(expr.fn);
        });
    });
  }

  // An inlined forwarder passes all its uses to the target. Propagate only
  // the single-to-shared transition, even along chains in reverse source order.
  for (const [id, target] of forwards) {
    if ((refCounts.get(id) ?? 0) < 2) continue;
    let next: string | undefined = target;
    while (next !== undefined && refCounts.get(next) === 1) {
      bump(next);
      next = forwards.get(next);
    }
  }

  // An observer's second evaluation is a separate snapshot, not another
  // path within the expression. Count it only for the watched entry itself.
  for (const obs of body.observers ?? []) for (const id of obs.watched) bump(id);

  const projectedFns = new Set(body.projections.map((p) => p.fn));

  for (const fn of body.behaviors) {
    const id = fn.binding.id;
    if (!reachedBehaviors.has(id)) continue;
    const trivial = trivialPureValue(fn);
    if (trivial) {
      inlined.add(id);
      continue;
    }
    const expr = pureReturnExpr(fn);
    if (!expr || fn.phase !== 'pure') continue;
    if (expr.kind === 'derived') {
      inlined.add(id);
      continue;
    }
    // Style-rule inputs consumed exclusively by StyleRulePlan do not need standalone functions.
    if (styleRulePlan?.consumedFns.has(id) && (refCounts.get(id) ?? 0) <= 1) {
      inlined.add(id);
      continue;
    }
    // Single-use non-projected pure expressions inline directly at their sole call site.
    if ((refCounts.get(id) ?? 0) === 1 && !projectedFns.has(id)) {
      inlined.add(id);
    }
  }

  return inlined;
}
