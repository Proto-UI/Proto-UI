import {
  createAnatomyFamily,
  createContextKey,
  defineAsHook,
  definePrototype,
  type AnatomyFamily,
  type AsHookCaller,
  type DefHandle,
  type Prototype,
  type RunHandle,
} from '@proto.ui/core';
import { declareTextControl } from '@proto.ui/module-text-control';
import { setupSearchChip, setupSearchChipRemove, setupSearchChips } from './chips-setup';
import { setupSearchContent } from './content-setup';
import { setupSearchItem } from './item-setup';
import {
  setupSearchEmpty,
  setupSearchGroup,
  setupSearchLabel,
  setupSearchSeparator,
  setupSearchTrigger,
} from './parts-setup';
import { setupSearchRoot } from './root-setup';
import { setupTextTarget } from './text-target-setup';
import type * as T from './types';

export {
  applyCompletionText,
  resolveCompletionTarget,
  type ResolvedCompletionTarget,
} from './completion';

export type SearchContext = {
  id: string;
  value: string;
  values: string[];
  multiple: boolean;
  query: string;
  displayQuery: string;
  activeToken: string;
  open: boolean;
  disabled: boolean;
  readOnly: boolean;
  active: string;
  activeValue: string;
  visible: string[];
  visibleGroups: string[];
  label: string;
  completionMode: T.SearchCompletionMode;
  completionTarget: T.SearchCompletionTarget;
};
export type SearchChipContext = {
  value: string;
  disabled: boolean;
};
export type SearchItem = {
  id: string;
  value: string;
  text: string;
  completion: string;
  keywords: string;
  disabled: boolean;
};

export type SearchFamilyMode = 'autocomplete' | 'combobox' | 'command';
export type AllSearchRootProps = T.AutocompleteRootProps & T.ComboboxRootProps & T.CommandRootProps;

export type SearchFamilyEnv = Readonly<{
  slug: string;
  mode: SearchFamilyMode;
  inline: boolean;
  isAutocomplete: boolean;
  isCombobox: boolean;
  isCommand: boolean;
  family: AnatomyFamily;
  groupScopeFamily: AnatomyFamily;
  context: ReturnType<typeof createContextKey<SearchContext>>;
  chipContext: ReturnType<typeof createContextKey<SearchChipContext>>;
  nextSequence: () => number;
  invoke: (run: RunHandle<any>, method: string, ...args: unknown[]) => any;
  itemsOf: (run: RunHandle<any>) => SearchItem[];
  inputFocus: (run: RunHandle<any>) => void;
}>;

type ModeRootProps<M extends SearchFamilyMode> = M extends 'autocomplete'
  ? T.AutocompleteRootProps
  : M extends 'combobox'
    ? T.ComboboxRootProps
    : T.CommandRootProps;
type ModeRootExposes<M extends SearchFamilyMode> = M extends 'autocomplete'
  ? T.AutocompleteRootExposes
  : M extends 'combobox'
    ? T.ComboboxRootExposes
    : T.CommandRootExposes;
type ModeRootContract<M extends SearchFamilyMode> = M extends 'autocomplete'
  ? T.AutocompleteRootAsHookContract
  : M extends 'combobox'
    ? T.ComboboxRootAsHookContract
    : T.CommandRootAsHookContract;
type ModeItemProps<M extends SearchFamilyMode> = M extends 'autocomplete'
  ? T.AutocompleteItemProps
  : T.SearchItemProps;

export type SearchFamilyProtocol<M extends SearchFamilyMode> = {
  family: AnatomyFamily;
  groupScopeFamily: AnatomyFamily;
  context: ReturnType<typeof createContextKey<SearchContext>>;
  rootHook: AsHookCaller<ModeRootProps<M>, ModeRootExposes<M>, ModeRootContract<M>>;
  inputHook: AsHookCaller<T.SearchInputProps, T.SearchInputExposes, T.SearchInputAsHookContract>;
  textareaHook: AsHookCaller<
    T.AutocompleteTextareaProps,
    T.AutocompleteTextareaExposes,
    T.AutocompleteTextareaAsHookContract
  >;
  contentHook: AsHookCaller<
    T.SearchContentProps,
    T.SearchContentExposes,
    T.SearchContentAsHookContract
  >;
  itemHook: AsHookCaller<ModeItemProps<M>, T.SearchItemExposes, T.SearchItemAsHookContract>;
  emptyHook: AsHookCaller<T.SearchEmptyProps, T.SearchEmptyExposes, T.SearchEmptyAsHookContract>;
  triggerHook: AsHookCaller<
    T.SearchTriggerProps,
    T.SearchTriggerExposes,
    T.SearchTriggerAsHookContract
  >;
  groupHook: AsHookCaller<T.SearchGroupProps, T.SearchGroupExposes, T.SearchGroupAsHookContract>;
  labelHook: AsHookCaller<T.SearchLabelProps, T.SearchLabelExposes, T.SearchLabelAsHookContract>;
  separatorHook: AsHookCaller<
    T.SearchSeparatorProps,
    T.SearchSeparatorExposes,
    T.SearchSeparatorAsHookContract
  >;
  chipsHook: AsHookCaller<
    T.ComboboxChipsProps,
    T.ComboboxChipsExposes,
    T.ComboboxChipsAsHookContract
  >;
  chipHook: AsHookCaller<T.ComboboxChipProps, T.ComboboxChipExposes, T.ComboboxChipAsHookContract>;
  chipRemoveHook: AsHookCaller<
    T.ComboboxChipRemoveProps,
    T.ComboboxChipRemoveExposes,
    T.ComboboxChipRemoveAsHookContract
  >;
  root: Prototype<ModeRootProps<M>, ModeRootExposes<M>>;
  input: Prototype<T.SearchInputProps, T.SearchInputExposes>;
  textarea: Prototype<T.AutocompleteTextareaProps, T.AutocompleteTextareaExposes>;
  content: Prototype<T.SearchContentProps, T.SearchContentExposes>;
  item: Prototype<ModeItemProps<M>, T.SearchItemExposes>;
  empty: Prototype<T.SearchEmptyProps, T.SearchEmptyExposes>;
  trigger: Prototype<T.SearchTriggerProps, T.SearchTriggerExposes>;
  group: Prototype<T.SearchGroupProps, T.SearchGroupExposes>;
  label: Prototype<T.SearchLabelProps, T.SearchLabelExposes>;
  separator: Prototype<T.SearchSeparatorProps, T.SearchSeparatorExposes>;
  chips: Prototype<T.ComboboxChipsProps, T.ComboboxChipsExposes>;
  chip: Prototype<T.ComboboxChipProps, T.ComboboxChipExposes>;
  chipRemove: Prototype<T.ComboboxChipRemoveProps, T.ComboboxChipRemoveExposes>;
};

let sequence = 0;

/** Shared collection algorithm; every consumer owns a distinct anatomy, context and prototype identity. */
export function createSearchFamily<M extends SearchFamilyMode>(
  slug: string,
  mode: M
): SearchFamilyProtocol<M> {
  const family = createAnatomyFamily(`base-${slug}`, {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      input: { cardinality: { min: 1, max: 1 } },
      trigger: { cardinality: { min: 0, max: 1 } },
      content: { cardinality: { min: 1, max: 1 } },
      group: { cardinality: { min: 0, max: '*' } },
      label: { cardinality: { min: 0, max: '*' } },
      separator: { cardinality: { min: 0, max: '*' } },
      item: { cardinality: { min: 0, max: '*' } },
      empty: { cardinality: { min: 0, max: 1 } },
      chips: { cardinality: { min: 0, max: 1 } },
      chip: { cardinality: { min: 0, max: '*' } },
      chipRemove: { cardinality: { min: 0, max: '*' } },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'input' },
      { kind: 'contains', parent: 'root', child: 'trigger' },
      { kind: 'contains', parent: 'root', child: 'content' },
      { kind: 'contains', parent: 'root', child: 'chips' },
      { kind: 'contains', parent: 'chips', child: 'chip' },
      { kind: 'contains', parent: 'chip', child: 'chipRemove' },
      { kind: 'contains', parent: 'content', child: 'group' },
      { kind: 'contains', parent: 'group', child: 'label' },
      { kind: 'contains', parent: 'content', child: 'separator' },
      { kind: 'contains', parent: 'content', child: 'item' },
      { kind: 'contains', parent: 'content', child: 'empty' },
    ],
  });
  /** Naming and local-item scopes: Group owns local Labels and immediate Items; Root is an isolation barrier. */
  const groupScopeFamily = createAnatomyFamily(`base-${slug}-group-scope`, {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      label: { cardinality: { min: 0, max: 1 } },
      item: { cardinality: { min: 0, max: '*' } },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'label' },
      { kind: 'contains', parent: 'root', child: 'item' },
    ],
  });
  const context = createContextKey<SearchContext>(`base-${slug}`);
  const chipContext = createContextKey<SearchChipContext>(`base-${slug}-chip`);

  const env: SearchFamilyEnv = Object.freeze({
    slug,
    mode,
    inline: mode === 'command',
    isAutocomplete: mode === 'autocomplete',
    isCombobox: mode === 'combobox',
    isCommand: mode === 'command',
    family,
    groupScopeFamily,
    context,
    chipContext,
    nextSequence: () => ++sequence,
    invoke: (run: RunHandle<any>, method: string, ...args: unknown[]): any => {
      try {
        const fn = run.anatomy.partsOf(family, 'root')[0]?.getExpose(method);
        return typeof fn === 'function' ? fn(...args) : undefined;
      } catch (error) {
        if (
          ['CONTEXT_DISCONNECTED', 'ANATOMY_CLAIM_INVALID'].includes(
            (error as { code?: string }).code ?? ''
          )
        )
          return undefined;
        throw error;
      }
    },
    itemsOf: (run: RunHandle<any>): SearchItem[] =>
      run.anatomy.order.partsOf(family, 'item').flatMap((p) => {
        const raw = p.getExpose('__collectionItem');
        const item = typeof raw === 'function' ? raw() : raw;
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as SearchItem).id === 'string' &&
          typeof (item as SearchItem).value === 'string' &&
          typeof (item as SearchItem).text === 'string'
        ) {
          const record = item as Partial<SearchItem> & Pick<SearchItem, 'id' | 'value' | 'text'>;
          return [
            {
              id: record.id,
              value: record.value,
              text: record.text,
              completion: typeof record.completion === 'string' ? record.completion : record.text,
              keywords: typeof record.keywords === 'string' ? record.keywords : '',
              disabled: !!record.disabled,
            },
          ];
        }
        return [];
      }),
    inputFocus: (run: RunHandle<any>) => {
      try {
        const fn = run.anatomy.partsOf(family, 'input')[0]?.getExpose('focusSelf');
        if (typeof fn === 'function') fn({ reason: 'programmatic' });
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (code !== 'ANATOMY_CLAIM_INVALID' && code !== 'CONTEXT_DISCONNECTED') throw error;
      }
    },
  });

  const setupRoot = (def: DefHandle<AllSearchRootProps, any>) => setupSearchRoot(def, env);
  const setupInput = (def: DefHandle<T.SearchInputProps, T.SearchInputExposes>) =>
    setupTextTarget(def, env, 'single');
  const setupTextarea = (
    def: DefHandle<T.AutocompleteTextareaProps, T.AutocompleteTextareaExposes>
  ) => setupTextTarget(def, env, 'multiline');
  const setupContent = (def: DefHandle<T.SearchContentProps, T.SearchContentExposes>) =>
    setupSearchContent(def, env);
  const setupItem = (def: DefHandle<T.AutocompleteItemProps, T.SearchItemExposes>) =>
    setupSearchItem(def, env);
  const setupGroup = (def: DefHandle<T.SearchGroupProps, T.SearchGroupExposes>) =>
    setupSearchGroup(def, env);
  const setupLabel = (def: DefHandle<T.SearchLabelProps, T.SearchLabelExposes>) =>
    setupSearchLabel(def, env);
  const setupSeparator = (def: DefHandle<T.SearchSeparatorProps, T.SearchSeparatorExposes>) =>
    setupSearchSeparator(def, env);
  const setupChips = (def: DefHandle<T.ComboboxChipsProps, T.ComboboxChipsExposes>) =>
    setupSearchChips(def, env);
  const setupChip = (def: DefHandle<T.ComboboxChipProps, T.ComboboxChipExposes>) =>
    setupSearchChip(def, env);
  const setupChipRemove = (
    def: DefHandle<T.ComboboxChipRemoveProps, T.ComboboxChipRemoveExposes>
  ) => setupSearchChipRemove(def, env);
  const setupEmpty = (def: DefHandle<T.SearchEmptyProps, T.SearchEmptyExposes>) =>
    setupSearchEmpty(def, env);
  const setupTrigger = (def: DefHandle<T.SearchTriggerProps, T.SearchTriggerExposes>) =>
    setupSearchTrigger(def, env);

  const rootHook = defineAsHook<ModeRootProps<M>, ModeRootExposes<M>, ModeRootContract<M>>({
    name: `as-${slug}-root`,
    setup: setupRoot as any,
  });
  const inputHook = defineAsHook<
    T.SearchInputProps,
    T.SearchInputExposes,
    T.SearchInputAsHookContract
  >({
    name: `as-${slug}-input`,
    modules: [declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' })],
    setup: setupInput,
  });
  const textareaHook = defineAsHook<
    T.AutocompleteTextareaProps,
    T.AutocompleteTextareaExposes,
    T.AutocompleteTextareaAsHookContract
  >({
    name: `as-${slug}-textarea`,
    modules: [declareTextControl({ content: 'plain-text', lineMode: 'multiline', engine: 'host' })],
    setup: setupTextarea,
  });
  const contentHook = defineAsHook<
    T.SearchContentProps,
    T.SearchContentExposes,
    T.SearchContentAsHookContract
  >({ name: `as-${slug}-content`, setup: setupContent });
  const itemHook = defineAsHook<ModeItemProps<M>, T.SearchItemExposes, T.SearchItemAsHookContract>({
    name: `as-${slug}-item`,
    setup: setupItem as any,
  });
  const emptyHook = defineAsHook<
    T.SearchEmptyProps,
    T.SearchEmptyExposes,
    T.SearchEmptyAsHookContract
  >({ name: `as-${slug}-empty`, setup: setupEmpty });
  const triggerHook = defineAsHook<
    T.SearchTriggerProps,
    T.SearchTriggerExposes,
    T.SearchTriggerAsHookContract
  >({ name: `as-${slug}-trigger`, setup: setupTrigger });
  const groupHook = defineAsHook<
    T.SearchGroupProps,
    T.SearchGroupExposes,
    T.SearchGroupAsHookContract
  >({ name: `as-${slug}-group`, setup: setupGroup });
  const labelHook = defineAsHook<
    T.SearchLabelProps,
    T.SearchLabelExposes,
    T.SearchLabelAsHookContract
  >({ name: `as-${slug}-label`, setup: setupLabel });
  const separatorHook = defineAsHook<
    T.SearchSeparatorProps,
    T.SearchSeparatorExposes,
    T.SearchSeparatorAsHookContract
  >({ name: `as-${slug}-separator`, setup: setupSeparator });
  const chipsHook = defineAsHook<
    T.ComboboxChipsProps,
    T.ComboboxChipsExposes,
    T.ComboboxChipsAsHookContract
  >({ name: `as-${slug}-chips`, setup: setupChips });
  const chipHook = defineAsHook<
    T.ComboboxChipProps,
    T.ComboboxChipExposes,
    T.ComboboxChipAsHookContract
  >({ name: `as-${slug}-chip`, setup: setupChip });
  const chipRemoveHook = defineAsHook<
    T.ComboboxChipRemoveProps,
    T.ComboboxChipRemoveExposes,
    T.ComboboxChipRemoveAsHookContract
  >({ name: `as-${slug}-chip-remove`, setup: setupChipRemove });

  return {
    family,
    groupScopeFamily,
    context,
    rootHook,
    inputHook,
    textareaHook,
    contentHook,
    itemHook,
    emptyHook,
    triggerHook,
    groupHook,
    labelHook,
    separatorHook,
    chipsHook,
    chipHook,
    chipRemoveHook,
    root: definePrototype<ModeRootProps<M>, ModeRootExposes<M>>({
      name: `base-${slug}-root`,
      setup: setupRoot as any,
    }),
    input: definePrototype<T.SearchInputProps, T.SearchInputExposes>({
      name: `base-${slug}-input`,
      modules: inputHook.modules,
      setup: setupInput,
    }),
    textarea: definePrototype<T.AutocompleteTextareaProps, T.AutocompleteTextareaExposes>({
      name: `base-${slug}-textarea`,
      modules: textareaHook.modules,
      setup: setupTextarea,
    }),
    content: definePrototype({ name: `base-${slug}-content`, setup: setupContent }),
    item: definePrototype<ModeItemProps<M>, T.SearchItemExposes>({
      name: `base-${slug}-item`,
      setup: setupItem as any,
    }),
    empty: definePrototype({ name: `base-${slug}-empty`, setup: setupEmpty }),
    trigger: definePrototype({ name: `base-${slug}-trigger`, setup: setupTrigger }),
    group: definePrototype({ name: `base-${slug}-group`, setup: setupGroup }),
    label: definePrototype({ name: `base-${slug}-label`, setup: setupLabel }),
    separator: definePrototype({ name: `base-${slug}-separator`, setup: setupSeparator }),
    chips: definePrototype({ name: `base-${slug}-chips`, setup: setupChips }),
    chip: definePrototype({ name: `base-${slug}-chip`, setup: setupChip }),
    chipRemove: definePrototype({ name: `base-${slug}-chip-remove`, setup: setupChipRemove }),
  };
}
