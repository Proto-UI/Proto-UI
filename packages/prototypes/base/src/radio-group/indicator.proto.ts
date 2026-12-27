import {
  defineAsHook,
  definePrototype,
  type ActionHandle,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { RADIO_GROUP_FAMILY, RADIO_GROUP_ITEM_CONTEXT } from './authoring';

export interface RadioGroupIndicatorHookResult {
  readonly checked: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly isChecked: ActionHandle<[], boolean>;
}

export const asRadioGroupIndicator: AsHook<RadioGroupIndicatorHookResult> =
  defineAsHook<RadioGroupIndicatorHookResult>({
    name: 'as-radio-group-indicator',
    setup(def) {
      def.anatomy.claim(RADIO_GROUP_FAMILY, { role: 'indicator' });
      const checked = def.state.define<boolean>('checked', { initialize: () => false });
      const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
      const item = def.context.consume(RADIO_GROUP_ITEM_CONTEXT);
      const syncItem = def.action('syncItem', (run) => {
        run.set(checked, run.get(item).checked);
        run.set(disabled, run.get(item).disabled);
      });
      def.observe(item, syncItem);
      def.lifecycle.onCreated(syncItem);

      const isChecked = def.action('isChecked', (run) => run.get(checked));

      def.expose.state('checked', checked);
      def.expose.state('disabled', disabled);
      def.expose.action('isChecked', isChecked);

      return { checked, disabled, isChecked };
    },
  });

const radioGroupIndicator = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-radio-group-indicator',
  setup() {
    asRadioGroupIndicator();
    return (r) => r.slot();
  },
});

export default radioGroupIndicator;
