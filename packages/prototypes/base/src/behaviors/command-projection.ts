import type { DefHandle, FocusRequestOptions, FocusRovingMemberStatus } from '@proto.ui/core';
import { defineAsHook, type AsHook } from '@proto.ui/core/authoring';
import { asFocusable } from '@proto.ui/hooks';
import {
  declareCommand,
  type CommandSubstrateProps,
  type InteractiveCommandOptions,
} from './command-substrate';

export type { CommandSubstrateProps, InteractiveCommandOptions };

type CommandHook = AsHook<ReturnType<typeof declareCommand>>;
type Captured = NonNullable<ReturnType<CommandHook>['stateHandles']>;
export type InteractiveCommandSubstrate = Captured & {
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
  focus.configure({ disabled: false });
  // 投影由所属原型通过 syncDisabled 合并 Field 和宿主策略。避免在同一 owner 重复声明输入。
  def.props.define({ disabled: { type: 'boolean', empty: 'fallback' } });
  def.props.setDefaults({ disabled: false });
  const asInteractiveCommand = defineAsHook({
    name: `${reasonPrefix} interaction`,
    setup(owner) {
      const disabled = owner.state.define<boolean>('disabled', { initialize: () => false });
      return declareCommand(owner, disabled);
    },
  });
  const { disabled, hovered, pressed } = asInteractiveCommand().stateHandles!;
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
      focus.setDisabled(next && !options?.focusableWhenDisabled);
    },
  };
}
