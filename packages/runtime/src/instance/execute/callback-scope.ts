import type { PropsBaseType } from '@proto.ui/types';
import type { RunHandle } from '@proto.ui/core';
import {
  enterActiveRuntimeDelayContext,
  exitActiveRuntimeDelayContext,
  type ActiveRuntimeDelayContext,
} from '@proto.ui/core/internal';
import type { ExecPhase } from '@proto.ui/module-base';
import type { ModuleOrchestrator } from '../../orchestrator/module-orchestrator';
import type { PropsPort, PropsWatchTask } from '@proto.ui/module-props';

/**
 * Centralize callback-phase semantics:
 * - set exec phase to "callback"
 * - set/clear opaque callback ctx for SYS_CAP.getCallbackCtx()
 * - sync props from host (if available)
 * - dispatch props watch tasks
 *
 * This object intentionally does NOT know DefHandle / LifecycleRegistry.
 * It only manages callback context and pre-callback plumbing.
 */
export class CallbackScope<P extends PropsBaseType> {
  private delayContext: ActiveRuntimeDelayContext | undefined;
  private depth = 0;

  constructor(
    private readonly getPhase: () => ExecPhase,
    private readonly setPhase: (p: ExecPhase) => void,
    private readonly moduleHub: ModuleOrchestrator
  ) {}

  setDelayContext(ctx: ActiveRuntimeDelayContext): void {
    this.delayContext = ctx;
  }

  private syncPropsFromHost() {
    const propsPort = this.moduleHub.getPort<PropsPort<P>>('props');
    propsPort?.syncFromHost?.();
  }

  private dispatchPropsTasks(ctx: RunHandle<P>) {
    const propsPort = this.moduleHub.getPort<PropsPort<P>>('props');
    const tasks = propsPort?.consumeTasks?.();
    if (tasks == null) return;
    for (const t of tasks as PropsWatchTask<P>[]) {
      // ctx is run; module-props does not know what ctx is.
      t.cb(ctx as any, t.next as any, t.prev as any, t.info as any);
    }
  }

  /**
   * Run a callback block in "callback" phase with ctx set.
   * This guarantees cleanup even if callback throws.
   */
  run<T>(ctx: RunHandle<P>, fn: () => T, onPreparationError?: (error: unknown) => void): T {
    return this.runInScope(ctx, fn, true, onPreparationError);
  }

  /**
   * A light variant: do NOT sync from host.
   * Useful for applyRawProps-style flows where props were already applied
   * and we only want to dispatch watch tasks.
   */
  runNoSync<T>(ctx: RunHandle<P>, fn: () => T): T {
    return this.runInScope(ctx, fn, false);
  }

  private runInScope<T>(
    ctx: RunHandle<P>,
    fn: () => T,
    syncFromHost: boolean,
    onPreparationError?: (error: unknown) => void
  ): T {
    const hub = this.moduleHub as any;
    const prevPhase = this.getPhase();
    const prevCtx = hub.__getCallbackCtx?.();

    this.setPhase('callback');
    this.depth += 1;

    // Provide callback ctx for modules via SYS_CAP.getCallbackCtx()
    hub.__setCallbackCtx?.(ctx, 1);
    const delayContext = this.delayContext;
    if (delayContext) enterActiveRuntimeDelayContext(delayContext);

    let primaryFailed = false;
    try {
      try {
        if (syncFromHost) this.syncPropsFromHost();
        this.dispatchPropsTasks(ctx);
      } catch (error) {
        // Failed creation must still release its acquired resources. All other
        // callback entries retain their existing fail-fast preparation.
        if (!onPreparationError) throw error;
        onPreparationError(error);
      }
      return fn();
    } catch (error) {
      primaryFailed = true;
      throw error;
    } finally {
      if (delayContext) exitActiveRuntimeDelayContext();
      hub.__setCallbackCtx?.(prevCtx, -1);
      this.setPhase(prevPhase);
      this.depth -= 1;
      if (this.depth === 0) {
        try {
          hub.__flushAfterCallbackTasks?.();
        } catch (error) {
          if (!primaryFailed) throw error;
        }
      }
    }
  }

  /**
   * Expose primitives when orchestrator needs finer control.
   */
  syncAndDispatch(ctx: RunHandle<P>) {
    this.syncPropsFromHost();
    this.dispatchPropsTasks(ctx);
  }
}
