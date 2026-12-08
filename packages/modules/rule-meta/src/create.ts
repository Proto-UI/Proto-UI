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
  private makeLease<Key extends string>(unkeyed = false) {
    return createKeyedMetaLease<Key>(
      () => this.canSubscribe(),
      () => this.rulePort.requestStyleReevaluation(),
      unkeyed
    );
  }
  private readonly colorSchemeLease = this.makeLease<'colorScheme'>(true);
  private readonly preferenceLease = this.makeLease<PreferenceKey>();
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
        ctx.readMeta = (key: string) => this.get(key);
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
    const keys = [
      ...new Set(
        this.rulePort
          .exportIR()
          .flatMap((rule) =>
            rule.deps.flatMap((dep) => (dep.kind === 'meta' && accepts(dep.key) ? [dep.key] : []))
          )
      ),
    ].sort();
    const getter = this.readCap(RULE_META_GET_CAP);
    lease.reconcile(keys, getter, this.readCap(sourceCap));
  }

  dispose(): void {
    this.disposed = true;
    runAllSteps([
      () => this.colorSchemeLease.release(),
      () => this.viewportLease.release(),
      () => this.preferenceLease.release(),
      () => this.styleSupportLease.release(),
    ]);
  }

  get(key: string): unknown {
    const getter = this.readCap(RULE_META_GET_CAP);
    if (isViewportKey(key)) return normalizeViewportWidth(this.viewportLease.read(key, getter));
    if (isPreferenceKey(key))
      return normalizePreferenceValue(key, this.preferenceLease.read(key, getter));
    if (isStyleSupportKey(key)) {
      const value = this.styleSupportLease.read(key, getter);
      return typeof value === 'boolean' ? value : 'unknown';
    }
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
