import {
  type createContextKey,
  type ActionContext,
  type AsHook,
  type Prototype,
  type StateHandle,
  createAnatomyFamily,
  type Definition,
  createContextKey as createAuthoringKey,
  defineAsHook,
  definePrototype,
} from '@proto.ui/core/authoring';
import {
  SEARCH_GROUP_SCOPE_SPEC,
  setupGroup,
  setupLabel,
  setupSeparator,
  setupTrigger,
  setupEmpty,
  setupChips,
  setupChipRemove,
  type SearchFamily,
  type SearchGroupScopeFamily,
  SEARCH_SPEC,
  type SearchContext,
  type SearchChipContext,
} from './authoring';
import { setupSearchChip } from './chips-setup';
import { setupSearchContent } from './content-setup';
import { setupSearchItem } from './item-setup';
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

export type SearchFamilyEnv = Readonly<{
  slug: string;
  mode: SearchFamilyMode;
  inline: boolean;
  isAutocomplete: boolean;
  isCombobox: boolean;
  isCommand: boolean;
  family: SearchFamily;
  groupScopeFamily: SearchGroupScopeFamily;
  context: ReturnType<typeof createContextKey<SearchContext>>;
  chipContext: ReturnType<typeof createContextKey<SearchChipContext>>;
  nextSequence: () => number;
  invoke: (run: ActionContext, method: string, ...args: unknown[]) => unknown;
  itemsOf: (run: ActionContext) => SearchItem[];
  inputFocus: (run: ActionContext) => void;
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
type RootStates<M extends SearchFamilyMode> = {
  value: StateHandle<string>;
  inputValue: StateHandle<string>;
  open: StateHandle<boolean>;
  visibleCount: StateHandle<number>;
} & (M extends 'autocomplete'
  ? {
      completionQuery: StateHandle<string>;
      activeCompletion: StateHandle<string>;
      completionPreview: StateHandle<string>;
    }
  : M extends 'combobox'
    ? { selectedCount: StateHandle<number> }
    : { activeValue: StateHandle<string> });
type ModeItemProps<M extends SearchFamilyMode> = M extends 'autocomplete'
  ? T.AutocompleteItemProps
  : T.SearchItemProps;

export type SearchFamilyProtocol<M extends SearchFamilyMode> = {
  family: SearchFamily;
  groupScopeFamily: SearchGroupScopeFamily;
  context: ReturnType<typeof createContextKey<SearchContext>>;
  rootHook: AsHook<RootStates<M>>;
  inputHook: AsHook<ReturnType<typeof setupTextTarget>>;
  textareaHook: AsHook<ReturnType<typeof setupTextTarget>>;
  contentHook: AsHook<ReturnType<typeof setupSearchContent>>;
  itemHook: AsHook<ReturnType<typeof setupSearchItem>>;
  emptyHook: AsHook<ReturnType<typeof setupEmpty>>;
  triggerHook: AsHook<ReturnType<typeof setupTrigger>>;
  groupHook: AsHook<ReturnType<typeof setupGroup>>;
  labelHook: AsHook<{}>;
  separatorHook: AsHook<{}>;
  chipsHook: AsHook<ReturnType<typeof setupChips>>;
  chipHook: AsHook<ReturnType<typeof setupSearchChip>>;
  chipRemoveHook: AsHook<ReturnType<typeof setupChipRemove>>;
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
  family: SearchFamily;
  groupScopeFamily: SearchGroupScopeFamily;
  context: import('@proto.ui/core/authoring').ContextKey<SearchContext>;
  chipContext?: import('@proto.ui/core/authoring').ContextKey<SearchChipContext>;
};

type SearchParts<M extends SearchFamilyMode> = Omit<
  SearchFamilyProtocol<M>,
  | 'group'
  | 'groupHook'
  | 'label'
  | 'labelHook'
  | 'separator'
  | 'separatorHook'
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
  const groupScopeFamily =
    identity?.groupScopeFamily ??
    createAnatomyFamily(`base-${slug}-group-scope`, SEARCH_GROUP_SCOPE_SPEC);
  const key = identity?.context ?? createAuthoringKey<SearchContext>(`base-${slug}`);
  const chipKey =
    identity?.chipContext ?? createAuthoringKey<SearchChipContext>(`base-${slug}-chip`);

  const env: SearchFamilyEnv = Object.freeze({
    slug,
    mode,
    inline: mode === 'command',
    isAutocomplete: mode === 'autocomplete',
    isCombobox: mode === 'combobox',
    isCommand: mode === 'command',
    family,
    groupScopeFamily,
    context: key,
    chipContext: chipKey,
    nextSequence: () => ++sequence,
    invoke: (run: ActionContext, method: string, ...args: unknown[]): unknown => {
      try {
        const roots = run.anatomy.order.partsOf(family, 'root');
        const fn = roots.length ? roots.at(0).getExpose(method) : undefined;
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
    itemsOf: (run: ActionContext): SearchItem[] => {
      const items: SearchItem[] = [];
      const parts = run.anatomy.order.partsOf(family, 'item');
      for (let index = 0; index < parts.length; index++) {
        const part = parts.at(index);
        const raw = part.getExpose('__collectionItem');
        const item = typeof raw === 'function' ? raw() : raw;
        if (!item || typeof item !== 'object') continue;
        const record = item as Partial<SearchItem>;
        if (
          typeof record.id !== 'string' ||
          typeof record.value !== 'string' ||
          typeof record.text !== 'string'
        )
          continue;
        items.push({
          id: record.id,
          value: record.value,
          text: record.text,
          completion: typeof record.completion === 'string' ? record.completion : record.text,
          keywords: typeof record.keywords === 'string' ? record.keywords : '',
          disabled: !!record.disabled,
        });
      }
      return items;
    },
    inputFocus: (run: ActionContext) => {
      try {
        const inputs = run.anatomy.order.partsOf(family, 'input');
        const fn = inputs.length ? inputs.at(0).getExpose('focusSelf') : undefined;
        if (typeof fn === 'function') fn({ reason: 'programmatic' });
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (code !== 'ANATOMY_CLAIM_INVALID' && code !== 'CONTEXT_DISCONNECTED') throw error;
      }
    },
  });

  function leaf<K extends keyof SearchFamilyProtocol<M> & string>(
    name: K,
    setup: (def: Definition) => object | void,
    suffix: string = name
  ) {
    const editor = name === 'input' || name === 'textarea';
    const hook = defineAsHook({
      name: `as-${slug}-${suffix}`,
      setup: (def) => setup(def) ?? {},
      projectHandle(_captured, result) {
        const render =
          editor || name === 'separator' ? () => null : (r: { slot(): unknown }) => [r.slot()];
        return { ...result, render };
      },
    });
    const prototype = definePrototype({
      name: `base-${slug}-${suffix}`,
      setup() {
        hook();
        if (editor) return (r) => r.nativeControl();
        return name === 'separator' ? () => null : (r) => r.el('div', {}, [r.slot()]);
      },
    });
    return { [name]: prototype, [`${name}Hook`]: hook } as unknown as Pick<
      SearchFamilyProtocol<M>,
      K | (`${K}Hook` & keyof SearchFamilyProtocol<M>)
    >;
  }

  const parts: SearchParts<M> = {
    family,
    groupScopeFamily,
    context: key,
    ...leaf('root', (def) => setupSearchRoot(def, env)),
    ...leaf('input', (def) => setupTextTarget(def, env, 'single')),
    ...leaf('textarea', (def) => setupTextTarget(def, env, 'multiline')),
    ...leaf('content', (def) => setupSearchContent(def, env)),
    ...leaf('item', (def) => setupSearchItem(def, env)),
    ...leaf('chip', (def) => setupSearchChip(def, env)),
  };
  if (identity) return parts;

  return {
    ...parts,
    ...leaf('group', (def) => setupGroup(def, family, groupScopeFamily, key)),
    ...leaf('label', (def) => setupLabel(def, family, groupScopeFamily)),
    ...leaf('separator', (def) => setupSeparator(def, family)),
    ...leaf('empty', (def) => setupEmpty(def, family, key)),
    ...leaf('trigger', (def) => setupTrigger(def, family, key)),
    ...leaf('chips', (def) => setupChips(def, family, key)),
    ...leaf('chipRemove', (def) => setupChipRemove(def, family, key, chipKey), 'chip-remove'),
  };
}
