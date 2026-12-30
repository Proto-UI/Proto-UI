import { defineHook, type DefHandle, type ObservedStateHandle } from '@proto.ui/core';
import { tw } from '@proto.ui/core';
import { tw as authoringTw, type Definition } from '@proto.ui/core/authoring';
import { asFieldSwitch } from '@proto.ui/prototypes-base/field';
import { asSwitchRoot, SWITCH_FAMILY, type SwitchRootStateHandles } from '@proto.ui/prototypes-base/switch';
import { useBaseVisual } from '../field/base-projection';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';
import type { BrutalistSwitchRootProps, BrutalistSwitchRootExposes } from './types';
import { BRUTALIST_SWITCH_VISUAL } from './visual';

// Paper-cut rocker slot: 24x48 rounded-base track on a 4px hard shadow.
// Hover half-presses the track and press bottoms it out along the shadow axis,
// while the paper Thumb remains the only checked-motion source.
const ROOT_BASE_TOKENS =
  'peer inline-flex relative h-6 w-12 shrink-0 items-center rounded-base border-2 border-black bg-secondary-background p-0 outline-none select-none font-sans font-medium shadow-[4px_4px_0_0_#000]';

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
  if (control.stateHandles === undefined || binding === undefined)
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
  const rootId = def.state.define<string>('switchVisualRootId', { initialize: () => '' });
  const syncRootId = def.action('syncVisualRootId', (run) => {
    run.set(rootId, run.anatomy.order.idOfSelf(SWITCH_FAMILY));
  });
  def.lifecycle.onMounted(syncRootId);
  def.lifecycle.onUpdated(syncRootId);
  def.context.provide(BRUTALIST_SWITCH_VISUAL, (read) => ({
    rootId: read.get(rootId),
    size: read.get(size),
  }));
  def.expose.action(
    'getVisualSize',
    def.action('getVisualSize', (run) => run.get(size))
  );
  const motion = def.meta.preference('preference.reducedMotion');
  def.rule({ when: () => true, style: authoringTw(ROOT_BASE_TOKENS) });
  def.rule({
    when: (read) => read.get(motion) === 'no-preference',
    style: authoringTw(BRUTALIST_ACTION_MOTION_TOKENS),
  });
  def.rule({ when: (read) => read.get(motion) !== 'no-preference', style: authoringTw('transition-none') });
  def.rule({ when: (read) => read.get(size) === 'sm', style: authoringTw('h-5 w-9') });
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
    draggable: { type: 'boolean', empty: 'fallback', validator: (value: boolean) => value === false },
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
  if (invalid !== undefined)
    def.rule({
      when: (w) => w.state(invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('border-destructive')),
    });
}
