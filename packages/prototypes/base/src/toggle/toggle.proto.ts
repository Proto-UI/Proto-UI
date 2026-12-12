import type { DefHandle, RunHandle } from '@proto.ui/core';
import { defineAsHook, definePrototype } from '@proto.ui/core';
import { asAccessible, asControlLabel, asFocusable, asTrigger } from '@proto.ui/hooks';
import { commandSpaceHandler } from '../behaviors/command-substrate';
import type { ToggleAsHookContract, ToggleExposes, ToggleProps, ToggleStateHandles } from './types';

export type { ToggleProps, ToggleExposes, ToggleStateHandles, ToggleAsHookContract } from './types';

function setupToggle(def: DefHandle<ToggleProps, ToggleExposes>): void {
  const accessible = asAccessible();
  // P-BASE-TOGGLE-ROLE-ACTIVE-CONTROL, P-BASE-TOGGLE-PROTOCOL-INDEPENDENCE
  // P-BASE-TOGGLE-TRIGGER-SEMANTICS
  asTrigger();

  // P-BASE-TOGGLE-PROP-ACTIVE, P-BASE-TOGGLE-PROP-DEFAULT-ACTIVE
  // P-BASE-TOGGLE-PROP-DISABLED, P-BASE-TOGGLE-PROP-NO-EVENT-CALLBACK
  def.props.define({
    active: { type: 'boolean', empty: 'fallback' },
    defaultActive: { type: 'boolean', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultActive: false,
    disabled: false,
  });

  // P-BASE-TOGGLE-ACTIVE-EXPOSE, P-BASE-TOGGLE-ACTIVE-SCOPED-NAME
  // P-BASE-TOGGLE-ACTIVE-NOT-CHECKED, P-BASE-TOGGLE-ACTIVE-NOT-TRANSIENT-PRESSED
  const active = def.state.bool('active', false);
  // P-BASE-TOGGLE-DISABLED-EXPOSE
  const disabled = def.state.bool('disabled', false);
  // P-BASE-TOGGLE-POINTER-HOVER
  const hovered = def.state.bool('hovered', false);
  // P-BASE-TOGGLE-PRESS-LIFECYCLE
  const pressed = def.state.bool('pressed', false);
  // P-BASE-TOGGLE-FOCUSABLE, P-BASE-TOGGLE-DISABLED-REJECT-FOCUS
  const focusable = asFocusable<ToggleProps>();
  focusable.configure({ disabled: false });

  const focused = focusable.focused;
  const focusVisible = focusable.focusVisible;

  def.expose.state('active', active);
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.state('pressed', pressed);
  // P-BASE-TOGGLE-REQUEST-FOCUS, P-BASE-TOGGLE-DISABLED-REJECT-FOCUS
  def.expose.method('focusSelf', (options) => {
    if (disabled.get()) return;
    focusable.focusSelf(options);
  });
  // P-BASE-TOGGLE-ACTIVE-CHANGE-SIGNAL, P-BASE-TOGGLE-ACTIVE-CHANGE-PROTOCOL-NAME
  def.expose.event('activeChange', { payload: 'json' });

  // P-BASE-TOGGLE-ACCESSIBLE-ROLE
  accessible.role('button');
  // P-BASE-TOGGLE-ACCESSIBLE-NAME
  accessible.nameFromContent();
  // P-BASE-TOGGLE-A11Y-PRESSED
  accessible.state('pressed', active);
  accessible.state('disabled', disabled);
  accessible.action('activate', { event: 'activeChange' });

  const activate = (run: RunHandle<ToggleProps>, isCurrent: () => boolean = () => true) => {
    if (disabled.get() || !isCurrent()) return;
    pressed.set(false, 'reason: toggle activation => pressed');
    if (disabled.get() || !isCurrent()) return;
    const nextActive = !active.get();
    if (!run.props.isProvided('active')) {
      active.set(nextActive, 'reason: toggle activation => active');
    }
    if (disabled.get() || !isCurrent()) return;
    run.expose.emit('activeChange', { active: nextActive });
  };
  asControlLabel().target<ToggleProps>((run, request) => {
    const isCurrent = () => !disabled.get() && request.isCurrent();
    if (!isCurrent()) return;
    focusable.focusSelf({ reason: request.source === 'pointer' ? 'pointer' : 'programmatic' });
    if (isCurrent()) activate(run, isCurrent);
  });

  const clearTransientInteraction = (reason: string) => {
    hovered.set(false, reason);
    pressed.set(false, reason);
  };
  // P-BASE-TOGGLE-TRANSIENT-CLEANUP: active belongs to the logical instance.
  def.lifecycle.onUnmounted(() =>
    clearTransientInteraction('reason: toggle view unmounted => reset interaction')
  );

  // P-BASE-TOGGLE-DISABLED-EXPOSE, P-BASE-TOGGLE-DISABLED-CLEAR-TRANSIENT
  const syncDisabled = (nextDisabled: boolean) => {
    disabled.set(nextDisabled, 'reason: toggle sync disabled');
    focusable.setDisabled(nextDisabled);
    if (nextDisabled) {
      clearTransientInteraction('reason: toggle disabled => reset transient interaction');
    }
  };

  // P-BASE-TOGGLE-CONTROLLED-ACTIVE, P-BASE-TOGGLE-CONTROLLED-EMITS-NEXT
  // P-BASE-TOGGLE-UNCONTROLLED-UPDATES-ACTIVE
  def.lifecycle.onCreated((run) => {
    const props = run.props.get();
    active.set(
      run.props.isProvided('active') ? props.active === true : props.defaultActive === true,
      'reason: toggle initialize active'
    );
    syncDisabled(props.disabled);
  });

  // P-BASE-TOGGLE-CONTROLLED-ACTIVE
  def.props.watch(['active'], (run, next) => {
    if (!run.props.isProvided('active')) return;
    active.set(next.active === true, 'reason: toggle controlled active sync');
  });

  // P-BASE-TOGGLE-DISABLED-EXPOSE, P-BASE-TOGGLE-DISABLED-CLEAR-TRANSIENT
  def.props.watch(['disabled'], (_run, next) => {
    syncDisabled(next.disabled);
  });

  // P-BASE-TOGGLE-KEYBOARD-ACTIVATION, P-BASE-TOGGLE-KEYBOARD-SPACE-PREVENT-DEFAULT
  def.event.onGlobal(
    'key.down',
    commandSpaceHandler(disabled, focused, 'toggle.space-activation', 'base-toggle')
  );

  // P-BASE-TOGGLE-POINTER-HOVER
  def.event.on('pointer.enter', () => {
    if (disabled.get()) return;
    hovered.set(true, 'reason: toggle pointer.enter => hovered');
  });
  def.event.on('pointer.leave', () => {
    hovered.set(false, 'reason: toggle pointer.leave => hovered');
    pressed.set(false, 'reason: toggle pointer.leave => pressed');
  });
  def.event.on('pointer.cancel', () => {
    hovered.set(false, 'reason: toggle pointer.cancel => hovered');
    pressed.set(false, 'reason: toggle pointer.cancel => pressed');
  });
  def.event.on('press.cancel', () =>
    clearTransientInteraction('reason: toggle press.cancel => reset interaction')
  );

  // P-BASE-TOGGLE-PRESS-LIFECYCLE
  def.event.on('pointer.down', () => {
    if (disabled.get()) return;
    pressed.set(true, 'reason: toggle pointer.down => pressed');
  });
  def.event.on('pointer.up', () => {
    pressed.set(false, 'reason: toggle pointer.up => pressed');
  });

  // P-BASE-TOGGLE-ACTIVATION-FLIPS-ACTIVE, P-BASE-TOGGLE-DISABLED-SUPPRESS-ACTIVATION
  // P-BASE-TOGGLE-UNCONTROLLED-UPDATES-ACTIVE, P-BASE-TOGGLE-CONTROLLED-EMITS-NEXT
  def.event.on('press.commit', (run) => {
    pressed.set(false, 'reason: toggle press.commit => pressed');
    activate(run);
  });
}

/*
 * P-BASE-TOGGLE criteria outside Toggle-internal prototype syntax:
 * - P-BASE-TOGGLE-SINGLE-SUBJECT: absence of group membership and collection syntax is the implementation.
 * - P-BASE-TOGGLE-NO-ANATOMY-PARTS: absence of anatomy roles is the implementation.
 * - P-BASE-TOGGLE-CLICK-DEFERRED: absence of a `click` expose event is the implementation.
 * - P-BASE-TOGGLE-PROP-LABEL-DEFERRED: naming uses content or InstanceAssociations.controlLabel; no `label` prop is accepted.
 * - P-BASE-TOGGLE-NO-FORM-INTEGRATION: no form props or form submission surface are accepted.
 * - P-BASE-TOGGLE-NO-VISUAL-VARIANT-CORE: visual parameters are owned by downstream styled prototypes.
 */

// P-BASE-TOGGLE-AUTHORING-ENTRIES
export const asToggle = defineAsHook<ToggleProps, ToggleExposes, ToggleAsHookContract>({
  name: 'as-toggle',
  setup: setupToggle,
});

const toggle = definePrototype({
  name: 'base-toggle',
  setup: setupToggle,
});

export default toggle;
