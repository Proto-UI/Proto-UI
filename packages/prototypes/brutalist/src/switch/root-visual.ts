import { tw, type DefHandle, type ObservedStateHandle, type RunHandle } from '@proto.ui/core';
import type { SwitchRootStateHandles } from '@proto.ui/prototypes-base/switch';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';
import { setupBrutalistActionMotion } from '../motion';
import type { BrutalistSwitchRootProps, BrutalistSwitchRootExposes } from './types';
import { BRUTALIST_SWITCH_VISUAL, normalizeBrutalistSwitchSize } from './visual';

// Paper-cut rocker slot: 24x48 rounded-base track on a 4px hard shadow.
// Hover half-presses the track and press bottoms it out along the shadow axis,
// while the paper Thumb remains the only checked-motion source.
const ROOT_BASE_TOKENS = [
  'peer',
  'inline-flex',
  'relative',
  'h-6',
  'w-12',
  'shrink-0',
  'items-center',
  'rounded-base',
  'border-2',
  'border-black',
  'bg-secondary-background',
  'p-0',
  'outline-none',
  'select-none',
  'font-sans',
  'font-medium',
  'shadow-[4px_4px_0_0_#000]',
].join(' ');

export function setupSwitchRootVisual(
  def: DefHandle<BrutalistSwitchRootProps, BrutalistSwitchRootExposes>,
  switchState: SwitchRootStateHandles,
  invalid?: ObservedStateHandle<boolean, any>
) {
  // P-BRUTALIST-SWITCH-DRAG-DEFERRED: the pinned Thumb's 1.25rem travel
  // is not the zero-padding Root content interval. Reject this extension
  // until one declared range can drive both input and direct presentation.
  def.props.define({
    draggable: { type: 'boolean', empty: 'fallback', validator: (value) => value === false },
    size: { type: 'enum', options: ['default', 'sm'], empty: 'fallback' },
  });
  def.props.setDefaults({ size: 'default', draggable: false });
  const size = def.state.enum('switchVisualSize', 'default', { options: ['default', 'sm'] });
  def.expose.method('getVisualSize', () => size.get());
  def.context.provide(BRUTALIST_SWITCH_VISUAL, { size: 'default' });

  const sync = (run: RunHandle<BrutalistSwitchRootProps>) => {
    const nextSize = normalizeBrutalistSwitchSize(run.props.get().size);
    size.set(nextSize, 'reason: Brutalist Switch Root visual size');
    run.context.update(BRUTALIST_SWITCH_VISUAL, { size: nextSize });
  };
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  def.props.watch(['size'], sync);

  const { checked, disabled, focusVisible, hovered, pressed } = switchState;

  def.feedback.style.use(tw(ROOT_BASE_TOKENS));
  setupBrutalistActionMotion(def);

  def.rule({
    when: (w) => w.state(size).eq('sm'),
    intent: (i) => i.feedback.style.use(tw('h-5 w-9')),
  });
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
  if (invalid)
    def.rule({
      when: (w) => w.state(invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('border-destructive')),
    });
}
