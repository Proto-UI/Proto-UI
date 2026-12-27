import {
  defineAsHook,
  definePrototype,
  type ActionHandle,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { CHECKBOX_CONTEXT, CHECKBOX_FAMILY, type CheckboxContextValue } from './shared';

export interface CheckboxIndicatorHookResult {
  readonly checked: StateHandle<boolean>;
  readonly indeterminate: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly isChecked: ActionHandle<[], boolean>;
  readonly isIndeterminate: ActionHandle<[], boolean>;
}

export const asCheckboxIndicator: AsHook<CheckboxIndicatorHookResult> =
  defineAsHook<CheckboxIndicatorHookResult>({
    name: 'as-checkbox-indicator',
    setup(def) {
      def.anatomy.claim(CHECKBOX_FAMILY, { role: 'indicator' });
      const checked = def.state.define<boolean>('checked', { initialize: () => false });
      const indeterminate = def.state.define<boolean>('indeterminate', { initialize: () => false });
      const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
      const context = def.context.consume(CHECKBOX_CONTEXT);
      const syncContext = def.action('syncContext', (run) => {
        const next: CheckboxContextValue = run.get(context);
        run.set(checked, next.checked);
        run.set(indeterminate, next.indeterminate);
        run.set(disabled, next.disabled);
      });
      def.observe(context, syncContext);
      def.lifecycle.onCreated(syncContext);

      const isChecked = def.action('isChecked', (run) => run.get(checked));
      const isIndeterminate = def.action('isIndeterminate', (run) => run.get(indeterminate));

      def.expose.state('checked', checked);
      def.expose.state('indeterminate', indeterminate);
      def.expose.action('isChecked', isChecked);
      def.expose.action('isIndeterminate', isIndeterminate);

      return { checked, indeterminate, disabled, isChecked, isIndeterminate };
    },
  });

const checkboxIndicator = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-checkbox-indicator',
  setup() {
    asCheckboxIndicator();
    return (r) => r.slot();
  },
});

export default checkboxIndicator;
