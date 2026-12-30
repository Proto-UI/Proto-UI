import { defineHook, tw, type DefHandle, type ObservedStateHandle } from '@proto.ui/core';
import type { Definition } from '@proto.ui/core/authoring';
import { asFieldSwitch } from '@proto.ui/prototypes-base/field';
import type { SwitchRootStateHandles } from '@proto.ui/prototypes-base/switch';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch/root/proto';
import { useBaseVisual } from '../field/base-projection';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';
import type { BrutalistSwitchRootProps, BrutalistSwitchRootExposes } from './types';
import { BRUTALIST_SWITCH_VISUAL } from './visual';
import { TRACK_MOTION, TRACK_SMALL, TRACK_STATIC, TRACK_STYLE } from './track';

// 保留公开状态选择器，Field 和独立 Switch 共用同一组视觉规则。
export const useSwitchFacts = defineHook<
  BrutalistSwitchRootProps,
  BrutalistSwitchRootExposes,
  { state: SwitchRootStateHandles },
  Definition
>({
  name: 'brutalist-switch-facts',
  setup(_base, def) {
    const { draggable } = asSwitchRoot();
    // Authoring 读取原始输入，Core 的 validator 只约束已解析的 props。
    const disableDrag = def.action('disableDrag', (run) => run.set(draggable, false));
    def.observe(draggable, disableDrag);
    def.lifecycle.onCreated(disableDrag);
  },
});

export function setupFieldSwitchVisual(def: Definition) {
  const control = asFieldSwitch();
  const binding = control.getAsHookHandle!('as-optional-field-control');
  if (typeof control.stateHandles === 'undefined' || typeof binding === 'undefined')
    throw new Error('[brutalist-field-switch] Missing Base/Field facts.');
  setupSwitchRootVisual(def, control.stateHandles, binding.state.invalid);
}

export function setupSwitchRootVisual(
  def: Definition,
  switchState: SwitchRootStateHandles,
  invalid?: ObservedStateHandle<boolean, any>
) {
  const { size } = def.props.define({
    size: { type: 'enum', options: ['default', 'sm'], default: 'default', empty: 'fallback' },
  });
  def.context.provide(BRUTALIST_SWITCH_VISUAL, (read) => ({ size: read.get(size) }));
  def.expose.action(
    'getVisualSize',
    def.action('getVisualSize', (run) => run.get(size))
  );
  const motion = def.meta.preference('preference.reducedMotion');
  def.rule({ when: () => true, style: TRACK_STYLE });
  def.rule({
    when: (read) => read.get(motion) === 'no-preference',
    style: TRACK_MOTION,
  });
  def.rule({
    when: (read) => read.get(motion) !== 'no-preference',
    style: TRACK_STATIC,
  });
  def.rule({ when: (read) => read.get(size) === 'sm', style: TRACK_SMALL });
  useBaseVisual((base) => setupTrack(base, switchState, invalid));
}

function setupTrack(
  def: DefHandle<BrutalistSwitchRootProps, BrutalistSwitchRootExposes>,
  switchState: SwitchRootStateHandles,
  invalid?: ObservedStateHandle<boolean, any>
) {
  // P-BRUTALIST-SWITCH-DRAG-DEFERRED: the pinned Thumb's 1.25rem travel
  // is not the zero-padding Root content interval. Reject this extension
  // until one declared range can drive both input and direct presentation.
  def.props.define({
    draggable: {
      type: 'boolean',
      empty: 'fallback',
      validator: (value: boolean) => value === false,
    },
  });
  def.props.setDefaults({ draggable: false });
  const { checked, disabled, focusVisible, hovered, pressed } = switchState;

  // P-BRUTALIST-SWITCH-CHECKED-PAIR-INVARIANT — checked swaps fill only, never padding
  def.rule({
    when: (w) => w.state(checked).eq(true),
    intent: (i) => i.feedback.style.use(tw('bg-main')),
  });
  // P-BRUTALIST-SWITCH-INTERACTION — hover half-press along the hard shadow axis
  def.rule({
    when: (w) => w.all(w.state(hovered).eq(true), w.state(pressed).eq(false)),
    intent: (i) =>
      i.feedback.style.use(tw(`${BRUTALIST_HOVER_LIFT_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`)),
  });
  // P-BRUTALIST-SWITCH-INTERACTION — press bottoms out and clears the track shadow
  def.rule({
    when: (w) => w.state(pressed).eq(true),
    intent: (i) =>
      i.feedback.style.use(tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`)),
  });
  // P-BRUTALIST-SWITCH-INTERACTION — focus-visible
  def.rule({
    when: (w) => w.state(focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS)),
  });
  // P-BRUTALIST-SWITCH-INTERACTION — disabled
  def.rule({
    when: (w) => w.state(disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw(BRUTALIST_DISABLED_TOKENS)),
  });
  if (typeof invalid !== 'undefined')
    def.rule({
      when: (w) => w.state(invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('border-destructive')),
    });
}
