import { definePrototype } from '@proto.ui/core/authoring';
import { asTextareaRoot } from '@proto.ui/prototypes-base/textarea/root/proto';
import { setupTextareaVisual04 } from './visual04';

export const ShadcnTextareaRoot = definePrototype({
  name: 'shadcn-textarea-root',
  setup(def) {
    const state = asTextareaRoot();
    setupTextareaVisual04(def, state);
    return (renderer) => renderer.nativeControl();
  },
});

export default ShadcnTextareaRoot;
