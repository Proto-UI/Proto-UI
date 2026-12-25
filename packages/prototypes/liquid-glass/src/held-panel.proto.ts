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
