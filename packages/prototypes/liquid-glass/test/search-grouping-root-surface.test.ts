import { afterEach, describe, expect, it } from 'vitest';
import type { Prototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as autocomplete from '../src/autocomplete';
import * as combobox from '../src/combobox';
import * as command from '../src/command';
import { rootSurface } from './root-surface';

const families = [
  {
    name: 'autocomplete',
    root: autocomplete.autocompleteRoot,
    group: autocomplete.autocompleteGroup,
    label: autocomplete.autocompleteLabel,
    separator: autocomplete.autocompleteSeparator,
    item: autocomplete.autocompleteItem,
  },
  {
    name: 'combobox',
    root: combobox.comboboxRoot,
    group: combobox.comboboxGroup,
    label: combobox.comboboxLabel,
    separator: combobox.comboboxSeparator,
    item: combobox.comboboxItem,
  },
  {
    name: 'command',
    root: command.commandRoot,
    group: command.commandGroup,
    label: command.commandLabel,
    separator: command.commandSeparator,
    item: command.commandItem,
  },
];
const flush = async () => {
  for (let index = 0; index < 40; index++) await Promise.resolve();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

function mountable(proto: Prototype<any, any>, props: Record<string, unknown> = {}) {
  const Element = AdaptToWebComponent(proto, {
    registerAs: `rs-factory-${proto.name}`,
    shadow: false,
  });
  const element = new Element();
  setElementProps(element, props);
  return element;
}

describe('Liquid Glass public search grouping factories', () => {
  it.each(families)(
    '$name preserves scoped labels, filtering and decorative children on explicit carriers',
    async (family) => {
      for (const prototype of [family.group, family.label, family.separator]) {
        expect(prototype.rootSurface).toEqual({
          resolution: { kind: 'host' },
          layout: {
            kind: 'explicit',
            targets: {
              react: 'block',
              vue3: 'block',
              vue2: 'block',
              'web-components': 'block',
              gpui: 'box',
              flutter: 'box',
            },
          },
        });
      }
      const owner = mountable(family.root, { defaultOpen: true });
      const group = mountable(family.group);
      const label = mountable(family.label);
      const separator = mountable(family.separator);
      const item = mountable(family.item, { value: 'alpha', textValue: 'Alpha' });
      const payload = document.createElement('span');
      payload.textContent = 'Letters';
      label.append(payload);
      item.textContent = 'Alpha';
      group.append(label, item);
      owner.append(group, separator);
      document.body.append(owner);
      await flush();

      for (const part of [group, label, separator]) {
        expect(rootSurface(part)).toBe(part);
        expect(part.getAttribute('data-pui-root-layout')).toBe('block');
        expect(part.querySelector('[part~="surface"]')).toBeNull();
      }
      expect(group.getAttribute('role')).toBe('group');
      expect(label.id).not.toBe('');
      expect(group.getAttribute('aria-labelledby')).toBe(label.id);
      expect(group.getExposes().visible.get()).toBe(true);
      expect(group.getAttribute('data-pui-style')).toContain('overflow-hidden');
      expect(label.getAttribute('data-pui-style')).toContain('text-muted-foreground');
      expect(label.querySelector('span')).toBe(payload);
      expect(separator.getAttribute('aria-hidden')).toBe('true');
      expect(separator.getAttribute('data-pui-style')).toContain('h-px');
      expect(separator.childNodes).toHaveLength(0);

      owner.getExposes().setInputValue('no-match');
      await flush();
      expect(group.getExposes().visible.get()).toBe(false);
      expect(group.getAttribute('aria-hidden')).toBe('true');
      expect((group.getAttribute('data-pui-style') ?? '').split(/\s+/)).toContain('hidden');
      expect(label.querySelector('span')).toBe(payload);
      owner.getExposes().setInputValue('');
      await flush();
      expect(group.getExposes().visible.get()).toBe(true);
      expect((group.getAttribute('data-pui-style') ?? '').split(/\s+/)).not.toContain('hidden');
      expect(group.getAttribute('aria-labelledby')).toBe(label.id);
      expect(label.querySelector('span')).toBe(payload);
    }
  );
});
