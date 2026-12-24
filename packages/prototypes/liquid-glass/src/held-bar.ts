import {
  createAnatomyFamily,
  defineAsHook,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';

/** Springs of a long shape, fitted to a 240 px button in the iOS 26.2 simulator. */
export const BAR_PRESS = { response: 0.3, damping: 0.64 };
export const BAR_RELEASE = { response: 0.38, damping: 0.6 };

/**
 * A press belongs to the innermost part, so each part of a bar tells the bar that it is held. The
 * bar lets go by itself: a finger may leave the part and still hold the bar.
 */
export const BAR_FAMILY = createAnatomyFamily('liquid-glass-bar', {
  roles: { root: { actions: { hold: [] } }, part: {} },
  cardinality: { root: { min: 1, max: 1 }, part: { min: 0, max: '*' } },
  relations: [{ kind: 'contains', parent: 'root', child: 'part' }],
});

/**
 * A bar answers a press on any of its parts as one body, as Apple's bars do. The parts keep their
 * own pressed state.
 */
export const asHeldBar: AsHook<{ held: StateHandle<boolean> }> = defineAsHook<{
  held: StateHandle<boolean>;
}>({
  name: 'as-liquid-glass-held-bar',
  setup(def) {
    const held = def.state.define<boolean>('liquidGlassBarHeld', { initialize: () => false });
    def.anatomy.claim(BAR_FAMILY, { role: 'root' });
    const hold = def.action('holdBar', (run) => run.set(held, true));
    def.expose.action('hold', hold);
    const letGo = def.action('letBarGo', (run) => run.set(held, false));
    def.event.on('pointer.down', hold);
    def.event.on('pointer.up', letGo);
    def.event.on('pointer.leave', letGo);
    def.event.on('pointer.cancel', letGo);
    def.lifecycle.onUnmounted(letGo);
    return { held };
  },
});
