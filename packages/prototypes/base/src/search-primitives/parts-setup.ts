import { tw, type DefHandle, type RenderFn, type RunHandle } from '@proto.ui/core';
import { asAccessible, asFocusable, asTrigger } from '@proto.ui/hooks';
import type { SearchContext, SearchFamilyEnv } from './family';
import type * as T from './types';

export function setupSearchGroup(
  def: DefHandle<T.SearchGroupProps, T.SearchGroupExposes>,
  env: SearchFamilyEnv
): RenderFn {
  const { slug, family, groupScopeFamily, context, nextSequence, invoke } = env;

  const groupId = `pui-${slug}-group-${nextSequence()}`;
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

export function setupSearchLabel(
  def: DefHandle<T.SearchLabelProps, T.SearchLabelExposes>,
  env: SearchFamilyEnv
): RenderFn {
  const { family, groupScopeFamily } = env;

  def.anatomy.claim(family, { role: 'label' });
  def.anatomy.claim(groupScopeFamily, { role: 'label' });
  asAccessible().part(groupScopeFamily, { key: 'label' });
  return (renderer) => [renderer.r.slot()];
}

export function setupSearchSeparator(
  def: DefHandle<T.SearchSeparatorProps, T.SearchSeparatorExposes>,
  env: SearchFamilyEnv
): RenderFn {
  const { family } = env;

  def.anatomy.claim(family, { role: 'separator' });
  asAccessible().tree({ hidden: true });
  return () => null;
}

export function setupSearchEmpty(
  def: DefHandle<T.SearchEmptyProps, T.SearchEmptyExposes>,
  env: SearchFamilyEnv
) {
  const { family, context } = env;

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

export function setupSearchTrigger(
  def: DefHandle<T.SearchTriggerProps, T.SearchTriggerExposes>,
  env: SearchFamilyEnv
) {
  const { slug, family, context, invoke, inputFocus } = env;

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
