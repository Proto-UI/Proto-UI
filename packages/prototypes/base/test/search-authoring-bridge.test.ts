import { expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { definePrototype as defineLegacyPrototype } from '@proto.ui/core';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asComboboxContent,
  asComboboxInput,
  asComboboxItem,
  asComboboxRoot,
} from '../src/combobox';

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
  setElementProps(panel, { enterDuration: 200, leaveDuration: 200 });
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
