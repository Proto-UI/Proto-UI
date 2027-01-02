import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select/trigger/proto';
import {
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_ACTION_MOTION_TOKENS,
} from '../style';
import type { BrutalistSelectTriggerExposes, BrutalistSelectTriggerProps } from './types';

const selectTrigger = definePrototype({
  name: 'brutalist-select-trigger',
  setup(def) {
    // Base owns the combobox behavior and publishes these actual facts once.
    const { disabled, hovered, focusVisible, pressed, placeholder } = asSelectTrigger();
    const { size, appearance } = def.props.define({
      size: { type: 'enum', empty: 'fallback', options: ['sm', 'default'], default: 'default' },
      appearance: {
        type: 'enum',
        empty: 'fallback',
        options: ['flat', 'elevated'],
        default: 'flat',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({
      when: () => true,
      style: tw(
        'flex w-full items-center justify-between gap-2 rounded-base border-2 border-black bg-main text-main-foreground font-sans font-medium px-3 py-2 text-sm whitespace-nowrap outline-none select-none'
      ),
    });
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
    def.rule({
      when: (read) => read.get(size) === 'default',
      style: tw('h-10'),
    });
    def.rule({
      when: (read) => read.get(size) === 'sm',
      style: tw('h-8'),
    });

    // Keep the flat default. Raised controls travel the same hard shadow as Button.
    def.rule({
      when: (read) => read.get(appearance) === 'elevated',
      style: tw('shadow-[4px_4px_0_0_#000]'),
    });
    def.rule({
      when: (read) => read.get(appearance) === 'elevated' && read.get(hovered),
      style: tw(BRUTALIST_HOVER_LIFT_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
    });
    def.rule({
      when: (read) => read.get(appearance) === 'elevated' && read.get(pressed),
      style: tw(BRUTALIST_PRESS_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
    });
    // Placeholder retains paired ink, and flat interactions retain the black edge.
    def.rule({
      when: (read) => read.get(placeholder),
      style: tw('text-main-foreground'),
    });
    def.rule({
      when: (read) => read.get(hovered) || read.get(pressed),
      style: tw('border-black'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });

    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.el('span', { style: tw('pointer-events-none flex shrink-0 items-center') }, [
          r.svg.root(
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
            [r.svg.path({ d: 'm6 9 6 6 6-6' })]
          ),
        ]),
      ]);
  },
}) as Prototype<BrutalistSelectTriggerProps, BrutalistSelectTriggerExposes>;

export default selectTrigger;
