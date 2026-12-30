import type { DefHandle, FocusRequestOptions, FocusRovingMemberStatus } from '@proto.ui/core';
import { asFocusable } from '@proto.ui/hooks';
import {
  asInteractiveCommand,
  type CommandSubstrateProps,
  type InteractiveCommandOptions,
} from './command-substrate';

export type { CommandSubstrateProps, InteractiveCommandOptions };

type Captured = NonNullable<ReturnType<typeof asInteractiveCommand>['stateHandles']>;
export type InteractiveCommandSubstrate = Omit<Captured, 'disabledInput'> & {
  focusSelf(options?: FocusRequestOptions): void;
  setNavParticipation(mode: 'auto' | 'none'): void;
  setRovingStatus(status: FocusRovingMemberStatus): void;
  resetInteraction(reason: string, options?: { blur?: boolean }): void;
  syncDisabled(disabled: boolean): void;
};

/** 旧原型须在自身的捕获范围内公开状态，样式家族从父级 Item 或 Trigger 读取这些状态。 */
export function projectInteractiveCommand(
  def: DefHandle<CommandSubstrateProps, any>,
  reasonPrefix: string,
  options?: InteractiveCommandOptions
): InteractiveCommandSubstrate {
  const focus = asFocusable<CommandSubstrateProps>();
  const command = asInteractiveCommand(options);
  if (!command.stateHandles) throw new Error('Missing interactive command state handles');
  const { disabled, hovered, pressed } = command.stateHandles;
  const { focused, focusVisible } = focus;
  const focusSelf = (request?: FocusRequestOptions) => {
    if (!disabled.get() || options?.focusableWhenDisabled) focus.focusSelf(request);
  };
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('pressed', pressed);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.method('focusSelf', focusSelf);
  return {
    disabled,
    hovered,
    pressed,
    focused,
    focusVisible,
    focusSelf,
    setNavParticipation: (mode) => focus.setNavParticipation(mode),
    setRovingStatus: (status) => focus.setRovingStatus(status),
    resetInteraction(reason, resetOptions) {
      hovered.set(false, reason);
      pressed.set(false, reason);
      if (resetOptions?.blur) focus.blur();
    },
    syncDisabled(next) {
      disabled.set(next, `reason: ${reasonPrefix} disabled sync`);
    },
  };
}
