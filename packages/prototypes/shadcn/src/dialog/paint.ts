import { tw, type Definition, type DerivedHandle } from '@proto.ui/core/authoring';
import type { DialogContent } from '@proto.ui/prototypes-base/dialog/content/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';

/** Paint of the mask by profile. Its blur needs a support fact of exactly 4px. */
export const DIALOG_MASK_PAINT = [
  ['vega', 'bg-black/10 backdrop-blur-xs'],
  ['nova', 'bg-black/10 backdrop-blur-xs'],
  ['maia', 'bg-black/80 backdrop-blur-xs'],
  ['lyra', 'bg-black/10 backdrop-blur-xs'],
  ['mira', 'bg-black/80 backdrop-blur-xs'],
  ['luma', 'bg-black/30'],
  ['sera', 'bg-black/20'],
  ['rhea', 'bg-black/30'],
  ['new-york-v4', 'bg-black/50 backdrop-blur-xs'],
] as const satisfies readonly (readonly [ShadcnStyleId, string])[];

/** Luma and Rhea draw a stronger ring in dark mode. */
export function setupDialogRing(
  def: Definition,
  style: DerivedHandle<ShadcnStyleId>,
  ringed: DerivedHandle<boolean>
): void {
  const colorScheme = def.meta.preference('preference.colorScheme');
  def.rule({
    when: (read) =>
      read.get(ringed) &&
      (read.get(style) === 'luma' || read.get(style) === 'rhea') &&
      read.get(colorScheme) !== 'dark',
    style: tw('ring-foreground/5'),
  });
  def.rule({
    when: (read) =>
      read.get(ringed) &&
      (read.get(style) === 'luma' || read.get(style) === 'rhea') &&
      read.get(colorScheme) === 'dark',
    style: tw('ring-foreground/10'),
  });
}

const MASK_PAINT = [
  ['vega', 'bg-black/10'],
  ['nova', 'bg-black/10'],
  ['maia', 'bg-black/80'],
  ['lyra', 'bg-black/10'],
  ['mira', 'bg-black/80'],
  ['luma', 'bg-black/30'],
  ['sera', 'bg-black/20'],
  ['rhea', 'bg-black/30'],
  ['new-york-v4', 'bg-black/50'],
] as const satisfies readonly (readonly [ShadcnStyleId, string])[];

/** The mask of an alert. Its shade is always there; only the blur needs the host. */
export function setupOverlayMaskPaint(def: Definition): DerivedHandle<ShadcnStyleId> {
  const style = setupShadcnProfilePaint04(def, MASK_PAINT, 'new-york-v4');
  const reducedTransparency = def.meta.preference('preference.reducedTransparency');
  const forcedColors = def.meta.preference('preference.forcedColors');
  const blur = def.meta.preference('styleSupport.backdropBlur4px');
  // The support fact is exactly 4px. Luma, Sera and Rhea ask for 8px and stay without a blur.
  const blurs = def.derive<boolean>('maskBlurs', (read) => {
    const profile = read.get(style);
    return (
      profile !== 'luma' && profile !== 'sera' && profile !== 'rhea' && profile !== 'new-york-v4'
    );
  });
  def.rule({
    when: (read) =>
      read.get(blurs) &&
      read.get(reducedTransparency) === 'no-preference' &&
      read.get(forcedColors) === 'none' &&
      read.get(blur) === 'supported',
    style: tw('backdrop-blur-xs'),
  });
  return style;
}
