import { definePrototype } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';
import { setupInputVisual04 } from './visual04';

export const ShadcnInputRoot = definePrototype({
  name: 'shadcn-input-root',
  setup(def) {
    // P-SHADCN-INPUT-BASE-INHERITANCE: Base owns the editing protocol and editor.
    const state = asInputRoot();
    setupInputVisual04(def, state);

    // P-SHADCN-INPUT-CONTENTLESS: the caller owns its renderer; children are not another editor.
    return (renderer) => renderer.nativeControl();
  },
});

export default ShadcnInputRoot;
