import { tw, type DefHandle, type ObservedStateHandle, type State } from '@proto.ui/core';
import { COMMAND_FOCUS } from '../interactive-surface';
import {
  ACROSS,
  ACROSS_RTL,
  FADE,
  HELD,
  KNOB,
  KNOB_VERTICAL,
  LET_GO,
  UPWARDS,
} from './knob-tokens';

export {
  ACROSS,
  ACROSS_RTL,
  FADE,
  HELD,
  KNOB,
  KNOB_VERTICAL,
  LABEL,
  LET_GO,
  RAIL,
  RAIL_VERTICAL,
  TRACK,
  TRACK_VERTICAL,
  UPWARDS,
  VALUE,
} from './knob-tokens';

type KnobProps = { material?: 'auto' | 'opaque' };

/** Everything that the knobs of the scalar, the Field and the Values slider have in common. */
export function setupKnob(
  def: DefHandle<KnobProps>,
  state: Readonly<
    Record<'disabled' | 'focusVisible', State<boolean>> &
      Record<'orientation' | 'direction', State<string>>
  >,
  held: ObservedStateHandle<boolean, any>,
  kind: 'scalar' | 'values'
): void {
  def.props.define({
    material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
  });
  def.props.setDefaults({ material: 'auto' });
  def.feedback.style.use(tw(KNOB), tw(ACROSS[kind]));
  def.rule({
    when: (w) => w.state(state.orientation).eq('vertical'),
    intent: (i) => i.feedback.style.use(tw(KNOB_VERTICAL), tw(UPWARDS[kind])),
  });
  def.rule({
    when: (w) =>
      w.all(w.state(state.direction).eq('rtl'), w.state(state.orientation).eq('horizontal')),
    intent: (i) => i.feedback.style.use(tw(ACROSS_RTL[kind])),
  });
  def.rule({
    when: (w) => w.state(state.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
  });
  def.rule({
    when: (w) => w.state(state.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('cursor-not-allowed')),
  });

  def.feedback.material.declare({
    version: 2,
    shape: { kind: 'rounded-rect', geometry: 'style' },
    source: { kind: 'in-app-backdrop' },
    fallback: { fill: 'style', foreground: 'style' },
  });
  // At rest the knob is white, as Apple's is. Only a hand on it turns it to glass.
  def.rule({
    when: (w) =>
      w.all(
        w.prop('material').eq('auto'),
        w.state(held).eq(true),
        w.state(state.disabled).eq(false)
      ),
    intent: (i) => i.feedback.material.use({ intent: 'liquid-glass', variant: 'lens', fade: FADE }),
  });

  const move = def.feedback.motion.declareRoot();
  move(LET_GO);
  // The preference is only known for a key that somebody listens to.
  def.meta?.subscribe(['preference.reducedMotion'], () => {});
  held.watch((run, event) => {
    if (event.type !== 'next') return;
    // As a held Button, the knob keeps its size where motion is not wanted. The glass shows the hold.
    const grows = run.meta?.get('preference.reducedMotion') === 'no-preference';
    move(event.next && grows ? HELD : LET_GO);
  });
}
