import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectItem } from '@proto.ui/prototypes-base/select/item/proto';
import type { BrutalistSelectItemExposes, BrutalistSelectItemProps } from './types';

const selectItem = definePrototype({
  name: 'brutalist-select-item',
  setup(def) {
    const { disabled, hovered, focused, focusVisible, pressed, active, selected } = asSelectItem();
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // Selection owns the check only; actual incoming interaction owns the accent pair.
    def.rule({
      when: () => true,
      style: tw(
        'relative flex w-full cursor-default items-center gap-2 rounded-sm border-2 border-transparent pl-2 pr-8 py-1.5 font-sans font-medium text-sm outline-none select-none'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(active) ||
        read.get(hovered) ||
        read.get(focused) ||
        read.get(focusVisible) ||
        read.get(pressed),
      style: tw('bg-main text-main-foreground border-black'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    def.rule({
      when: (read) =>
        read.get(reducedMotion) === 'no-preference' &&
        !read.get(disabled) &&
        (read.get(active) ||
          read.get(hovered) ||
          read.get(focused) ||
          read.get(focusVisible) ||
          read.get(pressed)),
      style: tw('transition-[border-color]'),
    });
    def.rule({
      when: (read) =>
        !(
          read.get(reducedMotion) === 'no-preference' &&
          !read.get(disabled) &&
          (read.get(active) ||
            read.get(hovered) ||
            read.get(focused) ||
            read.get(focusVisible) ||
            read.get(pressed))
        ),
      style: tw('transition-none'),
    });

    // Read the native projected state directly. The slot remains the label;
    // the absolutely positioned indicator must not participate in text flow.
    return (r) =>
      r.el('div', {}, [
        r.el('span', { style: tw('flex flex-1 items-center gap-2 whitespace-nowrap') }, [r.slot()]),
        r.el(
          'span',
          {
            style: tw(
              'pointer-events-none absolute right-2 flex size-3.5 items-center justify-center'
            ),
          },
          r.get(selected)
            ? [
                r.el('span', { style: tw('flex size-4 shrink-0 items-center justify-center') }, [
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
                    r.svg.path({ d: 'm20 6-11 11-5-5' })
                  ),
                ]),
              ]
            : []
        ),
      ]);
  },
}) as Prototype<BrutalistSelectItemProps, BrutalistSelectItemExposes>;

export default selectItem;
