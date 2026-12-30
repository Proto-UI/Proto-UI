import { afterEach, expect, it, vi } from 'vitest';
import { definePrototype, type ExposeMethod } from '@proto.ui/core';
import {
  AdaptToWebComponent,
  setElementProps,
  type WebComponentAdapterElement,
} from '@proto.ui/adapter-web-component';
import { asSelectContent, selectRoot, selectItem, selectTrigger } from '../src/select';
import { asFieldSelectTrigger, fieldRoot } from '../src/field';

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
const wrappedTrigger = definePrototype<
  {},
  { policy: ExposeMethod<(disabled: boolean) => boolean>; report: ExposeMethod<() => boolean> }
>({
  name: 'test-select-field-bridge',
  modules: asFieldSelectTrigger.modules,
  setup(def) {
    const trigger = asFieldSelectTrigger();
    const binding = trigger.getAsHookHandle!('as-optional-field-control')!;
    def.expose.method('policy', (disabled: boolean) =>
      binding.setPolicy({ disabled, required: disabled })
    );
    def.expose.method('report', () => binding.report({ value: 'beta', reason: 'change' }));
  },
});
AdaptToWebComponent(selectRoot);
AdaptToWebComponent(selectTrigger);
AdaptToWebComponent(selectItem);
AdaptToWebComponent(fieldRoot);
AdaptToWebComponent(wrappedContent);
AdaptToWebComponent(wrappedTrigger);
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

it('旧 Field 包装层可以更新和撤回策略，禁用时拒绝编辑报告', async () => {
  const field = document.createElement(fieldRoot.name);
  const root = document.createElement(selectRoot.name);
  const trigger = document.createElement(wrappedTrigger.name) as WebComponentAdapterElement<
    typeof wrappedTrigger
  >;
  root.append(trigger);
  field.append(root);
  document.body.append(field);
  await Promise.resolve();
  const actions = trigger.getExposes();
  expect(actions.policy(true)).toBe(true);
  expect(trigger.getAttribute('aria-required')).toBe('true');
  expect(actions.report()).toBe(false);
  expect(actions.policy(false)).toBe(true);
  expect(actions.report()).toBe(true);
});
