import {
  asAccessible,
  asFocusable,
  type Definition,
  type Focusable,
  type KeyFacts,
  type StateHandle,
  type TextEditFacts,
} from '@proto.ui/core/authoring';
import type { SearchFamilyEnv } from './family';

// Written out, so that the declarations of the packages that export a hook can name it.
export interface SearchTextTarget {
  readonly disabled: StateHandle<boolean>;
  readonly composing: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
}

export function setupTextTarget(
  def: Definition,
  env: SearchFamilyEnv,
  lineMode: 'single' | 'multiline'
): SearchTextTarget {
  const { inline, isAutocomplete, isCombobox, family, context, invoke } = env;
  const multiline = lineMode === 'multiline';
  def.anatomy.claim(family, { role: 'input' });
  const props = def.props.define({
    placeholder: { type: 'string', default: '', empty: 'fallback' },
    a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    name: { type: 'string', default: '', empty: 'fallback' },
  });
  const textarea = multiline
    ? def.props.define({
        rows: { type: 'number', default: 0, empty: 'fallback' },
        wrap: { type: 'enum', options: ['soft', 'hard'], default: 'soft', empty: 'fallback' },
      })
    : null;
  // 键盘回调里再次导航时，调用方会在当前事件返回前读取活动项。
  const owner = def.context.consume(context, { synchronous: true });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const composing = def.state.define<boolean>('composing', { initialize: () => false });
  const expanded = def.state.define<boolean>('expanded', { initialize: () => inline });
  const hasActive = def.state.define<boolean>('hasActive', { initialize: () => false });
  const canRemove = def.state.define<boolean>('canRemove', { initialize: () => false });
  const sync = def.action('syncEditor', (run) => {
    const ctx = run.get(owner);
    run.set(disabled, ctx.disabled);
    run.set(readOnly, ctx.readOnly);
    if (ctx.disabled || ctx.readOnly) run.set(composing, false);
    run.set(expanded, ctx.open);
    run.set(hasActive, ctx.active !== '');
    run.set(canRemove, isCombobox && ctx.multiple && ctx.query === '' && ctx.values.length > 0);
  });
  def.observe(owner, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onUnmounted(def.action('resetComposition', (run) => run.set(composing, false)));
  const focus = asFocusable();
  focus.configure({ disabled });
  const a11y = asAccessible();
  a11y.role('combobox');
  a11y.name(
    def.derive('label', (read) => {
      const label = read.get(props.a11yLabel);
      return label !== '' ? label : read.get(owner).label;
    })
  );
  a11y.state('disabled', disabled);
  a11y.state('readOnly', readOnly);
  a11y.state('expanded', expanded);
  a11y.state(
    'autocomplete',
    def.derive('autocomplete', (read) => read.get(owner).completionMode)
  );
  a11y.relation('controls', {
    target: def.derive('controls', (read) => read.get(owner).id + '-content'),
  });
  a11y.relation('activeDescendant', {
    target: def.derive('activeDescendant', (read) =>
      read.get(owner).open ? read.get(owner).active : ''
    ),
  });
  def.expose.state('disabled', disabled);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.state('composing', composing);
  def.expose.method('focusSelf', focus.focusSelf);
  const onEdit = def.action<[TextEditFacts], void>('edit', (run, event) => {
    const selection = event.selection.kind === 'some' ? event.selection.value : null;
    if (event.type === 'compositionStart') run.set(composing, true);
    if (event.type === 'input' || event.type === 'compositionEnd') {
      const editing = event.type === 'input' && event.composing;
      run.set(composing, editing);
      invoke(run, 'setInputValue', event.value, editing, selection);
    }
    if (
      event.type === 'selectionChange' &&
      isAutocomplete &&
      !run.get(composing) &&
      !run.get(disabled) &&
      !run.get(readOnly)
    ) {
      invoke(run, '__syncSelection', event.value, selection);
    }
  });
  def.native.textControl({
    lineMode,
    value: def.derive('displayQuery', (read) => read.get(owner).displayQuery),
    disabled,
    readOnly,
    placeholder: props.placeholder,
    name: props.name,
    autoComplete: 'off',
    inputMode: multiline ? 'text' : 'search',
    ...(textarea !== null
      ? {
          wrap: textarea.wrap,
          rows: def.derive('rows', (read) => {
            const rows = read.get(textarea.rows);
            return rows > 0 ? rows : 2;
          }),
        }
      : {}),
    onEdit,
  });
  const direction = (key: string, open: boolean, active: boolean) => {
    if (multiline && !open) return '';
    if (key === 'ArrowDown') return 'next';
    if (key === 'ArrowUp') return 'prev';
    if (key === 'Home' && open) return 'first';
    if (key === 'End' && open) return 'last';
    if (key === 'Enter' && (!multiline || active)) return 'commit';
    if (key === 'Escape' && open) return 'escape';
    return '';
  };
  def.event.on(
    'key.down',
    def.action<[KeyFacts], void>('keyDown', (run, event) => {
      if (!run.get(focus.focused) || run.get(disabled) || run.get(readOnly) || run.get(composing))
        return;
      if (event.key === 'Tab') {
        if (!inline) invoke(run, 'close');
        return;
      }
      if (event.key === 'Backspace' && run.get(canRemove)) {
        const values = run.get(owner).values;
        invoke(run, 'removeValue', values[values.length - 1], 'backspace');
        return;
      }
      const move = direction(event.key, run.get(expanded), run.get(hasActive));
      if (move !== '') invoke(run, '__navigate', move);
    }),
    {
      preventDefault: (read, event) =>
        read.get(focus.focused) &&
        !read.get(disabled) &&
        !read.get(readOnly) &&
        !read.get(composing) &&
        ((event.key === 'Backspace' && read.get(canRemove)) ||
          direction(event.key, read.get(expanded), read.get(hasActive)) !== ''),
    }
  );
  return { disabled, composing, focused: focus.focused, focusVisible: focus.focusVisible };
}
