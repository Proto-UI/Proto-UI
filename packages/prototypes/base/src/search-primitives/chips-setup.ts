import type { DefHandle, RenderFn, RunHandle } from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import type { SearchChipContext, SearchContext, SearchFamilyEnv } from './family';
import { searchIncludes } from './membership';
import type * as T from './types';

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
