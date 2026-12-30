import { defineAsHook } from '@proto.ui/core';
import { RADIO_GROUP_CONTEXT } from './shared';

/**
 * Compatibility bridge: 0.3 runtime diagnostics read the group context from an
 * Item's own kernel run, which requires a required subscription on that key.
 * 0.4 consumeOptional only registers an optional ancestor subscription.
 */
const subscribeLegacyRadioGroupContext = defineAsHook({
  name: 'base-radio-group-item-context-compat',
  setup(def) {
    def.context.subscribe(RADIO_GROUP_CONTEXT, () => {});
  },
});

export function ensureRadioGroupContextSubscription(): void {
  subscribeLegacyRadioGroupContext();
}
