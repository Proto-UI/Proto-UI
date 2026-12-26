import { createKeyedMetaLease, type KeyedSource } from './keyed-lease';
import { createModule, defineModule, ModuleBase } from '@proto.ui/module-base';
import type { ModuleFactoryArgs, ModuleDeps } from '@proto.ui/module-base';
import type {
  CapToken,
  CapsVaultView,
  InstancePhase,
  MountPhase,
  ProtoPhase,
} from '@proto.ui/core';
import { runAllSteps } from '@proto.ui/core/internal';
import type { RulePort } from '@proto.ui/module-rule';
import type { RuleMetaFacade, RuleMetaModule } from './types';
import {
  RULE_META_COLOR_SCHEME_SOURCE_CAP,
  RULE_META_GET_CAP,
  RULE_META_VIEWPORT_SOURCE_CAP,
  isViewportKey,
  normalizeViewportWidth,
  type ViewportKey,
  RULE_META_PREFERENCE_SOURCE_CAP,
  RULE_META_STYLE_SUPPORT_SOURCE_CAP,
  isStyleSupportKey,
  type StyleSupportKey,
  isPreferenceKey,
  normalizePreferenceValue,
  type PreferenceKey,
  type ColorSchemeInvalidationSource,
} from './caps';

class RuleMetaModuleImpl extends ModuleBase {
  private readonly rulePort: RulePort<any>;
  private disposed = false;
  private readonly preferenceSubscribers = new Set<{
    readonly keys: readonly PreferenceKey[];
    readonly onInvalidate: () => void;
  }>();
  private makeLease<Key extends string>(unkeyed = false, onInvalidate?: () => void) {
    return createKeyedMetaLease<Key>(
      () => this.canSubscribe(),
      () => {
        this.rulePort.requestStyleReevaluation();
        onInvalidate?.();
      },
      unkeyed
    );
  }
  private notifyPreferenceSubscribers(filter?: (keys: readonly PreferenceKey[]) => boolean): void {
    for (const subscriber of [...this.preferenceSubscribers]) {
      if (
        !this.preferenceSubscribers.has(subscriber) ||
        this.disposed ||
        (filter && !filter(subscriber.keys))
      )
        continue;
      try {
        subscriber.onInvalidate();
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }
  private readonly colorSchemeLease = this.makeLease<'colorScheme'>(true, () => {
    this.notifyPreferenceSubscribers((keys) => keys.includes('preference.colorScheme'));
  });
  private readonly preferenceLease = this.makeLease<PreferenceKey>(false, () => {
    this.notifyPreferenceSubscribers();
  });
  private readonly styleSupportLease = this.makeLease<StyleSupportKey>();
  private readonly viewportLease = this.makeLease<ViewportKey>();

  constructor(caps: CapsVaultView, deps: ModuleDeps) {
    super(caps);
    this.rulePort = deps.requirePort<RulePort<any>>('rule');
    this.rulePort.registerExtension({
      beforePlan: (ctx) => {
        if (ctx.readMeta) return { kind: 'continue' };
        // Preserve the legacy no-getter extension seam; only the new bounded
        // dependencies need an explicit unknown reader when their source is absent.
        if (
          !this.caps.has(RULE_META_GET_CAP) &&
          !this.rulePort
            .exportIR()
            .some((rule) =>
              rule.deps.some(
                (dep) =>
                  dep.kind === 'meta' &&
                  (isPreferenceKey(dep.key) || isStyleSupportKey(dep.key) || isViewportKey(dep.key))
              )
            )
        )
          return { kind: 'continue' };
        // A rule compares style support as a boolean (C-RULE-STYLE-SUPPORT-0001).
        // The 0.4 preference with the same key uses supported/unsupported instead.
        ctx.readMeta = (key: string) =>
          isStyleSupportKey(key) ? this.readStyleSupport(key) : this.get(key);
        return { kind: 'continue' };
      },
    });
  }

  private reconcileAll(): void {
    this.reconcileKeyedLease(
      this.colorSchemeLease,
      (k): k is 'colorScheme' => k === 'colorScheme',
      RULE_META_COLOR_SCHEME_SOURCE_CAP
    );
    this.reconcileKeyedLease(this.viewportLease, isViewportKey, RULE_META_VIEWPORT_SOURCE_CAP);
    this.reconcileKeyedLease(
      this.preferenceLease,
      isPreferenceKey,
      RULE_META_PREFERENCE_SOURCE_CAP
    );
    this.reconcileKeyedLease(
      this.styleSupportLease,
      isStyleSupportKey,
      RULE_META_STYLE_SUPPORT_SOURCE_CAP
    );
  }

  override onProtoPhase(phase: ProtoPhase): void {
    super.onProtoPhase(phase);
    this.reconcileAll();
  }

  override onInstancePhase(phase: InstancePhase): void {
    super.onInstancePhase(phase);
    this.reconcileAll();
  }

  override onMountPhase(phase: MountPhase, epoch: number): void {
    super.onMountPhase(phase, epoch);
    this.reconcileAll();
  }

  protected override onCapsEpoch(): void {
    this.reconcileAll();
  }

  private canSubscribe(): boolean {
    return (
      !this.disposed &&
      this.instancePhase === 'alive' &&
      this.mountPhase === 'mounted' &&
      (this.protoPhase === 'mounted' || this.protoPhase === 'updated')
    );
  }

  private readCap<T>(cap: CapToken<T>): T | null {
    return this.caps.has(cap) ? this.caps.get(cap) : null;
  }

  private reconcileKeyedLease<Key extends string>(
    lease: ReturnType<typeof createKeyedMetaLease<Key>>,
    accepts: (key: string) => key is Key,
    sourceCap: CapToken<KeyedSource<Key> | ColorSchemeInvalidationSource>
  ): void {
    // Read separately for each capability: the first subscription/reconciliation
    // may synchronously replace the getter or the other source through host hooks.
    const ruleKeys = this.rulePort
      .exportIR()
      .flatMap((rule) =>
        rule.deps.flatMap((dep) => (dep.kind === 'meta' && accepts(dep.key) ? [dep.key] : []))
      );
    const extraKeys =
      lease === (this.preferenceLease as unknown)
        ? [...this.preferenceSubscribers].flatMap((sub) => sub.keys as readonly Key[])
        : lease === (this.colorSchemeLease as unknown) &&
            [...this.preferenceSubscribers].some((sub) =>
              sub.keys.includes('preference.colorScheme')
            )
          ? (['colorScheme'] as unknown as readonly Key[])
          : [];
    const keys = [...new Set([...ruleKeys, ...extraKeys])].sort();
    const getter = this.readCap(RULE_META_GET_CAP);
    lease.reconcile(keys, getter, this.readCap(sourceCap));
  }

  subscribe(keys: readonly PreferenceKey[], onInvalidate: () => void): () => void {
    const valid = [...new Set(keys)].filter(isPreferenceKey);
    if (this.disposed || valid.length === 0) return () => {};
    const entry = { keys: valid, onInvalidate };
    this.preferenceSubscribers.add(entry);
    this.reconcileKeyedLease(
      this.preferenceLease,
      isPreferenceKey,
      RULE_META_PREFERENCE_SOURCE_CAP
    );
    if (valid.includes('preference.colorScheme')) {
      this.reconcileKeyedLease(
        this.colorSchemeLease,
        (k): k is 'colorScheme' => k === 'colorScheme',
        RULE_META_COLOR_SCHEME_SOURCE_CAP
      );
    }
    return () => {
      if (!this.preferenceSubscribers.delete(entry)) return;
      this.reconcileKeyedLease(
        this.preferenceLease,
        isPreferenceKey,
        RULE_META_PREFERENCE_SOURCE_CAP
      );
      if (valid.includes('preference.colorScheme')) {
        this.reconcileKeyedLease(
          this.colorSchemeLease,
          (k): k is 'colorScheme' => k === 'colorScheme',
          RULE_META_COLOR_SCHEME_SOURCE_CAP
        );
      }
    };
  }

  dispose(): void {
    this.disposed = true;
    this.preferenceSubscribers.clear();
    runAllSteps([
      () => this.colorSchemeLease.release(),
      () => this.viewportLease.release(),
      () => this.preferenceLease.release(),
      () => this.styleSupportLease.release(),
    ]);
  }

  private readStyleSupport(key: StyleSupportKey) {
    const value = this.styleSupportLease.read(key, this.readCap(RULE_META_GET_CAP));
    return typeof value === 'boolean' ? value : 'unknown';
  }

  get(key: string): unknown {
    const getter = this.readCap(RULE_META_GET_CAP);
    if (isViewportKey(key)) return normalizeViewportWidth(this.viewportLease.read(key, getter));
    if (isPreferenceKey(key))
      return normalizePreferenceValue(key, this.preferenceLease.read(key, getter));
    if (isStyleSupportKey(key)) return this.readStyleSupport(key);
    return getter ? getter(key) : undefined;
  }
}

export function createRuleMetaModule(ctx: ModuleFactoryArgs): RuleMetaModule {
  const { init, caps, deps } = ctx;

  return createModule<'rule-meta', 'instance', RuleMetaFacade>({
    name: 'rule-meta',
    scope: 'instance',
    init,
    caps,
    deps,
    build: ({ caps, deps }) => {
      const impl = new RuleMetaModuleImpl(caps, deps);
      return {
        facade: {
          get: (key: string) => impl.get(key),
          subscribe: (keys, onInvalidate) => impl.subscribe(keys, onInvalidate),
        },
        hooks: {
          onProtoPhase: (p) => impl.onProtoPhase(p),
          onInstancePhase: (p) => impl.onInstancePhase(p),
          onMountPhase: (p, epoch) => impl.onMountPhase(p, epoch),
          dispose: () => impl.dispose(),
        },
      };
    },
  }) as any;
}

export const RuleMetaModuleDef = defineModule({
  name: 'rule-meta',
  resourceOwnership: 'mixed',
  deps: ['rule'],
  create: createRuleMetaModule,
});
