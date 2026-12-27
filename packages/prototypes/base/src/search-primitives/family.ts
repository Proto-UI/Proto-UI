import {
  createContextKey,
  defineAsHook,
  definePrototype,
  type AnatomyFamily,
  type AsHookCaller,
  type DefHandle,
  type Prototype,
  type RunHandle,
} from '@proto.ui/core';
import { createAnatomyFamily } from '@proto.ui/core/authoring';
import { SEARCH_SPEC, type SearchContext, type SearchChipContext } from './authoring';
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

export type { SearchContext, SearchChipContext } from './authoring';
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

type SearchIdentity = {
  family: AnatomyFamily;
  context: import('@proto.ui/core/authoring').ContextKey<SearchContext>;
  chipContext?: import('@proto.ui/core/authoring').ContextKey<SearchChipContext>;
};

type SearchParts<M extends SearchFamilyMode> = Omit<
  SearchFamilyProtocol<M>,
  | 'trigger'
  | 'triggerHook'
  | 'empty'
  | 'emptyHook'
  | 'chips'
  | 'chipsHook'
  | 'chipRemove'
  | 'chipRemoveHook'
>;

/** Static families supply their own leaf definitions; standalone callers get the full protocol. */
export function createSearchFamily<M extends SearchFamilyMode>(
  slug: string,
  mode: M,
  identity: SearchIdentity
): SearchParts<M>;
export function createSearchFamily<M extends SearchFamilyMode>(
  slug: string,
  mode: M
): SearchFamilyProtocol<M>;
export function createSearchFamily<M extends SearchFamilyMode>(
  slug: string,
  mode: M,
  identity?: SearchIdentity
): SearchFamilyProtocol<M> | SearchParts<M> {
  const family = identity?.family ?? createAnatomyFamily(`base-${slug}`, SEARCH_SPEC);
  /** Naming and local-item scopes: Group owns local Labels and immediate Items; Root is an isolation barrier. */
  const groupScopeFamily = createAnatomyFamily(`base-${slug}-group-scope`, {
    roles: {
      root: {},
      label: {},
      item: {},
    },
    cardinality: {
      root: { min: 1, max: 1 },
      label: { min: 0, max: 1 },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'label' },
      { kind: 'contains', parent: 'root', child: 'item' },
    ],
  });
  const context = identity
    ? (identity.context as unknown as SearchFamilyEnv['context'])
    : createContextKey<SearchContext>(`base-${slug}`);
  const chipContext = identity?.chipContext
    ? (identity.chipContext as unknown as SearchFamilyEnv['chipContext'])
    : createContextKey<SearchChipContext>(`base-${slug}-chip`);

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
  const setupChip = (def: DefHandle<T.ComboboxChipProps, T.ComboboxChipExposes>) =>
    setupSearchChip(def, env);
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
  const chipHook = defineAsHook<
    T.ComboboxChipProps,
    T.ComboboxChipExposes,
    T.ComboboxChipAsHookContract
  >({ name: `as-${slug}-chip`, setup: setupChip });
  const parts: SearchParts<M> = {
    family,
    groupScopeFamily,
    context,
    rootHook,
    inputHook,
    textareaHook,
    contentHook,
    itemHook,
    groupHook,
    labelHook,
    separatorHook,
    chipHook,
    root: definePrototype<ModeRootProps<M>, ModeRootExposes<M>>({
      rootSurface: { 'resolution': { 'kind': 'host' }, 'layout': { 'kind': 'neutral' } },
      name: `base-${slug}-root`,
      setup: setupRoot as any,
    }),
    input: definePrototype<T.SearchInputProps, T.SearchInputExposes>({
      rootSurface: {
        'resolution': { 'kind': 'declared', 'tag': 'input' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'inline-block',
            'vue3': 'inline-block',
            'vue2': 'inline-block',
            'web-components': 'inline-block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-input`,
      modules: inputHook.modules,
      setup: setupInput,
    }),
    textarea: definePrototype<T.AutocompleteTextareaProps, T.AutocompleteTextareaExposes>({
      rootSurface: {
        'resolution': { 'kind': 'declared', 'tag': 'textarea' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'inline-block',
            'vue3': 'inline-block',
            'vue2': 'inline-block',
            'web-components': 'inline-block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-textarea`,
      modules: textareaHook.modules,
      setup: setupTextarea,
    }),
    content: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-content`,
      setup: setupContent,
    }),
    item: definePrototype<ModeItemProps<M>, T.SearchItemExposes>({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-item`,
      setup: setupItem as any,
    }),
    group: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-group`,
      setup: setupGroup,
    }),
    label: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-label`,
      setup: setupLabel,
    }),
    separator: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-separator`,
      setup: setupSeparator,
    }),
    chip: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-chip`,
      setup: setupChip,
    }),
  };
  if (identity) return parts;

  const setupChips = (def: DefHandle<T.ComboboxChipsProps, T.ComboboxChipsExposes>) =>
    setupSearchChips(def, env);
  const setupChipRemove = (
    def: DefHandle<T.ComboboxChipRemoveProps, T.ComboboxChipRemoveExposes>
  ) => setupSearchChipRemove(def, env);
  const setupEmpty = (def: DefHandle<T.SearchEmptyProps, T.SearchEmptyExposes>) =>
    setupSearchEmpty(def, env);
  const setupTrigger = (def: DefHandle<T.SearchTriggerProps, T.SearchTriggerExposes>) =>
    setupSearchTrigger(def, env);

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
  const chipsHook = defineAsHook<
    T.ComboboxChipsProps,
    T.ComboboxChipsExposes,
    T.ComboboxChipsAsHookContract
  >({ name: `as-${slug}-chips`, setup: setupChips });
  const chipRemoveHook = defineAsHook<
    T.ComboboxChipRemoveProps,
    T.ComboboxChipRemoveExposes,
    T.ComboboxChipRemoveAsHookContract
  >({ name: `as-${slug}-chip-remove`, setup: setupChipRemove });

  return {
    ...parts,
    emptyHook,
    triggerHook,
    chipsHook,
    chipRemoveHook,
    empty: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-empty`,
      setup: setupEmpty,
    }),
    trigger: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-trigger`,
      setup: setupTrigger,
    }),
    chips: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-chips`,
      setup: setupChips,
    }),
    chipRemove: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-chip-remove`,
      setup: setupChipRemove,
    }),
  };
}
