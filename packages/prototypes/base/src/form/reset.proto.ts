import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { FORM_FAMILY } from './shared';
import { setupFormAction, type FormActionHookResult } from './action-setup';
export type { FormActionHookResult } from './action-setup';
export const asFormReset: AsHook<FormActionHookResult> = defineAsHook<FormActionHookResult>({
  name: 'as-form-reset',
  setup(def) {
    const { disabled, hovered, pressed, focused, focusVisible, focusSelf } = setupFormAction(
      def,
      'reset'
    );
    def.event.on(
      'press.commit',
      def.action('formActionCommit', (run) => {
        run.set(pressed, false);
        if (!run.get(disabled)) {
          const roots = run.anatomy.order.partsOf(FORM_FAMILY, 'root');
          if (roots.length > 0) roots.at(0).call('requestReset');
        }
      })
    );
    return { disabled, hovered, pressed, focused, focusVisible, focusSelf };
  },
});
const formReset = definePrototype({
  name: 'base-form-reset',
  setup() {
    asFormReset();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default formReset;
