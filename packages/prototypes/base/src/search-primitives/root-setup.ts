import type { ActionContext, Definition, TextSelectionFacts } from '@proto.ui/core/authoring';
import {
  applyCompletionText,
  fold,
  normalizeSelectedValues,
  resolveCompletionTarget,
} from './completion';
import type { SearchContext, SearchFamilyEnv, SearchItem } from './family';
import { indexedSearchList, searchIncludes } from './membership';
import type { ComboboxValuesChangeDetail } from './types';

type Selection = TextSelectionFacts | null;
type ValueDetail = { value: string; textValue: string; completionText?: string; reason: string };

export function setupSearchRoot(def: Definition, env: SearchFamilyEnv) {
  const {
    slug,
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
  def.anatomy.claim(groupScopeFamily, { role: 'root' });
  const optionalString = {
    type: 'string',
    optional: true,
    controlMode: 'dynamic',
    empty: 'fallback',
  } as const;
  const props = def.props.define({
    value: optionalString,
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    inputValue: optionalString,
    defaultInputValue: optionalString,
    open: { type: 'boolean', optional: true, controlMode: 'dynamic', empty: 'fallback' },
    defaultOpen: { type: 'boolean', default: inline, empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    filter: { type: 'boolean', default: true, empty: 'fallback' },
    loop: { type: 'boolean', default: true, empty: 'fallback' },
    a11yLabel: { type: 'string', default: '', empty: 'fallback' },
  });
  const autocomplete = isAutocomplete
    ? def.props.define({
        completionMode: {
          type: 'enum',
          options: ['list', 'inline', 'both', 'none'],
          default: 'list',
          empty: 'fallback',
        },
        completionTarget: {
          type: 'enum',
          options: ['input', 'token'],
          default: 'input',
          empty: 'fallback',
        },
        completionDelimiter: { type: 'string', default: ' ', empty: 'fallback' },
        completionPrefix: { type: 'string', default: '', empty: 'fallback' },
      })
    : null;
  const combobox = isCombobox
    ? def.props.define({
        multiple: { type: 'boolean', default: false, empty: 'fallback' },
        values: { type: 'string-list', optional: true, controlMode: 'dynamic', empty: 'fallback' },
        defaultValues: { type: 'string-list', default: [], empty: 'fallback' },
      })
    : null;
  const command = isCommand
    ? def.props.define({
        activeValue: optionalString,
        defaultActiveValue: { type: 'string', default: '', empty: 'fallback' },
      })
    : null;
  const value = def.state.define<string>('value', { initialize: () => '' });
  const query = def.state.define<string>('inputValue', { initialize: () => '' });
  const open = def.state.define<boolean>('open', { initialize: () => inline });
  const count = def.state.define<number>('visibleCount', { initialize: () => 0 });
  const collectionCount = def.state.define<number>('collectionCount', { initialize: () => 0 });
  def.expose.state('value', value);
  def.expose.state('inputValue', query);
  def.expose.state('open', open);
  def.expose.state('visibleCount', count);
  def.expose.state('count', collectionCount);
  def.expose.method(
    'getCollectionCount',
    def.action('collectionCount', (run) => run.anatomy.order.partsOf(family, 'item').length)
  );
  def.expose.method(
    'getCollectionItems',
    def.action('collectionItems', (run) => {
      const items = itemsOf(run);
      return items.map((item, index) => ({
        ...item,
        index,
        total: items.length,
        first: index === 0,
        last: index === items.length - 1,
      }));
    })
  );
  const completion = autocomplete
    ? {
        completionQuery: def.state.define<string>('completionQuery', { initialize: () => '' }),
        activeCompletion: def.state.define<string>('activeCompletion', { initialize: () => '' }),
        completionPreview: def.state.define<string>('completionPreview', { initialize: () => '' }),
      }
    : null;
  if (completion) {
    def.expose.state('completionQuery', completion.completionQuery);
    def.expose.state('activeCompletion', completion.activeCompletion);
    def.expose.state('completionPreview', completion.completionPreview);
  }
  const selectedCount = combobox
    ? def.state.define<number>('selectedCount', { initialize: () => 0 })
    : null;
  const activeValue = command
    ? def.state.define<string>('activeValue', { initialize: () => '' })
    : null;
  if (selectedCount) def.expose.state('selectedCount', selectedCount);
  if (activeValue) def.expose.state('activeValue', activeValue);
  const valuesChange = combobox
    ? def.expose.event<ComboboxValuesChangeDetail>('valuesChange')
    : null;
  const activeChange = command
    ? def.expose.event<{ value: string; reason: string }>('activeValueChange')
    : null;
  const valueChange = def.expose.event<ValueDetail>('valueChange');
  const execute = def.expose.event<ValueDetail>('execute');
  const inputChange = def.expose.event<{ value: string; composing: boolean }>('inputValueChange');
  const openChange = def.expose.event<{ open: boolean; reason: string }>('openChange');

  const id = `pui-${slug}-${nextSequence()}`;
  let active = '';
  let pendingInitialActiveValue = '';
  let selectedValues: string[] = [];
  let previewing = false;
  let caretOffset: number | null = null;
  let queryEdited = false;
  let live = false;
  let generation = 0;
  let interaction = 0;
  let ownerQuery = 0;
  let publication = 0;
  let published: SearchContext = {
    id,
    value: '',
    values: indexedSearchList([]),
    multiple: false,
    query: '',
    displayQuery: '',
    activeToken: '',
    open: inline,
    disabled: false,
    readOnly: false,
    active: '',
    activeValue: '',
    visible: indexedSearchList([]),
    visibleGroups: indexedSearchList([]),
    label: '',
    completionMode: 'list',
    completionTarget: 'input',
  };
  const snapshot = def.state.define<SearchContext>('search', { initialize: () => published });
  def.context.provide(context, (read) => read.get(snapshot));
  const enabled = (run: ActionContext) =>
    live && !run.get(props.disabled) && !run.get(props.readOnly);
  const multiple = (run: ActionContext) => !!combobox && run.get(combobox.multiple);
  const ownsValues = (run: ActionContext) =>
    !!combobox && run.get(combobox.values).kind === 'present';
  const resolveSpan = (run: ActionContext) =>
    resolveCompletionTarget(
      run.get(query),
      caretOffset,
      autocomplete ? run.get(autocomplete.completionTarget) : 'input',
      autocomplete ? run.get(autocomplete.completionDelimiter) : ' ',
      autocomplete ? run.get(autocomplete.completionPrefix) : ''
    );
  const visibleItems = (run: ActionContext, items: SearchItem[], span = resolveSpan(run)) => {
    if (!span.active) return [];
    const q = fold(span.query.trim());
    if (!run.get(props.filter) || q === '') return items;
    return items.filter((item) =>
      fold(
        isAutocomplete
          ? `${item.text} ${item.keywords} ${item.completion}`
          : `${item.text} ${item.keywords}`
      ).includes(q)
    );
  };
  const publish = (run: ActionContext, known?: SearchItem[]) => {
    if (!live) return;
    const revision = ++publication;
    const epoch = generation;
    const operation = interaction;
    const items = known ?? itemsOf(run);
    if (!live || epoch !== generation || revision !== publication || operation !== interaction)
      return;
    const multi = multiple(run);
    const controlled = run.get(props.inputValue).kind === 'present';
    const currentValue = run.get(value);
    if (
      !queryEdited &&
      !controlled &&
      run.get(props.defaultInputValue).kind === 'omitted' &&
      !multi &&
      currentValue
    ) {
      const initial = items.find((item) => item.value === currentValue);
      if (initial) run.set(query, isAutocomplete ? initial.completion : initial.text);
    }
    const span = resolveSpan(run);
    const choices = visibleItems(run, items, span);
    const ownerActive = command && run.get(command.activeValue);
    const pending =
      pendingInitialActiveValue &&
      choices.find((item) => item.value === pendingInitialActiveValue && !item.disabled);
    if (ownerActive?.kind === 'present') {
      active = ownerActive.value
        ? (choices.find((item) => item.value === ownerActive.value && !item.disabled)?.id ?? '')
        : '';
    } else if (pending) {
      active = pending.id;
      pendingInitialActiveValue = '';
    } else if (!choices.some((item) => item.id === active && !item.disabled)) {
      active = inline ? (choices.find((item) => !item.disabled)?.id ?? '') : '';
    }
    if (!active) previewing = false;
    const currentValues = multi ? selectedValues : currentValue ? [currentValue] : [];
    const activeItem = run.get(open)
      ? choices.find((item) => item.id === active && !item.disabled)
      : undefined;
    const activeCompletion = activeItem?.completion ?? '';
    const text = run.get(query);
    const preview =
      activeItem && span.active ? applyCompletionText(text, span, activeCompletion) : '';
    const completionMode = autocomplete ? run.get(autocomplete.completionMode) : 'list';
    const showPreview =
      previewing &&
      !controlled &&
      preview &&
      (completionMode === 'inline' || completionMode === 'both');
    const visible = indexedSearchList(
      choices.map((item) => item.id),
      published.visible
    );
    const groups = run.anatomy.order.partsOf(family, 'group');
    const visibleGroups: string[] = [];
    for (let i = 0; i < groups.length && choices.length; i++) {
      const group = groups.at(i);
      const children = run.anatomy.order.descendantsOf(family, group, 'item');
      for (let j = 0; j < children.length; j++) {
        const itemId = children.at(j).getExpose<() => string>('__searchItemId')?.();
        if (itemId && searchIncludes(visible, itemId)) {
          visibleGroups.push(group.id());
          break;
        }
      }
    }
    if (!live || epoch !== generation || revision !== publication || operation !== interaction)
      return;
    run.set(collectionCount, items.length);
    run.set(count, choices.length);
    if (selectedCount) run.set(selectedCount, currentValues.length);
    if (activeValue) run.set(activeValue, activeItem?.value ?? '');
    if (completion) {
      run.set(completion.completionQuery, span.active ? span.query : '');
      run.set(completion.activeCompletion, activeCompletion);
      run.set(completion.completionPreview, preview);
    }
    const next: SearchContext = {
      id,
      value: currentValue,
      values: indexedSearchList([...currentValues], published.values),
      multiple: multi,
      query: text,
      displayQuery: showPreview ? preview : text,
      activeToken: span.active ? text.slice(span.start, span.end) : '',
      open: run.get(open),
      disabled: run.get(props.disabled),
      readOnly: run.get(props.readOnly),
      active,
      activeValue: activeItem?.value ?? '',
      visible,
      visibleGroups: indexedSearchList(visibleGroups, published.visibleGroups),
      label: run.get(props.a11yLabel),
      completionMode,
      completionTarget: autocomplete ? run.get(autocomplete.completionTarget) : 'input',
    };
    if ((Object.keys(next) as (keyof SearchContext)[]).every((key) => next[key] === published[key]))
      return;
    run.set(snapshot, next);
    // 后续只变更活动项时沿用消费者收到的列表快照。
    published = run.get(snapshot);
  };

  // A subscriber of `open` can take the view away. The view that comes back did not ask, so the
  // event goes out only when the view that asked is still there.
  const openRequests = def.state.define<number>('openRequests', { initialize: () => 0 });
  let asked: { epoch: number; open: boolean; reason: string }[] = [];
  def.observe(
    openRequests,
    def.action('reportOpen', (run) => {
      const reports = asked;
      asked = [];
      for (const report of reports)
        if (report.epoch === generation)
          run.emit(openChange, { open: report.open, reason: report.reason });
    })
  );

  // 事件先提交。后续操作必须重读调用方确认的 props，并在卸载或新交互后失效。
  const step = def.state.define<number>('continuation', { initialize: () => 0 });
  let pending: ((run: ActionContext) => void) | undefined;
  const after = (run: ActionContext, resume: (next: ActionContext) => void) => {
    const epoch = generation;
    const operation = interaction;
    pending = (next) => {
      if (epoch === generation && operation === interaction && enabled(next)) resume(next);
    };
    run.set(step, run.get(step) + 1);
  };
  def.observe(
    step,
    def.action('resume', (run) => {
      const resume = pending;
      pending = undefined;
      resume?.(run);
    })
  );
  const requestOpen = (run: ActionContext, next: boolean, reason: string) => {
    if (!enabled(run) || inline || next === run.get(open)) return;
    if (run.get(props.open).kind === 'omitted') {
      run.set(open, next);
      if (!next) {
        active = '';
        previewing = false;
      }
      publish(run);
    }
    asked.push({ epoch: generation, open: next, reason });
    run.set(openRequests, run.get(openRequests) + 1);
  };
  const edit = (run: ActionContext, selection: Selection, items?: SearchItem[]) => {
    queryEdited = true;
    caretOffset = selection?.end ?? null;
    active = '';
    pendingInitialActiveValue = '';
    previewing = false;
    const op = interaction;
    publish(run, items);
    if (op !== interaction) return;
    const target = resolveSpan(run);
    requestOpen(run, target.active, target.active ? 'input' : 'target-inactive');
  };
  const requestQuery = (
    run: ActionContext,
    next: string,
    composing = false,
    selection: Selection = null
  ) => {
    if (!enabled(run)) return;
    const op = ++interaction;
    const version = ownerQuery;
    const items = composing ? [] : itemsOf(run);
    if (op !== interaction || version !== ownerQuery || !enabled(run)) return;
    if (run.get(props.inputValue).kind === 'omitted') {
      queryEdited = true;
      caretOffset = selection?.end ?? null;
      if (!composing) {
        run.set(query, next);
        edit(run, selection, items);
        if (op !== interaction || version !== ownerQuery) return;
      }
    } else if (!composing) {
      after(run, (current) => {
        if (ownerQuery !== version && current.get(query) === next) edit(current, selection);
      });
    }
    run.emit(inputChange, { value: next, composing });
  };

  const select = (run: ActionContext, selected: string, reason: string = 'programmatic') => {
    if (!enabled(run)) return false;
    const op = interaction;
    const version = ownerQuery;
    const items = itemsOf(run);
    if (op !== interaction || version !== ownerQuery || !enabled(run)) return false;
    const free = isAutocomplete && reason === 'free-text' && !!selected;
    if (!free && items.filter((item) => item.value === selected).length !== 1) return false;
    const span = resolveSpan(run);
    const matching = visibleItems(run, items, span).filter((item) => item.value === selected);
    const candidate = matching.length === 1 && !matching[0].disabled ? matching[0] : null;
    if (!candidate && !free) return false;
    interaction++;
    const text = candidate?.text ?? selected;
    const completionText = candidate?.completion ?? selected;
    const multi = multiple(run);
    const completed = multi
      ? ''
      : isAutocomplete && candidate
        ? applyCompletionText(run.get(query), span, completionText)
        : text;
    const removing = multi && selectedValues.includes(selected);
    const values = multi
      ? removing
        ? selectedValues.filter((v) => v !== selected)
        : [...selectedValues, selected]
      : [];
    const result = multi ? (values[0] ?? '') : isAutocomplete ? completed : selected;
    const controlled = multi && ownsValues(run);
    if (multi && !controlled) selectedValues = values;
    if (!isCommand && !controlled && run.get(props.value).kind === 'omitted')
      run.set(value, result);
    if (!isCommand && run.get(props.inputValue).kind === 'omitted') {
      previewing = false;
      if (isAutocomplete && candidate) caretOffset = span.start + completionText.length;
      run.set(query, completed);
    }
    publish(run, items);
    const detail = {
      value: result,
      textValue: text,
      reason,
      ...(isAutocomplete ? { completionText } : {}),
    };
    const confirmed = (current: ActionContext) =>
      ownerQuery === version || current.get(query) === completed;
    const notify = (current: ActionContext) => {
      if (!confirmed(current)) return;
      current.emit(isCommand ? execute : valueChange, detail);
      if (inline) return;
      after(current, (accepted) => {
        if (!confirmed(accepted)) return;
        if (multi) inputFocus(accepted);
        else {
          requestOpen(accepted, false, 'select');
          after(accepted, (final) => {
            if (confirmed(final)) inputFocus(final);
          });
        }
      });
    };
    if (multi && valuesChange) {
      run.emit<ComboboxValuesChangeDetail>(valuesChange, {
        values,
        value: selected,
        action: removing ? 'remove' : 'add',
        reason,
      });
      after(run, notify);
    } else notify(run);
    return true;
  };
  const remove = (run: ActionContext, item: string, reason: string, clear: boolean) => {
    if (!valuesChange || !enabled(run)) return false;
    const multi = multiple(run);
    const values = multi ? selectedValues : run.get(value) ? [run.get(value)] : [];
    if (clear ? !values.length : !item || !values.includes(item)) return false;
    const next = clear ? [] : values.filter((v) => v !== item);
    if ((multi || clear) && !ownsValues(run)) selectedValues = next;
    if (run.get(props.value).kind === 'omitted' && !(multi && ownsValues(run)))
      run.set(value, next[0] ?? '');
    publish(run);
    run.emit<ComboboxValuesChangeDetail>(valuesChange, {
      values: next,
      value: item,
      action: clear ? 'clear' : 'remove',
      reason,
    });
    after(run, (current) =>
      current.emit(valueChange, { value: next[0] ?? '', textValue: '', reason })
    );
    return true;
  };
  const activate = (run: ActionContext, item: SearchItem | undefined, reason: string) => {
    if (!command || run.get(command.activeValue).kind === 'omitted') {
      pendingInitialActiveValue = '';
      active = item?.id ?? '';
      previewing = isAutocomplete && reason === 'keyboard';
      publish(run);
    }
    if (activeChange) run.emit(activeChange, { value: item?.value ?? '', reason });
  };
  const navigate = (run: ActionContext, direction: string) => {
    if (!enabled(run)) return;
    const op = ++interaction;
    const version = ownerQuery;
    const choices = visibleItems(run, itemsOf(run)).filter((item) => !item.disabled);
    if (op !== interaction || version !== ownerQuery || !enabled(run)) return;
    if (direction === 'commit') {
      const item = choices.find((choice) => choice.id === active);
      if (item) select(run, item.value, 'keyboard');
      else if (isAutocomplete) select(run, run.get(query), 'free-text');
      return;
    }
    if (direction === 'escape') {
      requestOpen(run, false, 'escape');
      return;
    }
    const move = (current: ActionContext) => {
      if (!current.get(open) || version !== ownerQuery || !choices.length) return;
      const index = choices.findIndex((item) => item.id === active);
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
      const next = current.get(props.loop)
        ? (raw + choices.length) % choices.length
        : Math.max(0, Math.min(choices.length - 1, raw));
      const choice = choices[next];
      activate(current, choice, 'keyboard');
      after(current, (accepted) => {
        if (active !== choice.id || version !== ownerQuery || !accepted.get(open)) return;
        const contents = accepted.anatomy.order.partsOf(family, 'content');
        if (contents.length)
          contents.at(0).getExpose<(id: string) => void>('__revealActive')?.(choice.id);
      });
    };
    if (run.get(open)) move(run);
    else {
      requestOpen(run, true, 'keyboard');
      after(run, move);
    }
  };
  def.expose.method('select', def.action('select', select));
  def.expose.method('setInputValue', def.action('setInputValue', requestQuery));
  def.expose.method(
    'openPopup',
    def.action('openPopup', (run) => requestOpen(run, true, 'programmatic'))
  );
  def.expose.method(
    'close',
    def.action('close', (run) => requestOpen(run, false, 'dismiss'))
  );
  if (combobox) {
    def.expose.method(
      'getValues',
      def.action('getValues', (run) =>
        multiple(run) ? [...selectedValues] : run.get(value) ? [run.get(value)] : []
      )
    );
    def.expose.method(
      'removeValue',
      def.action('removeValue', (run, item: string, reason: string = 'programmatic') =>
        remove(run, item, reason, false)
      )
    );
    def.expose.method(
      'clearValues',
      def.action('clearValues', (run, reason: string = 'programmatic') =>
        remove(run, '', reason, true)
      )
    );
    def.expose.method(
      'toggleValue',
      def.action('toggleValue', (run, item: string, reason: string = 'programmatic') => {
        if (!item || !enabled(run)) return false;
        return (multiple(run) ? selectedValues.includes(item) : run.get(value) === item)
          ? remove(run, item, reason, false)
          : select(run, item, reason);
      })
    );
  }
  if (command) {
    def.expose.method(
      'setActiveValue',
      def.action('setActiveValue', (run, next: string, reason: string = 'programmatic') => {
        if (!enabled(run)) return false;
        const op = ++interaction;
        const version = ownerQuery;
        const target = next
          ? visibleItems(run, itemsOf(run)).find((item) => item.value === next && !item.disabled)
          : undefined;
        if ((next && !target) || op !== interaction || version !== ownerQuery || !enabled(run))
          return false;
        activate(run, target, reason);
        return true;
      })
    );
  }
  const refresh = def.action('refresh', (run) => publish(run));
  def.expose.method('__refresh', refresh);
  def.expose.method(
    '__syncSelection',
    def.action('syncSelection', (run, observedValue: string, selection: Selection) => {
      if (
        !isAutocomplete ||
        !enabled(run) ||
        (previewing && observedValue === published.displayQuery) ||
        observedValue !== run.get(query)
      )
        return;
      const caret = selection?.end ?? null;
      if (caret === caretOffset) return;
      caretOffset = caret;
      if (!resolveSpan(run).active && run.get(open)) requestOpen(run, false, 'target-inactive');
      publish(run);
    })
  );
  def.expose.method(
    '__activate',
    def.action('activate', (run, targetId: string) => {
      if (!enabled(run)) return;
      const op = ++interaction;
      const version = ownerQuery;
      const target = visibleItems(run, itemsOf(run)).find(
        (item) => item.id === targetId && !item.disabled
      );
      if (target && op === interaction && version === ownerQuery && enabled(run))
        activate(run, target, 'pointer');
    })
  );
  def.expose.method('__navigate', def.action('navigate', navigate));

  const sync = (run: ActionContext, initial = false) => {
    if (!live) return;
    if (combobox) {
      const values = run.get(combobox.values);
      if (values.kind === 'present') selectedValues = normalizeSelectedValues(values.value);
      else if (initial) selectedValues = normalizeSelectedValues(run.get(combobox.defaultValues));
    }
    if (command && initial && run.get(command.activeValue).kind === 'omitted')
      pendingInitialActiveValue = run.get(command.defaultActiveValue);
    const selected = run.get(props.value);
    if (selected.kind === 'present') run.set(value, selected.value ?? '');
    else if (multiple(run) && (initial || ownsValues(run))) run.set(value, selectedValues[0] ?? '');
    else if (initial) run.set(value, run.get(props.defaultValue));
    const input = run.get(props.inputValue);
    const fallback = run.get(props.defaultInputValue);
    if (initial || input.kind === 'present') {
      const next =
        input.kind === 'present'
          ? (input.value ?? '')
          : fallback.kind === 'present'
            ? (fallback.value ?? '')
            : isAutocomplete
              ? run.get(value)
              : '';
      if (run.get(query) !== next) {
        ownerQuery++;
        previewing = false;
        caretOffset = null;
      }
      run.set(query, next);
    }
    const shown = run.get(props.open);
    if (initial || shown.kind === 'present') {
      const next =
        inline || (shown.kind === 'present' ? !!shown.value : run.get(props.defaultOpen));
      run.set(open, next);
      if (!next) {
        active = '';
        previewing = false;
      }
    }
    publish(run);
  };
  def.lifecycle.onCreated(
    def.action('createSearch', (run) => {
      live = true;
      sync(run, true);
    })
  );
  def.lifecycle.onMounted(
    def.action('mountSearch', (run) => {
      live = true;
      generation++;
      sync(run);
    })
  );
  const retire = def.action('retireSearch', (run) => {
    live = false;
    // 先收回仍在 Portal 中的列表；再次挂载时从根节点的真实 open 状态恢复。
    if (!inline && published.open) {
      published = { ...published, open: false, active: '' };
      run.set(snapshot, published);
    }
    generation++;
    interaction++;
    pending = undefined;
  });
  def.lifecycle.onUnmounted(retire);
  def.lifecycle.onBeforeDispose(retire);
  def.observe(
    [
      props.value,
      props.defaultValue,
      props.inputValue,
      props.defaultInputValue,
      props.open,
      props.defaultOpen,
      props.disabled,
      props.readOnly,
      props.filter,
      props.loop,
      props.a11yLabel,
      ...Object.values(autocomplete ?? {}),
      ...Object.values(combobox ?? {}),
      ...Object.values(command ?? {}),
    ],
    def.action('syncSearch', (run) => sync(run))
  );
  def.anatomy.subscribeParts(family, 'item', refresh);
  def.anatomy.subscribeParts(family, 'group', refresh);
  return {
    value,
    inputValue: query,
    open,
    visibleCount: count,
    ...completion,
    ...(selectedCount ? { selectedCount } : {}),
    ...(activeValue ? { activeValue } : {}),
  };
}
