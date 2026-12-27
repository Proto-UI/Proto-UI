import { definePrototype } from '@proto.ui/core/authoring';
import { asTextareaRoot } from '@proto.ui/prototypes-base/textarea/root/proto';
import { setupTextareaVisual04 } from './visual04';

export const ShadcnTextareaRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-textarea-root',
  setup(def) {
    const state = asTextareaRoot();
    setupTextareaVisual04(def, state);
    return () => null;
  },
});

export default ShadcnTextareaRoot;
