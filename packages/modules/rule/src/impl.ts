import type {
  RuleIR,
  RuleSpec,
  RuleEvalCtx,
  RuleEvalResult,
  RuleExtension,
  RuleHandle,
} from './types';
import { compileRule } from './compile';
import { evaluateRulesToPlan } from './eval';
import type { PropsBaseType } from '@proto.ui/types';
import type { PropsFacade, PropsPort } from '@proto.ui/module-props';
import type { StatePort } from '@proto.ui/module-state';
import type { FeedbackPort, FeedbackRuntimeStyleDisposer } from '@proto.ui/module-feedback';
import type { ContextFacade } from '@proto.ui/module-context';
import type { InstancePhase, MountPhase } from '@proto.ui/core';

type RuleExecutorDeps<Props extends PropsBaseType> = {
  propsFacade?: PropsFacade<Props>;
  propsPort?: PropsPort<Props>;
  statePort?: StatePort;
  feedbackPort?: FeedbackPort;
  contextFacade?: ContextFacade;
};

function readContextValue(contextFacade: ContextFacade | undefined, key: any): unknown {
  if (!contextFacade) return undefined;
  for (const reader of [
    contextFacade.tryRead,
    contextFacade.read,
    contextFacade.tryReadAncestor,
    contextFacade.tryReadProvider,
  ]) {
    if (typeof reader !== 'function') continue;
    try {
      return reader.call(contextFacade, key) ?? undefined;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code === 'CONTEXT_SUBSCRIPTION_REQUIRED') continue;
      if (code === 'CONTEXT_DISCONNECTED' || code === 'CONTEXT_PROVIDER_MISSING') return undefined;
      throw error;
    }
  }
  return undefined;
}

export class RuleModuleImpl<Props extends PropsBaseType> {
  private rules: RuleIR<Props>[] = [];
  private extensions: RuleExtension<Props>[] = [];
  private stateHandleById = new Map<any, { get(): any }>();
  private nextRuleId = 1;
  private disposed = false;

  private deps: RuleExecutorDeps<Props> = {};
  private depsResolver?: () => RuleExecutorDeps<Props>;
  private stateWatchOffs: Array<() => void> = [];
  private stateWatchesInstalled = false;
  private driverActive = false;
  private driverEpoch = 0;
  private instancePhase: InstancePhase = 'setup';
  private mountPhase: MountPhase = 'detached';
  private unUseRuleStyle: FeedbackRuntimeStyleDisposer | null = null;
  private applyingVisual = false;
  private reevaluatePending = false;
  private resyncPropsPending = false;

  define(spec: RuleSpec<Props>): RuleHandle {
    this.ensureAlive();
    const ir = compileRule(spec, {
      registerStateHandle: (id, handle) => {
        if (handle && typeof handle.get === 'function') {
          this.stateHandleById.set(id, handle);
        }
      },
    });
    const withId = { ...ir, id: this.nextRuleId++ };
    this.rules.push(withId);
    const handle: RuleHandle = {
      id: withId.id,
      dispose: () => {
        const before = this.rules.length;
        this.rules = this.rules.filter((r) => r.id !== withId.id);
        if (this.rules.length === before) return;
        if (this.driverActive) this.evaluateAndApply();
      },
    };
    return handle;
  }

  exportIR(): RuleIR<Props>[] {
    return this.rules.slice();
  }

  resolveStateHandle(id: any): { get(): any } | undefined {
    return this.stateHandleById.get(id);
  }

  registerExtension(ext: RuleExtension<Props>): void {
    this.ensureAlive();
    this.extensions.push(ext);
  }

  evaluate(ctx: RuleEvalCtx<Props>): RuleEvalResult {
    this.ensureAlive();
    const readState =
      ctx.readState ??
      ((id: any) => {
        const h = this.stateHandleById.get(id);
        return h ? h.get() : undefined;
      });

    const evalCtx: RuleEvalCtx<Props> = {
      ...ctx,
      readState,
    };

    let rules = this.rules;
    for (const ext of this.extensions) {
      if (ext.transformRules) {
        rules = ext.transformRules(rules, evalCtx) ?? rules;
      }
    }

    for (const ext of this.extensions) {
      const before = ext.beforePlan?.(evalCtx);
      if (before?.kind === 'short-circuit') {
        if (before.execute) before.execute(evalCtx);
        return { kind: 'short-circuit', executed: !!before.execute };
      }
    }

    let plan = evaluateRulesToPlan(rules, evalCtx);

    for (const ext of this.extensions) {
      plan = ext.afterPlan ? ext.afterPlan(plan, evalCtx) : plan;
    }

    return { kind: 'plan', plan };
  }

  attachExecutor(resolveDeps: () => RuleExecutorDeps<Props>): void {
    this.ensureAlive();
    this.depsResolver = resolveDeps;
    this.deps = resolveDeps();
  }

  requestStyleReevaluation(): void {
    if (this.disposed || this.instancePhase !== 'alive' || this.mountPhase !== 'mounted') return;
    this.evaluateAndApply(false);
  }

  onInstancePhase(phase: InstancePhase): void {
    this.instancePhase = phase;
    // Instance disposal tears the decoration registry down before the
    // 'unmounted' proto phase stops this driver. A late watched-state write in
    // that window would evaluate into a disposed registry, so the driver goes
    // idle as soon as the instance turns terminal.
    if (phase === 'disposing' || phase === 'disposed') this.stopDriver();
  }

  onProtoPhase(phase: 'setup' | 'mounted' | 'updated' | 'unmounted'): void {
    if (this.disposed) return;
    if (phase === 'mounted' || phase === 'updated') {
      this.ensureDeps();
      if (!this.stateWatchesInstalled) this.installStateWatches();
      if (phase === 'mounted') this.driverActive = true;
      if (this.driverActive) this.evaluateAndApply();
      return;
    }

    if (phase === 'unmounted') {
      this.stopDriver();
    }
  }

  onMountPhase(phase: MountPhase): void {
    this.mountPhase = phase;
    if (phase === 'detached') this.stopDriver();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopDriver();
    this.rules = [];
    this.extensions = [];
    this.stateHandleById.clear();
    this.deps = {};
    this.depsResolver = undefined;
  }

  private ensureAlive(): void {
    if (this.disposed) throw new Error('[rule] instance disposed');
  }

  private installStateWatches(): void {
    this.ensureDeps();
    const statePort = this.deps.statePort;
    if (!statePort) return;

    const ir = this.exportIR();
    const seen = new Set<any>();
    for (const r of ir) {
      for (const dep of r.deps) {
        if (dep.kind !== 'state') continue;
        if (seen.has(dep.id)) continue;
        seen.add(dep.id);
        const h = this.resolveStateHandle(dep.id) as any;
        if (!h) continue;
        const off = statePort.watch(h, (_ctx, event) => {
          if (event?.type !== 'disconnect' && this.driverActive) this.evaluateAndApply();
        });
        this.stateWatchOffs.push(off);
      }
    }

    this.stateWatchesInstalled = true;
  }

  private stopDriver(): void {
    this.driverEpoch++;
    this.driverActive = false;
    while (this.stateWatchOffs.length) {
      try {
        this.stateWatchOffs.pop()!();
      } catch {}
    }
    this.stateWatchesInstalled = false;

    if (this.unUseRuleStyle) {
      try {
        this.unUseRuleStyle();
      } catch {}
      this.unUseRuleStyle = null;
    }
  }

  private evaluateAndApply(syncProps = true): void {
    if (!this.driverActive) return;
    if (this.applyingVisual) {
      this.reevaluatePending = true;
      this.resyncPropsPending ||= syncProps;
      return;
    }
    this.applyingVisual = true;
    try {
      do {
        this.reevaluatePending = false;
        this.resyncPropsPending = false;
        this.applyVisualPlan(syncProps);
        syncProps = this.resyncPropsPending;
      } while (this.reevaluatePending && this.driverActive && !this.disposed);
    } finally {
      this.applyingVisual = false;
      this.reevaluatePending = false;
      this.resyncPropsPending = false;
    }
  }

  private applyVisualPlan(syncProps: boolean): void {
    if (!this.driverActive || this.disposed) return;

    const epoch = this.driverEpoch;
    this.ensureDeps();
    const { propsFacade, propsPort, feedbackPort, contextFacade } = this.deps;
    if (!feedbackPort) return;

    if (syncProps) propsPort?.syncFromHost();
    if (!this.driverActive || this.disposed || epoch !== this.driverEpoch) return;

    const res = this.evaluate({
      props: (propsFacade?.get?.() ?? {}) as Props,
      readContext: (key: any) => readContextValue(contextFacade, key),
    } as RuleEvalCtx<Props>);
    if (!this.driverActive || this.disposed || epoch !== this.driverEpoch) return;

    const plan = res.kind === 'plan' && res.plan.kind === 'style.tokens' ? res.plan : undefined;
    const tokens = plan?.tokens ?? [];
    const materials = plan?.materials ?? [];
    const decorations = plan?.decorations ?? [];
    if (
      decorations.length &&
      (!feedbackPort.supportsOwnedDecoration || !feedbackPort.replaceVisualRuntime)
    )
      throw new Error('Feedback port cannot consume owned-decoration intent');
    if (!tokens.length && !materials.length && !decorations.length && !this.unUseRuleStyle) return;

    let next: FeedbackRuntimeStyleDisposer | null;
    if (feedbackPort.replaceVisualRuntime) {
      next = feedbackPort.replaceVisualRuntime(
        this.unUseRuleStyle,
        tokens.length ? [{ kind: 'tw', tokens }] : [],
        materials,
        decorations
      );
    } else {
      if (materials.length) throw new Error('Feedback port cannot consume material intent');
      next = feedbackPort.replaceStyleRuntime(
        this.unUseRuleStyle,
        ...(tokens.length ? [{ kind: 'tw' as const, tokens }] : [])
      );
    }
    if (!this.driverActive || this.disposed) {
      next?.();
      this.unUseRuleStyle = null;
    } else if (epoch !== this.driverEpoch) {
      next?.({ flush: false });
      this.reevaluatePending = true;
    } else {
      this.unUseRuleStyle = next;
    }
  }

  private ensureDeps(): void {
    if (!this.depsResolver) return;
    const next = this.depsResolver();
    this.deps = {
      propsFacade: next.propsFacade ?? this.deps.propsFacade,
      propsPort: next.propsPort ?? this.deps.propsPort,
      statePort: next.statePort ?? this.deps.statePort,
      feedbackPort: next.feedbackPort ?? this.deps.feedbackPort,
      contextFacade: next.contextFacade ?? this.deps.contextFacade,
    };
  }
}
