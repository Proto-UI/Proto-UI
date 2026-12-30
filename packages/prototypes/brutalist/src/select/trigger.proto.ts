import { definePrototype, tw, type Prototype, type Renderer } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select';
import {
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_ACTION_MOTION_TOKENS,
} from '../style';
import type { BrutalistSelectTriggerExposes, BrutalistSelectTriggerProps } from './types';
import { useBaseVisual } from './authoring-facts';

function renderChevron(renderer: Pick<Renderer, 'svg' | 'el'>) {
  return renderer.el(
    'span',
    { style: tw('pointer-events-none flex shrink-0 items-center') },
    [
      renderer.svg.root(
        {
          viewBox: '0 0 24 24',
          'aria-hidden': 'true',
          width: 16,
          height: 16,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        renderer.svg.path({ d: 'm6 9 6 6 6-6' })
      ),
    ]
  );
}

const selectTrigger = definePrototype({
  name: 'brutalist-select-trigger',
  setup(def) {
    // P-BRUTALIST-SELECT-TRIGGER-SIZE-PROP: public `size` enum `sm | default`; P-BRUTALIST-SELECT-TRIGGER-DEFAULTS restores `default`.
    const { size, appearance } = def.props.define({
      size: { type: 'enum', empty: 'fallback', options: ['sm', 'default'], default: 'default' },
      appearance: {
        type: 'enum',
        empty: 'fallback',
        options: ['flat', 'elevated'],
        default: 'flat',
      },
    });

    // P-BRUTALIST-SELECT-TRIGGER-BASE-INHERITANCE: inherit Base Select Trigger states once.
    // Resting surface (VISUAL-GRAMMAR) + STATE-DRIVEN interaction rules below.
    const state = asSelectTrigger().stateHandles;
    if (!state) {
      throw new Error('[brutalist-select-trigger] Select Trigger must project command states.');
    }
    const { disabled, hovered, focusVisible, pressed, placeholder } = state;
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // P-BRUTALIST-SELECT-TRIGGER-VISUAL-GRAMMAR: resting combobox surface (5px radius, border-2 black, no shadow, bg-main with paired ink and DM Sans 500).
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full items-center justify-between gap-2 rounded-base border-2 border-black bg-main text-main-foreground font-sans font-medium px-3 py-2 text-sm whitespace-nowrap outline-none select-none'
      ),
    });
    // Elevated controls share Button timing; flat keeps its existing geometry
    // and paint. This does not claim upstream prohibits color transitions.
    // Preference changes update the mounted subject.
    def.rule({
      when: (read) =>
        read.get(appearance) === 'elevated' && read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) =>
        read.get(appearance) === 'elevated' && read.get(reducedMotion) !== 'no-preference',
      style: tw('transition-none'),
    });
    // P-BRUTALIST-SELECT-TRIGGER-INTERACTION rules (size→h tokens, placeholder→paired ink, flat hover/press, focus-visible ring, disabled fade).
    def.rule({
      when: (read) => read.get(size) === 'default',
      style: tw('h-10'),
    });
    def.rule({
      when: (read) => read.get(size) === 'sm',
      style: tw('h-8'),
    });
    // P-BRUTALIST-SELECT-TRIGGER-APPEARANCE: additive Proto UI presentation;
    // the upstream-aligned public default and the separate popup remain flat.
    def.rule({
      when: (read) => read.get(appearance) === 'elevated',
      style: tw('shadow-[4px_4px_0_0_#000]'),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.all(w.prop('appearance').eq('elevated'), w.state(hovered).eq(true)),
        intent: (i) =>
          i.feedback.style.use(tw(`${BRUTALIST_HOVER_LIFT_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`)),
      });
      base.rule({
        when: (w) => w.all(w.prop('appearance').eq('elevated'), w.state(pressed).eq(true)),
        intent: (i) =>
          i.feedback.style.use(tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`)),
      });
      // P-BRUTALIST-SELECT-TRIGGER-PLACEHOLDER-STATE: placeholder keeps paired ink on the main fill (muted ink fails 4.5:1 in both themes).
      base.rule({
        when: (w) => w.state(placeholder).eq(true),
        intent: (i) => i.feedback.style.use(tw('text-main-foreground')),
      });
      base.rule({
        when: (w) => w.state(hovered).eq(true),
        intent: (i) => i.feedback.style.use(tw('border-black')),
      });
      base.rule({
        when: (w) => w.state(pressed).eq(true),
        intent: (i) => i.feedback.style.use(tw('border-black')),
      });
      base.rule({
        when: (w) => w.state(focusVisible).eq(true),
        intent: (i) =>
          i.feedback.style.use(
            tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background')
          ),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
      });
    });

    // P-BRUTALIST-SELECT-TRIGGER-CHEVRON: render trailing chevron icon (16x16 path m6 9 6 6 6-6) with pointer-events-none.
    return (renderer) =>
      renderer.el('div', { style: tw('flex w-full items-center justify-between gap-2') }, [
        renderer.slot(),
        renderChevron(renderer),
      ]);
  },
}) as unknown as Prototype<BrutalistSelectTriggerProps, BrutalistSelectTriggerExposes>;

// P-BRUTALIST-SELECT-TRIGGER-ENTRY: `brutalist-select-trigger` is the only public Select trigger entry in this slice.

export default selectTrigger;
