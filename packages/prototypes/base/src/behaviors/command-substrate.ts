import type {
  DefHandle,
  FocusRequestOptions,
  FocusRovingMemberStatus,
  ObservedStateHandle,
  OwnedStateHandle,
  ProtoEventCallback,
  State,
} from '@proto.ui/core';
import { asAccessible, asFocusable, asTrigger } from '@proto.ui/hooks';

export type CommandSubstrateProps = { disabled?: boolean };

export type OverlayCommandSubstrate = {
  disabled: State<boolean>;
  syncDisabled(disabled: boolean): void;
};

export type InteractiveCommandSubstrate<P extends CommandSubstrateProps = CommandSubstrateProps> = {
  disabled: OwnedStateHandle<boolean>;
  hovered: OwnedStateHandle<boolean>;
  focused: ObservedStateHandle<boolean, P>;
  focusVisible: ObservedStateHandle<boolean, P>;
  pressed: OwnedStateHandle<boolean>;
  focusSelf(options?: FocusRequestOptions): void;
  setNavParticipation(navParticipation: 'auto' | 'none'): void;
  setRovingStatus(status: FocusRovingMemberStatus): void;
  resetInteraction(reason: string, options?: { blur?: boolean }): void;
  syncDisabled(disabled: boolean): void;
};

export type InteractiveCommandOptions = {
  focusableWhenDisabled?: boolean;
};

type CommandCoreOptions = {
  accessibleButton: boolean;
  globalSpaceKey: boolean;
  focusableWhenDisabled: boolean;
};

// Space cancellation belongs to the input callback. Activation stays on press.commit.
export function commandSpaceHandler<P extends CommandSubstrateProps>(
  disabled: OwnedStateHandle<boolean>,
  focused: ObservedStateHandle<boolean, P>,
  reason: string,
  source: string
): ProtoEventCallback<P> {
  return (_run, event) => {
    if (disabled.get() || !focused.get() || event.key !== ' ') return;
    event.control.requestDefaultActionPrevention({ reason, source });
  };
}

/**
 * Shared command substrate consuming only core/privileged capabilities
 * (`asAccessible`, `asFocusable`, `asTrigger`) rather than the Button prototype
 * protocol, so each consuming prototype preserves independent Base ownership.
 */
function setupCommandCore<P extends CommandSubstrateProps>(
  def: DefHandle<P, any>,
  reasonPrefix: string,
  options: CommandCoreOptions
): InteractiveCommandSubstrate<P> {
  const accessible = options.accessibleButton ? asAccessible() : null;
  asTrigger();

  def.props.define({ disabled: { type: 'boolean', empty: 'fallback' } } as any);
  def.props.setDefaults({ disabled: false } as any);

  const disabled = def.state.bool('disabled', false);
  const hovered = def.state.bool('hovered', false);
  const pressed = def.state.bool('pressed', false);
  const focusable = asFocusable<P>();
  focusable.configure({ disabled: false });
  const focused = focusable.focused;
  const focusVisible = focusable.focusVisible;

  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.state('pressed', pressed);

  const focusSelf = (focusOptions?: FocusRequestOptions) => {
    if (disabled.get() && !options.focusableWhenDisabled) return;
    focusable.focusSelf(focusOptions);
  };
  def.expose.method('focusSelf', focusSelf);

  if (accessible !== null) {
    accessible.role('button');
    accessible.nameFromContent();
    accessible.state('disabled', disabled);
    accessible.action('activate', { event: 'click' });
  }

  const clearTransient = (reason: string) => {
    hovered.set(false, reason);
    pressed.set(false, reason);
  };
  const syncDisabled = (nextDisabled: boolean) => {
    disabled.set(nextDisabled, `reason: ${reasonPrefix} disabled sync`);
    focusable.setDisabled(nextDisabled && !options.focusableWhenDisabled);
    if (nextDisabled) clearTransient(`reason: ${reasonPrefix} disabled => reset interaction`);
  };
  const resetInteraction = (reason: string, resetOptions?: { blur?: boolean }) => {
    clearTransient(reason);
    if (resetOptions?.blur === true) focusable.blur();
  };

  const onSpaceKeyDown = commandSpaceHandler(
    disabled,
    focused,
    `${reasonPrefix}.space-activation`,
    reasonPrefix
  );
  if (options.globalSpaceKey) {
    def.event.onGlobal('key.down', onSpaceKeyDown);
  } else {
    def.event.on('key.down', onSpaceKeyDown);
  }
  def.event.on('pointer.enter', () => {
    if (!disabled.get()) hovered.set(true, `reason: ${reasonPrefix} pointer.enter`);
  });
  def.event.on('pointer.leave', () => clearTransient(`reason: ${reasonPrefix} pointer.leave`));
  def.event.on('pointer.cancel', () => clearTransient(`reason: ${reasonPrefix} pointer.cancel`));
  def.event.on('press.cancel', () => clearTransient(`reason: ${reasonPrefix} press.cancel`));
  def.event.on('pointer.down', () => {
    if (!disabled.get()) pressed.set(true, `reason: ${reasonPrefix} pointer.down`);
  });
  def.event.on('pointer.up', () => pressed.set(false, `reason: ${reasonPrefix} pointer.up`));
  def.event.on('press.commit', () => {
    pressed.set(false, `reason: ${reasonPrefix} press.commit`);
  });
  // A logical instance may survive view withdrawal. Never replay a previous
  // pointer interaction (or its material deformation) into the replacement view.
  def.lifecycle.onUnmounted(() =>
    clearTransient(`reason: ${reasonPrefix} view unmounted => reset interaction`)
  );

  return {
    disabled,
    hovered,
    focused,
    focusVisible,
    pressed,
    focusSelf,
    setNavParticipation: (navParticipation) => focusable.setNavParticipation(navParticipation),
    setRovingStatus: (status) => focusable.setRovingStatus(status),
    resetInteraction,
    syncDisabled,
  };
}

/** Command substrate for overlay trigger/close parts with button accessibility semantics. */
export function setupOverlayCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string
): OverlayCommandSubstrate {
  const { disabled, syncDisabled } = setupCommandCore(def, reasonPrefix, {
    accessibleButton: true,
    globalSpaceKey: true,
    focusableWhenDisabled: false,
  });
  return { disabled, syncDisabled };
}

/** Command substrate for menu/select trigger and item parts whose consumers own ARIA roles. */
export function setupInteractiveCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string,
  options?: InteractiveCommandOptions
): InteractiveCommandSubstrate {
  return setupCommandCore(def, reasonPrefix, {
    accessibleButton: false,
    globalSpaceKey: false,
    focusableWhenDisabled: options?.focusableWhenDisabled === true,
  });
}
