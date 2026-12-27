import { createModule, defineModule, ModuleBase } from '@proto.ui/module-base';
import type { ModuleFactoryArgs, ModuleDeps } from '@proto.ui/module-base';
import { assertTwTokenV0, type MountPhase, type ProtoPhase } from '@proto.ui/core';
import {
  createRootStyleEffect,
  readRootStyleEntries,
  lowerRootStyleTokens,
  positiveDataVariant,
  runAllSteps,
} from '@proto.ui/core/internal';
import {
  evaluateWhenExpr,
  type WhenExpr,
  type RuleIR,
  type RulePort,
  type RuleEvalCtx,
} from '@proto.ui/module-rule';
import type { ExposeStateWebPort, ExposeStateWebBinding } from '@proto.ui/module-expose-state-web';
import type { FeedbackPort } from '@proto.ui/module-feedback';
import type { RuleExposeStateWebFacade, RuleExposeStateWebModule } from './types';
import { canonicalizeLoweredVariants } from './generated/lowered-variant-order';
import {
  RULE_EXPOSE_STATE_WEB_NATIVE_VARIANT_POLICY_CAP,
  type RuleExposeStateWebNativeVariantPolicy,
} from './caps';

type Condition =
  | { kind: 'state'; stateId: any; literal: string | number | boolean | null }
  | { kind: 'meta.dark' };

type Candidate = {
  id: number;
  conditions: Condition[];
  tokens: string[];
};

// A meta-only rule is lowerable too: `meta.dark` has a selector form, so a rule
// conditioned on colorScheme alone must not fall back to the default plan, which
// samples the scheme once and leaves stale presentation after a theme switch.
function isStateMetaDeps<Props extends {}>(rule: RuleIR<Props>): boolean {
  let hasLowerableDep = false;
  for (const dep of rule.deps) {
    if (dep.kind === 'state' || dep.kind === 'meta') {
      hasLowerableDep = true;
      continue;
    }
    return false;
  }
  return hasLowerableDep;
}

function extractConditions<Props extends {}>(expr: WhenExpr<Props>): Condition[] | null {
  switch (expr.type) {
    case 'eq':
      if (expr.left.type === 'state') {
        return [{ kind: 'state', stateId: expr.left.id, literal: expr.right }];
      }
      if (expr.left.type === 'meta' && expr.left.key === 'colorScheme' && expr.right === 'dark') {
        return [{ kind: 'meta.dark' }];
      }
      return null;
    case 'all': {
      const all: Condition[] = [];
      for (const e of expr.exprs) {
        const c = extractConditions(e);
        if (!c) return null;
        all.push(...c);
      }
      return all;
    }
    default:
      return null;
  }
}

function stripDataPrefix(attr: string): string {
  return attr.startsWith('data-') ? attr.slice('data-'.length) : attr;
}

const INTERACTION_VARIANTS: Readonly<Record<string, string>> = {
  hovered: 'hover',
  pressed: 'active',
  disabled: 'disabled',
  focused: 'focus',
  focusVisible: 'focus-visible',
};

function buildSemanticVariant(
  semantic: string | undefined,
  condition: Condition,
  allowNativeVariant: RuleExposeStateWebNativeVariantPolicy | null
): string | null {
  if (
    !semantic?.startsWith('@interaction/') ||
    condition.kind !== 'state' ||
    condition.literal !== true
  )
    return null;
  const key = semantic.slice(13);
  const variant = Object.hasOwn(INTERACTION_VARIANTS, key) ? INTERACTION_VARIANTS[key] : null;
  if (!variant || (allowNativeVariant && !allowNativeVariant({ semantic, variant }))) return null;
  return variant;
}

function buildVariant(
  condition: Condition,
  map: ReadonlyMap<string, ExposeStateWebBinding>,
  allowNativeVariant: RuleExposeStateWebNativeVariantPolicy | null
): string | null {
  if (condition.kind === 'meta.dark') {
    return 'dark';
  }

  const binding = map.get(String(condition.stateId));
  if (!binding) return null;
  if (binding.kind === 'number.range' || binding.kind === 'number.list') return null;

  // CSS attribute values are strings; lowering must preserve Rule strict equality.
  if (binding.kind === 'bool' && typeof condition.literal !== 'boolean') return null;
  if (
    (binding.kind === 'string' || binding.kind === 'enum') &&
    typeof condition.literal !== 'string'
  )
    return null;
  if (
    binding.kind === 'number.discrete' &&
    (typeof condition.literal !== 'number' || !Number.isFinite(condition.literal))
  )
    return null;

  const semanticVariant =
    binding.kind === 'bool'
      ? buildSemanticVariant(binding.semantic, condition, allowNativeVariant)
      : null;
  if (semanticVariant) return semanticVariant;

  const attr = binding.attr;
  if (!attr || !/^data-[a-zA-Z0-9-]+$/.test(attr)) return null;
  const key = stripDataPrefix(attr);

  if (binding.kind === 'bool') {
    if (condition.literal === true) return `data-[${key}]`;
    if (condition.literal === false) return `not-[data-${key}]`;
    return null;
  }

  if (condition.literal === null) return null;
  if (binding.kind === 'enum' || binding.kind === 'string' || binding.kind === 'number.discrete') {
    const value = String(condition.literal);
    // A token containing whitespace or selector delimiters is not faithfully
    // representable by the current runtime/CLI whole-token selector pipeline.
    if (!/^[a-zA-Z0-9_.-]+$/.test(value)) return null;
    return `data-[${key}=${value}]`;
  }

  return null;
}

function isNegativeDataVariant(variant: string): boolean {
  return /^not-\[data-[a-zA-Z0-9-]+\]$/.test(variant);
}

class RuleExposeStateWebImpl extends ModuleBase {
  private readonly rulePort: RulePort<any>;
  private readonly exposeStateWeb: ExposeStateWebPort;
  private readonly feedbackPort: FeedbackPort;

  private candidates: Candidate[] = [];
  private candidatesReady = false;
  private optimizedIds = new Set<number>();
  private contributionOffs: Array<() => void> = [];
  private disposed = false;
  private projectionState = '';

  constructor(caps: any, deps: ModuleDeps) {
    super(caps);
    this.rulePort = deps.requirePort<RulePort<any>>('rule');
    this.exposeStateWeb = deps.requirePort<ExposeStateWebPort>('expose-state-web');
    this.feedbackPort = deps.requirePort<FeedbackPort>('feedback');

    this.rulePort.registerExtension({
      transformRules: (rules, ctx) =>
        rules
          .filter((r) => !this.optimizedIds.has(r.id))
          .map((r) => this.projectAuthoredRule(r, ctx)),
    });
  }

  override onProtoPhase(phase: ProtoPhase): void {
    super.onProtoPhase(phase);
    if (phase === 'mounted') this.tryApply();
  }

  override onMountPhase(phase: MountPhase, epoch: number): void {
    super.onMountPhase(phase, epoch);
    if (phase === 'unmounting' || phase === 'detached') this.clearOptimization();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearOptimization();
    this.candidates = [];
    this.candidatesReady = false;
  }

  private clearOptimization(): void {
    this.optimizedIds.clear();
    runAllSteps(this.contributionOffs.splice(0));
  }

  private sameOptimizedIds(previous: ReadonlySet<number>): boolean {
    if (previous.size !== this.optimizedIds.size) return false;
    for (const id of previous) {
      if (!this.optimizedIds.has(id)) return false;
    }
    return true;
  }

  protected override onCapsEpoch(_epoch: number): void {
    const previous = new Set(this.optimizedIds);
    const previousProjection = this.projectionState;
    this.clearOptimization();
    this.tryApply(false);
    if (!this.sameOptimizedIds(previous) || previousProjection !== this.projectionState) {
      this.rulePort.requestStyleReevaluation?.();
    }
  }

  afterRenderCommit(): void {
    this.tryApply();
  }

  private authoringProjectionPrefix(rule: RuleIR<any>): string | null {
    if (!rule.styleProjection) return null;
    if (rule.intent.ops.some((op) => op.kind !== 'feedback.style.use' || 'target' in op))
      return null;
    const tokens = rule.intent.ops.flatMap((op) =>
      op.kind === 'feedback.style.use' ? op.handles.flatMap((h) => h.tokens) : []
    );
    if (this.feedbackPort.shouldRetainStyleRule?.(tokens)) return null;
    const conditions = extractConditions(rule.styleProjection);
    const map = this.exposeStateWeb.getExposedStateMap();
    if (!conditions?.length || !map) return null;
    const variants: string[] = [];
    for (const condition of conditions) {
      if (condition.kind !== 'state' || condition.literal !== true) return null;
      const binding = map.get(String(condition.stateId));
      // A shared attribute written by a different State does not prove this
      // State's truth, even if both names happen to be "pressed" or "disabled".
      if (
        binding &&
        [...map.values()].some(
          (other) =>
            other.attr === binding.attr && String(other.stateId) !== String(binding.stateId)
        )
      )
        return null;
      const variant =
        binding?.kind === 'bool' && binding.attr ? positiveDataVariant(binding.attr) : null;
      if (!variant) return null;
      variants.push(variant);
    }
    return canonicalizeLoweredVariants(variants).join(':');
  }

  private projectAuthoredRule(rule: RuleIR<any>, ctx: RuleEvalCtx<any>): RuleIR<any> {
    const prefix = this.authoringProjectionPrefix(rule);
    if (!prefix || !rule.styleProjection) return rule;
    // Keep the callback evaluator's active contribution as authored tokens.
    // Selector candidates only cover inactive positive facts; replacing live
    // tokens would bypass declaration-order semantic merging with other rules.
    const active = evaluateWhenExpr(rule.when, ctx);
    for (const op of rule.intent.ops)
      if (op.kind === 'feedback.style.use')
        for (const handle of op.handles)
          for (const token of handle.tokens) assertTwTokenV0(token, 'authoring rule projection');

    // Inert candidates may exist before their selectors match. Once every positive
    // selector matches, only the full callback predicate can publish the token.
    return {
      ...rule,
      when: active
        ? rule.when
        : { type: 'any', exprs: [rule.when, { type: 'not', expr: rule.styleProjection }] },
      intent: {
        kind: 'ops',
        ops: rule.intent.ops.map((op) =>
          op.kind === 'feedback.style.use'
            ? {
                ...op,
                handles: op.handles.map((handle) =>
                  active
                    ? createRootStyleEffect(readRootStyleEntries(handle, 'rule'))
                    : lowerRootStyleTokens(handle.tokens, prefix)
                ),
              }
            : op
        ),
      },
    };
  }

  private collectCandidates(): Candidate[] {
    const ir = this.rulePort.exportIR();
    const out: Candidate[] = [];

    for (const r of ir) {
      if (r.styleProjection) continue;
      if (!isStateMetaDeps(r)) continue;
      const conditions = extractConditions(r.when);
      if (!conditions || conditions.length === 0) continue;

      if (r.intent.kind !== 'ops') continue;
      const tokens: string[] = [];
      let ok = true;
      for (const op of r.intent.ops) {
        if (op.kind !== 'feedback.style.use' || 'target' in op) {
          ok = false;
          break;
        }
        for (const h of op.handles) {
          if (!h || h.kind !== 'tw') {
            ok = false;
            break;
          }
          tokens.push(...h.tokens);
        }
      }
      if (!ok || tokens.length === 0) continue;
      if (this.feedbackPort.shouldRetainStyleRule?.(tokens)) continue;

      out.push({ id: (r as any).id, conditions, tokens });
    }

    return out;
  }

  private getAllowNativeVariant(): RuleExposeStateWebNativeVariantPolicy | null {
    return this.caps.has(RULE_EXPOSE_STATE_WEB_NATIVE_VARIANT_POLICY_CAP)
      ? this.caps.get(RULE_EXPOSE_STATE_WEB_NATIVE_VARIANT_POLICY_CAP)
      : null;
  }

  private tryApply(reevaluate = true): void {
    if (this.disposed) return;
    if (this.mountPhase === 'detached' || this.mountPhase === 'unmounting') return;
    // A pure-meta candidate resolves before the map is consulted, so an empty
    // exposed-state map must not short-circuit the pass. State candidates find
    // no binding and are retried on the next attempt.
    const projectionState = this.rulePort
      .exportIR()
      .filter((rule) => rule.styleProjection)
      .map((rule) => `${rule.id}:${this.authoringProjectionPrefix(rule) ?? ''}`)
      .join('|');
    if (projectionState !== this.projectionState) {
      this.projectionState = projectionState;
      if (reevaluate) this.rulePort.requestStyleReevaluation?.();
    }
    const map =
      this.exposeStateWeb.getExposedStateMap() ?? new Map<string, ExposeStateWebBinding>();
    const allowNativeVariant = this.getAllowNativeVariant();
    // With no exposed state there is nothing web-specific to key off except the
    // host's own variant policy, which only a web adapter declares. Without it
    // the lowered selector would never render, so the default plan keeps the
    // rule and `C-RULE-EXTENSION-0001-C` equivalent execution still holds.
    if (map.size === 0 && !allowNativeVariant) return;

    if (!this.candidatesReady) {
      this.candidates = this.collectCandidates();
      this.candidatesReady = true;
    }
    if (this.candidates.length === 0) return;

    const appliedIds: number[] = [];
    for (const c of this.candidates) {
      if (this.optimizedIds.has(c.id)) continue;

      const variants: string[] = [];
      let ok = true;
      for (const cond of c.conditions) {
        const v = buildVariant(cond, map, allowNativeVariant);
        if (!v) {
          ok = false;
          break;
        }
        variants.push(v);
      }

      if (!ok || variants.length === 0) continue;
      if (variants.every(isNegativeDataVariant)) continue;

      const prefix = canonicalizeLoweredVariants(variants).join(':');
      const handle = lowerRootStyleTokens(c.tokens, prefix);
      this.contributionOffs.push(this.feedbackPort.useStyleUnsafe(handle));
      appliedIds.push(c.id);
    }

    for (const id of appliedIds) this.optimizedIds.add(id);
    if (reevaluate && appliedIds.length > 0) {
      this.rulePort.requestStyleReevaluation?.();
    }
  }
}

export function createRuleExposeStateWebModule(ctx: ModuleFactoryArgs): RuleExposeStateWebModule {
  const { init, caps, deps } = ctx;

  return createModule<'rule-expose-state-web', 'instance', RuleExposeStateWebFacade>({
    name: 'rule-expose-state-web',
    scope: 'instance',
    init,
    caps,
    deps,
    build: ({ caps, deps }) => {
      const impl = new RuleExposeStateWebImpl(caps, deps);
      return {
        facade: {},
        hooks: {
          onMountPhase: (p, epoch) => impl.onMountPhase(p, epoch),
          onProtoPhase: (p) => impl.onProtoPhase(p),
          afterRenderCommit: () => impl.afterRenderCommit(),
          dispose: () => impl.dispose(),
        },
      };
    },
  }) as any;
}

export const RuleExposeStateWebModuleDef = defineModule({
  name: 'rule-expose-state-web',
  resourceOwnership: 'mixed',
  deps: ['rule', 'expose-state-web', 'feedback'],
  create: createRuleExposeStateWebModule,
});
