import { definePrototype, tw, type Prototype, type Renderer } from '@proto.ui/core/authoring';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import type { BrutalistSelectItemExposes, BrutalistSelectItemProps } from './types';
import { baseFact } from './authoring-facts';

function renderCheck(renderer: Pick<Renderer, 'svg' | 'el'>, selected: boolean) {
  return renderer.el(
    'span',
    {
      style: tw('pointer-events-none absolute right-2 flex size-3.5 items-center justify-center'),
    },
    selected
      ? renderer.el(
          'span',
          { style: tw('flex size-4 shrink-0 items-center justify-center') },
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
            renderer.svg.path({ d: 'm20 6-11 11-5-5' })
          )
        )
      : null
  );
}

const selectItem = definePrototype({
  name: 'brutalist-select-item',
  setup(def) {
    // P-BRUTALIST-SELECT-ITEM-BASE-INHERITANCE: inherit Base Select Item option states (selected/active/hovered/focused/focusVisible/pressed/disabled) once.
    const state = asSelectItem().stateHandles;
    if (!state) throw new Error('[brutalist-select-item] Select Item must project option states.');
    const disabled = baseFact(def, 'disabled', state.disabled);
    const hovered = baseFact(def, 'hovered', state.hovered);
    const focused = baseFact(def, 'focused', state.focused);
    const focusVisible = baseFact(def, 'focusVisible', state.focusVisible);
    const pressed = baseFact(def, 'pressed', state.pressed);
    const active = baseFact(def, 'active', state.active);
    const selected = baseFact(def, 'selected', state.selected, true);
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const anyHighlight = def.derive(
      'highlighted',
      (read) =>
        read.get(active) ||
        read.get(hovered) ||
        read.get(focused) ||
        read.get(focusVisible) ||
        read.get(pressed)
    );

    // P-BRUTALIST-SELECT-ITEM-VISUAL-GRAMMAR: resting sans full-width item surface (font-sans font-medium text-sm, concentric rounded-sm, gap-2).
    def.rule({
      when: () => true,
      style: tw(
        'relative flex w-full cursor-default items-center gap-2 rounded-sm border-2 border-transparent pl-2 pr-8 py-1.5 font-sans font-medium text-sm outline-none select-none'
      ),
    });
    // P-BRUTALIST-SELECT-ITEM-INTERACTION (active/hovered/focused/focusVisible/pressed → bg-main text-main-foreground; disabled → opacity-50 pointer-events-none) and SELECTED-PAIR-INVARIANT below.
    def.rule({
      when: (read) =>
        read.get(active) ||
        read.get(hovered) ||
        read.get(focused) ||
        read.get(focusVisible),
      style: tw('bg-main text-main-foreground border-black'),
    });
    def.rule({
      when: (read) => read.get(pressed),
      style: tw('bg-main text-main-foreground border-black'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });

    // P-BRUTALIST-SELECT-ITEM-INCOMING-MOTION: explicit Proto extension;
    // pinned upstream has no Item transition. Outgoing paint must not linger.
    def.rule({
      when: (read) =>
        read.get(reducedMotion) === 'no-preference' &&
        !read.get(disabled) &&
        read.get(anyHighlight),
      style: tw('transition-[border-color]'),
    });
    def.rule({
      when: (read) =>
        !(
          read.get(reducedMotion) === 'no-preference' &&
          !read.get(disabled) &&
          read.get(anyHighlight)
        ),
      style: tw('transition-none'),
    });

    // P-BRUTALIST-SELECT-ITEM-SELECTED-PAIR-INVARIANT: selection owns only the check;
    // the pinned upstream applies the accent pair on highlight/hover/focus, not selection.
    // P-BRUTALIST-SELECT-ITEM-SELECTED-INDICATOR
    return (renderer) =>
      renderer.el('div', {}, [
        renderer.el(
          'span',
          { style: tw('flex flex-1 items-center gap-2 whitespace-nowrap') },
          [renderer.slot()]
        ),
        renderCheck(renderer, renderer.get(selected)),
      ]);
  },
}) as unknown as Prototype<BrutalistSelectItemProps, BrutalistSelectItemExposes>;

/** P-BRUTALIST-SELECT-ITEM-ENTRY; parity is bounded by P-BRUTALIST-SELECT-ITEM-SELECTED-INDICATOR. */

export default selectItem;
