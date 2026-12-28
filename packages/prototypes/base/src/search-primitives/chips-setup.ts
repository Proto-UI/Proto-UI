import type { DefHandle, RenderFn, RunHandle } from '@proto.ui/core';
import { asAccessible, asFocusable, asTrigger } from '@proto.ui/hooks';
import type { SearchChipContext, SearchContext, SearchFamilyEnv } from './family';
import { searchIncludes } from './membership';
import type * as T from './types';

export function setupSearchChips(
  def: DefHandle<T.ComboboxChipsProps, T.ComboboxChipsExposes>,
  env: SearchFamilyEnv
): RenderFn {
  const { family, context } = env;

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

export function setupSearchChip(
  def: DefHandle<T.ComboboxChipProps, T.ComboboxChipExposes>,
  env: SearchFamilyEnv
): RenderFn {
  const { family, context, chipContext, invoke, inputFocus } = env;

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
    if (removed && currentRun === run) inputFocus(run);
    return removed;
  });
  const sync = (run: RunHandle<T.ComboboxChipProps>, ctx: SearchContext) => {
    currentRun = run;
    const p = run.props.get();
    const val = p.value ?? '';
    const isDisabled = ctx.disabled || ctx.readOnly || !!p.disabled;
    selected.set(!!val && searchIncludes(ctx.values, val), 'reason: combobox chip selected');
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

export function setupSearchChipRemove(
  def: DefHandle<T.ComboboxChipRemoveProps, T.ComboboxChipRemoveExposes>,
  env: SearchFamilyEnv
): RenderFn {
  const { family, context, chipContext, invoke, inputFocus } = env;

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
  def.context.trySubscribe(chipContext, (run, chip) => sync(run, run.context.read(context), chip));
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
