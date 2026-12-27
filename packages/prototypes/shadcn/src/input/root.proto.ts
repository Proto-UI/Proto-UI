import { definePrototype } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';
import { setupInputVisual04 } from './visual04';

export const ShadcnInputRoot = definePrototype({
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
  name: 'shadcn-input-root',
  setup(def) {
    // P-SHADCN-INPUT-BASE-INHERITANCE: Base owns the editing protocol and editor.
    const state = asInputRoot();
    setupInputVisual04(def, state);

    // P-SHADCN-INPUT-CONTENTLESS: the caller owns its renderer; children are not another editor.
    return () => null;
  },
});

export default ShadcnInputRoot;
