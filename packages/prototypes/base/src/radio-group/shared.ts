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
  readOnly?: boolean;
  selectedItemId: string;
  currentItemId: string;
};

export { RADIO_GROUP_FAMILY, RADIO_GROUP_ITEM_CONTEXT, type RadioGroupItemContextValue };

export type RadioGroupItemSnapshot = Readonly<{
  instanceId: string;
  value: string;
  disabled: boolean;
}>;

type PartLike = { getExpose(name: string): unknown };

function readRootPart(run: ActionContext): PartLike | null {
  try {
    const parts = run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'root');
    return parts.length > 0 ? (parts.at(0) as unknown as PartLike) : null;
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return null;
    throw error;
  }
}

export function requestRadioGroupValue(run: ActionContext, value: string): boolean {
  try {
    const request = readRootPart(run)?.getExpose('requestValue');
    if (typeof request !== 'function') return false;
    const result = request(value);
    return typeof result === 'boolean' && result;
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

export function setRadioGroupCurrentItem(run: ActionContext, itemId: string): void {
  const setCurrent = readRootPart(run)?.getExpose('__collectionSetCurrent');
  if (typeof setCurrent === 'function') setCurrent(itemId);
}

export function notifyRadioGroupFocus(run: ActionContext, value: string): void {
  requestRadioGroupValue(run, value);
}

export function notifyRadioGroupItemsChanged(run: ActionContext, value: string): void {
  requestRadioGroupValue(run, value);
}

export function radioGroupItemId(run: ActionContext): string {
  try {
    return run.anatomy.order.idOfSelf(RADIO_GROUP_FAMILY);
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return '';
    throw error;
  }
}

export function getRadioGroupItems(run: ActionContext): readonly RadioGroupItemSnapshot[] {
  try {
    const parts = run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'item');
    let items: RadioGroupItemSnapshot[] = [];
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts.at(index);
      const read = part.getExpose<() => { value: string; disabled: boolean } | undefined>('__collectionItem');
      if (typeof read !== 'function') continue;
      const facts = read();
      if (typeof facts !== 'undefined') items = [...items, { instanceId: part.id(), ...facts }];
    }
    return items;
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return [];
    throw error;
  }
}

export const RADIO_GROUP_CONTEXT = createContextKey<RadioGroupContextValue>('base-radio-group');
