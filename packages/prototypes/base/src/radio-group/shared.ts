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

export type RadioGroupCoordinator = Readonly<{
  setCurrent(itemId: string): void;
  setItem(partId: string, facts: RadioGroupItemSnapshot): void;
  deleteItem(partId: string): void;
  getItem(partId: string): RadioGroupItemSnapshot | undefined;
}>;

const RADIO_GROUP_COORDINATORS = new WeakMap<object, RadioGroupCoordinator>();

export function registerRadioGroupCoordinator(
  key: object,
  coordinator: RadioGroupCoordinator
): () => void {
  RADIO_GROUP_COORDINATORS.set(key, coordinator);
  return () => {
    if (Object.is(RADIO_GROUP_COORDINATORS.get(key), coordinator))
      RADIO_GROUP_COORDINATORS.delete(key);
  };
}

function findRadioGroupCoordinator(run: ActionContext): RadioGroupCoordinator | undefined {
  const key = readRootPart(run)?.getExpose('value');
  if (typeof key !== 'object' || Object.is(key, null)) return undefined;
  return RADIO_GROUP_COORDINATORS.get(key!);
}

export function registerRadioGroupItem(run: ActionContext, facts: RadioGroupItemSnapshot): void {
  const coordinator = findRadioGroupCoordinator(run);
  if (typeof coordinator === 'undefined') return;
  if (facts.instanceId !== '') coordinator.setItem(facts.instanceId, facts);
}

export function unregisterRadioGroupItem(run: ActionContext): void {
  const coordinator = findRadioGroupCoordinator(run);
  if (typeof coordinator === 'undefined') return;
  const partId = radioGroupItemId(run);
  if (partId !== '') coordinator.deleteItem(partId);
}

export function setRadioGroupCurrentItem(run: ActionContext, itemId: string): void {
  findRadioGroupCoordinator(run)?.setCurrent(itemId);
  let value = '';
  try {
    value = run.context.read(RADIO_GROUP_CONTEXT).value;
  } catch {
    return;
  }
  requestRadioGroupValue(run, value);
}

export function notifyRadioGroupFocus(run: ActionContext, value: string): void {
  // The public no-op value request enters the Root callback scope. Never
  // mutate another instance through an unbound function in a module WeakMap.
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
  const coordinator = findRadioGroupCoordinator(run);
  try {
    const parts = run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'item');
    let items: RadioGroupItemSnapshot[] = [];
    for (let index = 0; index < parts.length; index += 1) {
      const facts = coordinator?.getItem(parts.at(index).id());
      if (typeof facts !== 'undefined') items = [...items, facts];
    }
    return items;
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return [];
    throw error;
  }
}

export const RADIO_GROUP_CONTEXT = createContextKey<RadioGroupContextValue>('base-radio-group');
