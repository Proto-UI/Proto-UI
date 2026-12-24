import type { DefHandle, RenderFn, RunHandle } from '@proto.ui/core';
import { asAccessible, asFocusable, asTrigger } from '@proto.ui/hooks';
import {
  bindMouseMoveFocus,
  claimMenuItemPart,
  exposeMenuItemMeta,
  isLevelOpenFromContexts,
  isMenuLevelOpen,
  shouldCloseMenuItem,
  trackMenuItemPointer,
  type MenuExtensionsEnv,
  type MenuRadioGroupContext,
} from './extensions-item-helpers';
import type {
  MenuCheckboxItemExposes,
  MenuCheckboxItemProps,
  MenuExtensionFocusReason,
  MenuGroupExposes,
  MenuGroupProps,
  MenuLabelExposes,
  MenuLabelProps,
  MenuRadioGroupExposes,
  MenuRadioGroupProps,
  MenuRadioItemExposes,
  MenuRadioItemProps,
  MenuSeparatorExposes,
  MenuSeparatorProps,
} from './extensions-types';

export function setupMenuGroup<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuGroupProps, MenuGroupExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): RenderFn {
  const { family, groupScopeFamily } = env;

  def.anatomy.claim(family, { role: 'group' });
  def.anatomy.claim(groupScopeFamily, { role: 'root' });
  def.props.define({ a11yLabel: { type: 'string', empty: 'fallback' } });
  def.props.setDefaults({ a11yLabel: '' });
  const name = def.state.string('groupName', '');
  const accessible = asAccessible();
  accessible.role('group');
  accessible.name(name);
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: groupScopeFamily, role: 'label', key: 'label' },
  });
  const sync = (run: RunHandle<MenuGroupProps>) => {
    const hasLabel = run.anatomy.has(groupScopeFamily, 'label');
    name.set(hasLabel ? '' : (run.props.get().a11yLabel ?? ''), 'reason: menu group fallback name');
  };
  def.anatomy.subscribeParts(groupScopeFamily, 'label', sync);
  def.lifecycle.onCreated(sync);
  def.props.watch(['a11yLabel'], sync);
  return (renderer) => [renderer.r.slot()];
}

export function setupMenuLabel<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuLabelProps, MenuLabelExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): RenderFn {
  const { family, groupScopeFamily } = env;

  def.anatomy.claim(family, { role: 'label' });
  def.anatomy.claim(groupScopeFamily, { role: 'label' });
  asAccessible().part(groupScopeFamily, { key: 'label' });
  return (renderer) => [renderer.r.slot()];
}

export function setupMenuSeparator<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuSeparatorProps, MenuSeparatorExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): RenderFn {
  const { family } = env;

  def.anatomy.claim(family, { role: 'separator' });
  const accessible = asAccessible();
  accessible.role('separator');
  accessible.state('orientation', def.state.string('separatorOrientation', 'horizontal'));
  return () => null;
}

export function setupMenuCheckboxItem<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuCheckboxItemProps, MenuCheckboxItemExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): void {
  const {
    slug,
    parentContext,
    panelContext,
    subContext,
    isParentDisabled,
    requestParentClose,
    focusableWhenDisabled,
    readParent,
    readPanel,
    readSub,
  } = env;

  claimMenuItemPart(def, env);
  asTrigger();
  def.props.define({
    checked: { type: 'boolean', empty: 'fallback' },
    defaultChecked: { type: 'boolean', empty: 'fallback' },
    indeterminate: { type: 'boolean', empty: 'fallback' },
    value: { type: 'string', empty: 'fallback' },
    textValue: { type: 'string', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    closeOnCommit: { type: 'boolean', empty: 'fallback' },
    closeOnSelect: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultChecked: false,
    indeterminate: false,
    value: '',
    textValue: '',
    disabled: false,
  });
  const focus = asFocusable<MenuCheckboxItemProps>();
  focus.configure({ disabled: false });
  const checked = def.state.bool('checked', false);
  const indeterminate = def.state.bool('indeterminate', false);
  const checkedA11y = def.state.string('checkedA11y', 'false');
  const disabled = def.state.bool('disabled', false);
  const accessible = asAccessible();
  accessible.role('menuitemcheckbox');
  accessible.nameFromContent();
  accessible.state('checked', checkedA11y);
  accessible.state('disabled', disabled);
  def.expose.state('checked', checked);
  def.expose.state('indeterminate', indeterminate);
  def.expose.state('disabled', disabled);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  const pointer = trackMenuItemPointer(def);
  def.expose.method('focusSelf', (options) => {
    if (focusableWhenDisabled || !disabled.get()) focus.focusSelf(options);
  });
  def.expose.event('checkedChange', { payload: 'json' });
  def.expose.event('select', { payload: 'json' });

  let currentRun: RunHandle<MenuCheckboxItemProps> | null = null;
  exposeMenuItemMeta(def, env, {
    getRun: () => currentRun,
    isDisabled: () => disabled.get(),
    isSubTrigger: false,
  });

  const syncCheckedA11y = () => {
    checkedA11y.set(
      indeterminate.get() ? 'mixed' : checked.get() ? 'true' : 'false',
      'reason: menu checkbox aria-checked'
    );
  };

  const sync = (run: RunHandle<MenuCheckboxItemProps>, initial = false) => {
    currentRun = run;
    const p = run.props.get();
    const parentCtx = readParent(run);
    const panelCtx = readPanel(run);
    const subCtx = readSub(run);
    if (initial || run.props.isProvided('checked')) {
      checked.set(
        run.props.isProvided('checked') ? !!p.checked : !!p.defaultChecked,
        'reason: menu checkbox checked sync'
      );
    }
    if (initial || run.props.isProvided('indeterminate')) {
      indeterminate.set(!!p.indeterminate, 'reason: menu checkbox indeterminate sync');
    }
    syncCheckedA11y();
    const parentDisabled = parentCtx ? isParentDisabled(parentCtx) : false;
    const isDisabled = !!p.disabled || parentDisabled || !!subCtx?.disabled;
    disabled.set(isDisabled, 'reason: menu checkbox disabled');
    focus.setDisabled(focusableWhenDisabled ? false : isDisabled);
    const levelOpen = isLevelOpenFromContexts(env, parentCtx, panelCtx, subCtx);
    focus.setNavParticipation(levelOpen ? 'auto' : 'none');
    pointer.sync(levelOpen && !isDisabled);
  };

  def.context.subscribe(parentContext, (run) => sync(run));
  if (panelContext) def.context.trySubscribe(panelContext, (run) => sync(run));
  def.context.trySubscribe(subContext, (run) => sync(run));
  def.lifecycle.onCreated((run) => sync(run, true));
  def.lifecycle.onMounted((run) => sync(run));
  def.lifecycle.onUnmounted(() => {
    currentRun = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    currentRun = null;
  });
  def.props.watchAll((run) => sync(run));
  def.event.onGlobal('key.down', (_run, event) => {
    if (event.key === ' ' && focus.focused.get() && !disabled.get()) {
      event.control.requestDefaultActionPrevention({
        reason: `${slug}.checkbox-item-space`,
        source: `base-${slug}-checkbox-item`,
      });
    }
  });
  def.event.on('press.commit', (run, ev) => {
    if (disabled.get() || !isMenuLevelOpen(env, run)) return;
    const reason: MenuExtensionFocusReason = ev?.key ? 'keyboard' : 'pointer';
    const p = run.props.get();
    const nextChecked = indeterminate.get() ? true : !checked.get();
    if (!run.props.isProvided('checked')) {
      checked.set(nextChecked, 'reason: menu checkbox toggle');
    }
    if (currentRun !== run) return;
    if (!run.props.isProvided('indeterminate')) {
      indeterminate.set(false, 'reason: menu checkbox clear indeterminate');
    }
    if (currentRun !== run) return;
    syncCheckedA11y();
    const itemValue = p.value ?? '';
    run.expose.emit('checkedChange', { checked: nextChecked, value: itemValue, reason });
    if (currentRun !== run) return;
    run.expose.emit('select', { value: itemValue, reason });
    if (currentRun !== run) return;
    if (shouldCloseMenuItem(run)) requestParentClose(run, 'item.select', reason);
  });
  bindMouseMoveFocus(def, focus, (run) => !disabled.get() && isMenuLevelOpen(env, run));
}

export function setupMenuRadioGroup<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuRadioGroupProps, MenuRadioGroupExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): RenderFn {
  const {
    family,
    parentContext,
    subContext,
    radioGroupFamily,
    radioGroupContext,
    isParentDisabled,
    readParent,
    readSub,
  } = env;

  def.anatomy.claim(family, { role: 'radioGroup' });
  def.anatomy.claim(radioGroupFamily, { role: 'root' });
  def.props.define({
    value: { type: 'string', empty: 'fallback' },
    defaultValue: { type: 'string', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    a11yLabel: { type: 'string', empty: 'fallback' },
  });
  def.props.setDefaults({ defaultValue: '', disabled: false, a11yLabel: '' });
  const value = def.state.string('value', '');
  const disabled = def.state.bool('disabled', false);
  const label = def.state.string('label', '');
  const accessible = asAccessible();
  accessible.role('group');
  accessible.name(label);
  accessible.state('disabled', disabled);
  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  def.expose.event('valueChange', { payload: 'json' });

  let published: MenuRadioGroupContext = { value: '', disabled: false };
  def.context.provide(radioGroupContext, published);
  let currentRun: RunHandle<MenuRadioGroupProps> | null = null;

  const publish = (run: RunHandle<MenuRadioGroupProps>) => {
    const next: MenuRadioGroupContext = { value: value.get(), disabled: disabled.get() };
    if (next.value === published.value && next.disabled === published.disabled) return;
    published = next;
    run.context.update(radioGroupContext, next);
  };

  def.expose.method('requestValue', (nextValue: string, reason = 'programmatic') => {
    const run = currentRun;
    if (!run || disabled.get() || !nextValue) return false;
    if (!run.props.isProvided('value')) {
      value.set(nextValue, 'reason: menu radio group select');
    }
    if (currentRun !== run) return true;
    publish(run);
    if (currentRun !== run) return true;
    run.expose.emit('valueChange', { value: nextValue, reason });
    return true;
  });

  const sync = (run: RunHandle<MenuRadioGroupProps>, initial = false) => {
    currentRun = run;
    const p = run.props.get();
    const parentCtx = readParent(run);
    const subCtx = readSub(run);
    if (initial || run.props.isProvided('value')) {
      value.set(
        run.props.isProvided('value') ? (p.value ?? '') : (p.defaultValue ?? ''),
        'reason: menu radio group value sync'
      );
    }
    const isDisabled =
      !!p.disabled || !!subCtx?.disabled || (parentCtx ? isParentDisabled(parentCtx) : false);
    disabled.set(isDisabled, 'reason: menu radio group disabled');
    label.set(p.a11yLabel ?? '', 'reason: menu radio group label');
    publish(run);
  };

  def.context.subscribe(parentContext, (run) => sync(run));
  def.context.trySubscribe(subContext, (run) => sync(run));
  def.lifecycle.onCreated((run) => sync(run, true));
  def.lifecycle.onMounted((run) => sync(run));
  def.lifecycle.onUnmounted(() => {
    currentRun = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    currentRun = null;
  });
  def.props.watchAll((run) => sync(run));
  return (renderer) => [renderer.r.slot()];
}

export function setupMenuRadioItem<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuRadioItemProps, MenuRadioItemExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): void {
  const {
    slug,
    parentContext,
    panelContext,
    subContext,
    radioGroupFamily,
    radioGroupContext,
    isParentDisabled,
    requestParentClose,
    focusableWhenDisabled,
    readParent,
    readPanel,
    readSub,
  } = env;

  claimMenuItemPart(def, env);
  def.anatomy.claim(radioGroupFamily, { role: 'radioItem' });
  asTrigger();
  def.props.define({
    value: { type: 'string', empty: 'fallback' },
    textValue: { type: 'string', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    closeOnCommit: { type: 'boolean', empty: 'fallback' },
    closeOnSelect: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({ value: '', textValue: '', disabled: false });
  const focus = asFocusable<MenuRadioItemProps>();
  focus.configure({ disabled: false });
  const checked = def.state.bool('checked', false);
  const disabled = def.state.bool('disabled', false);
  const accessible = asAccessible();
  accessible.role('menuitemradio');
  accessible.nameFromContent();
  accessible.state('checked', checked);
  accessible.state('disabled', disabled);
  def.expose.state('checked', checked);
  def.expose.state('disabled', disabled);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  const pointer = trackMenuItemPointer(def);
  def.expose.method('focusSelf', (options) => {
    if (focusableWhenDisabled || !disabled.get()) focus.focusSelf(options);
  });
  def.expose.event('select', { payload: 'json' });

  let currentRun: RunHandle<MenuRadioItemProps> | null = null;
  exposeMenuItemMeta(def, env, {
    getRun: () => currentRun,
    isDisabled: () => disabled.get(),
    isSubTrigger: false,
  });

  const sync = (run: RunHandle<MenuRadioItemProps>) => {
    currentRun = run;
    const p = run.props.get();
    const parentCtx = readParent(run);
    const panelCtx = readPanel(run);
    const subCtx = readSub(run);
    const groupCtx = run.context.tryRead(radioGroupContext);
    const itemVal = p.value ?? '';
    checked.set(!!itemVal && groupCtx?.value === itemVal, 'reason: menu radio item checked');
    const isDisabled =
      !!p.disabled ||
      !!groupCtx?.disabled ||
      !!subCtx?.disabled ||
      (parentCtx ? isParentDisabled(parentCtx) : false);
    disabled.set(isDisabled, 'reason: menu radio item disabled');
    focus.setDisabled(focusableWhenDisabled ? false : isDisabled);
    const levelOpen = isLevelOpenFromContexts(env, parentCtx, panelCtx, subCtx);
    focus.setNavParticipation(levelOpen ? 'auto' : 'none');
    pointer.sync(levelOpen && !isDisabled);
  };

  def.context.subscribe(parentContext, sync);
  if (panelContext) def.context.trySubscribe(panelContext, sync);
  def.context.trySubscribe(subContext, sync);
  def.context.trySubscribe(radioGroupContext, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUnmounted(() => {
    currentRun = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    currentRun = null;
  });
  def.props.watchAll(sync);
  def.event.onGlobal('key.down', (_run, event) => {
    if (event.key === ' ' && focus.focused.get() && !disabled.get()) {
      event.control.requestDefaultActionPrevention({
        reason: `${slug}.radio-item-space`,
        source: `base-${slug}-radio-item`,
      });
    }
  });
  def.event.on('press.commit', (run, ev) => {
    if (disabled.get() || !isMenuLevelOpen(env, run)) return;
    const reason: MenuExtensionFocusReason = ev?.key ? 'keyboard' : 'pointer';
    const itemValue = run.props.get().value ?? '';
    let groupRoot: ReturnType<typeof run.anatomy.partsOf>[number] | undefined;
    try {
      groupRoot = run.anatomy.partsOf(radioGroupFamily, 'root')[0];
    } catch (error) {
      if ((error as { code?: string })?.code !== 'ANATOMY_CLAIM_INVALID') throw error;
    }
    const req = groupRoot?.getExpose('requestValue');
    if (typeof req === 'function') req(itemValue, reason);
    if (currentRun !== run) return;
    run.expose.emit('select', { value: itemValue, reason });
    if (currentRun !== run) return;
    if (shouldCloseMenuItem(run)) requestParentClose(run, 'item.select', reason);
  });
  bindMouseMoveFocus(def, focus, (run) => !disabled.get() && isMenuLevelOpen(env, run));
}
