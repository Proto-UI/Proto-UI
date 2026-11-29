import {
  createAnatomyFamily,
  createContextKey,
  defineAsHook,
  definePrototype,
  tw,
  type AsHookCaller,
  type AnatomyFamily,
  type DefHandle,
  type Prototype,
  type RenderFn,
  type RunHandle,
  type TextControlSelection,
} from '@proto.ui/core';
import {
  asAccessible,
  asBoundary,
  asCollection,
  asCollectionItem,
  asFocusable,
  asOverlay,
  asScrollSurface,
  asTextControl,
  asTrigger,
} from '@proto.ui/hooks';
import { declareTextControl } from '@proto.ui/module-text-control';
import { asTransition } from '../tools';
import type * as T from './types';

type SearchContext = {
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
type SearchChipContext = {
  value: string;
  disabled: boolean;
};
type Item = {
  id: string;
  value: string;
  text: string;
  completion: string;
  keywords: string;
  disabled: boolean;
};
export type ResolvedCompletionTarget = Readonly<{
  active: boolean;
  start: number;
  end: number;
  query: string;
}>;

let sequence = 0;
const fold = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const normalizeSelectedValues = (input: unknown): string[] => {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item === 'string' && item && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
};

function isDelimiterChar(ch: string, delimiter: string): boolean {
  if (ch === '\n' || ch === '\r') return true;
  if (!delimiter || delimiter === ' ') return /\s/.test(ch);
  return delimiter.includes(ch);
}

/** Resolve the active completion target span inside the canonical input string. */
export function resolveCompletionTarget(
  text: string,
  caretOffset: number | null | undefined,
  target: T.SearchCompletionTarget = 'input',
  delimiter = ' ',
  prefix = ''
): ResolvedCompletionTarget {
  if (target !== 'token') {
    return { active: true, start: 0, end: text.length, query: text };
  }
  const caret =
    typeof caretOffset === 'number' && Number.isInteger(caretOffset)
      ? Math.max(0, Math.min(text.length, caretOffset))
      : text.length;
  let start = caret;
  while (start > 0 && !isDelimiterChar(text[start - 1], delimiter)) start--;
  let end = caret;
  while (end < text.length && !isDelimiterChar(text[end], delimiter)) end++;
  if (delimiter && delimiter !== ' ') {
    while (start < caret && (text[start] === ' ' || text[start] === '\t')) start++;
  }
  const token = text.slice(start, end);
  if (prefix) {
    if (!token.startsWith(prefix) || caret < start + prefix.length) {
      return { active: false, start: caret, end: caret, query: '' };
    }
    return { active: true, start, end, query: token.slice(prefix.length) };
  }
  return { active: true, start, end, query: token };
}

export function applyCompletionText(
  text: string,
  span: ResolvedCompletionTarget,
  completionText: string
): string {
  return text.slice(0, span.start) + completionText + text.slice(span.end);
}

type SearchFamilyMode = 'autocomplete' | 'combobox' | 'command';
type AllSearchRootProps = T.AutocompleteRootProps & T.ComboboxRootProps & T.CommandRootProps;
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

/** Shared collection algorithm; every consumer owns a distinct anatomy, context and prototype identity. */
export function createSearchFamily<M extends SearchFamilyMode>(
  slug: string,
  mode: M
): SearchFamilyProtocol<M> {
  const inline = mode === 'command';
  const isAutocomplete = mode === 'autocomplete';
  const isCombobox = mode === 'combobox';
  const isCommand = mode === 'command';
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

  const invoke = (run: RunHandle<any>, method: string, ...args: unknown[]): any => {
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
  };
  const itemsOf = (run: RunHandle<any>): Item[] =>
    run.anatomy.order.partsOf(family, 'item').flatMap((p) => {
      const raw = p.getExpose('__collectionItem');
      const item = typeof raw === 'function' ? raw() : raw;
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as Item).id === 'string' &&
        typeof (item as Item).value === 'string' &&
        typeof (item as Item).text === 'string'
      ) {
        const record = item as Partial<Item> & Pick<Item, 'id' | 'value' | 'text'>;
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
    });
  const inputFocus = (run: RunHandle<any>) => {
    const fn = run.anatomy.partsOf(family, 'input')[0]?.getExpose('focusSelf');
    if (typeof fn === 'function') fn({ reason: 'programmatic' });
  };

  function rootSetup(def: DefHandle<AllSearchRootProps, any>) {
    def.anatomy.claim(family, { role: 'root' });
    // Isolation barrier: a nested Root never lends orphan Labels or nested Items outward.
    def.anatomy.claim(groupScopeFamily, { role: 'root' });
    asCollection().configure({ family, itemRole: 'item' });
    const propSchema: Record<string, any> = {
      value: { type: 'string', empty: 'fallback' },
      defaultValue: { type: 'string', empty: 'fallback' },
      inputValue: { type: 'string', empty: 'fallback' },
      defaultInputValue: { type: 'string', empty: 'fallback' },
      open: { type: 'boolean', empty: 'fallback' },
      defaultOpen: { type: 'boolean', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
      readOnly: { type: 'boolean', empty: 'fallback' },
      filter: { type: 'boolean', empty: 'fallback' },
      loop: { type: 'boolean', empty: 'fallback' },
      a11yLabel: { type: 'string', empty: 'fallback' },
    };
    const propDefaults: Record<string, any> = {
      defaultValue: '',
      defaultInputValue: '',
      defaultOpen: inline,
      disabled: false,
      readOnly: false,
      filter: true,
      loop: true,
      a11yLabel: '',
    };
    if (isAutocomplete) {
      propSchema.completionMode = {
        type: 'enum',
        empty: 'fallback',
        options: ['list', 'inline', 'both', 'none'],
      };
      propSchema.completionTarget = {
        type: 'enum',
        empty: 'fallback',
        options: ['input', 'token'],
      };
      propSchema.completionDelimiter = { type: 'string', empty: 'fallback' };
      propSchema.completionPrefix = { type: 'string', empty: 'fallback' };
      propDefaults.completionMode = 'list';
      propDefaults.completionTarget = 'input';
      propDefaults.completionDelimiter = ' ';
      propDefaults.completionPrefix = '';
    }
    if (isCombobox) {
      propSchema.multiple = { type: 'boolean', empty: 'fallback' };
      propSchema.values = { type: 'object', empty: 'fallback' };
      propSchema.defaultValues = { type: 'object', empty: 'fallback' };
      propDefaults.multiple = false;
      propDefaults.defaultValues = [];
    }
    if (isCommand) {
      propSchema.activeValue = { type: 'string', empty: 'fallback' };
      propSchema.defaultActiveValue = { type: 'string', empty: 'fallback' };
      propDefaults.defaultActiveValue = '';
    }
    def.props.define(propSchema);
    def.props.setDefaults(propDefaults);
    const value = def.state.string('value', ''),
      query = def.state.string('inputValue', ''),
      open = def.state.bool('open', inline),
      count = def.state.numberDiscrete('visibleCount', 0);
    def.expose.state('value', value);
    def.expose.state('inputValue', query);
    def.expose.state('open', open);
    def.expose.state('visibleCount', count);
    const completionQueryState = isAutocomplete ? def.state.string('completionQuery', '') : null;
    const activeCompletionState = isAutocomplete ? def.state.string('activeCompletion', '') : null;
    const completionPreviewState = isAutocomplete
      ? def.state.string('completionPreview', '')
      : null;
    if (completionQueryState && activeCompletionState && completionPreviewState) {
      def.expose.state('completionQuery', completionQueryState);
      def.expose.state('activeCompletion', activeCompletionState);
      def.expose.state('completionPreview', completionPreviewState);
    }
    const selectedCountState = isCombobox ? def.state.numberDiscrete('selectedCount', 0) : null;
    if (selectedCountState) {
      def.expose.state('selectedCount', selectedCountState);
      def.expose.event('valuesChange', { payload: 'json' });
    }
    const activeValueState = isCommand ? def.state.string('activeValue', '') : null;
    if (activeValueState) {
      def.expose.state('activeValue', activeValueState);
      def.expose.event('activeValueChange', { payload: 'json' });
    }
    for (const event of ['valueChange', 'inputValueChange', 'openChange', 'execute'] as const)
      def.expose.event(event, { payload: 'json' });

    const id = `pui-${slug}-${++sequence}`;
    let active = '';
    let pendingInitialActiveValue = '';
    let selectedValues: string[] = [];
    let previewing = false;
    let caretOffset: number | null = null;
    let queryEdited = false;
    let currentRun: RunHandle<AllSearchRootProps> | null = null;
    let viewEpoch = 0;
    let selectionSequence = 0;
    let navigationSequence = 0;
    let ownerQuerySequence = 0;
    let publicationSequence = 0;
    let published: SearchContext = {
      id,
      value: '',
      values: [],
      multiple: false,
      query: '',
      displayQuery: '',
      activeToken: '',
      open: inline,
      disabled: false,
      readOnly: false,
      active: '',
      activeValue: '',
      visible: [],
      visibleGroups: [],
      label: '',
      completionMode: 'list',
      completionTarget: 'input',
    };
    def.context.provide(context, published);

    const resolveSpan = (
      run: RunHandle<AllSearchRootProps>,
      sourceText = query.get()
    ): ResolvedCompletionTarget => {
      if (!isAutocomplete) {
        return { active: true, start: 0, end: sourceText.length, query: sourceText };
      }
      const p = run.props.get();
      return resolveCompletionTarget(
        sourceText,
        caretOffset,
        p.completionTarget ?? 'input',
        p.completionDelimiter ?? ' ',
        p.completionPrefix ?? ''
      );
    };

    const visibleItems = (run: RunHandle<AllSearchRootProps>) => {
      const span = resolveSpan(run);
      if (!span.active) return [];
      const q = fold(span.query.trim());
      return itemsOf(run).filter((i) => {
        if (!run.props.get().filter || !q) return true;
        const haystack = isAutocomplete
          ? `${i.text} ${i.keywords} ${i.completion}`
          : `${i.text} ${i.keywords}`;
        return fold(haystack).includes(q);
      });
    };

    const publish = (run: RunHandle<AllSearchRootProps>) => {
      const epoch = viewEpoch;
      const publication = ++publicationSequence;
      const navigation = navigationSequence;
      const ownerQuery = ownerQuerySequence;
      const current = () =>
        currentRun === run &&
        viewEpoch === epoch &&
        publicationSequence === publication &&
        navigationSequence === navigation &&
        ownerQuerySequence === ownerQuery;
      const initialProps = run.props.get();
      if (
        !queryEdited &&
        !run.props.isProvided('inputValue') &&
        !run.props.isProvided('defaultInputValue') &&
        !(isCombobox && initialProps.multiple) &&
        value.get()
      ) {
        const initial = itemsOf(run).find((i) => i.value === value.get());
        if (!current()) return;
        if (initial) {
          query.set(
            isAutocomplete ? initial.completion : initial.text,
            'reason: search initial label'
          );
        }
      }
      if (!current()) return;
      const p = run.props.get();
      const span = resolveSpan(run);
      const items = visibleItems(run);
      if (!current()) return;
      if (isCommand && run.props.isProvided('activeValue')) {
        const ownerActive = p.activeValue ?? '';
        active = ownerActive
          ? (items.find((i) => i.value === ownerActive && !i.disabled)?.id ?? '')
          : '';
        if (!active) previewing = false;
      } else if (isCommand && pendingInitialActiveValue) {
        const matched = items.find((i) => i.value === pendingInitialActiveValue && !i.disabled);
        if (matched) {
          active = matched.id;
          pendingInitialActiveValue = '';
        } else if (!items.some((i) => i.id === active && !i.disabled)) {
          active = items.find((i) => !i.disabled)?.id ?? '';
        }
      } else if (!items.some((i) => i.id === active && !i.disabled)) {
        active = inline ? (items.find((i) => !i.disabled)?.id ?? '') : '';
        if (!active) previewing = false;
      }
      count.set(items.length, 'reason: search filtered count');
      if (!current()) return;
      const multiple = isCombobox && !!p.multiple;
      const currentValues = multiple ? selectedValues : value.get() ? [value.get()] : [];
      if (selectedCountState) {
        selectedCountState.set(currentValues.length, 'reason: combobox selected count');
        if (!current()) return;
      }
      const completionMode: T.SearchCompletionMode = isAutocomplete
        ? (p.completionMode ?? 'list')
        : 'list';
      const completionTarget: T.SearchCompletionTarget = isAutocomplete
        ? (p.completionTarget ?? 'input')
        : 'input';
      const activeItem = open.get() ? items.find((i) => i.id === active && !i.disabled) : undefined;
      const resolvedActiveValue = activeItem ? activeItem.value : '';
      if (activeValueState) {
        activeValueState.set(resolvedActiveValue, 'reason: command active value');
        if (!current()) return;
      }
      const activeCompletion = activeItem ? activeItem.completion : '';
      const completionPreview =
        activeItem && span.active ? applyCompletionText(query.get(), span, activeCompletion) : '';
      if (completionQueryState && activeCompletionState && completionPreviewState) {
        completionQueryState.set(
          span.active ? span.query : '',
          'reason: autocomplete target query'
        );
        if (!current()) return;
        activeCompletionState.set(activeCompletion, 'reason: autocomplete active completion');
        if (!current()) return;
        completionPreviewState.set(completionPreview, 'reason: autocomplete completion preview');
        if (!current()) return;
      }
      const controlledInput = run.props.isProvided('inputValue');
      const inlinePreviewAllowed =
        isAutocomplete &&
        (completionMode === 'inline' || completionMode === 'both') &&
        previewing &&
        open.get() &&
        !controlledInput &&
        !!completionPreview;
      const groupParts = run.anatomy.partsOf(family, 'group');
      const visibleGroups: string[] = [];
      if (groupParts.length > 0 && items.length > 0) {
        const visibleItemIds = new Set(items.map((i) => i.id));
        for (const groupPart of groupParts) {
          const getGroupId = groupPart.getExpose('__groupId');
          const gid = typeof getGroupId === 'function' ? getGroupId() : undefined;
          if (typeof gid !== 'string' || !gid) continue;
          const hasVisibleItem = run.anatomy
            .descendantsOf(family, groupPart, 'item')
            .some((itemPart) => {
              const getItemId = itemPart.getExpose('__searchItemId');
              const itemId = typeof getItemId === 'function' ? getItemId() : undefined;
              return typeof itemId === 'string' && visibleItemIds.has(itemId);
            });
          if (hasVisibleItem) visibleGroups.push(gid);
        }
      }
      const next: SearchContext = {
        id,
        value: value.get(),
        values: [...currentValues],
        multiple,
        query: query.get(),
        displayQuery: inlinePreviewAllowed ? completionPreview : query.get(),
        activeToken: span.active ? query.get().slice(span.start, span.end) : '',
        open: open.get(),
        disabled: !!p.disabled,
        readOnly: !!p.readOnly,
        active,
        activeValue: resolvedActiveValue,
        visible: items.map((i) => i.id),
        visibleGroups,
        label: p.a11yLabel ?? '',
        completionMode,
        completionTarget,
      };
      if (JSON.stringify(next) === JSON.stringify(published)) return;
      published = next;
      run.context.update(context, next);
    };

    const requestOpen = (next: boolean, reason: string) => {
      const run = currentRun;
      if (
        !run ||
        inline ||
        run.props.get().disabled ||
        run.props.get().readOnly ||
        next === open.get()
      )
        return;
      const epoch = viewEpoch;
      if (!run.props.isProvided('open')) open.set(next, 'reason: search open request');
      if (currentRun !== run || viewEpoch !== epoch) return;
      if (!next) {
        active = '';
        previewing = false;
      }
      publish(run);
      if (currentRun !== run || viewEpoch !== epoch) return;
      run.expose.emit('openChange', { open: next, reason });
    };

    const requestQuery = (
      next: string,
      composing = false,
      selection?: TextControlSelection | null
    ) => {
      const run = currentRun;
      if (!run || run.props.get().disabled || run.props.get().readOnly) return;
      const epoch = viewEpoch;
      const navigation = ++navigationSequence;
      const ownerQuery = ownerQuerySequence;
      const current = () =>
        currentRun === run &&
        viewEpoch === epoch &&
        navigationSequence === navigation &&
        ownerQuerySequence === ownerQuery;
      queryEdited = true;
      caretOffset = selection ? selection.end : null;
      if (!composing && !run.props.isProvided('inputValue'))
        query.set(next, 'reason: search query request');
      if (!current()) return;
      if (!composing) {
        active = '';
        pendingInitialActiveValue = '';
        previewing = false;
        publish(run);
        if (!current()) return;
        const targetSpan = resolveSpan(
          run,
          run.props.isProvided('inputValue') ? next : query.get()
        );
        if (targetSpan.active) requestOpen(true, 'input');
        else if (open.get()) requestOpen(false, 'target-inactive');
        if (!current()) return;
      }
      run.expose.emit('inputValueChange', { value: next, composing });
    };

    const select = (selectedValue: string, reason = 'programmatic') => {
      const run = currentRun;
      if (!run || run.props.get().disabled || run.props.get().readOnly) return false;
      const epoch = viewEpoch;
      const previousSelection = selectionSequence;
      const previousNavigation = navigationSequence;
      const ownerQuery = ownerQuerySequence;
      const canAccept = () =>
        currentRun === run &&
        viewEpoch === epoch &&
        selectionSequence === previousSelection &&
        navigationSequence === previousNavigation &&
        ownerQuerySequence === ownerQuery &&
        !run.props.get().disabled &&
        !run.props.get().readOnly;
      const free = isAutocomplete && reason === 'free-text' && !!selectedValue;
      if (!free && itemsOf(run).filter((i) => i.value === selectedValue).length !== 1) return false;
      if (!canAccept()) return false;
      const matching = visibleItems(run).filter((i) => i.value === selectedValue);
      if (!canAccept()) return false;
      const candidate = matching.length === 1 && !matching[0].disabled ? matching[0] : null;
      if (!candidate && !free) return false;
      // Mint a completion token only after acceptance. An invalid nested
      // selection must not cancel a valid outer selection's notification tail.
      const selection = ++selectionSequence;
      const navigation = ++navigationSequence;
      previewing = false;
      const span = resolveSpan(run);
      const text = candidate?.text ?? selectedValue;
      const completionText = candidate?.completion ?? selectedValue;
      const multiSelect = isCombobox && !!run.props.get().multiple;
      const completedInput = multiSelect
        ? ''
        : isAutocomplete && candidate
          ? applyCompletionText(query.get(), span, completionText)
          : text;
      const nextValues = multiSelect
        ? selectedValues.includes(selectedValue)
          ? selectedValues.filter((v) => v !== selectedValue)
          : [...selectedValues, selectedValue]
        : [];
      const multiAction: 'add' | 'remove' =
        multiSelect && selectedValues.includes(selectedValue) ? 'remove' : 'add';
      const result = multiSelect
        ? (nextValues[0] ?? '')
        : isAutocomplete
          ? completedInput
          : selectedValue;
      if (isAutocomplete && candidate) {
        caretOffset = span.start + completionText.length;
      }
      const isCurrent = () =>
        currentRun === run &&
        viewEpoch === epoch &&
        selectionSequence === selection &&
        navigationSequence === navigation &&
        !run.props.get().disabled &&
        !run.props.get().readOnly &&
        // A controlled owner may acknowledge the selected label. Replacing
        // it with a different query starts a new editing flow instead.
        (ownerQuerySequence === ownerQuery || query.get() === completedInput);
      if (multiSelect && !run.props.isProvided('values')) selectedValues = nextValues;
      if (mode !== 'command' && !run.props.isProvided('value'))
        value.set(result, 'reason: search accepted selection');
      if (!isCurrent()) return true;
      if (mode !== 'command' && !run.props.isProvided('inputValue'))
        query.set(completedInput, 'reason: search selected label');
      if (!isCurrent()) return true;
      publish(run);
      if (!isCurrent()) return true;
      if (multiSelect) {
        run.expose.emit('valuesChange', {
          values: nextValues,
          value: selectedValue,
          action: multiAction,
          reason,
        });
        if (!isCurrent()) return true;
      }
      const detail = isAutocomplete
        ? { value: result, textValue: text, completionText, reason }
        : { value: result, textValue: text, reason };
      run.expose.emit(mode === 'command' ? 'execute' : 'valueChange', detail);
      if (!isCurrent()) return true;
      if (multiSelect) {
        inputFocus(run);
      } else if (!inline) {
        requestOpen(false, 'select');
        if (!isCurrent()) return true;
        inputFocus(run);
      }
      return true;
    };

    const removeValue = (itemValue: string, reason = 'programmatic') => {
      const run = currentRun;
      if (!isCombobox || !run || run.props.get().disabled || run.props.get().readOnly) return false;
      if (!itemValue) return false;
      const multiple = !!run.props.get().multiple;
      if (multiple) {
        if (!selectedValues.includes(itemValue)) return false;
        const epoch = viewEpoch;
        const nextValues = selectedValues.filter((v) => v !== itemValue);
        if (!run.props.isProvided('values')) selectedValues = nextValues;
        if (!run.props.isProvided('value'))
          value.set(nextValues[0] ?? '', 'reason: combobox remove value');
        publish(run);
        if (currentRun !== run || viewEpoch !== epoch) return true;
        run.expose.emit('valuesChange', {
          values: nextValues,
          value: itemValue,
          action: 'remove',
          reason,
        });
        if (currentRun !== run || viewEpoch !== epoch) return true;
        run.expose.emit('valueChange', {
          value: nextValues[0] ?? '',
          textValue: '',
          reason,
        });
        return true;
      }
      if (value.get() !== itemValue) return false;
      const epoch = viewEpoch;
      if (!run.props.isProvided('value')) value.set('', 'reason: combobox remove value');
      publish(run);
      if (currentRun !== run || viewEpoch !== epoch) return true;
      run.expose.emit('valuesChange', {
        values: [],
        value: itemValue,
        action: 'remove',
        reason,
      });
      if (currentRun !== run || viewEpoch !== epoch) return true;
      run.expose.emit('valueChange', { value: '', textValue: '', reason });
      return true;
    };

    const toggleValue = (itemValue: string, reason = 'programmatic') => {
      const run = currentRun;
      if (!isCombobox || !run || run.props.get().disabled || run.props.get().readOnly) return false;
      if (!itemValue) return false;
      const multiple = !!run.props.get().multiple;
      if (multiple && selectedValues.includes(itemValue)) {
        return removeValue(itemValue, reason);
      }
      if (!multiple && value.get() === itemValue) {
        return removeValue(itemValue, reason);
      }
      return select(itemValue, reason);
    };

    const clearValues = (reason = 'programmatic') => {
      const run = currentRun;
      if (!isCombobox || !run || run.props.get().disabled || run.props.get().readOnly) return false;
      const multiple = !!run.props.get().multiple;
      if (multiple ? selectedValues.length === 0 : !value.get()) return false;
      const epoch = viewEpoch;
      if (!run.props.isProvided('values')) selectedValues = [];
      if (!run.props.isProvided('value')) value.set('', 'reason: combobox clear values');
      publish(run);
      if (currentRun !== run || viewEpoch !== epoch) return true;
      run.expose.emit('valuesChange', {
        values: [],
        value: '',
        action: 'clear',
        reason,
      });
      if (currentRun !== run || viewEpoch !== epoch) return true;
      run.expose.emit('valueChange', { value: '', textValue: '', reason });
      return true;
    };

    const setActiveValue = (nextValue: string, reason = 'programmatic') => {
      const run = currentRun;
      if (!isCommand || !run || run.props.get().disabled || run.props.get().readOnly) return false;
      const epoch = viewEpoch;
      const navigation = ++navigationSequence;
      const ownerQuery = ownerQuerySequence;
      const items = visibleItems(run);
      if (
        currentRun !== run ||
        viewEpoch !== epoch ||
        navigationSequence !== navigation ||
        ownerQuerySequence !== ownerQuery ||
        run.props.get().disabled ||
        run.props.get().readOnly
      )
        return false;
      const target = nextValue
        ? items.find((i) => i.value === nextValue && !i.disabled)
        : undefined;
      if (nextValue && !target) return false;
      const resolvedValue = target ? target.value : '';
      if (run.props.isProvided('activeValue')) {
        run.expose.emit('activeValueChange', { value: resolvedValue, reason });
        return true;
      }
      pendingInitialActiveValue = '';
      active = target ? target.id : '';
      publish(run);
      if (
        currentRun === run &&
        viewEpoch === epoch &&
        navigationSequence === navigation &&
        ownerQuerySequence === ownerQuery
      ) {
        run.expose.emit('activeValueChange', { value: resolvedValue, reason });
      }
      return true;
    };

    def.expose.method('select', select);
    def.expose.method('setInputValue', requestQuery);
    def.expose.method('openPopup', () => requestOpen(true, 'programmatic'));
    def.expose.method('close', () => requestOpen(false, 'dismiss'));
    if (isCombobox) {
      def.expose.method('getValues', () =>
        published.multiple ? [...selectedValues] : value.get() ? [value.get()] : []
      );
      def.expose.method('toggleValue', toggleValue);
      def.expose.method('removeValue', removeValue);
      def.expose.method('clearValues', clearValues);
    }
    if (isCommand) {
      def.expose.method('setActiveValue', setActiveValue);
    }
    def.expose.method('__refresh', () => {
      if (currentRun) publish(currentRun);
    });
    def.expose.method(
      '__syncSelection',
      (observedValue: string, selection: TextControlSelection | null) => {
        const run = currentRun;
        if (!isAutocomplete || !run || run.props.get().disabled || run.props.get().readOnly) return;
        if (previewing && observedValue === published.displayQuery) return;
        if (observedValue !== query.get()) return;
        const nextCaret = selection ? selection.end : null;
        if (nextCaret === caretOffset) return;
        caretOffset = nextCaret;
        const span = resolveSpan(run);
        if (!span.active && open.get()) {
          requestOpen(false, 'target-inactive');
          return;
        }
        publish(run);
      }
    );
    def.expose.method('__activate', (targetId: string) => {
      const run = currentRun;
      if (!run || run.props.get().disabled || run.props.get().readOnly) return;
      const epoch = viewEpoch;
      const activation = ++navigationSequence;
      const ownerQuery = ownerQuerySequence;
      const candidateItem = visibleItems(run).find((i) => i.id === targetId && !i.disabled);
      if (
        candidateItem &&
        currentRun === run &&
        viewEpoch === epoch &&
        navigationSequence === activation &&
        ownerQuerySequence === ownerQuery &&
        !run.props.get().disabled &&
        !run.props.get().readOnly
      ) {
        if (isCommand && run.props.isProvided('activeValue')) {
          run.expose.emit('activeValueChange', { value: candidateItem.value, reason: 'pointer' });
          return;
        }
        pendingInitialActiveValue = '';
        active = targetId;
        // Pointer hover highlights without overwriting the user's typed text.
        previewing = false;
        publish(run);
        if (
          isCommand &&
          currentRun === run &&
          viewEpoch === epoch &&
          navigationSequence === activation &&
          ownerQuerySequence === ownerQuery &&
          active === targetId
        ) {
          run.expose.emit('activeValueChange', { value: candidateItem.value, reason: 'pointer' });
        }
      }
    });
    def.expose.method(
      '__navigate',
      (direction: 'next' | 'prev' | 'first' | 'last' | 'commit' | 'escape') => {
        const run = currentRun;
        if (!run || run.props.get().disabled || run.props.get().readOnly) return;
        const epoch = viewEpoch;
        const navigation = ++navigationSequence;
        const ownerQuery = ownerQuerySequence;
        const isCurrentNavigation = () =>
          currentRun === run &&
          viewEpoch === epoch &&
          navigationSequence === navigation &&
          ownerQuerySequence === ownerQuery &&
          !run.props.get().disabled &&
          !run.props.get().readOnly;
        const choices = visibleItems(run).filter((i) => !i.disabled);
        // Collection metadata and owner callbacks may synchronously start a
        // newer interaction. An older navigation must not overwrite its active
        // item or use the choices captured before that interaction.
        if (!isCurrentNavigation()) return;
        if (direction === 'commit') {
          const item = choices.find((i) => i.id === active);
          if (item) select(item.value, 'keyboard');
          else if (isAutocomplete) select(query.get(), 'free-text');
          return;
        }
        if (direction === 'escape') {
          requestOpen(false, 'escape');
          return;
        }
        requestOpen(true, 'keyboard');
        if (!isCurrentNavigation() || !open.get()) return;
        if (!choices.length) return;
        const index = choices.findIndex((i) => i.id === active);
        const raw =
          direction === 'first'
            ? 0
            : direction === 'last'
              ? choices.length - 1
              : index < 0
                ? direction === 'prev'
                  ? choices.length - 1
                  : 0
                : index + (direction === 'prev' ? -1 : 1);
        const next =
          run.props.get().loop === false
            ? Math.max(0, Math.min(choices.length - 1, raw))
            : (raw + choices.length) % choices.length;
        const nextChoice = choices[next];
        if (isCommand && run.props.isProvided('activeValue')) {
          run.expose.emit('activeValueChange', { value: nextChoice.value, reason: 'keyboard' });
          if (!isCurrentNavigation() || active !== nextChoice.id) return;
          const reveal = run.anatomy.partsOf(family, 'content')[0]?.getExpose('__revealActive');
          if (isCurrentNavigation() && active === nextChoice.id && typeof reveal === 'function')
            reveal(nextChoice.id);
          return;
        }
        pendingInitialActiveValue = '';
        active = nextChoice.id;
        previewing = isAutocomplete;
        const targetId = active;
        publish(run);
        const current = () => isCurrentNavigation() && active === targetId;
        if (!current()) return;
        if (isCommand) {
          run.expose.emit('activeValueChange', { value: nextChoice.value, reason: 'keyboard' });
          if (!current()) return;
        }
        const reveal = run.anatomy.partsOf(family, 'content')[0]?.getExpose('__revealActive');
        if (current() && typeof reveal === 'function') reveal(targetId);
      }
    );

    const sync = (run: RunHandle<AllSearchRootProps>, initial = false) => {
      currentRun = run;
      const p = run.props.get();
      if (isCombobox) {
        if (run.props.isProvided('values')) {
          selectedValues = normalizeSelectedValues(p.values);
        } else if (initial) {
          selectedValues = normalizeSelectedValues(p.defaultValues);
        }
      }
      if (isCommand && initial && !run.props.isProvided('activeValue') && p.defaultActiveValue) {
        pendingInitialActiveValue = p.defaultActiveValue;
      }
      if (initial || run.props.isProvided('value')) {
        value.set(
          run.props.isProvided('value')
            ? (p.value ?? '')
            : isCombobox && p.multiple
              ? (selectedValues[0] ?? '')
              : (p.defaultValue ?? ''),
          'reason: search owner value'
        );
      } else if (isCombobox && p.multiple && run.props.isProvided('values')) {
        value.set(selectedValues[0] ?? '', 'reason: combobox owner values');
      }
      if (initial || run.props.isProvided('inputValue')) {
        const nextQuery = run.props.isProvided('inputValue')
          ? (p.inputValue ?? '')
          : run.props.isProvided('defaultInputValue')
            ? (p.defaultInputValue ?? '')
            : isAutocomplete
              ? value.get()
              : '';
        // Accepting the requested open state with the same query continues
        // keyboard entry. A genuinely newer owner query retires its choices.
        if (query.get() !== nextQuery) {
          ownerQuerySequence++;
          previewing = false;
          caretOffset = null;
        }
        query.set(nextQuery, 'reason: search owner query');
      }
      if (initial || run.props.isProvided('open')) {
        const nextOpen = inline || (run.props.isProvided('open') ? !!p.open : !!p.defaultOpen);
        open.set(nextOpen, 'reason: search owner open');
        if (!nextOpen) {
          active = '';
          previewing = false;
        }
      }
      publish(run);
    };
    def.lifecycle.onCreated((run) => sync(run, true));
    def.lifecycle.onMounted((run) => {
      viewEpoch++;
      sync(run);
    });
    const retireView = () => {
      viewEpoch++;
      currentRun = null;
    };
    def.lifecycle.onUnmounted(retireView);
    def.lifecycle.onBeforeDispose(retireView);
    def.props.watchAll((run) => sync(run));
    def.anatomy.subscribeParts(family, 'item', (run) => publish(run));
    def.anatomy.subscribeParts(family, 'group', (run) => publish(run));
  }

  function createTextTargetSetup<
    P extends T.SearchInputProps & { rows?: number; wrap?: 'soft' | 'hard' },
  >(lineMode: 'single' | 'multiline') {
    return function textTargetSetup(def: DefHandle<P, T.SearchInputExposes>) {
      def.anatomy.claim(family, { role: 'input' });
      const propSchema: Record<string, any> = {
        placeholder: { type: 'string', empty: 'fallback' },
        a11yLabel: { type: 'string', empty: 'fallback' },
        name: { type: 'string', empty: 'fallback' },
      };
      const propDefaults: Record<string, any> = { placeholder: '', a11yLabel: '', name: '' };
      if (lineMode === 'multiline') {
        propSchema.rows = { type: 'number', empty: 'fallback' };
        propSchema.wrap = { type: 'enum', empty: 'fallback', options: ['soft', 'hard'] };
        propDefaults.rows = 0;
        propDefaults.wrap = 'soft';
      }
      def.props.define(propSchema as any);
      def.props.setDefaults(propDefaults as any);
      const control =
        lineMode === 'multiline' ? asTextControl<P, 'multiline'>() : asTextControl<P, 'single'>();
      const focus = asFocusable<P>();
      focus.configure({ disabled: false });
      const disabled = def.state.bool('disabled', false),
        readOnly = def.state.bool('readOnly', false),
        composing = def.state.bool('composing', false),
        expanded = def.state.bool('expanded', inline),
        label = def.state.string('label', ''),
        controls = def.state.string('controls', ''),
        active = def.state.string('activeDescendant', ''),
        autocomplete = def.state.string('autocomplete', 'list');
      const a11y = asAccessible();
      a11y.role('combobox');
      a11y.name(label);
      a11y.state('disabled', disabled);
      a11y.state('readOnly', readOnly);
      a11y.state('expanded', expanded);
      a11y.state('autocomplete', autocomplete);
      a11y.relation('controls', { target: controls });
      a11y.relation('activeDescendant', { target: active });
      def.expose.state('disabled', disabled);
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.state('composing', composing);
      def.expose.method('focusSelf', (options) => {
        if (!disabled.get()) focus.focusSelf(options);
      });
      const sync = (run: RunHandle<P>, ctx: SearchContext) => {
        const p = run.props.get();
        disabled.set(ctx.disabled, 'reason: search input disabled');
        readOnly.set(ctx.readOnly, 'reason: search input readonly');
        expanded.set(ctx.open, 'reason: search expanded');
        controls.set(ctx.id + '-content', 'reason: search controls');
        active.set(ctx.open ? ctx.active : '', 'reason: search active descendant');
        autocomplete.set(ctx.completionMode, 'reason: search autocomplete mode');
        label.set(p.a11yLabel || ctx.label, 'reason: search input name');
        focus.setDisabled(ctx.disabled);
        const common = {
          valueMode: 'controlled' as const,
          value: ctx.displayQuery,
          disabled: ctx.disabled,
          readOnly: ctx.readOnly,
          placeholder: p.placeholder ?? '',
          name: p.name ?? '',
          autoComplete: 'off',
          inputMode: lineMode === 'multiline' ? ('text' as const) : ('search' as const),
        };
        if (lineMode === 'multiline') {
          (control as ReturnType<typeof asTextControl<P, 'multiline'>>).sync({
            ...common,
            ...(typeof p.rows === 'number' && p.rows > 0 ? { rows: p.rows } : {}),
            wrap: p.wrap ?? 'soft',
          });
        } else {
          (control as ReturnType<typeof asTextControl<P, 'single'>>).sync(common);
        }
      };
      def.context.subscribe(context, sync);
      def.lifecycle.onCreated((run) => sync(run, run.context.read(context)));
      def.props.watchAll((run) => sync(run, run.context.read(context)));
      control.on('input', (run, event) => {
        composing.set(event.composing, 'reason: search input composition');
        invoke(run, 'setInputValue', event.value, event.composing, event.selection ?? null);
      });
      control.on('selectionchange', (run, event) => {
        if (isAutocomplete && !composing.get() && !disabled.get() && !readOnly.get()) {
          invoke(run, '__syncSelection', event.value, event.selection ?? null);
        }
      });
      control.on('compositionstart', () => composing.set(true, 'reason: search IME start'));
      control.on('compositionend', (run, event) => {
        composing.set(false, 'reason: search IME end');
        invoke(run, 'setInputValue', event.value, false, event.selection ?? null);
      });
      def.event.on('key.down', (run, event) => {
        if (!focus.focused.get() || disabled.get() || readOnly.get() || composing.get()) return;
        const key = event.key;
        if (key === 'Tab') {
          if (!inline) invoke(run, 'close');
          return;
        }
        if (isCombobox && key === 'Backspace') {
          const ctx = run.context.read(context);
          if (ctx.multiple && ctx.query === '' && ctx.values.length > 0) {
            event.control.requestDefaultActionPrevention({
              reason: slug + '.backspace-chip',
              source: 'base-' + slug + '-input',
            });
            invoke(run, 'removeValue', ctx.values[ctx.values.length - 1], 'backspace');
            return;
          }
        }
        if (lineMode === 'multiline') {
          if (!expanded.get()) return;
          const ctx = run.context.read(context);
          const direction =
            key === 'ArrowDown'
              ? 'next'
              : key === 'ArrowUp'
                ? 'prev'
                : key === 'Home'
                  ? 'first'
                  : key === 'End'
                    ? 'last'
                    : key === 'Enter' && ctx.active
                      ? 'commit'
                      : key === 'Escape'
                        ? 'escape'
                        : '';
          if (!direction) return;
          event.control.requestDefaultActionPrevention({
            reason: slug + '.keyboard',
            source: 'base-' + slug + '-textarea',
          });
          invoke(run, '__navigate', direction);
          return;
        }
        const direction =
          key === 'ArrowDown'
            ? 'next'
            : key === 'ArrowUp'
              ? 'prev'
              : key === 'Home' && expanded.get()
                ? 'first'
                : key === 'End' && expanded.get()
                  ? 'last'
                  : key === 'Enter'
                    ? 'commit'
                    : key === 'Escape' && expanded.get()
                      ? 'escape'
                      : '';
        if (!direction) return;
        event.control.requestDefaultActionPrevention({
          reason: slug + '.keyboard',
          source: 'base-' + slug + '-input',
        });
        invoke(run, '__navigate', direction);
      });
      return () => null;
    };
  }
  const inputSetup = createTextTargetSetup<T.SearchInputProps>('single');
  const textareaSetup = createTextTargetSetup<T.AutocompleteTextareaProps>('multiline');

  function contentSetup(def: DefHandle<T.SearchContentProps, T.SearchContentExposes>) {
    def.anatomy.claim(family, { role: 'content' });
    const scroll = asScrollSurface<T.SearchContentProps>();
    scroll.configure({ axes: 'vertical', projection: 'system' });
    const a11y = asAccessible();
    const id = def.state.string('id', ''),
      open = def.state.bool('open', inline),
      label = def.state.string('label', ''),
      multiSelectable = def.state.bool('multiSelectable', false);
    a11y.id(id);
    a11y.role('listbox');
    a11y.name(label);
    if (isCombobox) {
      a11y.state('multiSelectable', multiSelectable, { when: multiSelectable });
    }
    def.expose.state('open', open);
    def.props.define({
      side: { type: 'enum', empty: 'fallback', options: ['top', 'right', 'bottom', 'left'] },
      align: { type: 'enum', empty: 'fallback', options: ['start', 'center', 'end'] },
      sideOffset: { type: 'number', empty: 'fallback' },
      collisionPadding: { type: 'number', empty: 'fallback' },
    });
    def.props.setDefaults({ side: 'bottom', align: 'start', sideOffset: 4, collisionPadding: 8 });
    const transition = asTransition();
    transition.configure({ enterDuration: 0, leaveDuration: 0 });
    const overlay = inline ? null : asOverlay<T.SearchContentProps>();
    overlay?.configure({
      closeOnEscape: false,
      closeOnOutsidePress: false,
      closeOnFocusOutside: false,
      restore: 'none',
      entry: 'manual',
      anchored: true,
      strategy: 'fixed',
      placement: 'bottom',
      align: 'start',
      sideOffset: 4,
      collisionPadding: 8,
      avoidCollisions: true,
      collisionBoundary: 'clippingAncestors',
      portal: true,
      modal: false,
      layerRole: slug + '-content',
    });
    overlay?.bindPresence({
      enter: transition.controls.enter,
      leave: transition.controls.leave,
      present: transition.isPresent,
    });
    const boundary = asBoundary();
    if (!inline) boundary.observe('pointer.press');
    let runNow: RunHandle<T.SearchContentProps> | null = null;
    let viewEpoch = 0;
    def.expose.method('__revealActive', (targetId) => {
      const run = runNow;
      const epoch = viewEpoch;
      if (!run) return;
      const current = () => {
        if (runNow !== run || viewEpoch !== epoch) return false;
        const ctx = run.context.read(context);
        return (
          ctx.open &&
          !ctx.disabled &&
          !ctx.readOnly &&
          ctx.active === targetId &&
          ctx.visible.includes(targetId) &&
          runNow === run &&
          viewEpoch === epoch
        );
      };
      if (!current()) return;
      const part = run.anatomy.order.partsOf(family, 'item').find((part) => {
        const raw = part.getExpose('__collectionItem');
        const item = typeof raw === 'function' ? raw() : raw;
        return !!item && (item as Item).id === targetId && !(item as Item).disabled;
      });
      if (part && current()) scroll.request({ kind: 'reveal', axis: 'vertical', family, part });
    });
    const sync = (run: RunHandle<T.SearchContentProps>, ctx: SearchContext) => {
      id.set(ctx.id + '-content', 'reason: search list id');
      label.set(ctx.label, 'reason: search list name');
      open.set(ctx.open, 'reason: search list open');
      multiSelectable.set(ctx.multiple, 'reason: search list multiselectable');
      if (inline) transition.controls.enter();
      else if (ctx.open) overlay?.openOverlay('owner');
      else overlay?.close('owner');
    };
    const position = (run: RunHandle<T.SearchContentProps>) => {
      const p = run.props.get();
      overlay?.updatePosition({
        placement: p.side,
        align: p.align,
        sideOffset: p.sideOffset,
        collisionPadding: p.collisionPadding,
      });
    };
    def.context.subscribe(context, sync);
    def.lifecycle.onCreated((run) => {
      position(run);
      sync(run, run.context.read(context));
    });
    def.lifecycle.onMounted((run) => {
      viewEpoch++;
      runNow = run;
      const input = run.anatomy.partsOf(family, 'input')[0];
      if (input) overlay?.registerAnchorPart(input);
      position(run);
      sync(run, run.context.read(context));
    });
    const retireView = () => {
      viewEpoch++;
      runNow = null;
    };
    def.lifecycle.onUnmounted(retireView);
    def.lifecycle.onBeforeDispose(retireView);
    def.props.watch(['side', 'align', 'sideOffset', 'collisionPadding'], position);
    boundary.subscribeOutside(() => {
      if (runNow && open.get()) invoke(runNow, 'close');
    });
    def.rule({
      when: (w) => w.state(transition.isPresent).eq(false),
      intent: (i) => i.feedback.style.use(tw('hidden')),
    });
  }

  function itemSetup(def: DefHandle<T.AutocompleteItemProps, T.SearchItemExposes>) {
    const id = `pui-${slug}-option-${++sequence}`;
    def.anatomy.claim(groupScopeFamily, { role: 'item' });
    (def.expose.method as (name: string, fn: () => string) => void)('__searchItemId', () => id);
    asCollectionItem().configure({
      family,
      role: 'item',
      getMeta: (run) => {
        const p = run.props.get();
        const text = p.textValue || p.value;
        const completion = isAutocomplete ? p.completionText || text : text;
        return {
          id,
          value: p.value,
          text,
          completion,
          keywords: p.keywords ?? '',
          disabled: !!p.disabled,
        };
      },
    });
    const propSchema: Record<string, any> = {
      value: { type: 'string', empty: 'fallback' },
      textValue: { type: 'string', empty: 'fallback' },
      keywords: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    };
    const propDefaults: Record<string, any> = {
      value: '',
      textValue: '',
      keywords: '',
      disabled: false,
    };
    if (isAutocomplete) {
      propSchema.completionText = { type: 'string', empty: 'fallback' };
      propDefaults.completionText = '';
    }
    def.props.define(propSchema);
    def.props.setDefaults(propDefaults);
    asTrigger();
    const active = def.state.bool('active', false),
      selected = def.state.bool('selected', false),
      visible = def.state.bool('visible', true),
      hidden = def.state.bool('hidden', false),
      disabled = def.state.bool('disabled', false);
    const a11y = asAccessible();
    a11y.id(id);
    a11y.role('option');
    a11y.nameFromContent();
    a11y.state('selected', selected);
    a11y.state('disabled', disabled);
    a11y.tree({ hidden });
    for (const [key, state] of Object.entries({ active, selected, visible, disabled }))
      def.expose.state(key as 'active', state);
    def.expose.event('select', { payload: 'json' });
    const sync = (run: RunHandle<T.AutocompleteItemProps>, ctx: SearchContext) => {
      const p = run.props.get();
      const shown = ctx.visible.includes(id);
      visible.set(shown, 'reason: search option visibility');
      hidden.set(!shown, 'reason: search option a11y visibility');
      disabled.set(ctx.disabled || !!p.disabled, 'reason: search option disabled');
      active.set(ctx.open && ctx.active === id && !disabled.get(), 'reason: search active option');
      const itemCompletion = isAutocomplete ? p.completionText || p.textValue || p.value : p.value;
      selected.set(
        mode === 'command'
          ? active.get()
          : isCombobox && ctx.multiple
            ? ctx.values.includes(p.value)
            : isAutocomplete
              ? ctx.completionTarget === 'token'
                ? ctx.activeToken === itemCompletion || ctx.value === itemCompletion
                : ctx.value === itemCompletion
              : ctx.value === p.value,
        'reason: search selection'
      );
    };
    let mounted = false,
      viewEpoch = 0;
    def.context.subscribe(context, sync);
    def.lifecycle.onMounted((run) => {
      mounted = true;
      viewEpoch++;
      sync(run, run.context.read(context));
      invoke(run, '__refresh');
    });
    const retireView = () => {
      mounted = false;
      viewEpoch++;
    };
    def.lifecycle.onUnmounted(retireView);
    def.lifecycle.onBeforeDispose(retireView);
    def.props.watchAll((run) => {
      invoke(run, '__refresh');
      sync(run, run.context.read(context));
    });
    def.event.on('pointer.down', (_run, event) => {
      if (visible.get() && !disabled.get())
        event.control.requestDefaultActionPrevention({
          reason: slug + '.retain-input-focus',
          source: 'base-' + slug + '-item',
        });
    });
    def.event.on('pointer.move', (run, event) => {
      // Scrolling or resizing can deliver enter without any pointer intent.
      // Only a known, unpressed mouse movement may take keyboard ownership.
      if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
      if (mounted && visible.get() && !disabled.get() && run.context.read(context).open)
        invoke(run, '__activate', id);
    });
    def.event.on('press.commit', (run) => {
      if (!mounted) return;
      const epoch = viewEpoch;
      if (
        visible.get() &&
        !disabled.get() &&
        invoke(run, 'select', run.props.get().value, 'pointer') &&
        mounted &&
        epoch === viewEpoch
      )
        run.expose.emit('select', { value: run.props.get().value });
    });
    def.rule({
      when: (w) => w.state(visible).eq(false),
      intent: (i) => i.feedback.style.use(tw('hidden')),
    });
  }

  function groupSetup(def: DefHandle<T.SearchGroupProps, T.SearchGroupExposes>): RenderFn {
    const groupId = `pui-${slug}-group-${++sequence}`;
    def.anatomy.claim(family, { role: 'group' });
    def.anatomy.claim(groupScopeFamily, { role: 'root' });
    (def.expose.method as (name: string, fn: () => string) => void)('__groupId', () => groupId);
    const visible = def.state.bool('visible', false);
    const hidden = def.state.bool('hidden', true);
    const accessible = asAccessible();
    accessible.role('group');
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: groupScopeFamily, role: 'label', key: 'label' },
    });
    accessible.tree({ hidden });
    def.expose.state('visible', visible);
    const syncVisibility = (_run: RunHandle<T.SearchGroupProps>, ctx: SearchContext) => {
      const shown = ctx.visibleGroups.includes(groupId);
      visible.set(shown, 'reason: search group visibility');
      hidden.set(!shown, 'reason: search group a11y visibility');
    };
    def.anatomy.subscribeParts(groupScopeFamily, 'item', (run) => invoke(run, '__refresh'));
    def.context.subscribe(context, syncVisibility);
    def.lifecycle.onCreated((run) => {
      syncVisibility(run, run.context.read(context));
    });
    def.lifecycle.onMounted((run) => {
      invoke(run, '__refresh');
      syncVisibility(run, run.context.read(context));
    });
    def.rule({
      when: (w) => w.state(visible).eq(false),
      intent: (i) => i.feedback.style.use(tw('hidden')),
    });
    return (renderer) => [renderer.r.slot()];
  }

  function labelSetup(def: DefHandle<T.SearchLabelProps, T.SearchLabelExposes>): RenderFn {
    def.anatomy.claim(family, { role: 'label' });
    def.anatomy.claim(groupScopeFamily, { role: 'label' });
    asAccessible().part(groupScopeFamily, { key: 'label' });
    return (renderer) => [renderer.r.slot()];
  }

  function separatorSetup(
    def: DefHandle<T.SearchSeparatorProps, T.SearchSeparatorExposes>
  ): RenderFn {
    def.anatomy.claim(family, { role: 'separator' });
    asAccessible().tree({ hidden: true });
    return () => null;
  }

  function chipsSetup(def: DefHandle<T.ComboboxChipsProps, T.ComboboxChipsExposes>): RenderFn {
    def.anatomy.claim(family, { role: 'chips' });
    def.props.define({ a11yLabel: { type: 'string', empty: 'fallback' } });
    def.props.setDefaults({ a11yLabel: '' });
    const count = def.state.numberDiscrete('count', 0);
    const label = def.state.string('label', '');
    const a11y = asAccessible();
    a11y.role('list');
    a11y.name(label);
    def.expose.state('count', count);
    const sync = (run: RunHandle<T.ComboboxChipsProps>, ctx: SearchContext) => {
      count.set(ctx.values.length, 'reason: combobox chips count');
      label.set(run.props.get().a11yLabel || ctx.label, 'reason: combobox chips name');
    };
    def.context.subscribe(context, sync);
    def.lifecycle.onCreated((run) => sync(run, run.context.read(context)));
    def.props.watchAll((run) => sync(run, run.context.read(context)));
    return (renderer) => [renderer.r.slot()];
  }

  function chipSetup(def: DefHandle<T.ComboboxChipProps, T.ComboboxChipExposes>): RenderFn {
    def.anatomy.claim(family, { role: 'chip' });
    def.props.define({
      value: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ value: '', disabled: false });
    let chipState: SearchChipContext = { value: '', disabled: false };
    def.context.provide(chipContext, chipState);
    const selected = def.state.bool('selected', false);
    const disabled = def.state.bool('disabled', false);
    const a11y = asAccessible();
    a11y.role('listitem');
    a11y.state('disabled', disabled);
    def.expose.state('selected', selected);
    def.expose.state('disabled', disabled);
    let currentRun: RunHandle<T.ComboboxChipProps> | null = null;
    def.expose.method('remove', () => {
      const run = currentRun;
      if (!run || disabled.get()) return false;
      const val = run.props.get().value;
      if (!val) return false;
      const removed = !!invoke(run, 'removeValue', val, 'chip');
      if (removed) inputFocus(run);
      return removed;
    });
    const sync = (run: RunHandle<T.ComboboxChipProps>, ctx: SearchContext) => {
      currentRun = run;
      const p = run.props.get();
      const val = p.value ?? '';
      const isDisabled = ctx.disabled || ctx.readOnly || !!p.disabled;
      selected.set(!!val && ctx.values.includes(val), 'reason: combobox chip selected');
      disabled.set(isDisabled, 'reason: combobox chip disabled');
      const next: SearchChipContext = { value: val, disabled: isDisabled };
      if (next.value !== chipState.value || next.disabled !== chipState.disabled) {
        chipState = next;
        run.context.update(chipContext, next);
      }
    };
    def.context.subscribe(context, sync);
    def.lifecycle.onCreated((run) => sync(run, run.context.read(context)));
    def.lifecycle.onMounted((run) => sync(run, run.context.read(context)));
    const retire = () => {
      currentRun = null;
    };
    def.lifecycle.onUnmounted(retire);
    def.lifecycle.onBeforeDispose(retire);
    def.props.watchAll((run) => sync(run, run.context.read(context)));
    return (renderer) => [renderer.r.slot()];
  }

  function chipRemoveSetup(
    def: DefHandle<T.ComboboxChipRemoveProps, T.ComboboxChipRemoveExposes>
  ): RenderFn {
    def.anatomy.claim(family, { role: 'chipRemove' });
    def.props.define({
      a11yLabel: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ a11yLabel: '', disabled: false });
    asTrigger();
    const focus = asFocusable<T.ComboboxChipRemoveProps>();
    focus.configure({ disabled: false });
    const disabled = def.state.bool('disabled', false);
    const label = def.state.string('label', '');
    const a11y = asAccessible();
    a11y.role('button');
    a11y.name(label);
    a11y.state('disabled', disabled);
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    let mounted = false;
    let viewEpoch = 0;
    const sync = (
      run: RunHandle<T.ComboboxChipRemoveProps>,
      ctx: SearchContext,
      chip: SearchChipContext | null
    ) => {
      const p = run.props.get();
      const isDisabled = ctx.disabled || ctx.readOnly || !!chip?.disabled || !!p.disabled;
      disabled.set(isDisabled, 'reason: combobox chip remove disabled');
      label.set(p.a11yLabel ?? '', 'reason: combobox chip remove label');
      focus.setDisabled(isDisabled);
    };
    def.context.subscribe(context, (run, ctx) => sync(run, ctx, run.context.tryRead(chipContext)));
    def.context.trySubscribe(chipContext, (run, chip) =>
      sync(run, run.context.read(context), chip)
    );
    def.lifecycle.onCreated((run) =>
      sync(run, run.context.read(context), run.context.tryRead(chipContext))
    );
    def.lifecycle.onMounted(() => {
      mounted = true;
      viewEpoch++;
    });
    const retire = () => {
      mounted = false;
      viewEpoch++;
    };
    def.lifecycle.onUnmounted(retire);
    def.lifecycle.onBeforeDispose(retire);
    def.props.watchAll((run) =>
      sync(run, run.context.read(context), run.context.tryRead(chipContext))
    );
    def.event.on('press.commit', (run) => {
      if (!mounted || disabled.get()) return;
      const epoch = viewEpoch;
      const chip = run.context.tryRead(chipContext);
      if (!chip?.value) return;
      if (invoke(run, 'removeValue', chip.value, 'chip-remove') && mounted && epoch === viewEpoch) {
        inputFocus(run);
      }
    });
    return (renderer) => [renderer.r.slot()];
  }

  function emptySetup(def: DefHandle<T.SearchEmptyProps, T.SearchEmptyExposes>) {
    def.anatomy.claim(family, { role: 'empty' });
    const visible = def.state.bool('visible', true);
    def.expose.state('visible', visible);
    const sync = (_run: RunHandle<T.SearchEmptyProps>, ctx: SearchContext) =>
      visible.set(ctx.visible.length === 0, 'reason: search empty results');
    def.context.subscribe(context, sync);
    def.lifecycle.onCreated((run) => sync(run, run.context.read(context)));
    def.rule({
      when: (w) => w.state(visible).eq(false),
      intent: (i) => i.feedback.style.use(tw('hidden')),
    });
  }

  function triggerSetup(def: DefHandle<T.SearchTriggerProps, T.SearchTriggerExposes>) {
    def.anatomy.claim(family, { role: 'trigger' });
    def.props.define({ disabled: { type: 'boolean', empty: 'fallback' } });
    def.props.setDefaults({ disabled: false });
    asTrigger();
    const focus = asFocusable<T.SearchTriggerProps>();
    focus.configure({ disabled: false });
    const disabled = def.state.bool('disabled', false),
      expanded = def.state.bool('expanded', false);
    const a11y = asAccessible();
    a11y.role('button');
    a11y.nameFromContent();
    a11y.state('disabled', disabled);
    a11y.state('expanded', expanded);
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    const sync = (run: RunHandle<T.SearchTriggerProps>, ctx: SearchContext) => {
      disabled.set(
        ctx.disabled || ctx.readOnly || !!run.props.get().disabled,
        'reason: search trigger disabled'
      );
      expanded.set(ctx.open, 'reason: search trigger expanded');
      focus.setDisabled(disabled.get());
    };
    let mounted = false,
      viewEpoch = 0;
    def.context.subscribe(context, sync);
    def.lifecycle.onCreated((run) => sync(run, run.context.read(context)));
    def.lifecycle.onMounted(() => {
      mounted = true;
      viewEpoch++;
    });
    const retireView = () => {
      mounted = false;
      viewEpoch++;
    };
    def.lifecycle.onUnmounted(retireView);
    def.lifecycle.onBeforeDispose(retireView);
    def.props.watchAll((run) => sync(run, run.context.read(context)));
    def.event.onGlobal('key.down', (_run, event) => {
      if (event.key === ' ' && focus.focused.get() && !disabled.get())
        event.control.requestDefaultActionPrevention({
          reason: slug + '.trigger-space',
          source: 'base-' + slug + '-trigger',
        });
    });
    def.event.on('press.commit', (run) => {
      if (!mounted || disabled.get()) return;
      const epoch = viewEpoch;
      invoke(run, expanded.get() ? 'close' : 'openPopup');
      if (!mounted || epoch !== viewEpoch) return;
      inputFocus(run);
    });
  }

  const rootHook = defineAsHook<ModeRootProps<M>, ModeRootExposes<M>, ModeRootContract<M>>({
    name: `as-${slug}-root`,
    setup: rootSetup as any,
  });
  const inputHook = defineAsHook<
    T.SearchInputProps,
    T.SearchInputExposes,
    T.SearchInputAsHookContract
  >({
    name: `as-${slug}-input`,
    modules: [declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' })],
    setup: inputSetup,
  });
  const textareaHook = defineAsHook<
    T.AutocompleteTextareaProps,
    T.AutocompleteTextareaExposes,
    T.AutocompleteTextareaAsHookContract
  >({
    name: `as-${slug}-textarea`,
    modules: [declareTextControl({ content: 'plain-text', lineMode: 'multiline', engine: 'host' })],
    setup: textareaSetup,
  });
  const contentHook = defineAsHook<
    T.SearchContentProps,
    T.SearchContentExposes,
    T.SearchContentAsHookContract
  >({ name: `as-${slug}-content`, setup: contentSetup });
  const itemHook = defineAsHook<ModeItemProps<M>, T.SearchItemExposes, T.SearchItemAsHookContract>({
    name: `as-${slug}-item`,
    setup: itemSetup as any,
  });
  const emptyHook = defineAsHook<
    T.SearchEmptyProps,
    T.SearchEmptyExposes,
    T.SearchEmptyAsHookContract
  >({ name: `as-${slug}-empty`, setup: emptySetup });
  const triggerHook = defineAsHook<
    T.SearchTriggerProps,
    T.SearchTriggerExposes,
    T.SearchTriggerAsHookContract
  >({ name: `as-${slug}-trigger`, setup: triggerSetup });
  const groupHook = defineAsHook<
    T.SearchGroupProps,
    T.SearchGroupExposes,
    T.SearchGroupAsHookContract
  >({ name: `as-${slug}-group`, setup: groupSetup });
  const labelHook = defineAsHook<
    T.SearchLabelProps,
    T.SearchLabelExposes,
    T.SearchLabelAsHookContract
  >({ name: `as-${slug}-label`, setup: labelSetup });
  const separatorHook = defineAsHook<
    T.SearchSeparatorProps,
    T.SearchSeparatorExposes,
    T.SearchSeparatorAsHookContract
  >({ name: `as-${slug}-separator`, setup: separatorSetup });
  const chipsHook = defineAsHook<
    T.ComboboxChipsProps,
    T.ComboboxChipsExposes,
    T.ComboboxChipsAsHookContract
  >({ name: `as-${slug}-chips`, setup: chipsSetup });
  const chipHook = defineAsHook<
    T.ComboboxChipProps,
    T.ComboboxChipExposes,
    T.ComboboxChipAsHookContract
  >({ name: `as-${slug}-chip`, setup: chipSetup });
  const chipRemoveHook = defineAsHook<
    T.ComboboxChipRemoveProps,
    T.ComboboxChipRemoveExposes,
    T.ComboboxChipRemoveAsHookContract
  >({ name: `as-${slug}-chip-remove`, setup: chipRemoveSetup });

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
      setup: rootSetup as any,
    }),
    input: definePrototype<T.SearchInputProps, T.SearchInputExposes>({
      name: `base-${slug}-input`,
      modules: inputHook.modules,
      setup: inputSetup,
    }),
    textarea: definePrototype<T.AutocompleteTextareaProps, T.AutocompleteTextareaExposes>({
      name: `base-${slug}-textarea`,
      modules: textareaHook.modules,
      setup: textareaSetup,
    }),
    content: definePrototype({ name: `base-${slug}-content`, setup: contentSetup }),
    item: definePrototype<ModeItemProps<M>, T.SearchItemExposes>({
      name: `base-${slug}-item`,
      setup: itemSetup as any,
    }),
    empty: definePrototype({ name: `base-${slug}-empty`, setup: emptySetup }),
    trigger: definePrototype({ name: `base-${slug}-trigger`, setup: triggerSetup }),
    group: definePrototype({ name: `base-${slug}-group`, setup: groupSetup }),
    label: definePrototype({ name: `base-${slug}-label`, setup: labelSetup }),
    separator: definePrototype({ name: `base-${slug}-separator`, setup: separatorSetup }),
    chips: definePrototype({ name: `base-${slug}-chips`, setup: chipsSetup }),
    chip: definePrototype({ name: `base-${slug}-chip`, setup: chipSetup }),
    chipRemove: definePrototype({ name: `base-${slug}-chip-remove`, setup: chipRemoveSetup }),
  };
}
