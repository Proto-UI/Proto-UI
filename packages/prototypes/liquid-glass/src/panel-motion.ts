import { tw, type Definition } from '@proto.ui/core/authoring';
import type { OverlayPresence } from '@proto.ui/prototypes-base/popover/content/proto';

/**
 * A panel that grows out of its anchor and goes back into it, with the springs of Apple's popover
 * with an arrow (`experiments/apple-glass-reference/controls.md`, "Panels: open and close"). With
 * reduced motion it only fades, on the same springs.
 */
export function setupAnchoredPanelMotion(def: Definition, panel: OverlayPresence): void {
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  const shown = def.derive<boolean>('panelShown', (read) => {
    const state = read.get(panel.transitionState);
    return state === 'entering' || state === 'entered';
  });
  def.view.motion({
    scale: def.derive<number>('panelScale', (read) =>
      read.get(shown) || read.get(reducedMotion) !== 'no-preference' ? 1 : 0.01
    ),
    opacity: def.derive<number>('panelOpacity', (read) => (read.get(shown) ? 1 : 0)),
    response: def.derive<number>('panelResponse', (read) => (read.get(shown) ? 0.345 : 0.373)),
    damping: def.derive<number>('panelDamping', (read) => (read.get(shown) ? 0.8 : 0.85)),
  });
  def.rule({ when: () => true, style: tw('origin-[var(--proto-ui-transform-origin)]') });
}
