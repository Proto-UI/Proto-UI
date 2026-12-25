import type { Definition, DerivedHandle } from '@proto.ui/core/authoring';

// Apple's glass buttons in the iOS 26.2 simulator grow by 16 px in width while held, whatever
// their width (61 to 240 px), and by the same factor in height. Both springs are fitted to the
// frames of the layer. A long button comes back calmer; the host
// takes that spring from its table of touch, because the part does not know its width.
export const HELD_GROWTH = 16;
export const PRESS = { response: 0.26, damping: 0.62 };
export const RELEASE = { response: 0.42, damping: 0.36 };

/** Moves and lights a part as Button does while it is held. */
export function moveAsButton(def: Definition, held: DerivedHandle<boolean>): void {
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  const contrast = def.meta.preference('preference.contrast');
  const forcedColors = def.meta.preference('preference.forcedColors');
  def.view.motion({
    grow: def.derive('grow', (read) =>
      read.get(held) && read.get(reducedMotion) === 'no-preference' ? HELD_GROWTH : 0
    ),
    response: def.derive('response', (read) =>
      read.get(held) ? PRESS.response : RELEASE.response
    ),
    damping: def.derive('damping', (read) => (read.get(held) ? PRESS.damping : RELEASE.damping)),
    pull: def.derive('pull', (read) => (read.get(held) ? 1 : 0)),
    // The light makes the label paler, so it stays away when more contrast is asked for.
    light: def.derive('light', (read) =>
      read.get(held) && read.get(contrast) !== 'more' && read.get(forcedColors) !== 'active' ? 1 : 0
    ),
  });
}
