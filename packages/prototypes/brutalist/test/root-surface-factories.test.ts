import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as autocomplete from '@proto.ui/prototypes-brutalist/autocomplete';
import * as combobox from '@proto.ui/prototypes-brutalist/combobox';
import * as command from '@proto.ui/prototypes-brutalist/command';
import * as publicRoot from '@proto.ui/prototypes-brutalist';
import autocompleteLabelProto from '../src/autocomplete/label.proto';
import autocompleteSeparatorProto from '../src/autocomplete/separator.proto';
import comboboxLabelProto from '../src/combobox/label.proto';
import comboboxSeparatorProto from '../src/combobox/separator.proto';
import commandLabelProto from '../src/command/label.proto';
import commandSeparatorProto from '../src/command/separator.proto';
import { resolveRootSurface, rootSurfaceCarrierKind } from '../../../compiler/src/root-surface';
import { normalizeRootSurfaceContract, ROOT_SURFACE_TARGETS } from '../../../core/src/root-surface';
import manifest from '../../../../scripts/prototypes/root-surface-brutalist.json';

const families = [
  {
    slug: 'autocomplete',
    root: autocomplete.autocompleteRoot,
    content: autocomplete.autocompleteContent,
    item: autocomplete.autocompleteItem,
    group: autocomplete.autocompleteGroup,
    label: autocomplete.autocompleteLabel,
    separator: autocomplete.autocompleteSeparator,
    split: { label: autocompleteLabelProto, separator: autocompleteSeparatorProto },
  },
  {
    slug: 'combobox',
    root: combobox.comboboxRoot,
    content: combobox.comboboxContent,
    item: combobox.comboboxItem,
    group: combobox.comboboxGroup,
    label: combobox.comboboxLabel,
    separator: combobox.comboboxSeparator,
    split: { label: comboboxLabelProto, separator: comboboxSeparatorProto },
  },
  {
    slug: 'command',
    root: command.commandRoot,
    content: command.commandContent,
    item: command.commandItem,
    group: command.commandGroup,
    label: command.commandLabel,
    separator: command.commandSeparator,
    split: { label: commandLabelProto, separator: commandSeparatorProto },
  },
];
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Brutalist search group factory and split leaves through public exports', () => {
  it.each(families)('$slug exports all reviewed compiler carrier contracts', (family) => {
    for (const part of ['group', 'label', 'separator'] as const) {
      const prototype = family[part];
      const exportName = `${family.slug}${part[0].toUpperCase()}${part.slice(1)}`;
      expect(Reflect.get(publicRoot, exportName)).toBe(prototype);
      if (part === 'group') {
        const decision = manifest.manualFactories.find(
          (entry) => entry.factory === 'createBrutalistSearchGroup'
        )!;
        expect(decision.publicExports).toContainEqual({
          module: `@proto.ui/prototypes-brutalist/${family.slug}`,
          export: exportName,
          name: prototype.name,
        });
        expect(prototype.rootSurface).toEqual(decision.rootSurface);
      } else {
        const decision = manifest.entries.find((entry) => entry.name === prototype.name)!;
        expect(decision.file).toBe(
          `packages/prototypes/brutalist/src/${family.slug}/${part}.proto.ts`
        );
        expect(family.split[part]).toBe(prototype);
        expect(prototype.rootSurface).toEqual(decision.rootSurface);
        expect(manifest.manualFactories.flatMap((entry) => entry.publicExports)).not.toEqual(
          expect.arrayContaining([expect.objectContaining({ name: prototype.name })])
        );
      }
      const contract = normalizeRootSurfaceContract(prototype.rootSurface);
      // Exercise compiler target resolution using the real exported metadata,
      // independently of the legacy setup API's authoring-producer admission.
      for (const target of ROOT_SURFACE_TARGETS) {
        const resolved = resolveRootSurface(contract, target);
        expect(resolved).toMatchObject({
          owner: 'root-surface',
          resolution: { kind: 'host' },
          layout: target === 'gpui' || target === 'flutter' ? 'box' : 'block',
          layoutKind: 'explicit',
          shell: 'same',
          splitSurface: false,
        });
        if (typeof resolved === 'string') throw new Error(resolved);
        expect(rootSurfaceCarrierKind(resolved)).toBe('element');
      }
    }
  });

  it.each(families)(
    '$slug keeps grouping semantics and caller identity on one host surface',
    async (family) => {
      const Root = AdaptToWebComponent(family.root, { registerAs: `factory-${family.slug}-root` });
      const Content = AdaptToWebComponent(family.content, {
        registerAs: `factory-${family.slug}-content`,
      });
      const Item = AdaptToWebComponent(family.item, { registerAs: `factory-${family.slug}-item` });
      const Group = AdaptToWebComponent(family.group, {
        registerAs: `factory-${family.slug}-group`,
      });
      const Label = AdaptToWebComponent(family.label, {
        registerAs: `factory-${family.slug}-label`,
      });
      const Separator = AdaptToWebComponent(family.separator, {
        registerAs: `factory-${family.slug}-separator`,
      });
      const root = new Root(),
        content = new Content(),
        item = new Item();
      const group = new Group(),
        label = new Label(),
        separator = new Separator();
      const payload = document.createElement('strong');
      payload.textContent = 'People';
      label.append(payload);
      item.textContent = 'Ada';
      setElementProps(item, { value: 'ada' });
      setElementProps(root, { defaultOpen: true });
      group.append(label, item);
      content.append(group, separator);
      root.append(content);
      document.body.append(root);
      await flush();

      expect(group.getAttribute('role')).toBe('group');
      expect(label.id).not.toBe('');
      expect(group.getAttribute('aria-labelledby')).toBe(label.id);
      expect(label.firstChild).toBe(payload);
      expect(group.children).toHaveLength(2);
      expect(separator.childNodes).toHaveLength(0);
      expect(separator.getAttribute('aria-hidden')).toBe('true');
      expect(separator.tabIndex).toBe(-1);
      for (const element of [group, label, separator]) {
        expect(element.getAttribute('data-pui-root-layout')).toBe('block');
        expect(element.querySelector('[part~="surface"]')).toBeNull();
      }
      expect(group.getAttribute('data-pui-style')).toContain('overflow-hidden');
      expect(label.getAttribute('data-pui-style')).toContain('font-heading');
      expect(separator.getAttribute('data-pui-style')).toContain('h-0.5');

      setElementProps(label, {});
      setElementProps(group, {});
      await flush();
      expect(label.firstChild).toBe(payload);
      expect(group.firstChild).toBe(label);
      expect(group.getAttribute('aria-labelledby')).toBe(label.id);
    }
  );
});
