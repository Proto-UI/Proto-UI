import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectValue } from '@proto.ui/prototypes-base/select/value/proto';

const selectValue = definePrototype({
  name: 'brutalist-select-value',
  setup(def) {
    const { displayValue } = asSelectValue();
    def.rule({
      when: () => true,
      style: tw('flex flex-1 items-center gap-2 text-start'),
    });
    // P-BRUTALIST-SELECT-VALUE-BASE-INHERITANCE: inherit Base Select Value displayValue state once.
    // P-BRUTALIST-SELECT-VALUE-DISPLAY-RENDER: render displayValue as content, or null when empty.
    return (r) => {
      const text = r.get(displayValue);
      return text !== '' ? r.el('div', {}, [text]) : null;
    };
  },
});

// P-BRUTALIST-SELECT-VALUE-ENTRY: `brutalist-select-value` is the only public Select value entry in this slice.

export default selectValue;
