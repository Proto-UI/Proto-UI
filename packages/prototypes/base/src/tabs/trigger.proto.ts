import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asAccessible, asCollectionItem, asFocusable, asTrigger } from '@proto.ui/hooks';
import { commandSpaceHandler } from '../behaviors/command-substrate';
import { matchesTab } from './selection';
import { TABS_CONTEXT, TABS_FAMILY, type TabsContextValue } from './shared';
import type { TabsTriggerAsHookContract, TabsTriggerExposes, TabsTriggerProps } from './types';

function syncSelectedFromContext(
  nextValue: string,
  ownValue: string,
  selected: { set(value: boolean, reason?: string): void }
): void {
  selected.set(matchesTab(ownValue, nextValue), 'reason: tabs context sync => selected');
}

function syncNavParticipationFromContext(
  ctx: TabsContextValue,
  ownValue: string,
  disabled: { get(): boolean },
  focusable: {
    setNavParticipation(value: 'auto' | 'none'): void;
    setRovingStatus(status: { selected?: boolean; active?: boolean }): void;
  }
): void {
  // P-BASE-TABS-ACTIVE-VALUE, P-BASE-TABS-LIST-FOCUS-ROVING
  // P-BASE-TABS-TRIGGER-SELECTED-DERIVED
  const activeValue = ctx.activeValue === '' ? ctx.value : ctx.activeValue;
  const participates = matchesTab(ownValue, activeValue) && !disabled.get();
  focusable.setNavParticipation(participates ? 'auto' : 'none');
  focusable.setRovingStatus({
    selected: matchesTab(ownValue, ctx.value),
    active: participates,
  });
}

function setupTabsTrigger(def: DefHandle<TabsTriggerProps, TabsTriggerExposes>): void {
  const accessible = asAccessible();
  // P-BASE-TABS-TRIGGER-ROLE-TAB, P-BASE-TABS-TRIGGER-PROTOCOL-DEPENDENCY
  // P-BASE-TABS-TRIGGER-NO-BUTTON-DEPENDENCY
  // P-BASE-TABS-TRIGGER-ACTIVATION-REQUESTS-SELECTION
  // P-BASE-TABS-TRIGGER-KEYBOARD-ACTIVATION
  asTrigger();
  // P-BASE-TABS-TRIGGER-FOCUSABLE
  const focusable = asFocusable<TabsTriggerProps>();
  focusable.configure({ disabled: false });
  const focused = focusable.focused;
  const focusVisible = focusable.focusVisible;
  // P-BASE-TABS-TRIGGER-SELECTED-DERIVED, P-BASE-TABS-TRIGGER-SELECTED-EXPOSE
  const selected = def.state.bool('selected', false);
  // P-BASE-TABS-TRIGGER-DISABLED-EXPOSE, P-BASE-TABS-TRIGGER-INTERACTION-STATES
  const disabled = def.state.bool('disabled', false);
  const hovered = def.state.bool('hovered', false);
  const pressed = def.state.bool('pressed', false);
  const relationshipKey = def.state.string('relationshipKey', '');

  // P-BASE-TABS-TRIGGER-CLAIM-ROLE, P-BASE-TABS-TRIGGER-SAME-DOMAIN
  // P-BASE-TABS-TRIGGER-COLLECTION-ITEM
  const collectionItem = asCollectionItem();
  collectionItem.configure({
    family: TABS_FAMILY,
    role: 'trigger',
    getMeta: (run) => {
      const props = run.props.get();
      return {
        value: props.value ?? '',
        disabled: !!props.disabled,
      };
    },
  });

  // P-BASE-TABS-TRIGGER-PROP-VALUE, P-BASE-TABS-TRIGGER-PROP-DISABLED
  def.props.define({
    value: { type: 'string', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({
    value: '',
    disabled: false,
  });

  // P-BASE-TABS-TRIGGER-INTERACTION-STATES, P-BASE-TABS-TRIGGER-CLICK-SIGNAL
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.state('selected', selected);
  def.expose.method('focusSelf', (options) => {
    if (disabled.get()) return;
    focusable.focusSelf(options);
  });
  def.expose.event('click', { payload: 'void' });

  // P-BASE-TABS-TRIGGER-A11Y-ROLE, P-BASE-TABS-TRIGGER-A11Y-SELECTED
  // P-BASE-TABS-TRIGGER-A11Y-DISABLED, P-BASE-TABS-TRIGGER-A11Y-CONTROLS-TARGET
  // P-BASE-TABS-TRIGGER-ACCESSIBLE-NAME
  accessible.part(TABS_FAMILY, { key: relationshipKey });
  accessible.role('tab');
  accessible.nameFromContent();
  accessible.state('selected', selected);
  accessible.state('disabled', disabled);
  accessible.relation('controls', {
    target: { kind: 'part', family: TABS_FAMILY, role: 'content', key: relationshipKey },
  });
  accessible.action('activate', { event: 'click' });

  const syncDisabled = (nextDisabled: boolean) => {
    // P-BASE-TABS-TRIGGER-DISABLED-SUPPRESS-ACTIVATION
    disabled.set(nextDisabled, 'reason: tabs trigger sync disabled');
    focusable.setDisabled(nextDisabled);
    if (nextDisabled) {
      hovered.set(false, 'reason: tabs trigger disabled => hovered');
      pressed.set(false, 'reason: tabs trigger disabled => pressed');
    }
  };

  const requestSelection = (run: RunHandle<TabsTriggerProps>) => {
    // P-BASE-TABS-TRIGGER-ACTIVATION-REQUESTS-SELECTION
    const nextValue = run.props.get().value ?? '';
    if (nextValue === '') return;
    run.context.update(TABS_CONTEXT, (prev: TabsContextValue) => {
      if (prev.value === nextValue) {
        return prev.activeValue === nextValue ? prev : { ...prev, activeValue: nextValue };
      }
      return {
        ...prev,
        value: prev.controlled ? prev.value : nextValue,
        activeValue: nextValue,
        requestedValue: nextValue,
        requestVersion: prev.requestVersion + 1,
      };
    });
  };

  const syncContext = (run: RunHandle<TabsTriggerProps>, next: TabsContextValue) => {
    // P-BASE-TABS-TRIGGER-CONTEXT-CONSUME, P-BASE-TABS-TRIGGER-SELECTED-DERIVED
    const ownValue = run.props.get().value ?? '';
    syncSelectedFromContext(next.value, ownValue, selected);
    syncNavParticipationFromContext(next, ownValue, disabled, focusable);
  };
  def.context.subscribe(TABS_CONTEXT, syncContext);

  def.lifecycle.onCreated((run) => {
    const props = run.props.get();
    relationshipKey.set(props.value ?? '', 'reason: tabs relationship key sync');
    syncDisabled(props.disabled);
  });

  def.lifecycle.onMounted((run) => {
    syncContext(run, run.context.read(TABS_CONTEXT));
    notifyRootToValidateSelection(run);
  });

  def.props.watch(['value'], (run, next) => {
    relationshipKey.set(next.value ?? '', 'reason: tabs relationship key sync');
    syncContext(run, run.context.read(TABS_CONTEXT));
    notifyRootToValidateSelection(run);
  });

  def.props.watch(['disabled'], (run, next) => {
    syncDisabled(next.disabled);
    syncNavParticipationFromContext(
      run.context.read(TABS_CONTEXT),
      next.value ?? '',
      disabled,
      focusable
    );
    notifyRootToValidateSelection(run);
  });

  const updateActiveValue = (run: RunHandle<TabsTriggerProps>) => {
    // P-BASE-TABS-ACTIVE-VALUE
    const nextValue = run.props.get().value ?? '';
    run.context.update(TABS_CONTEXT, (prev) => {
      if (prev.activeValue === nextValue) return prev;
      return { ...prev, activeValue: nextValue };
    });
  };

  const notifyRootToValidateSelection = (run: RunHandle<TabsTriggerProps>) => {
    // P-BASE-TABS-SELECTION-FALLBACK
    run.context.update(TABS_CONTEXT, (prev: TabsContextValue) => ({
      ...prev,
      validationVersion: (prev.validationVersion ?? 0) + 1,
    }));
  };

  def.event.on('press.commit', (run) => {
    // P-BASE-TABS-TRIGGER-DISABLED-SUPPRESS-ACTIVATION
    // P-BASE-TABS-TRIGGER-ACTIVATION-REQUESTS-SELECTION, P-BASE-TABS-TRIGGER-CLICK-SIGNAL
    pressed.set(false, 'reason: tabs trigger press.commit => pressed');
    if (disabled.get()) return;
    run.expose.emit('click');
    if (disabled.get()) return;
    requestSelection(run);
  });

  focused.watch((run, event) => {
    // P-BASE-TABS-TRIGGER-AUTOMATIC-FOCUS-SELECTION
    // P-BASE-TABS-TRIGGER-MANUAL-FOCUS-STABLE
    if (event.type !== 'next' || !event.next) return;
    if (disabled.get()) return;
    const nextValue = run.props.get().value ?? '';
    updateActiveValue(run);
    if (disabled.get()) return;
    const ctx = run.context.read(TABS_CONTEXT);
    if (ctx.activationMode !== 'automatic') return;
    if (nextValue === '' || ctx.value === nextValue) return;
    requestSelection(run);
  });

  // P-BASE-TABS-TRIGGER-KEYBOARD-ACTIVATION
  def.event.onGlobal(
    'key.down',
    commandSpaceHandler(disabled, focused, 'tabs.space-activation', 'base-tabs-trigger')
  );

  def.event.on('pointer.enter', () => {
    // P-BASE-TABS-TRIGGER-INTERACTION-STATES
    if (disabled.get()) return;
    hovered.set(true, 'reason: tabs trigger pointer.enter => hovered');
  });
  const clearPointer = (reason: string) => {
    hovered.set(false, `${reason} => hovered`);
    pressed.set(false, `${reason} => pressed`);
  };
  def.event.on('pointer.leave', () => clearPointer('reason: tabs trigger pointer.leave'));
  def.event.on('pointer.cancel', () => clearPointer('reason: tabs trigger pointer.cancel'));
  def.event.on('press.cancel', () => clearPointer('reason: tabs trigger press.cancel'));
  def.lifecycle.onUnmounted(() => clearPointer('reason: tabs trigger unmounted'));
  def.event.on('pointer.down', () => {
    if (disabled.get()) return;
    pressed.set(true, 'reason: tabs trigger pointer.down => pressed');
  });
  def.event.on('pointer.up', () => {
    pressed.set(false, 'reason: tabs trigger pointer.up => pressed');
  });
}

/*
 * P-BASE-TABS-TRIGGER criteria represented by absence or delegated ownership:
 * - P-BASE-TABS-TRIGGER-NO-ACTIVE-EXPOSE-FIRST-PASS: no active expose is declared.
 * - P-BASE-TABS-TRIGGER-NO-BUTTON-DEPENDENCY: command semantics use core asTrigger/asFocusable.
 */

// P-BASE-TABS-TRIGGER-AUTHORING-ENTRIES
export const asTabsTrigger = defineAsHook<
  TabsTriggerProps,
  TabsTriggerExposes,
  TabsTriggerAsHookContract
>({
  name: 'as-tabs-trigger',
  setup: setupTabsTrigger,
});

const tabsTrigger = definePrototype({
  name: 'base-tabs-trigger',
  setup: setupTabsTrigger,
});

export default tabsTrigger;
