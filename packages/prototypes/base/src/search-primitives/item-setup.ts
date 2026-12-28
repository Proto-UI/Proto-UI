import { tw, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asAccessible, asCollectionItem, asTrigger } from '@proto.ui/hooks';
import type { SearchContext, SearchFamilyEnv } from './family';
import { searchIncludes } from './membership';
import type * as T from './types';

export function setupSearchItem(
  def: DefHandle<T.AutocompleteItemProps, T.SearchItemExposes>,
  env: SearchFamilyEnv
) {
  const {
    slug,
    mode,
    isAutocomplete,
    isCombobox,
    family,
    groupScopeFamily,
    context,
    nextSequence,
    invoke,
  } = env;

  const id = `pui-${slug}-option-${nextSequence()}`;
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
    const shown = searchIncludes(ctx.visible, id);
    visible.set(shown, 'reason: search option visibility');
    hidden.set(!shown, 'reason: search option a11y visibility');
    disabled.set(ctx.disabled || !!p.disabled, 'reason: search option disabled');
    active.set(ctx.open && ctx.active === id && !disabled.get(), 'reason: search active option');
    const itemCompletion = isAutocomplete ? p.completionText || p.textValue || p.value : p.value;
    selected.set(
      mode === 'command'
        ? active.get()
        : isCombobox && ctx.multiple
          ? searchIncludes(ctx.values, p.value)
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
