import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox/root/proto';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_FLAT_MOTION_TOKENS,
} from '../style';

const checkboxRoot = definePrototype({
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
  name: 'brutalist-checkbox-root',
  setup(def) {
    const { checked, indeterminate, disabled, focusVisible } = asCheckboxRoot();
    def.rule({
      when: () => true,
      style: tw(
        'flex h-5 w-5 shrink-0 items-center justify-center rounded-none border-2 border-border outline-none bg-transparent text-foreground select-none transition-none'
      ),
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    def.rule({
      when: (r) => r.get(checked) || r.get(indeterminate),
      style: tw('bg-main text-main-foreground'),
    });
    def.rule({ when: (r) => r.get(focusVisible), style: tw(BRUTALIST_FOCUS_TOKENS) });
    def.rule({
      when: (r) => r.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS, 'cursor-not-allowed'),
    });
    return (r) => r.slot();
  },
});
export default checkboxRoot;
