import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { FORM_FAMILY } from './shared';
import { setupFormAction, type FormActionHookResult } from './action-setup';
export type { FormActionHookResult } from './action-setup';
export const asFormSubmit: AsHook<FormActionHookResult> = defineAsHook<FormActionHookResult>({
  name: 'as-form-submit',
  setup(def) {
    const { disabled, hovered, pressed, focused, focusVisible, focusSelf } = setupFormAction(
      def,
      'submit'
    );
    def.event.on(
      'press.commit',
      def.action('formActionCommit', (run) => {
        run.set(pressed, false);
        if (!run.get(disabled)) {
          const roots = run.anatomy.order.partsOf(FORM_FAMILY, 'root');
          if (roots.length > 0) roots.at(0).call('requestSubmit');
        }
      })
    );
    return { disabled, hovered, pressed, focused, focusVisible, focusSelf };
  },
});
const formSubmit = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-form-submit',
  setup() {
    asFormSubmit();
    return (r) => r.slot();
  },
});
export default formSubmit;
