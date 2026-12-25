import { defineAsHook, type AsHook, type Definition } from '@proto.ui/core/authoring';

/**
 * The light of a panel while a finger is on it or on one of its rows. The host lights a root only
 * while a pointer is down there, so the panel asks for light all the time.
 */
function lightOf(def: Definition, share: number) {
  const contrast = def.meta.preference('preference.contrast');
  const forcedColors = def.meta.preference('preference.forcedColors');
  return def.derive('panelLight', (read) =>
    read.get(contrast) !== 'more' && read.get(forcedColors) !== 'active' ? share : 0
  );
}

/**
 * Apple's menu keeps its size while held. Its small pull is not here: the host places an open menu
 * with the same CSS property that the pull needs.
 */
export const asHeldMenu: AsHook<object> = defineAsHook<object>({
  name: 'as-liquid-glass-held-menu',
  setup(def) {
    def.view.motion({ scale: 1, response: 0.38, damping: 1, light: lightOf(def, 1) });
    return {};
  },
});

/**
 * Apple's sheet grows by 0.87 % while a finger is on it. A press on a part
 * inside, such as its title, does not reach the sheet. The first spring is fitted to its layer.
 * The layer comes back without passing its rest size, so the second one is nearly without a swing.
 */
export const asHeldSheet: AsHook<object> = defineAsHook<object>({
  name: 'as-liquid-glass-held-sheet',
  setup(def) {
    const held = def.state.define<boolean>('liquidGlassSheetHeld', { initialize: () => false });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const letGo = def.action('letSheetGo', (run) => run.set(held, false));
    def.event.on(
      'pointer.down',
      def.action('holdSheet', (run) => run.set(held, true))
    );
    def.event.on('pointer.up', letGo);
    def.event.on('pointer.leave', letGo);
    def.event.on('pointer.cancel', letGo);
    def.lifecycle.onUnmounted(letGo);
    def.view.motion({
      scale: def.derive('sheetScale', (read) =>
        read.get(held) && read.get(reducedMotion) === 'no-preference' ? 1.0087 : 1
      ),
      response: def.derive('sheetResponse', (read) => (read.get(held) ? 0.26 : 0.3)),
      damping: def.derive('sheetDamping', (read) => (read.get(held) ? 0.7 : 0.85)),
    });
    return {};
  },
});
