import { tw, type Definition, type DerivedHandle } from '@proto.ui/core/authoring';
import type { DialogContent } from '@proto.ui/prototypes-base/dialog/content/proto';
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
