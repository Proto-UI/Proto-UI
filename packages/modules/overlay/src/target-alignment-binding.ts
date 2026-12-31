import type {
  AnatomyPartView,
  OverlayTargetAlignmentBinding,
  TargetAlignmentConnection,
  TargetAlignmentStatus,
} from '@proto.ui/core';
import { OverlaySurfaceBindingBase } from './surface-binding-base';

const partKeys = [
  'surface',
  'scrollport',
  'blockReference',
  'inlineReference',
  'blockTarget',
  'inlineTarget',
] as const;

/** Private structural binding. Semantic target selection remains with the prototype. */
export class OverlayTargetAlignment extends OverlaySurfaceBindingBase<OverlayTargetAlignmentBinding> {
  set(binding: OverlayTargetAlignmentBinding | null): void {
    this.setBinding(binding);
  }

  private valid(binding: OverlayTargetAlignmentBinding): boolean {
    if (!partKeys.every((key) => this.anatomy.isCurrentPart(binding.family, binding[key])))
      return false;
    const sizing = binding.sizeMatch;
    const sizeValid =
      !sizing ||
      (this.anatomy.isCurrentPart(binding.family, sizing.reference) &&
        this.anatomy.resolvePartInstance(sizing.reference) ===
          this.anatomy.resolvePartInstance(binding.blockReference) &&
        this.validTargets(binding, binding.scrollport, sizing.targets));
    const sameOrDescendant = (parent: AnatomyPartView, child: AnatomyPartView) =>
      this.anatomy.resolvePartInstance(parent) === this.anatomy.resolvePartInstance(child) ||
      this.isDescendant(binding, parent, child);
    return (
      sizeValid &&
      this.ownsSurface(binding) &&
      this.isDescendant(binding, binding.surface, binding.scrollport) &&
      this.isDescendant(binding, binding.scrollport, binding.blockTarget) &&
      sameOrDescendant(binding.blockTarget, binding.inlineTarget) &&
      sameOrDescendant(binding.blockReference, binding.inlineReference)
    );
  }

  resolve(): {
    targetAlignment: TargetAlignmentConnection;
    onAlignment(status: TargetAlignmentStatus): void;
  } | null {
    const binding = this.binding;
    if (!binding) return null;
    const generation = ++this.resolution;
    const current = () => this.binding === binding && generation === this.resolution;
    const valid = this.valid(binding);
    const target = (part: AnatomyPartView) => (valid ? this.anatomy.resolvePartTarget(part) : null);
    const targetAlignment: TargetAlignmentConnection = {
      surface: target(binding.surface),
      scrollport: target(binding.scrollport),
      blockReference: target(binding.blockReference),
      inlineReference: target(binding.inlineReference),
      blockTarget: target(binding.blockTarget),
      inlineTarget: target(binding.inlineTarget),
      atStart: binding.atStart,
      atEnd: binding.atEnd,
      constraints: binding.constraints,
      ...(binding.inlineStart ? { inlineStart: binding.inlineStart } : {}),
      ...(binding.sizeMatch
        ? {
            sizeMatch: {
              reference: target(binding.sizeMatch.reference),
              targets: binding.sizeMatch.targets.map(target),
            },
          }
        : {}),
    };
    return {
      targetAlignment,
      onAlignment: (status) => {
        if (!current()) return;
        const associated = this.valid(binding);
        if (!current()) return;
        if (!associated || !valid) {
          // Outside its family the part has no targets to repair, and nobody to report to.
          if (!this.anatomy.inDomain(binding.family)) return;
          binding.onAlignment({ status: 'unavailable', reason: 'invalid-association' });
          return;
        }
        const unchanged = partKeys.every((key) =>
          Object.is(target(binding[key]), targetAlignment[key])
        );
        const sizeUnchanged =
          !binding.sizeMatch ||
          (Object.is(target(binding.sizeMatch.reference), targetAlignment.sizeMatch?.reference) &&
            binding.sizeMatch.targets.every((part, index) =>
              Object.is(target(part), targetAlignment.sizeMatch?.targets[index])
            ));
        if (!current() || !unchanged || !sizeUnchanged) return;
        binding.onAlignment(status);
      },
    };
  }
}
