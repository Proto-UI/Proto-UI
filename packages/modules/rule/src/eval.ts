import {
  createRootStyleEffect,
  isRootStyleEffect,
  readRootStyleEntries,
  mergeRootStyleEntries,
  type RootStyleEntry,
} from '@proto.ui/core/internal';
import type { RuleIR, RulePlanV0, RuleEvalCtx, WhenExpr, WhenValue } from './types';
import {
  assertTwTokenV0,
  mergeTwTokensV0,
  snapshotMaterialCandidate,
  type MaterialCandidate,
} from '@proto.ui/core';
import type { PropsBaseType } from '@proto.ui/types';
import type { OwnedDecorationTarget, StyleHandle } from '@proto.ui/core';

function evalValue<Props extends PropsBaseType>(v: WhenValue<Props>, ctx: RuleEvalCtx<Props>): any {
  switch (v.type) {
    case 'prop':
      return (ctx.props as any)[v.key];
    case 'state':
      return ctx.readState ? ctx.readState(v.id) : undefined;
    case 'context':
      return ctx.readContext ? ctx.readContext(v.key) : undefined;
    case 'meta':
      return ctx.readMeta ? ctx.readMeta(v.key) : undefined;
  }
}

export function evaluateWhenExpr<Props extends PropsBaseType>(
  e: WhenExpr<Props>,
  ctx: RuleEvalCtx<Props>
): boolean {
  switch (e.type) {
    case 'true':
      return true;
    case 'false':
      return false;
    case 'eq':
      return evalValue(e.left, ctx) === e.right;
    case 'gte': {
      const value = evalValue(e.left, ctx);
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        typeof e.right === 'number' &&
        Number.isFinite(e.right) &&
        value >= e.right
      );
    }
    case 'not':
      return !evaluateWhenExpr(e.expr, ctx);
    case 'all':
      for (const it of e.exprs) if (!evaluateWhenExpr(it, ctx)) return false;
      return true;
    case 'any':
      for (const it of e.exprs) if (evaluateWhenExpr(it, ctx)) return true;
      return false;
  }
}

/**
 * Evaluate rules and produce a Plan (style.tokens).
 * - Deterministic ordering: declaration order
 * - Collect ops, concatenate tokens in order, semantic-merge -> tokens
 */
export function evaluateRulesToPlan<Props extends PropsBaseType>(
  rules: RuleIR<Props>[],
  ctx: RuleEvalCtx<Props>
): RulePlanV0 {
  // 先固定本轮规则，再按声明顺序求值。读取状态时重入不会改动本轮成员。
  const active = rules.slice().filter((rule) => evaluateWhenExpr(rule.when, ctx));

  const tokens: string[] = [];
  const rootEntries: RootStyleEntry[] = [];
  let projected = false;
  const decorations = new Map<OwnedDecorationTarget, StyleHandle[]>();
  const materials: MaterialCandidate[] = [];
  for (const r of active) {
    if (r.intent.kind !== 'ops') continue;
    for (const op of r.intent.ops) {
      if (op.kind === 'feedback.material.use')
        materials.push(snapshotMaterialCandidate(op.candidate));
      if (op.kind === 'feedback.style.use') {
        if ('target' in op) {
          if (!op.target || typeof op.target !== 'object')
            throw new Error('[rule] invalid decoration address');
          const list = decorations.get(op.target) ?? [];
          list.push(...op.handles);
          decorations.set(op.target, list);
          continue;
        }
        for (const h of op.handles) {
          if (!h || h.kind !== 'tw') {
            throw new Error(`[rule] unsupported style handle in v0`);
          }
          const trusted = isRootStyleEffect(h);
          if (!trusted) for (const token of h.tokens) assertTwTokenV0(token, 'rule');
          projected ||= trusted;
          rootEntries.push(...readRootStyleEntries(h, 'rule'));
          tokens.push(...h.tokens);
        }
      }
    }
  }

  const merged = mergeTwTokensV0(tokens);
  return {
    kind: 'style.tokens',
    tokens: merged.tokens,
    ...(projected ? { rootStyle: createRootStyleEffect(mergeRootStyleEntries(rootEntries)) } : {}),
    ...(decorations.size
      ? { decorations: [...decorations].map(([target, handles]) => ({ target, handles })) }
      : {}),
    ...(materials.length ? { materials: Object.freeze(materials) } : {}),
  };
}
