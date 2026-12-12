import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asCollection } from '@proto.ui/hooks';
import { resolveTabSelection } from './selection';
import { TABS_CONTEXT, TABS_FAMILY } from './shared';
import type { TabsRootAsHookContract, TabsRootExposes, TabsRootProps } from './types';

type TriggerSnapshot = {
  value?: unknown;
  disabled?: unknown;
};

function readTriggerSnapshot(part: { getExpose(key: string): unknown | null }): TriggerSnapshot {
  // P-BASE-TABS-SELECTION-FALLBACK
  const exposed = part.getExpose('__collectionItem');
  const disabledExpose = part.getExpose('disabled');
  const disabled =
    disabledExpose &&
    typeof disabledExpose === 'object' &&
    typeof (disabledExpose as { get?: unknown }).get === 'function'
      ? (disabledExpose as { get(): unknown }).get()
      : undefined;
  const withLiveDisabled = (snapshot: TriggerSnapshot): TriggerSnapshot =>
    typeof disabled === 'undefined' ? snapshot : { ...snapshot, disabled };
  if (typeof exposed === 'function') {
    const next = exposed();
    return next && typeof next === 'object' ? withLiveDisabled(next as TriggerSnapshot) : {};
  }
  return exposed && typeof exposed === 'object' ? withLiveDisabled(exposed as TriggerSnapshot) : {};
}

function hasFocusedTrigger(run: RunHandle<TabsRootProps>): boolean {
  return run.anatomy.order.partsOf(TABS_FAMILY, 'trigger').some((part) => {
    const focusedExpose = part.getExpose('focused');
    return (
      !!focusedExpose &&
      typeof focusedExpose === 'object' &&
      typeof (focusedExpose as { get?: unknown }).get === 'function' &&
      (focusedExpose as { get(): unknown }).get() === true
    );
  });
}

function setupTabsRoot(def: DefHandle<TabsRootProps, TabsRootExposes>): void {
  // P-BASE-TABS-ROLE-SINGLE-SELECTION, P-BASE-TABS-ROOT-SEMANTIC-OWNER
  def.anatomy.claim(TABS_FAMILY, { role: 'root' });
  // P-BASE-TABS-PROTOCOL-INDEPENDENCE
  const collection = asCollection();
  collection.configure({ family: TABS_FAMILY, itemRole: 'trigger' });

  // P-BASE-TABS-PROP-VALUE, P-BASE-TABS-PROP-DEFAULT-VALUE
  // P-BASE-TABS-PROP-ORIENTATION, P-BASE-TABS-PROP-ACTIVATION-MODE
  def.props.define({
    value: { type: 'string', empty: 'fallback' },
    defaultValue: { type: 'string', empty: 'fallback' },
    orientation: { type: 'enum', empty: 'fallback', options: ['horizontal', 'vertical'] },
    activationMode: { type: 'enum', empty: 'fallback', options: ['automatic', 'manual'] },
  });
  def.props.setDefaults({
    defaultValue: '',
    orientation: 'horizontal',
    activationMode: 'automatic',
  });

  // P-BASE-TABS-CONTEXT-VALUE
  def.context.provide(TABS_CONTEXT, {
    value: '',
    activeValue: '',
    orientation: 'horizontal',
    activationMode: 'automatic',
    controlled: false,
    requestedValue: '',
    requestVersion: 0,
    validationVersion: 0,
  });
  const value = def.state.string('value', '');
  let pendingDefaultValue = '';
  let pendingControlledActive = '';
  let activeValue = '';
  let lastRequestVersion = 0;
  let lastValidationVersion = 0;

  // P-BASE-TABS-VALUE-EXPOSE, P-BASE-TABS-VALUE-CHANGE-SIGNAL
  def.expose.state('value', value);
  def.expose.event('valueChange', { payload: 'json' });

  const publishContext = (run: RunHandle<TabsRootProps>) => {
    // P-BASE-TABS-CONTEXT-SYNC, P-BASE-TABS-ACTIVE-VALUE
    const props = run.props.get();
    const next = {
      value: value.get(),
      activeValue,
      orientation: props.orientation,
      activationMode: props.activationMode,
      controlled: run.props.isProvided('value'),
      requestedValue: '',
      requestVersion: lastRequestVersion,
      validationVersion: lastValidationVersion,
    };
    const current = run.context.read(TABS_CONTEXT);
    if (
      current.value === next.value &&
      current.activeValue === next.activeValue &&
      current.orientation === next.orientation &&
      current.activationMode === next.activationMode &&
      current.controlled === next.controlled &&
      current.requestedValue === next.requestedValue &&
      current.requestVersion === next.requestVersion &&
      current.validationVersion === next.validationVersion
    ) {
      return;
    }
    run.context.update(TABS_CONTEXT, next);
  };

  const validateSelection = (run: RunHandle<TabsRootProps>, reason: string) => {
    // P-BASE-TABS-VALID-VALUE-REQUIRED, P-BASE-TABS-SELECTION-FALLBACK
    const controlled = run.props.isProvided('value');
    const pending = controlled ? pendingControlledActive : pendingDefaultValue;
    let firstEnabled = '';
    const currentValue = value.get();
    let valueEnabled = false;
    let activeEnabled = false;
    let pendingFound = false;
    let enabledPending = '';
    for (const part of run.anatomy.order.partsOf(TABS_FAMILY, 'trigger')) {
      const snapshot = readTriggerSnapshot(part);
      const key = snapshot.value;
      if (typeof key !== 'string' || key === '') continue;
      if (key === pending) pendingFound = true;
      if (snapshot.disabled === true) continue;
      if (firstEnabled === '') firstEnabled = key;
      if (key === currentValue) valueEnabled = true;
      if (key === activeValue) activeEnabled = true;
      if (key === pending) enabledPending = key;
    }
    // An initially disabled match consumes the pending request too. Re-enabling
    // it later must not take selection back from the user.
    if (pendingFound) {
      if (controlled) pendingControlledActive = '';
      else pendingDefaultValue = '';
    }
    const selection = resolveTabSelection(
      currentValue,
      controlled,
      valueEnabled,
      firstEnabled,
      enabledPending
    );
    if (selection.value !== currentValue) value.set(selection.value, reason);
    if (enabledPending !== '' || !activeEnabled) {
      activeValue = selection.preferredActive;
    }
    publishContext(run);
  };

  def.context.subscribe(TABS_CONTEXT, (run, next) => {
    // P-BASE-TABS-UNCONTROLLED-UPDATES-VALUE, P-BASE-TABS-CONTROLLED-EMITS-NEXT
    const controlled = run.props.isProvided('value');
    const prevActiveValue = activeValue;
    activeValue = next.activeValue ?? '';
    if (next.requestVersion !== lastRequestVersion) {
      lastRequestVersion = next.requestVersion;
      pendingDefaultValue = '';
      pendingControlledActive = '';
      const requestedValue = next.requestedValue ?? '';
      if (!controlled) {
        value.set(requestedValue, 'reason: tabs value request => uncontrolled value sync');
      }
      run.expose.emit('valueChange', { value: requestedValue });
      validateSelection(run, 'reason: tabs value request => uncontrolled fallback sync');
      return;
    }
    if (next.validationVersion !== lastValidationVersion) {
      lastValidationVersion = next.validationVersion;
      validateSelection(run, 'reason: tabs part validation request => selection fallback');
      return;
    }
    if (activeValue !== prevActiveValue) {
      pendingDefaultValue = '';
      pendingControlledActive = '';
    }
    if (!controlled && next.value !== value.get()) {
      pendingDefaultValue = '';
      value.set(next.value, 'reason: context.subscribe => uncontrolled tabs value sync');
    }
    validateSelection(run, 'reason: tabs context notification => selection fallback');
  });

  def.lifecycle.onCreated((run) => {
    // P-BASE-TABS-CONTROLLED-VALUE, P-BASE-TABS-PROP-DEFAULT-VALUE
    const controlled = run.props.isProvided('value');
    const initialValue = controlled
      ? (run.props.get().value ?? '')
      : (run.props.get().defaultValue ?? '');
    pendingDefaultValue = !controlled ? initialValue : '';
    pendingControlledActive = controlled ? initialValue : '';
    value.set(initialValue, 'reason: lifecycle.onCreated => initialize tabs value');
    activeValue = initialValue;
    lastValidationVersion = 0;
    publishContext(run);
  });

  def.lifecycle.onMounted((run) => {
    validateSelection(run, 'reason: lifecycle.onMounted => tabs selection fallback');
  });

  def.props.watch(['value', 'orientation', 'activationMode'], (run, next) => {
    // P-BASE-TABS-CONTROLLED-VALUE, P-BASE-TABS-CONTEXT-SYNC
    const prevValue = value.get();
    if (run.props.isProvided('value')) {
      pendingDefaultValue = '';
      const nextValue = next.value ?? '';
      value.set(nextValue, 'reason: props.watch(value) => controlled tabs sync');
      if (
        nextValue !== prevValue &&
        (next.activationMode === 'automatic' || !hasFocusedTrigger(run))
      ) {
        activeValue = nextValue;
        pendingControlledActive = nextValue;
      }
    } else {
      pendingControlledActive = '';
    }
    validateSelection(run, 'reason: props.watch => tabs selection fallback');
  });
}

/*
 * P-BASE-TABS criteria outside Tabs-root-internal prototype syntax:
 * - P-BASE-TABS-PROP-NO-EVENT-CALLBACK: absence of event callback props is the implementation.
 * - P-BASE-TABS-VALUE-MATCHING: implemented by Trigger and Content equality checks.
 * - P-BASE-TABS-A11Y-ROLE-TARGETS, P-BASE-TABS-A11Y-RELATIONSHIP-TARGET: implemented by parts.
 * - P-BASE-TABS-DEFAULT-L1-DETACH, P-BASE-TABS-PRESENCE-POLICY: implemented by Content.
 * - P-BASE-TABS-INDICATOR-MEASUREMENT-DEFERRED: Indicator remains a context-only consumer.
 * - P-BASE-TABS-DUPLICATE-VALUE-FALLBACK-DEFERRED: no duplicate-value policy is implemented.
 */

// P-BASE-TABS-AUTHORING-ENTRIES
export const asTabsRoot = defineAsHook<TabsRootProps, TabsRootExposes, TabsRootAsHookContract>({
  name: 'as-tabs-root',
  setup: setupTabsRoot,
});

const tabsRoot = definePrototype({
  name: 'base-tabs-root',
  setup: setupTabsRoot,
});

export default tabsRoot;
