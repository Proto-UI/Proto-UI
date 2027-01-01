import { definePrototype } from '@proto.ui/core/authoring';
import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox/root/proto';
import { setupCheckboxRootVisual04 } from './root-visual04';

export default definePrototype({
  name: 'shadcn-checkbox-root',
  setup(def) {
    setupCheckboxRootVisual04(def, asCheckboxRoot());
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
