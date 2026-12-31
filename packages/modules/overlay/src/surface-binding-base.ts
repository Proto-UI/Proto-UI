import type { AnatomyFamily, AnatomyPartView } from '@proto.ui/core';
import type { AnatomyPort } from '@proto.ui/module-anatomy';
import type { BoundaryPort } from '@proto.ui/module-boundary';

export type SurfaceBindingAnatomyPort = Pick<
  AnatomyPort,
  | 'subscribeTargets'
  | 'isCurrentPart'
  | 'resolvePartInstance'
  | 'descendantsOf'
  | 'resolveSelfRole'
  | 'inDomain'
  | 'resolveAncestorInstance'
  | 'resolveSelfInstance'
  | 'resolvePartTarget'
>;

export abstract class OverlaySurfaceBindingBase<
  T extends { family: AnatomyFamily; surface: AnatomyPartView },
> {
  protected binding: T | null = null;
  private offTargets: (() => void) | null = null;
  private offRegion: (() => void) | null = null;
  private regionTarget: unknown = undefined;
  protected resolution = 0;

  constructor(
    protected readonly anatomy: SurfaceBindingAnatomyPort,
    private readonly boundary: BoundaryPort,
    private readonly changed: () => void
  ) {}

  hasBinding(): boolean {
    return this.binding !== null;
  }

  protected setBinding(binding: T | null): void {
    this.offTargets?.();
    this.offTargets = null;
    this.clearPhysical();
    this.binding = binding;
    if (binding) {
      this.offTargets = this.anatomy.subscribeTargets(binding.family, () => {
        if (this.binding === binding) this.changed();
      });
    }
  }

  protected isDescendant(binding: T, parent: AnatomyPartView, child: AnatomyPartView): boolean {
    if (
      !this.anatomy.isCurrentPart(binding.family, parent) ||
      !this.anatomy.isCurrentPart(binding.family, child)
    )
      return false;
    const instance = this.anatomy.resolvePartInstance(child);
    return this.anatomy
      .descendantsOf(binding.family, parent, child.role)
      .some((part) => this.anatomy.resolvePartInstance(part) === instance);
  }

  protected validTargets(binding: T, parent: AnatomyPartView, targets: readonly AnatomyPartView[]) {
    const seen = new Set<unknown>();
    return (
      targets.length > 0 &&
      targets.every((part) => {
        if (!this.isDescendant(binding, parent, part)) return false;
        const instance = this.anatomy.resolvePartInstance(part);
        if (instance === null || seen.has(instance)) return false;
        seen.add(instance);
        return true;
      })
    );
  }

  protected ownsSurface(binding: T): boolean {
    const role = this.anatomy.resolveSelfRole(binding.family);
    return (
      role !== null &&
      this.anatomy.isCurrentPart(binding.family, binding.surface) &&
      this.anatomy.resolveAncestorInstance(binding.family, binding.surface, role) ===
        this.anatomy.resolveSelfInstance()
    );
  }

  syncSurface(): void {
    const binding = this.binding;
    if (!binding) {
      this.clearPhysical();
      return;
    }
    const target = this.ownsSurface(binding)
      ? this.anatomy.resolvePartTarget(binding.surface)
      : null;
    if (this.binding !== binding) return;
    if (this.offRegion && Object.is(this.regionTarget, target)) return;
    this.clearPhysical();
    this.regionTarget = target;
    this.offRegion = this.boundary.replaceImplicitRoot(target);
  }

  clearPhysical(): void {
    this.resolution++;
    const previous = this.offRegion;
    this.offRegion = null;
    this.regionTarget = undefined;
    previous?.();
  }

  dispose(): void {
    this.setBinding(null);
  }
}
