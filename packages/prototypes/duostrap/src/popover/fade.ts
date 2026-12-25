import { tw, type Definition } from '@proto.ui/core/authoring';
import type { PopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';

/** bootstrap-popover.js fades its panel: opacity .15s linear, without movement. */
export const POPOVER_FADE_MS = 150;

export function setupPopoverFade(def: Definition, popup: PopoverContent): void {
  const { transitionState } = popup;
  def.rule({
    when: (read) => read.get(transitionState) === 'entering',
    style: tw('animate-in fade-in-0 duration-150 ease-linear'),
  });
  def.rule({
    when: (read) => read.get(transitionState) === 'leaving',
    style: tw('animate-out fade-out-0 duration-150 ease-linear'),
  });
}
