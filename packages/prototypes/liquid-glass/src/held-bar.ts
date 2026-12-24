import {
  createAnatomyFamily,
  defineAsHook,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';

/** Springs of a long shape, fitted to a 240 px button in the iOS 26.2 simulator. */
export const BAR_PRESS = { response: 0.3, damping: 0.64 };
export const BAR_RELEASE = { response: 0.38, damping: 0.6 };

/** A press belongs to the innermost part, so each part of a bar tells the bar that it is held. */
export const BAR_FAMILY = createAnatomyFamily('liquid-glass-bar', {
  roles: { root: { actions: { hold: ['boolean'] } }, part: {} },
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
    def.expose.action(
      'hold',
      def.action<[boolean], void>('holdBar', (run, next) => run.set(held, next))
    );
    const letGo = def.action('letBarGo', (run) => run.set(held, false));
    def.event.on(
      'pointer.down',
      def.action('pressBar', (run) => run.set(held, true))
    );
    for (const end of ['pointer.up', 'pointer.leave', 'pointer.cancel'] as const)
      def.event.on(end, letGo);
    def.lifecycle.onUnmounted(letGo);
    return { held };
  },
});
