import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  BRUTALIST_CONTROL_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
} from '../style';
import { asComboboxTrigger } from '@proto.ui/prototypes-base/combobox/trigger/proto';
export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-combobox-trigger',
  setup(def) {
    const { disabled, focusVisible } = asComboboxTrigger();
    def.rule({
      when: () => true,
      style: tw(
        `${BRUTALIST_CONTROL_TOKENS} inline-flex shrink-0 h-10 min-w-10 items-center justify-center gap-1.5 px-3 text-sm outline-none cursor-pointer select-none`
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(`${BRUTALIST_DISABLED_TOKENS} shadow-none cursor-not-allowed`),
    });
    return (r) => r.slot();
  },
});
