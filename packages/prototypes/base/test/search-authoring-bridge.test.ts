import { expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { definePrototype as defineLegacyPrototype } from '@proto.ui/core';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asComboboxContent,
  asComboboxInput,
  asComboboxItem,
  asComboboxRoot,
  comboboxRoot,
  comboboxInput,
  comboboxItem,
  comboboxContent,
} from '../src/combobox';
import { setupSearchContent } from '../src/search-primitives/content-setup';
import { COMBOBOX_CONTEXT, COMBOBOX_FAMILY } from '../src/search-primitives/identities';
import type { SearchContext } from '../src/search-primitives/authoring';

it('让旧版根和内容包装器与 0.4 输入、选项共享受控值和状态句柄', async () => {
  const root = defineLegacyPrototype({
    name: 'bridge-search-root',
    setup() {
      const search = asComboboxRoot();
      expect(search.getState?.('value')).toBeDefined();
      expect(search.getState?.('selectedCount')).toBeDefined();
      return search.render;
    },
  });
  const content = defineLegacyPrototype({
    name: 'bridge-search-content',
    setup() {
      const panel = asComboboxContent();
      expect(panel.getState?.('open')).toBeDefined();
      return panel.render;
    },
  });
  const input = definePrototype({
    name: 'bridge-search-input',
    setup(def) {
      const editor = asComboboxInput();
      def.expose.state(
        'editing',
        def.derive('editing', (read) => read.get(editor.composing))
      );
      return (r) => r.nativeControl();
    },
  });
  const item = definePrototype({
    name: 'bridge-search-item',
    setup(def) {
      const option = asComboboxItem();
      def.expose.state(
        'chosen',
        def.derive('chosen', (read) => read.get(option.selected))
      );
      return (r) => r.el('div', {}, [r.slot()]);
    },
  });
  for (const prototype of [root, content, input, item]) AdaptToWebComponent(prototype);
  const host = document.createElement(root.name);
  const editor = document.createElement(input.name);
  const panel = document.createElement(content.name) as HTMLElement & {
    getExposes(): {
      transitionState: { get(): string };
      isPresent: { get(): boolean };
      getPresentationOwner(): unknown;
      controls: { leave(): void; capturePreparation(): unknown };
      complete(): void;
      enter(): void;
    };
  };
  const option = document.createElement(item.name) as HTMLElement & {
    getExposes(): { chosen: { get(): boolean } };
  };
  const requests: string[] = [];
  host.addEventListener('valueChange', (event) =>
    requests.push((event as CustomEvent).detail.value)
  );
  setElementProps(host, { value: '', defaultOpen: true });
  setElementProps(panel, { enterDuration: 0, leaveDuration: 200 });
  setElementProps(option, { value: 'pear', textValue: 'Pear' });
  panel.append(option);
  host.append(editor, panel);
  document.body.append(host);
  try {
    await expect.poll(() => editor.querySelector('input')).toBeInstanceOf(HTMLInputElement);
    const transition = panel.getExposes();
    expect(transition.getPresentationOwner()).toBeDefined();
    expect(transition.controls.capturePreparation()).toBeNull();
    expect(transition.transitionState.get()).toBe('entered');
    transition.controls.leave();
    expect(transition.transitionState.get()).toBe('leaving');
    transition.complete();
    expect(transition.isPresent.get()).toBe(false);
    transition.enter();
    transition.complete();
    expect(transition.transitionState.get()).toBe('entered');
    const target = editor.querySelector('input')!;
    target.focus();
    for (const key of ['ArrowDown', 'Enter']) {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
    }
    expect(requests).toEqual(['pear']);
    expect(option.getExposes().chosen.get()).toBe(false);
    setElementProps(host, { value: 'pear' });
    await expect.poll(() => option.getExposes().chosen.get()).toBe(true);
  } finally {
    host.remove();
  }
});

const reader = definePrototype({
  name: 'search-context-reader',
  setup(def) {
    const owner = def.context.consume(COMBOBOX_CONTEXT);
    def.expose.method(
      'read',
      def.action('read', (run) => run.get(owner))
    );
    return (r) => r.el('div');
  },
});
for (const part of [comboboxRoot, comboboxInput, comboboxContent, comboboxItem, reader])
  AdaptToWebComponent(part);

it('不同消费者在活动项变化前后共享可见项和选中值快照', async () => {
  const root = document.createElement(comboboxRoot.name) as HTMLElement & {
    getExposes(): { __navigate(direction: string): void };
  };
  const content = document.createElement(comboboxContent.name);
  const readers = [0, 1].map(
    () =>
      document.createElement(reader.name) as HTMLElement & {
        getExposes(): { read(): SearchContext };
      }
  );
  const values = ['apple', 'pear'];
  setElementProps(root, { multiple: true, defaultValues: values, defaultOpen: true });
  for (const value of values) {
    const item = document.createElement(comboboxItem.name);
    setElementProps(item, { value });
    content.append(item);
  }
  root.append(document.createElement(comboboxInput.name), content, ...readers);
  document.body.append(root);
  try {
    const read = (i: number) => readers[i].getExposes().read();
    await expect.poll(() => read(0).visible.length).toBe(2);
    const first = read(0);
    expect(first.values).toEqual(values);
    expect(first.values).not.toBe(values);
    expect(read(1).values).toBe(first.values);
    expect(read(1).visible).toBe(first.visible);
    root.getExposes().__navigate('last');
    expect(read(1).active).toBe(first.visible[1]);
    expect(read(1).values).toBe(first.values);
    expect(read(0).visible).toBe(first.visible);
  } finally {
    root.remove();
  }
});

const staticContent = definePrototype({
  name: 'search-static-content-probe',
  setup(def) {
    setupSearchContent(def, {
      inline: false,
      isCombobox: true,
      context: COMBOBOX_CONTEXT,
      family: COMBOBOX_FAMILY,
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
AdaptToWebComponent(staticContent);

it.each([comboboxContent.name, staticContent.name])(
  '默认零时长开关同步成对交付过渡事件，初始关闭和重复操作不触发事件 (%s)',
  async (contentName) => {
    const root = document.createElement(comboboxRoot.name) as HTMLElement & {
      getExposes(): { openPopup(): void; close(): void };
    };
    const content = document.createElement(contentName) as HTMLElement & {
      getExposes(): { retainClosedView(value: boolean): void; transitionState: { get(): string } };
    };
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'])
      content.addEventListener(name, () => events.push(name));
    root.append(document.createElement(comboboxInput.name), content);
    document.body.append(root);
    try {
      await expect.poll(() => root.querySelector('input')).toBeInstanceOf(HTMLInputElement);
      expect(events).toEqual([]);
      const commands = root.getExposes();
      const panel = content.getExposes();
      // 第一次打开需要宿主挂载视图。保留该视图，再同步验证两个方向都无需计时器。
      commands.openPopup();
      await expect.poll(() => panel.transitionState.get()).toBe('entered');
      expect(events).toEqual(['beforeEnter', 'afterEnter']);
      panel.retainClosedView(true);
      events.length = 0;
      commands.openPopup();
      commands.close();
      expect(panel.transitionState.get()).toBe('closed');
      expect(events).toEqual(['beforeLeave', 'afterLeave']);
      commands.close();
      commands.openPopup();
      expect(panel.transitionState.get()).toBe('entered');
      expect(events).toEqual(['beforeLeave', 'afterLeave', 'beforeEnter', 'afterEnter']);
      panel.retainClosedView(false);
    } finally {
      root.remove();
    }
  }
);
