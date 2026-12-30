import {
  createContextKey,
  type ActionContext,
  type PartView,
} from '@proto.ui/core/authoring';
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
    if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return null;
    throw error;
  }
}

export function requestRadioGroupValue(run: ActionContext, value: string): boolean {
  try {
    const request = readRootPart(run)?.getExpose('requestValue');
    return typeof request === 'function'
      ? (request as (value: string) => unknown)(value) === true
      : false;
  } catch (error) {
    if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

export function setRadioGroupCurrentItem(run: ActionContext, itemId: string): void {
  try {
    const setCurrent = readRootPart(run)?.getExpose('__setCurrent');
    if (typeof setCurrent === 'function') (setCurrent as (id: string) => unknown)(itemId);
  } catch (error) {
    if ((error as { code?: string })?.code !== 'ANATOMY_CLAIM_INVALID') throw error;
  }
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

let nextRadioGroupItemId = 0;

export function createRadioGroupItemId(): string {
  nextRadioGroupItemId += 1;
  return `pui-radio-group-item-${nextRadioGroupItemId}`;
}

export function readRadioGroupItemSnapshot(part: PartView<any> | PartLike): RadioGroupItemSnapshot | null {
  const exposed = (part as PartLike).getExpose('__collectionItem');
  const raw = typeof exposed === 'function' ? (exposed as () => unknown)() : exposed;
  if (!raw || typeof raw !== 'object') return null;
  const snapshot = raw as Record<string, unknown>;
  if (typeof snapshot.instanceId !== 'string' || typeof snapshot.value !== 'string') return null;
  return {
    instanceId: snapshot.instanceId,
    value: snapshot.value,
    disabled: snapshot.disabled === true,
  };
}

export function getRadioGroupItems(run: ActionContext): readonly RadioGroupItemSnapshot[] {
  try {
    const parts = run.anatomy.order.partsOf(RADIO_GROUP_FAMILY, 'item');
    const items: RadioGroupItemSnapshot[] = [];
    for (let index = 0; index < parts.length; index += 1) {
      const snapshot = readRadioGroupItemSnapshot(parts.at(index));
      if (snapshot !== null) items.push(snapshot);
    }
    return items;
  } catch (error) {
    if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return [];
    throw error;
  }
}

export const RADIO_GROUP_CONTEXT = createContextKey<RadioGroupContextValue>('base-radio-group');
