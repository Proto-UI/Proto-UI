import { tw, type DefHandle, type State } from '@proto.ui/core';
import type {
  NumberFieldPartProps,
  NumberFieldStepExposes,
} from '@proto.ui/prototypes-base/number-field';
import { FIELD_FOCUS } from '../content-surface';
import { TYPE_BODY } from '../type-scale';

/**
 * One half of Apple's stepper. Decrement followed by Increment is one capsule of 94 x 32
 * with a line of 1 x 24 between them. Number Field owns the value, activation and focus.
 */
export function setupNumberFieldStepVisual(
  def: DefHandle<NumberFieldPartProps, NumberFieldStepExposes>,
  state: { disabled: State<boolean>; focusVisible: State<boolean> },
  side: 'start' | 'end'
) {
  const pressed = def.state.bool('stepPointerPressed', false);
  const release = () => pressed.set(false, 'reason: step pointer press ended');
  def.event.on('pointer.down', () => {
    if (!state.disabled.get()) pressed.set(true, 'reason: step pointer down');
  });
  def.event.on('pointer.up', release);
  def.event.on('pointer.leave', release);
  def.event.on('pointer.cancel', release);
  def.lifecycle.onUnmounted(release);
  if ('watch' in state.disabled) {
    state.disabled.watch((_run, event) => {
      if (event.type === 'next' && event.next) release();
    });
  }

  def.feedback.style.use(
    tw(
      'relative inline-flex h-8 w-[47px] shrink-0 items-center justify-center bg-stepper font-sans text-foreground select-none outline-none',
      side === 'start' ? 'ms-2 rounded-s-full' : 'rounded-e-full',
      TYPE_BODY
    )
  );
  def.rule({
    when: (w) => w.state(state.disabled).eq(false),
    intent: (i) => i.feedback.style.use(tw('cursor-pointer')),
  });
  def.rule({
    when: (w) => w.all(w.state(state.disabled).eq(false), w.state(pressed).eq(true)),
    intent: (i) => i.feedback.style.use(tw('bg-border')),
  });
  def.rule({
    when: (w) => w.state(state.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS, 'z-10')),
  });
  def.rule({
    when: (w) => w.state(state.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('text-disabled-fill-foreground cursor-not-allowed')),
  });
}
