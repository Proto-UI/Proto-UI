import type {
  AnatomyPartView,
  OverlaySizeMatchBinding,
  TargetAlignmentStatus,
} from '@proto.ui/core';
import { OverlaySurfaceBindingBase } from './surface-binding-base';

/** Private association only. Sizing, host admission and placement remain Positioning duties. */
export class OverlaySizeMatch extends OverlaySurfaceBindingBase<OverlaySizeMatchBinding> {
  set(input: OverlaySizeMatchBinding | null): void {
    const binding = input
      ? Object.freeze({ ...input, targets: Object.freeze([...input.targets]) })
      : null;
    this.setBinding(binding);
  }

  private valid(binding: OverlaySizeMatchBinding): boolean {
    if (
      !this.ownsSurface(binding) ||
      !this.anatomy.isCurrentPart(binding.family, binding.reference)
    )
      return false;
    if (binding.targets.length === 0) return false;
    const identities = new Set<unknown>();
    for (const target of binding.targets) {
      if (!this.anatomy.isCurrentPart(binding.family, target)) return false;
      const instance = this.anatomy.resolvePartInstance(target);
      if (instance === null || identities.has(instance)) return false;
      identities.add(instance);
      const contained = this.anatomy
        .descendantsOf(binding.family, binding.surface, target.role)
        .some((part) => this.anatomy.resolvePartInstance(part) === instance);
      if (!contained) return false;
    }
    return true;
  }

  resolve(anchor: unknown): {
    floating: unknown | null;
    sizeMatch: Readonly<{ reference: unknown; targets: readonly unknown[] }>;
    onSizeMatch(status: TargetAlignmentStatus): void;
  } | null {
    const binding = this.binding;
    if (!binding) return null;
    const generation = ++this.resolution;
    const current = () => this.binding === binding && generation === this.resolution;
    const associated = this.valid(binding);
    const target = (part: AnatomyPartView) =>
      associated ? this.anatomy.resolvePartTarget(part) : null;
    const reference = target(binding.reference);
    // A genuinely missing physical target is pending, not an unrelated anchor.
    const anchorMatches = anchor == null || reference == null || Object.is(anchor, reference);
    const valid = associated && anchorMatches;
    const floating = valid ? target(binding.surface) : null;
    const targets = binding.targets.map((part) => (valid ? target(part) : null));
    const sizeMatch = Object.freeze({
      reference: valid ? reference : null,
      targets: Object.freeze(targets),
    });
    return {
      floating,
      sizeMatch,
      onSizeMatch: (status) => {
        if (!current()) return;
        const stillAssociated = this.valid(binding);
        if (!current()) return;
        if (!valid || !stillAssociated) {
          binding.onSizeMatch({ status: 'unavailable', reason: 'invalid-association' });
          return;
        }
        const unchanged =
          Object.is(this.anatomy.resolvePartTarget(binding.surface), floating) &&
          Object.is(this.anatomy.resolvePartTarget(binding.reference), reference) &&
          binding.targets.every((part, index) =>
            Object.is(this.anatomy.resolvePartTarget(part), targets[index])
          );
        if (!current() || !unchanged) return;
        binding.onSizeMatch(status);
      },
    };
  }
}
