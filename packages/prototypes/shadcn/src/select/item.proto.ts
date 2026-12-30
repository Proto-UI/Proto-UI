import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { baseFact } from './visual-authoring';
import { type ShadcnStyleId } from '../style-scope';
import { definePrototype, tw, type Prototype, type Renderer } from '@proto.ui/core/authoring';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import type { ShadcnSelectItemExposes, ShadcnSelectItemProps } from './types';
import {
  SELECT_ITEM_INDICATOR_STYLE,
  SELECT_ITEM_SURFACE,
  SELECT_TRANSLUCENT_STYLES,
} from './recipes';

function renderCheck(renderer: Renderer, selected: boolean, profile: ShadcnStyleId) {
  const px = profile === 'mira' || profile === 'sera' ? 14 : 16;
  return renderer.el(
    'span',
    {
      style: SELECT_ITEM_INDICATOR_STYLE[profile],
    },
    selected
      ? [
          renderer.svg.root(
            {
              viewBox: '0 0 24 24',
              'aria-hidden': 'true',
              width: px,
              height: px,
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            },
            renderer.svg.path({ d: 'm20 6-11 11-5-5' })
          ),
        ]
      : []
  );
}

const selectItem = definePrototype({
  name: 'shadcn-select-item',
  setup(def) {
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    // P-SHADCN-SELECT-ITEM-BASE-INHERITANCE,
    // P-SHADCN-SELECT-ITEM-CURRENT-BASE-DEVIATIONS
    const state = asSelectItem().stateHandles;
    if (!state) throw new Error('[shadcn-select-item] Select Item must project option states.');
    const disabled = baseFact(def, 'disabled', state.disabled);
    const focused = baseFact(def, 'focused', state.focused);
    const focusVisible = baseFact(def, 'focusVisible', state.focusVisible);
    const pressed = baseFact(def, 'pressed', state.pressed);
    const active = baseFact(def, 'active', state.active);
    const selected = baseFact(def, 'selected', state.selected, true);
    const highlighted = def.derive(
      'highlighted',
      (read) => read.get(active) || read.get(focused) || read.get(focusVisible)
    );

    // P-SHADCN-SELECT-ITEM-CURRENT-VISUAL-SURFACE
    def.rule({
      when: () => true,
      style: tw('relative flex w-full cursor-default items-center outline-none select-none'),
    });
    def.rule({
      when: (w) => w.get(style) === 'new-york-v4',
      // The row reserves its inline-end space for the check indicator with
      // logical inline padding, so the same reservation holds in an RTL row.
      style: tw('gap-2 rounded-sm ps-2 pe-8 py-1.5 text-sm'),
    });
    for (const profile of SELECT_TRANSLUCENT_STYLES)
      def.rule({
        when: (w) => w.get(style) === profile,
        style: tw(SELECT_ITEM_SURFACE[profile]),
      });
    // P-SHADCN-SELECT-ITEM-STATE-DRIVEN-STYLES
    // Base pointer.move hands off Focus/active directly; hovered alone must not
    // leave a second painted row behind after keyboard navigation moves focus.
    def.rule({
      when: (w) => w.get(style) === 'new-york-v4' && w.get(highlighted),
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (w) => w.get(style) === 'new-york-v4' && w.get(pressed),
      style: tw('bg-accent/80'),
    });
    def.rule({
      when: (w) => w.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });

    def.rule({
      when: (w) => w.get(style) !== 'new-york-v4' && w.get(highlighted),
      style: tw('bg-foreground/10 text-accent-foreground'),
    });
    // P-SHADCN-SELECT-ITEM-SELECTED-INDICATOR
    return (r) => r.el('div', {}, [r.slot(), renderCheck(r, r.get(selected), r.get(style))]);
  },
}) as Prototype<ShadcnSelectItemProps, ShadcnSelectItemExposes>;

/** P-SHADCN-SELECT-ITEM-DIRECT-ENTRY; parity is bounded by P-SHADCN-SELECT-ITEM-COMPATIBILITY-SUBSET. */

export default selectItem;
