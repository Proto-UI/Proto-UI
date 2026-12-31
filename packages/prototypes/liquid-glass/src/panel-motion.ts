import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import type { OverlayPresence } from '@proto.ui/prototypes-base/popover/content/proto';
import { lightOf } from './held-panel.proto';

/**
 * A panel that grows out of its anchor and goes back into it, with the springs of Apple's popover
 * with an arrow (`experiments/apple-glass-reference/controls.md`, "Panels: open and close"). With
 * reduced motion it only fades, on the same springs.
 */
export function setupAnchoredPanelMotion(
  def: Definition,
  panel: OverlayPresence,
  /** Share of the height that is not there yet at the start. Only for a panel that does not scroll itself. */
  folded = 0
): void {
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  const shown = def.derive<boolean>('panelShown', (read) => {
    const state = read.get(panel.transitionState);
    return state === 'entering' || state === 'entered';
  });
  def.view.motion({
    scale: def.derive<number>('panelScale', (read) =>
      read.get(shown) || read.get(reducedMotion) !== 'no-preference' ? 1 : 0.01
    ),
    fold: def.derive<number>('panelFold', (read) => (read.get(shown) ? 0 : folded)),
    opacity: def.derive<number>('panelOpacity', (read) => (read.get(shown) ? 1 : 0)),
    response: def.derive<number>('panelResponse', (read) => (read.get(shown) ? 0.345 : 0.373)),
    damping: def.derive<number>('panelDamping', (read) => (read.get(shown) ? 0.8 : 0.85)),
  });
  def.rule({ when: () => true, style: tw('origin-[var(--proto-ui-transform-origin)]') });
}

/**
 * A menu that comes out of the control that opens it, as one body with it, and goes back into it
 * (`controls.md`, "Menu from a button"). Menus of macOS have no such way: they are there at once and
 * fade when they close. With reduced motion every menu only fades.
 */
export function setupMenuMotion(def: Definition, open: ReadHandle<boolean>): void {
  const profile = def.meta.preference('preference.controlProfile');
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.view.motion({
    scale: 1,
    light: lightOf(def, 1),
    opacity: def.derive<number>('menuOpacity', (read) => (read.get(open) ? 1 : 0)),
    fromAnchor: def.derive<number>('menuFromAnchor', (read) =>
      read.get(open) || read.get(profile) === 'fine' ? 0 : 1
    ),
    response: def.derive<number>('menuResponse', (read) =>
      read.get(profile) === 'fine' && read.get(reducedMotion) === 'no-preference'
        ? read.get(open)
          ? 0.01
          : 0.15
        : read.get(open)
          ? 0.34
          : 0.49
    ),
    damping: def.derive<number>('menuDamping', (read) =>
      read.get(profile) === 'fine' ? 1 : read.get(open) ? 0.75 : 0.8
    ),
  });
}
