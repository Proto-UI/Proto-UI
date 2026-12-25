import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectValue } from '@proto.ui/prototypes-base/select/value/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const selectValue = definePrototype({
  name: 'shadcn-select-value',
  setup(def) {
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const { displayValue } = asSelectValue();
    def.rule({
      when: () => true,
      style: tw('line-clamp-1 flex items-center'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('gap-2'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4',
      style: tw('flex-1 text-left gap-1.5'),
    });
    // P-SHADCN-SELECT-VALUE-BASE-INHERITANCE,
    // P-SHADCN-SELECT-VALUE-CURRENT-BASE-DEVIATIONS,
    // P-SHADCN-SELECT-VALUE-DISPLAY-RENDER
    const present = def.derive('present', (read) => read.get(displayValue) !== '');
    def.view.presence({ present, mode: 'immediate' });
    return (r) => r.el('div', {}, [r.get(displayValue)]);
  },
});

/** P-SHADCN-SELECT-VALUE-DIRECT-ENTRY; parity is bounded by P-SHADCN-SELECT-VALUE-COMPATIBILITY-SUBSET. */

export default selectValue;
