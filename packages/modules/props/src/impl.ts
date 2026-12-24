import type {
  PropsDefaults,
  PropsSnapshot,
  WatchInfo,
  ProtoPhase,
  CapsVaultView,
} from '@proto.ui/core';
import { illegalPhase } from '@proto.ui/core';

import { ModuleBase } from '@proto.ui/module-base';
import type { PropsBaseType, PropsSpecMap } from '@proto.ui/types';

import type {
  RawPropsSource,
  PropsWatchCb,
  RawWatchCb,
  PropsWatchTask,
  PropsKernelDiag,
} from './types';
import { RAW_PROPS_SOURCE_CAP } from './caps';
import { diffKeys, PropsKernel, type PropsChangeReport } from './kernel/kernel';

/**
 * Props module impl:
 * - Kernel is pure + reusable (no watchers, no run).
 * - Impl owns subscriptions + pending change report -> watch tasks.
 * - Runtime dispatches tasks with ctx=run at callback-safe points.
 */
export class PropsModuleImpl<P extends PropsBaseType> extends ModuleBase {
  private readonly kernel = new PropsKernel<P>();

  private rawDirty = true;
  private subscribed = false;

  private unsubRaw: (() => void) | undefined;
  private lastSource: RawPropsSource<P> | undefined;
  private subGen = 0;

  private readonly prototypeName: string;

  private readonly declaredKeys: Set<string> = new Set();

  // watchers (setup-only registration)
  private resolvedWatchSeq = 0;
  private watch: Array<{
    order: number;
    keys: Array<keyof P & string>;
    cb: PropsWatchCb<P>;
    active: boolean;
  }> = [];
  private watchAll: Array<{ order: number; cb: PropsWatchCb<P>; active: boolean }> = [];
  private watchRaw: Array<{
    keys: Array<keyof P & string>;
    cb: RawWatchCb<P>;
    devWarn?: boolean;
    active: boolean;
  }> = [];
  private watchRawAll: Array<{
    cb: RawWatchCb<P>;
    devWarn?: boolean;
    active: boolean;
  }> = [];

  private readonly implDiags: PropsKernelDiag[] = [];

  // pending change report (last-wins; keep first prev)
  // NOTE: do NOT name it "pending" — ModuleBase has its own pending queue.
  private pendingReport: {
    prevRaw: Readonly<P & PropsBaseType>;
    prevResolved: PropsSnapshot<P>;
    nextRaw: Readonly<P & PropsBaseType>;
    nextResolved: PropsSnapshot<P>;
  } | null = null;

  constructor(caps: CapsVaultView, prototypeName: string) {
    super(caps);
    this.prototypeName = prototypeName;
  }

  // setup-only API (guarded)

  define(decl: Partial<PropsSpecMap<P>>): void {
    this.guardSetupOnly('def.props.define');
    this.kernel.define(decl);

    // keep declared keys in impl for watch validation (impl concern)
    for (const k of Object.keys(decl)) this.declaredKeys.add(k);
  }

  setDefaults(partialDefaults: PropsDefaults<P>): void {
    this.guardSetupOnly('def.props.setDefaults');
    this.kernel.setDefaults(partialDefaults);
  }

  private registerWatch<T extends { active: boolean }>(list: T[], entry: T): () => void {
    list.push(entry);
    return () => {
      entry.active = false;
    };
  }

  watchKeys(keys: (keyof P & string)[], cb: PropsWatchCb<P>): () => void {
    this.guardSetupOnly('def.props.watch');
    if (!Array.isArray(keys) || keys.length === 0) {
      throw new Error(
        `[Props] watch(keys) requires non-empty declared keys. Use watchAll() instead.`
      );
    }

    if (this.declaredKeys.size === 0) {
      throw new Error(`[Props] watch(keys) requires props to be declared first (define()).`);
    }

    for (const k of keys) {
      if (!this.declaredKeys.has(k)) {
        throw new Error(`[Props] watch(keys) only allows declared keys. Undeclared: ${k}`);
      }
    }

    return this.registerWatch(this.watch, {
      order: this.resolvedWatchSeq++,
      keys: [...keys],
      cb,
      active: true,
    });
  }

  watchAllKeys(cb: PropsWatchCb<P>): () => void {
    this.guardSetupOnly('def.props.watchAll');
    return this.registerWatch(this.watchAll, {
      order: this.resolvedWatchSeq++,
      cb,
      active: true,
    });
  }

  watchRawKeys(keys: (keyof P & string)[], cb: RawWatchCb<P>, devWarn = true): () => void {
    this.guardSetupOnly('def.props.watchRaw');
    if (!Array.isArray(keys) || keys.length === 0) {
      throw new Error(`[Props] watchRaw(keys) requires non-empty keys. Use watchRawAll() instead.`);
    }
    return this.registerWatch(this.watchRaw, { keys: [...keys], cb, devWarn, active: true });
  }

  watchRawAllKeys(cb: RawWatchCb<P>, devWarn = true): () => void {
    this.guardSetupOnly('def.props.watchRawAll');
    return this.registerWatch(this.watchRawAll, { cb, devWarn, active: true });
  }

  // runtime read API

  get(): PropsSnapshot<P> {
    return this.kernel.get();
  }

  getRaw(): Readonly<P & PropsBaseType> {
    return this.kernel.getRaw();
  }

  isProvided(key: keyof P): boolean {
    return this.kernel.isProvided(key);
  }

  // internal sync point (NO run)

  syncFromHost(): void {
    if (this.disposed) return;
    this.ensureRawPropsSubscription();

    if (!this.caps.has(RAW_PROPS_SOURCE_CAP)) return;

    const src = this.caps.get(RAW_PROPS_SOURCE_CAP) as unknown as RawPropsSource<P>;
    if (!src) return;

    if (!this.rawDirty) return;

    const raw = src.get();
    this.applyRaw(raw);

    this.rawDirty = false;
  }

  applyRaw(nextRaw: Readonly<Record<string, unknown>>): void {
    if (this.disposed) return;
    const { report } = this.kernel.applyRaw(
      { ...(nextRaw ?? {}) },
      this.caps.has(RAW_PROPS_SOURCE_CAP) &&
        this.caps.get(RAW_PROPS_SOURCE_CAP).emptyStringIsTrue === true
    );
    if (report) this.mergePending(report);
    this.rawDirty = false;
  }

  consumeTasks(): PropsWatchTask<P>[] {
    const p = this.pendingReport;
    if (this.disposed || !p) return [];

    // clear pending first (avoid reentrancy weirdness)
    this.pendingReport = null;

    const tasks: PropsWatchTask<P>[] = [];
    const guard = <T extends (...args: any[]) => void>(w: { active: boolean; cb: T }): T =>
      ((...args: any[]) => {
        if (!this.disposed && w.active) w.cb(...args);
      }) as T;

    const prevResolved = p.prevResolved;
    const nextResolved = p.nextResolved;
    const prevRaw = p.prevRaw;
    const nextRaw = p.nextRaw;

    // resolved all-changes based on declared keys
    const declKeys = Object.keys(nextResolved as object) as Array<keyof P & string>;
    const changedAllResolved = diffKeys(prevResolved as object, nextResolved as object, declKeys);

    // raw all-changes based on union keys
    const unionKeys = Array.from(new Set([...Object.keys(prevRaw), ...Object.keys(nextRaw)]));
    const changedAllRaw = diffKeys(prevRaw, nextRaw, unionKeys);

    // raw watchers: rawAll first, then keyed (registration order preserved within group)
    const pushRawTasks = (
      list: Array<{
        keys?: Array<keyof P & string>;
        cb: RawWatchCb<P>;
        devWarn?: boolean;
        active: boolean;
      }>,
      warnName: string
    ) => {
      if (changedAllRaw.length === 0) return;
      for (const w of list) {
        if (!w.active) continue;
        if (w.devWarn) {
          this.implDiags.push({
            level: 'warning',
            message: `[Props] ${warnName}() is an escape hatch; avoid in official prototypes.`,
          });
        }
        const matched = w.keys ? diffKeys(prevRaw, nextRaw, w.keys) : changedAllRaw;
        if (matched.length === 0) continue;
        tasks.push({
          kind: 'raw',
          cb: guard(w),
          next: nextRaw,
          prev: prevRaw,
          info: { changedKeysAll: changedAllRaw, changedKeysMatched: matched },
        });
      }
    };
    pushRawTasks(this.watchRawAll, 'watchRawAll');
    pushRawTasks(this.watchRaw, 'watchRaw');

    // resolved watchers: watchAll and keyed watchers share registration order.
    const resolvedTasks: Array<{ order: number; task: PropsWatchTask<P> }> = [];
    const pushResolvedTasks = (
      list: Array<{
        order: number;
        keys?: Array<keyof P & string>;
        cb: PropsWatchCb<P>;
        active: boolean;
      }>
    ) => {
      if (changedAllResolved.length === 0) return;
      for (const w of list) {
        if (!w.active) continue;
        const matched = w.keys
          ? diffKeys(prevResolved as object, nextResolved as object, w.keys)
          : changedAllResolved;
        if (matched.length === 0) continue;
        resolvedTasks.push({
          order: w.order,
          task: {
            kind: 'resolved',
            cb: guard(w),
            next: nextResolved,
            prev: prevResolved,
            info: { changedKeysAll: changedAllResolved, changedKeysMatched: matched },
          },
        });
      }
    };
    pushResolvedTasks(this.watchAll);
    pushResolvedTasks(this.watch);

    resolvedTasks.sort((a, b) => a.order - b.order);
    for (const { task } of resolvedTasks) tasks.push(task);

    return tasks;
  }

  getDiagnostics() {
    const base = this.kernel.getDiagnostics?.() ?? [];
    if (this.implDiags.length === 0) return base;
    return [...base, ...this.implDiags];
  }

  // caps + lifecycle wiring

  override onProtoPhase(phase: ProtoPhase): void {
    super.onProtoPhase(phase);

    if (phase === 'unmounted') {
      this.dispose();
    }
  }

  protected override onCapsEpoch(_epoch: number): void {
    if (this.disposed) return;
    this.ensureRawPropsSubscription();
    this.rawDirty = true;
  }

  private disposed = false;

  private clearRawPropsSubscription(): void {
    this.subGen++;
    const unsubscribe = this.unsubRaw;
    this.unsubRaw = undefined;
    this.subscribed = false;
    this.lastSource = undefined;
    unsubscribe?.call(this);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.clearRawPropsSubscription();
    } finally {
      this.rawDirty = true;
      this.pendingReport = null;

      this.kernel.dispose?.();
    }
  }

  // internal helpers

  private guardSetupOnly(op: string) {
    if (this.protoPhase !== 'setup') {
      throw illegalPhase(op, this.protoPhase, {
        prototypeName: this.prototypeName,
        hint: `Use 'run' callbacks (created/mounted/updated) for runtime behavior; do not call def.* after setup.`,
      });
    }
  }

  private mergePending(r: PropsChangeReport<P>): void {
    if (!this.pendingReport) {
      this.pendingReport = {
        prevRaw: r.prevRaw,
        prevResolved: r.prevResolved,
        nextRaw: r.nextRaw,
        nextResolved: r.nextResolved,
      };
      return;
    }
    // last-wins next; keep first prev in this flush window
    this.pendingReport.nextRaw = r.nextRaw;
    this.pendingReport.nextResolved = r.nextResolved;
  }

  private ensureRawPropsSubscription(): void {
    if (this.disposed) return;
    const readSource = () =>
      this.caps.has(RAW_PROPS_SOURCE_CAP)
        ? (this.caps.get(RAW_PROPS_SOURCE_CAP) as unknown as RawPropsSource<P> | undefined)
        : undefined;
    const src = readSource();
    if (!src) {
      this.clearRawPropsSubscription();
      return;
    }

    if (this.subscribed && this.lastSource === src) return;

    this.clearRawPropsSubscription();
    if (this.disposed || readSource() !== src) return;

    const gen = ++this.subGen;
    const unsub = src.subscribe(() => {
      if (!this.disposed && this.subGen === gen) {
        this.rawDirty = true;
      }
    });
    if (this.disposed || this.subGen !== gen || readSource() !== src) {
      unsub();
      return;
    }
    this.lastSource = src;
    this.subscribed = true;
    this.unsubRaw = unsub;
    this.rawDirty = true;
  }
}
