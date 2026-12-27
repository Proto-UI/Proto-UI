import { definePrototype } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';
import { setupInputShellControlPaint04 } from './visual04';
/** Ordinary Input semantic editor for the same passive shell used by Command. */
export const inputShellControl = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-input-shell-control',
  setup(def) {
    const state = asInputRoot();
    setupInputShellControlPaint04(def, state.disabled);
    return () => null;
  },
});
export default inputShellControl;
