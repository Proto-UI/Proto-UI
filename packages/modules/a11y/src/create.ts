import { createModule, defineModule, ModuleBase } from '@proto.ui/module-base';
import type { ModuleFactoryArgs } from '@proto.ui/module-base';
import { createA11ySemanticObjectRef, isA11ySemanticObjectRef } from '@proto.ui/core';
import type {
  A11yActionKey,
  A11yActionSpec,
  A11yPartRelationTarget,
  A11yPartGroupRelationTarget,
  A11yPartKey,
  AnatomyFamily,
  A11yRelationKey,
  A11yRelationSpec,
  A11yRole,
  A11ySemanticObjectSnapshot,
  A11ySemanticObjectRef,
  A11yStateKey,
  A11yTextAlternative,
  A11yTreeBehavior,
  State,
  OwnedStateHandle,
  Unsubscribe,
  MountPhase,
  InstancePhase,
} from '@proto.ui/core';
import type { StatePort } from '@proto.ui/module-state';
import type { AnatomyPort } from '@proto.ui/module-anatomy';

import { A11Y_PROJECT_CAP, type A11yProjector } from './caps';
import type { A11yFacade, A11yModule, A11yPort, A11ySemanticObjectIR } from './types';
import { A11Y_PART_RELATIONSHIPS, type A11yPartOwner } from './part-relationships';

class A11yModuleImpl extends ModuleBase {
  private readonly objectRef = createA11ySemanticObjectRef();
  private projectionDisposed = false;
  private activeProjector: A11yProjector | null = null;
  private retainedProjector: A11yProjector | null = null;
  private projectorNeedsActivation = false;
  private readonly projectors = new Set<A11yProjector>();
  private readonly ir: A11ySemanticObjectIR = {
    parts: new Map(),
    states: new Map(),
    actions: new Map(),
    relations: new Map(),
  };
  private readonly stateWatchOffs: Unsubscribe[] = [];
  private stateWatchesInstalled = false;
  private readonly relationWatchOffs = new Map<A11yRelationKey, Unsubscribe>();
  private levelWatchOff: Unsubscribe | null = null;
  private levelWatchInstalled = false;
  private levelWatchHandle: State<number> | null = null;
  private projectionActive = false;
  private viewEpoch = 0;
  private viewPresent = true;
  private partOwner: A11yPartOwner | null = null;
  private readonly partWatchOffs = new Map<State<unknown>, Unsubscribe>();
  private readonly familyWatchOffs = new Map<AnatomyFamily, Unsubscribe>();
  private controlLabelName: { target: A11ySemanticObjectRef } | null = null;
  private alertReported = false;
  private alertCheckPending = false;

  constructor(
    caps: ModuleFactoryArgs['caps'],
    private readonly statePort: StatePort,
    private readonly anatomyPort: AnatomyPort | undefined,
    private readonly prototypeName: string
  ) {
    super(caps, prototypeName);
  }

  override onInstancePhase(phase: InstancePhase): void {
    super.onInstancePhase(phase);
    if (phase === 'alive' && isState(this.ir.level)) resolveA11yLevel(this.ir.level);
    if (phase === 'alive') {
      for (const binding of this.ir.states.values()) validateStateCondition(binding.when);
      this.refreshParts();
    }
    if (phase !== 'disposing' || this.projectionDisposed) return;
    this.projectionDisposed = true;
    this.projectionActive = false;
    this.disposeParts();
    for (const projector of this.projectors) projector.dispose?.();
    this.projectors.clear();
    this.activeProjector = null;
    this.retainedProjector = null;
  }
  private setupOp(op: string, apply: () => void): void {
    this.ensureSetup(`asAccessible.${op}`);
    apply();
    this.applyProjection();
  }

  readonly facade: A11yFacade = {
    part: (family, declaration) => {
      this.ensureSetup('asAccessible.part');
      validatePartKey(declaration.key);
      this.ir.parts.set(family, { key: declaration.key });
    },
    id: (target) => this.setupOp('id', () => void (this.ir.id = target)),
    role: (role) => this.setupOp('role', () => void (this.ir.role = role)),
    name: (value) => this.setupOp('name', () => void (this.ir.name = { kind: 'text', value })),
    nameFromContent: () =>
      this.setupOp('nameFromContent', () => void (this.ir.name = { kind: 'content' })),
    description: (value) =>
      this.setupOp('description', () => void (this.ir.description = { kind: 'text', value })),
    state: <V>(key: A11yStateKey, handle: State<V>, options?: { when?: State<boolean> }) =>
      this.setupOp('state', () => {
        const when = options?.when;
        validateStateCondition(when);
        this.ir.states.set(key, { key, handle: handle as State<unknown>, when });
      }),
    action: (key: A11yActionKey, spec: A11yActionSpec = {}) =>
      this.setupOp('action', () => void this.ir.actions.set(key, { ...spec })),
    relation: (key: A11yRelationKey, spec: A11yRelationSpec) => {
      this.ensureSetup('asAccessible.relation');
      this.commitRelation(key, spec);
    },
    tree: (patch: A11yTreeBehavior) =>
      this.setupOp('tree', () => void (this.ir.tree = { ...(this.ir.tree ?? {}), ...patch })),
    level: (value: number | State<number>) =>
      this.setupOp('level', () => {
        resolveA11yLevel(value);
        this.ir.level = value;
        this.installLevelWatch();
      }),
  };

  readonly port: A11yPort = {
    getObjectRef: () => this.objectRef,
    getSnapshot: () => this.getSnapshot(),
    getIR: () => ({
      parts: new Map(this.ir.parts),
      role: this.ir.role,
      id: this.ir.id,
      name: cloneTextAlternative(this.ir.name),
      description: cloneTextAlternative(this.ir.description),
      states: new Map(this.ir.states),
      actions: new Map(this.ir.actions),
      relations: new Map(this.ir.relations),
      tree: this.ir.tree ? { ...this.ir.tree } : undefined,
      level: this.ir.level,
    }),
    getPartDiagnostics: () => this.partOwner?.getDiagnostics() ?? [],
    prepareViewPresence: (present) => {
      if (this.projectionDisposed || this.viewPresent === present) return;
      this.viewPresent = present;
      this.refreshParts();
      if (!present) this.activeProjector?.detach?.();
      else {
        this.projectorNeedsActivation = this.activeProjector !== null;
        this.applyProjection();
      }
    },
    setRelation: (key, spec) => {
      this.sys.ensureNotDisposed('a11y.port.setRelation');
      this.commitRelation(key, spec);
    },
    removeRelation: (key) => {
      this.sys.ensureNotDisposed('a11y.port.removeRelation');
      if (!this.ir.relations.delete(key)) return;
      this.clearRelationWatch(key);
      this.applyProjection();
    },
    claimControlLabelName: (target, view) => {
      this.sys.ensureNotDisposed('a11y.port.claimControlLabelName');
      const projector = this.activeProjector;
      if (!isA11ySemanticObjectRef(target) && !(view && projector?.acquireControlLabelSource))
        throw new TypeError('[A11y] invalid Label semantic reference');
      const canName = () =>
        !this.hasAuthoredControlLabelName() && this.activeProjector?.hasAuthoredName?.() === false;
      if (this.controlLabelName || !canName()) return null;
      let source =
        view && projector?.acquireControlLabelSource
          ? projector.acquireControlLabelSource(target, view)
          : null;
      if (view && projector?.acquireControlLabelSource && !source) return null;
      const releaseSource = () => {
        const retired = source;
        source = null;
        retired?.dispose();
      };
      // Acquiring a host source may call a host hook. A newer name owner wins.
      if (this.controlLabelName || !canName() || projector !== this.activeProjector) {
        releaseSource();
        return null;
      }
      const contribution = { target: source?.objectRef ?? (target as A11ySemanticObjectRef) };
      this.controlLabelName = contribution;
      try {
        this.applyProjection();
      } catch (error) {
        // No lease is returned on failure. Release this contribution now so a
        // retry can claim naming; never erase a reentrantly installed successor.
        if (this.controlLabelName === contribution) {
          this.controlLabelName = null;
          try {
            this.applyProjection();
          } catch {
            // The original projection failure remains the observable error.
          }
        }
        try {
          releaseSource();
        } catch {
          // Keep the first projection failure if releasing its source also fails.
        }
        throw error;
      }
      return {
        isActive: () =>
          this.controlLabelName === contribution &&
          projector === this.activeProjector &&
          canName() &&
          (source?.isActive() ?? true),
        dispose: () => {
          let failed = false;
          let firstError: unknown;
          if (this.controlLabelName === contribution) {
            this.controlLabelName = null;
            try {
              this.applyProjection();
            } catch (error) {
              failed = true;
              firstError = error;
            }
          }
          try {
            releaseSource();
          } catch (error) {
            if (!failed) {
              failed = true;
              firstError = error;
            }
          }
          if (failed) throw firstError;
        },
      };
    },
  };

  override onProtoPhase(phase: 'setup' | 'mounted' | 'updated' | 'unmounted'): void {
    super.onProtoPhase(phase);
    if (phase === 'mounted' || phase === 'updated') {
      this.installStateWatches();
      this.applyProjection();
    }
    if (phase === 'unmounted') {
      this.dispose();
    }
  }

  override onMountPhase(phase: MountPhase, epoch: number): void {
    super.onMountPhase(phase, epoch);
    this.viewEpoch = epoch;
    this.refreshParts();
    if (phase === 'unmounting') this.activeProjector?.detach?.();
    if (phase === 'mounting') {
      this.projectorNeedsActivation = this.activeProjector !== null;
      this.applyProjection();
    }
    if (phase === 'mounted') this.reportAlertWithoutDescription();
    if (phase === 'detached') this.disposeViews();
  }

  afterRenderCommit(): void {
    this.installStateWatches();
    this.applyProjection();
  }

  /** Remove view-scoped projection subscriptions; keep instance-scoped level observation. */
  private disposeViews(): void {
    this.clearHeadingLevelProjection();
    while (this.stateWatchOffs.length) {
      this.stateWatchOffs.pop()?.();
    }
    for (const off of this.relationWatchOffs.values()) off();
    this.relationWatchOffs.clear();
    this.stateWatchesInstalled = false;
  }

  protected override onCapsEpoch(_epoch: number): void {
    if (this.projectionDisposed) return;
    this.selectProjector(this.caps.has(A11Y_PROJECT_CAP) ? this.caps.get(A11Y_PROJECT_CAP) : null);
    this.applyProjection();
  }

  private selectProjector(next: A11yProjector | null): void {
    if (next === this.activeProjector) return;
    const previous = this.activeProjector;
    previous?.detach?.();
    this.activeProjector = next;
    // An unbound intermediate view cannot own the identity handoff. Keep only
    // the last bound projector while its successor waits for a physical target.
    if (previous && previous !== this.retainedProjector) {
      previous.dispose?.();
      this.projectors.delete(previous);
    }
    this.projectorNeedsActivation = next !== null && this.projectors.has(next);
    if (next) this.projectors.add(next);
  }

  /**
   * A replacement projector only enters through a replaced host wiring, so
   * every other retained projector belongs to a revoked view epoch and can
   * never be rewired. Dispose those projectors only after the active one has
   * applied the current snapshot and adopted the retained identity lease, so
   * detached view state cannot accumulate until terminal instance disposal.
   */
  private retireReplacedProjectors(): void {
    const active = this.activeProjector;
    if (!active || active.isBound?.() === false) return;
    this.retainedProjector = active;
    for (const projector of [...this.projectors]) {
      if (projector === active) continue;
      projector.dispose?.();
      this.projectors.delete(projector);
    }
  }

  private clearHeadingLevelProjection(): void {
    if (!this.projectionActive) return;
    this.projectionActive = false;
    if (!this.caps.has(A11Y_PROJECT_CAP)) return;
    this.caps.get(A11Y_PROJECT_CAP).clearHeadingLevel?.();
  }

  dispose(): void {
    this.disposeViews();
    this.levelWatchOff?.();
    this.levelWatchOff = null;
    this.levelWatchHandle = null;
    this.levelWatchInstalled = false;
    if (this.instancePhase === 'disposing' || this.instancePhase === 'disposed') {
      this.disposeParts();
    }
  }

  private disposeParts(): void {
    for (const off of this.partWatchOffs.values()) off();
    this.partWatchOffs.clear();
    for (const off of this.familyWatchOffs.values()) off();
    this.familyWatchOffs.clear();
    this.partOwner?.dispose();
    this.partOwner = null;
  }

  private refreshParts(): void {
    if (this.projectionDisposed || this.instancePhase === 'setup') return;
    const families = new Set(this.ir.parts.keys());
    const keys = new Set<State<unknown>>();
    const observeKey = (key: A11yPartKey) => {
      if (isState(key)) keys.add(key);
    };
    for (const part of this.ir.parts.values()) observeKey(part.key);
    const relationships = [];
    for (const [relation, { spec }] of this.ir.relations) {
      if (!isPartTarget(spec.target)) continue;
      const target = spec.target;
      const { family, role } = target;
      families.add(family);
      if (target.kind === 'part') observeKey(target.key);
      relationships.push({
        family,
        scope: this.anatomyPort?.resolveDomainScope(family) ?? null,
        role: this.anatomyPort?.resolveSelfRole(family) ?? null,
        relation,
        targetRole: role,
        ...(target.kind === 'partGroup'
          ? { keys: target.keys, ...(target.includeSelf ? { includeSelf: true as const } : {}) }
          : { key: resolvePartKey(target.key) }),
      });
    }
    if (!families.size && !this.partOwner) return;
    for (const [key, off] of this.partWatchOffs) {
      if (keys.has(key)) continue;
      off();
      this.partWatchOffs.delete(key);
    }
    for (const key of keys) {
      if (this.partWatchOffs.has(key)) continue;
      this.partWatchOffs.set(
        key,
        watchState(this.statePort, key, () => this.applyProjection())
      );
    }
    for (const [family, off] of this.familyWatchOffs) {
      if (families.has(family)) continue;
      off();
      this.familyWatchOffs.delete(family);
    }
    if (this.anatomyPort) {
      for (const family of families) {
        if (this.familyWatchOffs.has(family)) continue;
        if (!this.anatomyPort.resolveSelfRole(family)) continue;
        const orderOff = this.anatomyPort.subscribeOrder(family, () => this.applyProjection());
        const targetOff = this.anatomyPort.subscribeTargets(family, () => this.applyProjection());
        this.familyWatchOffs.set(family, () => {
          orderOff();
          targetOff();
        });
      }
    }
    this.partOwner ??= A11Y_PART_RELATIONSHIPS.createOwner(this.objectRef, () =>
      this.projectSnapshot()
    );
    this.partOwner.update({
      epoch: this.viewEpoch,
      available:
        this.viewPresent && (this.mountPhase === 'mounting' || this.mountPhase === 'mounted'),
      parts: [...this.ir.parts].map(([family, part]) => ({
        family,
        scope: this.anatomyPort?.resolveDomainScope(family) ?? null,
        role: this.anatomyPort?.resolveSelfRole(family) ?? null,
        key: resolvePartKey(part.key),
      })),
      relationships,
    });
  }

  private commitRelation(key: A11yRelationKey, spec: A11yRelationSpec): void {
    if (
      isPartTarget(spec.target) &&
      spec.target.kind === 'partGroup' &&
      key !== 'labelledBy' &&
      key !== 'describedBy' &&
      key !== 'controls'
    )
      throw new Error('[A11y] an ordered part group requires a list-valued relation');
    if (
      isPartTarget(spec.target) &&
      spec.target.kind === 'partGroup' &&
      spec.target.includeSelf !== undefined &&
      (spec.target.includeSelf !== true || key !== 'labelledBy')
    )
      throw new Error('[A11y] only an ordered label group may append its source');
    this.ir.relations.set(key, { key, spec: normalizeRelationSpec(spec) });
    if (this.stateWatchesInstalled) this.watchRelation(key);
    this.applyProjection();
  }

  private hasAuthoredControlLabelName(): boolean {
    const name = resolveTextAlternative(this.ir.name);
    if (name?.kind === 'text' && String(name.value ?? '').trim()) return true;
    const target = this.ir.relations.get('labelledBy')?.spec.target;
    if (target === undefined) return false;
    // Text Control declares empty State-backed inputs by default. An empty
    // string is not an authored name; structured/part relationships still own
    // their declared slot and cannot be replaced by a Label contribution.
    if (isPartTarget(target)) return true;
    const value = resolveRelationTarget(target);
    return typeof value === 'string' ? value.trim().length > 0 : value != null;
  }
  private installStateWatches(): void {
    if (this.stateWatchesInstalled) return;

    const watch = (candidate: unknown) => {
      if (isState(candidate)) {
        this.stateWatchOffs.push(
          watchState(this.statePort, candidate, () => this.applyProjection())
        );
      }
    };
    for (const binding of this.ir.states.values()) {
      watch(binding.handle);
      watch(binding.when);
    }

    for (const candidate of [
      this.ir.id,
      this.ir.role,
      this.ir.name?.kind === 'text' ? this.ir.name.value : undefined,
      this.ir.description?.kind === 'text' ? this.ir.description.value : undefined,
      this.ir.tree?.hidden,
      this.ir.tree?.mergeChildren,
    ])
      watch(candidate);

    for (const key of this.ir.relations.keys()) this.watchRelation(key);

    this.installLevelWatch();
    this.stateWatchesInstalled = true;
  }

  private watchRelation(key: A11yRelationKey): void {
    this.clearRelationWatch(key);
    const target = this.ir.relations.get(key)?.spec.target;
    if (!isState(target)) return;
    this.relationWatchOffs.set(
      key,
      watchState(this.statePort, target, () => this.applyProjection())
    );
  }

  private clearRelationWatch(key: A11yRelationKey): void {
    const off = this.relationWatchOffs.get(key);
    if (!off) return;
    this.relationWatchOffs.delete(key);
    off();
  }

  private installLevelWatch(): void {
    const nextHandle = isState(this.ir.level) ? (this.ir.level as State<number>) : null;
    if (this.levelWatchInstalled && this.levelWatchHandle === nextHandle) return;

    this.levelWatchOff?.();
    this.levelWatchOff = null;
    this.levelWatchHandle = nextHandle;
    this.levelWatchInstalled = true;
    if (!nextHandle) return;

    // Runtime State retains its existing mutation semantics. A11y omits an
    // invalid level from its snapshot and therefore removes aria-level.
    this.levelWatchOff = watchState(this.statePort, nextHandle, () => this.applyProjection());
  }

  private getSnapshot(): A11ySemanticObjectSnapshot {
    const states: Record<string, unknown> = {};
    for (const [key, binding] of this.ir.states) {
      // Read the source even when inactive; applicability must not mask State errors.
      const value = binding.handle.get();
      if (binding.when === undefined || binding.when.get() === true) states[key] = value;
    }

    const relations: A11ySemanticObjectSnapshot['relations'] = {};
    const relationModes: NonNullable<A11ySemanticObjectSnapshot['relationModes']> = {};
    for (const [key, binding] of this.ir.relations) {
      if (isPartTarget(binding.spec.target)) continue;
      relations[key] = resolveRelationTarget(binding.spec.target);
      if (binding.spec.mode === 'append') relationModes[key] = 'append';
    }
    const partRelationships = this.partOwner?.getRelationships();
    const groups = new Map<A11yRelationKey, (A11ySemanticObjectRef | null)[]>();
    for (const relationship of partRelationships ?? []) {
      const existing = groups.get(relationship.relation);
      if (existing) existing.push(relationship.target);
      else groups.set(relationship.relation, [relationship.target]);
    }
    for (const [relation, refs] of groups) {
      relations[relation] = Object.freeze(
        refs.every((ref): ref is A11ySemanticObjectRef => ref !== null) ? refs : []
      );
      relationModes[relation] = 'append';
    }
    if (this.controlLabelName && !this.hasAuthoredControlLabelName()) {
      relations.labelledBy = Object.freeze([this.controlLabelName.target]);
      relationModes.labelledBy = 'append';
    }

    const tree = this.ir.tree
      ? Object.fromEntries(
          Object.entries({
            hidden: isState(this.ir.tree.hidden)
              ? (this.ir.tree.hidden.get() as boolean)
              : this.ir.tree.hidden,
            mergeChildren: isState(this.ir.tree.mergeChildren)
              ? (this.ir.tree.mergeChildren.get() as boolean)
              : this.ir.tree.mergeChildren,
          }).filter(([, value]) => typeof value !== 'undefined')
        )
      : undefined;

    const role = isState(this.ir.role) ? (this.ir.role.get() as A11yRole) : this.ir.role;
    const level =
      role === 'heading' && typeof this.ir.level !== 'undefined'
        ? tryResolveA11yLevel(this.ir.level)
        : undefined;

    return {
      objectRef: this.objectRef,
      ...(this.partOwner ? { viewEpoch: this.viewEpoch } : {}),
      ...(partRelationships?.length ? { partRelationships } : {}),
      id: isState(this.ir.id) ? (this.ir.id.get() as string | null | undefined) : this.ir.id,
      role,
      name: resolveTextAlternative(this.ir.name),
      description: resolveTextAlternative(this.ir.description),
      states,
      actions: Object.fromEntries(this.ir.actions),
      relations,
      ...(Object.keys(relationModes).length ? { relationModes } : {}),
      tree,
      level,
    };
  }

  private applyProjection(): void {
    this.refreshParts();
    this.projectSnapshot();
    this.reportAlertWithoutDescription();
  }

  private projectSnapshot(): void {
    if (this.projectionDisposed) return;
    if (!this.viewPresent) return;
    if (this.mountPhase === 'detached' || this.mountPhase === 'unmounting') return;
    if (!this.caps.has(A11Y_PROJECT_CAP)) return;
    const projector = this.caps.get(A11Y_PROJECT_CAP);
    this.selectProjector(projector);
    if (this.projectorNeedsActivation) {
      projector.reactivate?.();
      this.projectorNeedsActivation = false;
    }
    projector(this.getSnapshot());
    this.projectionActive = true;
    this.retireReplacedProjectors();
  }

  /**
   * People who cannot see an alert dialog hear its description, so one without it says nothing.
   * A description that mounts together with the dialog mounts after it, so the look waits for it.
   */
  private reportAlertWithoutDescription(): void {
    if (this.alertCheckPending || this.mountPhase !== 'mounted') return;
    this.alertCheckPending = true;
    queueMicrotask(() => {
      this.alertCheckPending = false;
      this.checkAlertDescription();
    });
  }

  private checkAlertDescription(): void {
    if (this.mountPhase !== 'mounted' || this.projectionDisposed) return;
    const role = isState(this.ir.role) ? this.ir.role.get() : this.ir.role;
    const missing = role === 'alertdialog' && !this.isDescribed(this.getSnapshot());
    if (missing && !this.alertReported)
      console.warn(
        `[A11y] ${this.prototypeName}: an alert dialog needs a description with its message.`
      );
    this.alertReported = missing;
  }

  private isDescribed({ description, relations }: A11ySemanticObjectSnapshot): boolean {
    if (description?.kind === 'content' || description?.value) return true;
    const target = this.ir.relations.get('describedBy')?.spec.target;
    // The part can be there before its view is.
    if (isPartTarget(target) && this.anatomyPort?.inDomain(target.family))
      return this.anatomyPort.order.partsOf(target.family, target.role).length > 0;
    const { describedBy } = relations;
    return Array.isArray(describedBy) ? describedBy.length > 0 : !!describedBy;
  }
}

function isPartTarget(
  value: unknown
): value is A11yPartRelationTarget | A11yPartGroupRelationTarget {
  return (
    !!value &&
    typeof value === 'object' &&
    'kind' in value &&
    (value.kind === 'part' || value.kind === 'partGroup')
  );
}

function validatePartKey(key: A11yPartKey): void {
  if (typeof key !== 'string' && !isState(key)) {
    throw new TypeError('[A11y] part key must be a string or State');
  }
}

function resolvePartKey(key: A11yPartKey): string | null {
  const value = isState(key) ? key.get() : key;
  return typeof value === 'string' ? value : null;
}

function watchState<V>(statePort: StatePort, handle: State<V>, callback: () => void): Unsubscribe {
  const onEvent = (_ctx: unknown, event?: { type?: string }) => {
    if (event?.type !== 'disconnect') callback();
  };
  if (
    !('__stateId' in handle && (handle as { __stateId?: unknown }).__stateId) &&
    'watch' in handle &&
    typeof handle.watch === 'function'
  ) {
    return handle.watch(onEvent as never);
  }
  return statePort.watch(handle as OwnedStateHandle<V>, onEvent);
}

function isState(value: unknown): value is State<unknown> {
  return (
    !!value && typeof value === 'object' && typeof (value as State<unknown>).get === 'function'
  );
}

function validateStateCondition(when: State<boolean> | undefined): void {
  if (when === undefined) return;
  if (!isState(when) || typeof when.get() !== 'boolean') {
    throw new TypeError('[A11y] state condition when must be a Boolean State');
  }
}

function resolveA11yLevel(value: number | State<number>): number {
  const level = isState(value) ? value.get() : value;
  if (!Number.isInteger(level) || level < 1 || level > 6) {
    throw new Error('[A11y] level must be an integer in range 1-6');
  }
  return level;
}

function tryResolveA11yLevel(value: number | State<number>): number | undefined {
  try {
    return resolveA11yLevel(value);
  } catch {
    return undefined;
  }
}

function cloneTextAlternative(
  value: A11yTextAlternative | undefined
): A11yTextAlternative | undefined {
  if (!value) return undefined;
  return value.kind === 'text' ? { kind: 'text', value: value.value } : { kind: 'content' };
}

function resolveTextAlternative(
  value: A11yTextAlternative | undefined
): A11yTextAlternative | undefined {
  if (!value) return undefined;
  if (value.kind === 'content') return { kind: 'content' };
  return {
    kind: 'text',
    value: isState(value.value)
      ? (value.value.get() as string | null | undefined) || ''
      : value.value,
  };
}

function normalizeRelationSpec(spec: A11yRelationSpec): A11yRelationSpec {
  const { target } = spec;
  if (isPartTarget(target)) {
    if (target.kind === 'part') validatePartKey(target.key);
    else if (
      !Array.isArray(target.keys) ||
      ![...target.keys].every((key) => typeof key === 'string')
    )
      throw new TypeError('[A11y] ordered part keys must be a dense text list');
    if (!target.family || !Object.hasOwn(target.family.decl.roles, target.role)) {
      throw new TypeError('[A11y] part relation requires a declared Anatomy role');
    }
    if (spec.mode === 'replace') {
      throw new TypeError('[A11y] part relationships append owned tokens');
    }
    return {
      ...spec,
      mode: 'append',
      target: Object.freeze(
        target.kind === 'partGroup'
          ? { ...target, keys: Object.freeze([...target.keys]) }
          : { ...target }
      ),
    };
  }
  if (Array.isArray(target)) {
    const refs = [];
    const seen = new Set();
    for (const candidate of target) {
      if (!isA11ySemanticObjectRef(candidate)) {
        throw new TypeError('[A11y] relation reference lists accept semantic-object refs only');
      }
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      refs.push(candidate);
    }
    return { ...spec, target: Object.freeze(refs) };
  }
  if (typeof target !== 'string' && !isState(target) && !isA11ySemanticObjectRef(target)) {
    throw new TypeError('[A11y] relation target must be a string, State, or semantic-object ref');
  }
  return { ...spec };
}

function resolveRelationTarget(
  target: A11yRelationSpec['target']
): A11ySemanticObjectSnapshot['relations'][string] {
  if (isState(target)) return target.get() as string | null | undefined;
  if (isA11ySemanticObjectRef(target)) return Object.freeze([target]);
  // commitRelation stores only normalizeRelationSpec output, which freezes a
  // fresh list, so a stored ref list is never the caller's mutable array.
  if (Array.isArray(target)) return target;
  if (isPartTarget(target)) return [];
  return target;
}
export function createA11yModule(ctx: ModuleFactoryArgs): A11yModule {
  const { init, caps, deps } = ctx;

  return createModule<'a11y', 'instance', A11yFacade, A11yPort>({
    name: 'a11y',
    scope: 'instance',
    init,

    caps,
    deps,
    build: ({ caps, deps }) => {
      const impl = new A11yModuleImpl(
        caps,
        deps.requirePort<StatePort>('state'),
        deps.tryPort<AnatomyPort>('anatomy'),
        init.prototypeName
      );

      return {
        facade: impl.facade,
        port: impl.port,
        hooks: {
          onInstancePhase: (p) => impl.onInstancePhase(p),
          onMountPhase: (p, epoch) => impl.onMountPhase(p, epoch),
          onProtoPhase: (p) => impl.onProtoPhase(p),
          afterRenderCommit: () => impl.afterRenderCommit(),
          dispose: () => impl.dispose(),
        },
      };
    },
  }) as A11yModule;
}

export const A11yModuleDef = defineModule({
  name: 'a11y',
  resourceOwnership: 'mixed',
  deps: ['state'],
  optionalDeps: ['anatomy'],
  create: createA11yModule,
});
