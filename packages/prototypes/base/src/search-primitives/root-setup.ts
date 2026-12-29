import type { DefHandle, RunHandle, TextControlSelection } from '@proto.ui/core';
import { asCollection } from '@proto.ui/hooks';
import {
  applyCompletionText,
  fold,
  normalizeSelectedValues,
  resolveCompletionTarget,
  type ResolvedCompletionTarget,
} from './completion';
import type { AllSearchRootProps, SearchContext, SearchFamilyEnv } from './family';
import { indexedSearchList, searchIncludes, searchSnapshot } from './membership';
import type * as T from './types';

export function setupSearchRoot(def: DefHandle<AllSearchRootProps, any>, env: SearchFamilyEnv) {
  const {
    slug,
    mode,
    inline,
    isAutocomplete,
    isCombobox,
    isCommand,
    family,
    groupScopeFamily,
    context,
    nextSequence,
    itemsOf,
    inputFocus,
  } = env;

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
  const completionPreviewState = isAutocomplete ? def.state.string('completionPreview', '') : null;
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

  const id = `pui-${slug}-${nextSequence()}`;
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
    values: searchSnapshot([]),
    multiple: false,
    query: '',
    displayQuery: '',
    activeToken: '',
    open: inline,
    disabled: false,
    readOnly: false,
    active: '',
    activeValue: '',
    visible: searchSnapshot([]),
    visibleGroups: searchSnapshot([]),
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

  const visibleItems = (run: RunHandle<AllSearchRootProps>, span = resolveSpan(run)) => {
    if (!span.active) return [];
    const items = itemsOf(run);
    if (!run.props.get().filter) return items;
    const q = fold(span.query.trim());
    if (!q) return items;
    return items.filter((i) => {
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
    const items = visibleItems(run, span);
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
      completionQueryState.set(span.active ? span.query : '', 'reason: autocomplete target query');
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
    const visible = indexedSearchList(
      items.map((item) => item.id),
      published.visible
    );
    const groupParts = run.anatomy.partsOf(family, 'group');
    const visibleGroups: string[] = [];
    if (groupParts.length > 0 && items.length > 0) {
      for (const groupPart of groupParts) {
        const gid = groupPart.id;
        if (typeof gid !== 'string' || !gid) continue;
        const hasVisibleItem = run.anatomy
          .descendantsOf(family, groupPart, 'item')
          .some((itemPart) => {
            const getItemId = itemPart.getExpose('__searchItemId');
            const itemId = typeof getItemId === 'function' ? getItemId() : undefined;
            return typeof itemId === 'string' && searchIncludes(visible, itemId);
          });
        if (hasVisibleItem) visibleGroups.push(gid);
      }
    }
    const next: SearchContext = {
      id,
      value: value.get(),
      values: indexedSearchList([...currentValues], published.values),
      multiple,
      query: query.get(),
      displayQuery: inlinePreviewAllowed ? completionPreview : query.get(),
      activeToken: span.active ? query.get().slice(span.start, span.end) : '',
      open: open.get(),
      disabled: !!p.disabled,
      readOnly: !!p.readOnly,
      active,
      activeValue: resolvedActiveValue,
      visible,
      visibleGroups: searchSnapshot(visibleGroups, published.visibleGroups),
      label: p.a11yLabel ?? '',
      completionMode,
      completionTarget,
    };
    // All three ordered lists above retain identity when their contents match.
    // The rest of SearchContext consists of strings and booleans.
    if ((Object.keys(next) as (keyof SearchContext)[]).every((key) => next[key] === published[key]))
      return;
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
    if (!run.props.isProvided('open')) {
      open.set(next, 'reason: search open request');
      if (currentRun !== run || viewEpoch !== epoch) return;
      if (!next) {
        active = '';
        previewing = false;
      }
      publish(run);
      if (currentRun !== run || viewEpoch !== epoch) return;
    }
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
    const controlledInput = run.props.isProvided('inputValue');
    if (!controlledInput) {
      queryEdited = true;
      caretOffset = selection ? selection.end : null;
      if (!composing) {
        query.set(next, 'reason: search query request');
        if (!current()) return;
        active = '';
        pendingInitialActiveValue = '';
        previewing = false;
        publish(run);
        if (!current()) return;
        const targetSpan = resolveSpan(run, query.get());
        if (targetSpan.active) requestOpen(true, 'input');
        else if (open.get()) requestOpen(false, 'target-inactive');
        if (!current()) return;
      }
      run.expose.emit('inputValueChange', { value: next, composing });
      return;
    }
    // Controlled inputValue: read live item metadata before emitting so
    // reentrant queries supersede this request without mutating local
    // active/preview/caret state or popup openness if the owner rejects it.
    if (!composing) {
      itemsOf(run);
      if (!current()) return;
    }
    run.expose.emit('inputValueChange', { value: next, composing });
    if (
      composing ||
      currentRun !== run ||
      viewEpoch !== epoch ||
      navigationSequence !== navigation ||
      run.props.get().disabled ||
      run.props.get().readOnly
    )
      return;
    if (query.get() !== next || ownerQuerySequence === ownerQuery) return;
    queryEdited = true;
    caretOffset = selection ? selection.end : null;
    active = '';
    pendingInitialActiveValue = '';
    previewing = false;
    publish(run);
    if (currentRun !== run || viewEpoch !== epoch || navigationSequence !== navigation) return;
    const targetSpan = resolveSpan(run, query.get());
    if (targetSpan.active) requestOpen(true, 'input');
    else if (open.get()) requestOpen(false, 'target-inactive');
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
    const span = resolveSpan(run);
    const text = candidate?.text ?? selectedValue;
    const completionText = candidate?.completion ?? selectedValue;
    const multiSelect = isCombobox && !!run.props.get().multiple;
    const completedInput = multiSelect
      ? ''
      : isAutocomplete && candidate
        ? applyCompletionText(query.get(), span, completionText)
        : text;
    const removing = multiSelect && selectedValues.includes(selectedValue);
    const nextValues = multiSelect
      ? removing
        ? selectedValues.filter((v) => v !== selectedValue)
        : [...selectedValues, selectedValue]
      : [];
    const multiAction = removing ? 'remove' : 'add';
    const result = multiSelect
      ? (nextValues[0] ?? '')
      : isAutocomplete
        ? completedInput
        : selectedValue;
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
    const valuesControlled = multiSelect && run.props.isProvided('values');
    if (multiSelect && !valuesControlled) selectedValues = nextValues;
    if (mode !== 'command' && !run.props.isProvided('value') && !valuesControlled)
      value.set(result, 'reason: search accepted selection');
    if (!isCurrent()) return true;
    if (mode !== 'command' && !run.props.isProvided('inputValue')) {
      previewing = false;
      if (isAutocomplete && candidate) {
        caretOffset = span.start + completionText.length;
      }
      query.set(completedInput, 'reason: search selected label');
    }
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
      const valuesControlled = run.props.isProvided('values');
      if (!valuesControlled) selectedValues = nextValues;
      if (!run.props.isProvided('value') && !valuesControlled)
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
    const valuesControlled = multiple && run.props.isProvided('values');
    if (!run.props.isProvided('values')) selectedValues = [];
    if (!run.props.isProvided('value') && !valuesControlled)
      value.set('', 'reason: combobox clear values');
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
    const target = nextValue ? items.find((i) => i.value === nextValue && !i.disabled) : undefined;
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
      const epoch = viewEpoch;
      caretOffset = nextCaret;
      const span = resolveSpan(run);
      if (!span.active && open.get()) {
        requestOpen(false, 'target-inactive');
        if (currentRun !== run || viewEpoch !== epoch) return;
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
