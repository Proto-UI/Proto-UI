import { createContextKey, type ActionContext } from '@proto.ui/core/authoring';
import {
  RADIO_GROUP_FAMILY,
  RADIO_GROUP_ITEM_CONTEXT,
  type RadioGroupItemContextValue,
} from './authoring';

export type RadioGroupContextValue = {
  value: string;
  controlled: boolean;
  disabled: boolean;
  readOnly: boolean;
  selectedItemId: string;
  currentItemId: string;
};

export { RADIO_GROUP_FAMILY, RADIO_GROUP_ITEM_CONTEXT, type RadioGroupItemContextValue };

export type RadioGroupItemSnapshot = Readonly<{
  instanceId: string;
  value: string;
  disabled: boolean;
}>;

export function readItemFocus(run: ActionContext): boolean {
  return run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'item').where('focused', true).length > 0;
}

export const RADIO_GROUP_CONTEXT = createContextKey<RadioGroupContextValue>('base-radio-group');
