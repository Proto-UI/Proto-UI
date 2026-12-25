import { tw, type Definition, type DerivedHandle } from '@proto.ui/core/authoring';
import type { PopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { POPUP_CLOSE_TOKENS, POPUP_OPEN_TOKENS, POPUP_SIDE_TOKENS } from './motion';
import type { ShadcnStyleId } from '../style-scope/ids';

const SIDES = ['top', 'bottom', 'left', 'right'] as const;

/** How an anchored panel comes and goes. It stands still with reduced motion. */
export function setupPopupPanelMotion(
  def: Definition,
  popup: PopoverContent,
  animated: DerivedHandle<boolean>
): void {
  const { open, side } = popup;
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: (read) => read.get(animated) && read.get(open) && read.get(reducedMotion) !== 'reduce',
    style: tw(POPUP_OPEN_TOKENS),
  });
  def.rule({
    when: (read) => read.get(animated) && !read.get(open) && read.get(reducedMotion) !== 'reduce',
    style: tw(POPUP_CLOSE_TOKENS),
  });
  for (let i = 0; i < SIDES.length; i++) {
    const from = SIDES[i]!;
    def.rule({
      when: (read) =>
        read.get(animated) && read.get(side) === from && read.get(reducedMotion) !== 'reduce',
      style: tw(POPUP_SIDE_TOKENS[from]),
    });
  }
}

/** Luma and Rhea draw a stronger ring in dark mode. */
export function setupPopupPanelRing(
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
