import { definePrototype, tw } from '@proto.ui/core/authoring';
import { COMMAND_FOCUS } from '../interactive-surface';
import { asSliderThumb } from '@proto.ui/prototypes-base/slider/thumb/proto';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider/thumb/proto';
import {
  ACROSS,
  ACROSS_RTL,
  FADE,
  HELD,
  KNOB_BASE,
  KNOB_HORIZONTAL,
  KNOB_VERTICAL,
  LET_GO,
  UPWARDS,
} from './knob-tokens';

export type LiquidGlassSliderThumbProps = SliderPartProps & {
  /** `opaque` keeps the knob white while it is held. */
  material?: 'auto' | 'opaque';
};

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-slider-thumb',
  setup(def) {
    const { disabled, pressed, orientation, direction, focusVisible } = asSliderThumb();
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'],
        default: 'auto',
        empty: 'fallback',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({ when: () => true, style: tw(KNOB_BASE) });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'ltr',
      style: tw(KNOB_HORIZONTAL, ACROSS.scalar),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'rtl',
      style: tw(KNOB_HORIZONTAL, ACROSS_RTL.scalar),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(KNOB_VERTICAL, UPWARDS.scalar),
    });
    def.rule({
      when: (read) => !read.get(disabled),
      style: tw('cursor-pointer'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('cursor-not-allowed'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });

    def.view.material({ source: { kind: 'in-app-backdrop' } });
    // At rest the knob is white, as Apple's is. Only a hand on it turns it to glass.
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' && read.get(pressed) && !read.get(disabled),
      material: { intent: 'liquid-glass', variant: 'lens', fade: FADE },
    });

    // As a held Button, the knob keeps its size where motion is not wanted. The glass shows the hold.
    const grows = def.derive(
      'grows',
      (read) => read.get(pressed) && read.get(reducedMotion) === 'no-preference'
    );
    def.view.motion({
      scale: def.derive('scale', (read) => (read.get(grows) ? HELD.scale : LET_GO.scale)),
      stretch: def.derive('stretch', (read) => (read.get(grows) ? HELD.stretch : LET_GO.stretch)),
      response: def.derive('response', (read) =>
        read.get(grows) ? HELD.response : LET_GO.response
      ),
      damping: def.derive('damping', (read) => (read.get(grows) ? HELD.damping : LET_GO.damping)),
    });

    return (r) => r.slot();
  },
});
