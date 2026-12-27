import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectValue } from '@proto.ui/prototypes-base/select/value/proto';

const selectValue = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-select-value',
  setup(def) {
    const { displayValue } = asSelectValue();
    def.rule({
      when: () => true,
      style: tw('flex flex-1 items-center gap-2 text-start'),
    });
    // P-BRUTALIST-SELECT-VALUE-BASE-INHERITANCE: inherit Base Select Value displayValue state once.
    // P-BRUTALIST-SELECT-VALUE-DISPLAY-RENDER: render displayValue as content, or hide when empty.
    const present = def.derive('present', (read) => read.get(displayValue) !== '');
    def.view.presence({ present, mode: 'immediate' });
    return (r) => r.get(displayValue);
  },
});

// P-BRUTALIST-SELECT-VALUE-ENTRY: `brutalist-select-value` is the only public Select value entry in this slice.

export default selectValue;
