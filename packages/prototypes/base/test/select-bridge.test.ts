import { afterEach, expect, it, vi } from 'vitest';
import { definePrototype, type ExposeMethod } from '@proto.ui/core';
import {
  AdaptToWebComponent,
  setElementProps,
  type WebComponentAdapterElement,
} from '@proto.ui/adapter-web-component';
import { asSelectContent, selectRoot, selectItem, selectTrigger } from '../src/select';

let content: ReturnType<typeof asSelectContent>;
const wrappedContent = definePrototype<{}, { finish: ExposeMethod<() => void> }>({
  name: 'test-select-presence-bridge',
  modules: asSelectContent.modules,
  setup(def) {
    content = asSelectContent();
    content.asTransition.configure({ enterDuration: 150, leaveDuration: 0, interrupt: 'reverse' });
    def.expose.method('finish', () => content.asTransition.controls.complete());
  },
});
AdaptToWebComponent(selectRoot);
AdaptToWebComponent(selectTrigger);
AdaptToWebComponent(selectItem);
AdaptToWebComponent(wrappedContent);
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

it('旧 Content 包装层读取同一次打开的定位和过渡状态，并可完成入场', async () => {
  vi.useFakeTimers();
  const root = document.createElement(selectRoot.name);
  const trigger = document.createElement(selectTrigger.name);
  const popup = document.createElement(wrappedContent.name) as WebComponentAdapterElement<
    typeof wrappedContent
  >;
  const item = document.createElement(selectItem.name);
  setElementProps(item, { value: 'alpha' });
  popup.append(item);
  root.append(trigger, popup);
  document.body.append(root);
  await vi.advanceTimersByTimeAsync(0);
  trigger.click();
  await vi.advanceTimersByTimeAsync(0);
  const { open, alignmentFull, placedBy } = content.stateHandles;
  expect([open.get(), alignmentFull.get(), placedBy.get()]).toEqual([true, false, 'popper']);
  expect(content.asTransition.transitionState.get()).toBe('entering');
  popup.getExposes().finish();
  expect(content.asTransition.transitionState.get()).toBe('entered');
});

async function mountTransition(props: Record<string, unknown>, defaultOpen = false) {
  vi.useFakeTimers();
  const root = document.createElement(selectRoot.name) as WebComponentAdapterElement<
    typeof selectRoot
  >;
  const popup = document.createElement(wrappedContent.name);
  const item = document.createElement(selectItem.name);
  const events: string[] = [];
  for (const name of ['beforeEnter', 'afterEnter'])
    popup.addEventListener(name, () => events.push(name));
  setElementProps(root, { defaultOpen });
  setElementProps(popup, props);
  setElementProps(item, { value: 'alpha' });
  popup.append(item);
  root.append(document.createElement(selectTrigger.name), popup);
  document.body.append(root);
  await vi.advanceTimersByTimeAsync(0);
  return { api: root.getExposes(), phase: content.asTransition.transitionState, events, popup };
}

it('显式零入场和正离场时长优先于包装层默认值，撤回后恢复默认值', async () => {
  const { api, phase, popup } = await mountTransition({ enterDuration: 0, leaveDuration: 80 });
  api.openDropdown();
  await vi.advanceTimersByTimeAsync(0);
  expect(phase.get()).toBe('entered');
  api.close();
  await vi.advanceTimersByTimeAsync(79);
  expect(phase.get()).toBe('leaving');
  await vi.advanceTimersByTimeAsync(1);
  expect(phase.get()).toBe('closed');
  setElementProps(popup, {});
  api.openDropdown();
  await vi.advanceTimersByTimeAsync(149);
  expect(phase.get()).toBe('entering');
  await vi.advanceTimersByTimeAsync(1);
  expect(phase.get()).toBe('entered');
});

it('显式 wait 在入场完成前推迟关闭，优先于包装层的 reverse', async () => {
  const { api, phase, popup } = await mountTransition({ interrupt: 'wait' });
  const beforeLeave = vi.fn();
  popup.addEventListener('beforeLeave', beforeLeave);
  api.openDropdown();
  await vi.advanceTimersByTimeAsync(0);
  api.close();
  await vi.advanceTimersByTimeAsync(149);
  expect(phase.get()).toBe('entering');
  expect(beforeLeave).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(beforeLeave).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(phase.get()).toBe('closed');
});

it.each([false, true])('初始打开遵循 appear=%s，后续重新打开正常入场', async (appear) => {
  const { api, phase, events } = await mountTransition({ appear, enterDuration: 150 }, true);
  expect(phase.get()).toBe(appear ? 'entering' : 'entered');
  expect(events).toEqual(appear ? ['beforeEnter'] : []);
  await vi.advanceTimersByTimeAsync(150);
  expect(phase.get()).toBe('entered');
  expect(events).toEqual(appear ? ['beforeEnter', 'afterEnter'] : []);
  api.close();
  await vi.advanceTimersByTimeAsync(0);
  api.openDropdown();
  await vi.advanceTimersByTimeAsync(0);
  expect(phase.get()).toBe('entering');
});
