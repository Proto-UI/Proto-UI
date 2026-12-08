import type { DefHandle, RunHandle } from '@proto.ui/core';
import { asAccessible, asFocusable, asTextControl } from '@proto.ui/hooks';
import type { SearchContext, SearchFamilyEnv } from './family';
import type * as T from './types';

export function setupTextTarget<
  P extends T.SearchInputProps & { rows?: number; wrap?: 'soft' | 'hard' },
>(def: DefHandle<P, T.SearchInputExposes>, env: SearchFamilyEnv, lineMode: 'single' | 'multiline') {
  const { slug, inline, isAutocomplete, isCombobox, family, context, invoke } = env;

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
    if (ctx.disabled || ctx.readOnly)
      composing.set(false, 'reason: search input composition reset');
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
  def.lifecycle.onUnmounted(() => composing.set(false, 'reason: search input unmounted'));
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
}
