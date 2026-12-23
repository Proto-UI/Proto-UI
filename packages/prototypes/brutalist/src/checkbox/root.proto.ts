import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox/root/proto';
import { BRUTALIST_DISABLED_TOKENS, BRUTALIST_FOCUS_TOKENS } from '../style';

const checkboxRoot = definePrototype({
  name: 'brutalist-checkbox-root',
  setup(def) {
    const { checked, indeterminate, disabled, focusVisible } = asCheckboxRoot();
    def.rule({
      when: () => true,
      style: tw(
        'flex h-5 w-5 shrink-0 items-center justify-center rounded-none border-2 border-border outline-none bg-transparent text-foreground select-none transition-none'
      ),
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default checkboxRoot;
