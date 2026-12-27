import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectValue } from '@proto.ui/prototypes-base/select/value/proto';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'materialized' },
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
  name: 'duostrap-select-value',
  setup(def) {
    const { displayValue } = asSelectValue();
    // Grow with long/translated labels; the enclosing Trigger owns pointer hits.
    def.rule({
      when: () => true,
      style: tw('min-w-0 flex-1 whitespace-normal wrap-anywhere text-start'),
    });
    const present = def.derive('present', (read) => read.get(displayValue) !== '');
    def.view.presence({ present, mode: 'immediate' });
    return (r) => r.el('div', {}, [r.get(displayValue)]);
  },
});
