import { defineAsHook, definePrototype, tw } from '@proto.ui/core/authoring';
import { setupSelectContent } from '@proto.ui/prototypes-base/select/content/proto';

const asRetainedSelectContent = defineAsHook({
  name: 'as-test-retained-select-content',
  setup(def) {
    return setupSelectContent(def, {
      position: 'popper',
      overAnchor: false,
      enterDuration: 0,
      leaveDuration: 0,
      content: 'retain',
    });
  },
});

export default definePrototype({
  name: 'test-retained-select-content',
  setup(def) {
    asRetainedSelectContent();
    def.rule({ when: () => true, style: tw('absolute z-40') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
