import type { Prototype } from '@proto.ui/core';
import { registerPrototype } from '../registry';

export type PrototypeModuleLoader = () => Promise<any>;

export function registerExactPrototype(id: string, prototype: Prototype<any, any>): void {
  if (!prototype || prototype.name !== id) {
    throw new Error(`[PrototypePreviewer] source identity mismatch for ${id}`);
  }
  registerPrototype(id, prototype);
}

/**
 * Registers multiple prototype IDs exported from a single dynamic module import.
 * Callers MUST pass a static `() => import('...')` literal so Vite/Rollup preserves
 * exact code-splitting chunks.
 */
export function modulePartLoaders<M extends Record<string, any>>(
  load: () => Promise<M>,
  parts: Readonly<Record<string, keyof M & string>>,
  exact = true
): Record<string, PrototypeModuleLoader> {
  const register = exact ? registerExactPrototype : registerPrototype;
  return Object.fromEntries(
    Object.entries(parts).map(([id, exportName]) => [
      id,
      async () => {
        const mod = await load();
        register(id, mod[exportName]);
      },
    ])
  );
}

export function protoLoader(
  id: string,
  load: () => Promise<{ default: Prototype<any, any> }>,
  exact = true
): PrototypeModuleLoader {
  const register = exact ? registerExactPrototype : registerPrototype;
  return async () => {
    const mod = await load();
    register(id, mod.default);
  };
}

const MENU_PARTS = {
  root: 'Root',
  trigger: 'Trigger',
  content: 'Content',
  item: 'Item',
  group: 'Group',
  label: 'Label',
  separator: 'Separator',
  'checkbox-item': 'CheckboxItem',
  'radio-group': 'RadioGroup',
  'radio-item': 'RadioItem',
  sub: 'Sub',
  'sub-trigger': 'SubTrigger',
  'sub-content': 'SubContent',
} as const;

type MenuPrefix = 'menubar' | 'contextMenu';
type MenuSuffix = (typeof MENU_PARTS)[keyof typeof MENU_PARTS];

export function menuLoaders<P extends MenuPrefix>(
  id: string,
  prefix: P,
  load: () => Promise<Record<`${P}${MenuSuffix}`, Prototype<any, any>>>
): Record<string, PrototypeModuleLoader> {
  const parts = Object.fromEntries(
    Object.entries(MENU_PARTS).map(([part, suffix]) => [
      `${id}-${part}`,
      `${prefix}${suffix}` as `${P}${MenuSuffix}`,
    ])
  ) as Record<string, `${P}${MenuSuffix}`>;
  return modulePartLoaders(load, parts);
}

type CollectionPrefix = 'autocomplete' | 'combobox' | 'command';

type CollectionSuffixes = {
  autocomplete: 'Textarea';
  combobox: 'Chips' | 'Chip' | 'ChipRemove';
  command: never;
};

type CollectionExport<P extends CollectionPrefix> =
  `${P}${'Group' | 'Label' | 'Separator' | CollectionSuffixes[P]}`;

export function collectionLoaders<P extends CollectionPrefix>(
  family: string,
  prefix: P,
  load: () => Promise<Record<CollectionExport<P>, Prototype<any, any>>>
): Record<string, PrototypeModuleLoader> {
  const extraParts = {
    autocomplete: { textarea: 'Textarea' },
    combobox: { chips: 'Chips', chip: 'Chip', 'chip-remove': 'ChipRemove' },
    command: {},
  } as const satisfies {
    [K in CollectionPrefix]: Readonly<Record<string, CollectionSuffixes[K]>>;
  };
  const suffixMap = {
    group: 'Group',
    label: 'Label',
    separator: 'Separator',
    ...extraParts[prefix],
  } as const;
  const parts = Object.fromEntries(
    Object.entries(suffixMap).map(([part, suffix]) => [
      `${family}-${prefix}-${part}`,
      `${prefix}${suffix}` as CollectionExport<P>,
    ])
  ) as Record<string, CollectionExport<P>>;
  return modulePartLoaders(load, parts);
}

const DROPDOWN_EXTENSION_PARTS = {
  'checkbox-item': 'dropdownCheckboxItem',
  'radio-group': 'dropdownRadioGroup',
  'radio-item': 'dropdownRadioItem',
  sub: 'dropdownSub',
  'sub-trigger': 'dropdownSubTrigger',
  'sub-content': 'dropdownSubContent',
} as const;

type DropdownExtensionExport =
  (typeof DROPDOWN_EXTENSION_PARTS)[keyof typeof DROPDOWN_EXTENSION_PARTS];

export function dropdownExtensionLoaders(
  family: string,
  load: () => Promise<Record<DropdownExtensionExport, Prototype<any, any>>>
): Record<string, PrototypeModuleLoader> {
  const parts = Object.fromEntries(
    Object.entries(DROPDOWN_EXTENSION_PARTS).map(([part, exportName]) => [
      `${family}-dropdown-${part}`,
      exportName,
    ])
  ) as Record<string, DropdownExtensionExport>;
  return modulePartLoaders(load, parts);
}
