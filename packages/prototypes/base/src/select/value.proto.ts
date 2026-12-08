import type { RunHandle } from '@proto.ui/core';
import { defineAsHook, definePrototype, tw, type DefHandle } from '@proto.ui/core';
import { SELECT_CONTEXT, SELECT_FAMILY } from './shared';
import type { SelectValueAsHookContract, SelectValueExposes, SelectValueProps } from './types';

function setupSelectValue(def: DefHandle<SelectValueProps, SelectValueExposes>) {
  def.anatomy.claim(SELECT_FAMILY, { role: 'value' });
  def.props.define({ placeholder: { type: 'string', empty: 'fallback' } });
  def.props.setDefaults({ placeholder: '' });
  def.feedback.style.use(tw('pointer-events-none'));

  const displayValue = def.state.string('displayValue', '');
  def.expose.state('displayValue', displayValue);
  let mounted = false;
  let renderMissed = false;

  const computeDisplayValue = (run: RunHandle<SelectValueProps>) => {
    const ctx = run.context.read(SELECT_CONTEXT);
    return ctx.textValue || ctx.value || run.props.get().placeholder || '';
  };

  const syncDisplayValue = (run: RunHandle<SelectValueProps>, requestRender: boolean) => {
    const nextValue = computeDisplayValue(run);
    if (nextValue === displayValue.get()) return false;
    displayValue.set(nextValue, 'reason: select value display sync');
    if (!requestRender) return true;
    if (mounted) run.update();
    else renderMissed = true;
    return true;
  };

  def.context.subscribe(SELECT_CONTEXT, (run) => {
    syncDisplayValue(run, true);
  });
  def.lifecycle.onCreated((run) => {
    syncDisplayValue(run, false);
  });
  def.lifecycle.onMounted((run) => {
    mounted = true;
    const hadMissed = renderMissed;
    renderMissed = false;
    const changed = syncDisplayValue(run, true);
    if (!changed && hadMissed) {
      run.update();
    }
  });
  def.lifecycle.onUpdated((run) => {
    syncDisplayValue(run, true);
  });
  def.props.watch(['placeholder'], (run) => {
    syncDisplayValue(run, true);
  });
  def.lifecycle.onUnmounted(() => {
    mounted = false;
    renderMissed = false;
  });

  return () => (displayValue.get() ? [displayValue.get()] : null);
}

export const asSelectValue = defineAsHook<
  SelectValueProps,
  SelectValueExposes,
  SelectValueAsHookContract
>({
  name: 'as-select-value',
  setup: setupSelectValue,
});

const selectValue = definePrototype({ name: 'base-select-value', setup: setupSelectValue });

export default selectValue;
