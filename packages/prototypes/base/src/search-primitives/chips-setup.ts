import { asAccessible, type Definition } from '@proto.ui/core/authoring';
import type { SearchFamilyEnv } from './family';
import { searchIncludes } from './membership';
import { setupInputReturn } from './authoring';

export function setupSearchChip(def: Definition, env: SearchFamilyEnv) {
  const { family, context, chipContext, invoke } = env;
  def.anatomy.claim(family, { role: 'chip' });
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const owner = def.context.consume(context);
  const selected = def.state.define<boolean>('selected', { initialize: () => false });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const sync = def.action('syncChip', (run) => {
    const ctx = run.get(owner);
    const value = run.get(props.value);
    run.set(selected, value !== '' && searchIncludes(ctx.values, value));
    run.set(disabled, ctx.disabled || ctx.readOnly || run.get(props.disabled));
  });
  def.observe([owner, props.value, props.disabled], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.context.provide(chipContext, (read) => ({
    value: read.get(props.value),
    disabled: read.get(disabled),
  }));
  const a11y = asAccessible();
  a11y.role('listitem');
  a11y.state('disabled', disabled);
  def.expose.state('selected', selected);
  def.expose.state('disabled', disabled);
  const pending = setupInputReturn(def, family);
  def.expose.method(
    'remove',
    def.action('remove', (run) => {
      const value = run.get(props.value);
      if (run.get(disabled) || value === '') return false;
      const removed = invoke(run, 'removeValue', value, 'chip') === true;
      if (removed && run.isCurrentView()) run.set(pending, true);
      return removed;
    })
  );
  return { selected, disabled };
}
