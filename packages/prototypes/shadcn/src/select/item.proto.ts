import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';
import { definePrototype, tw, type Prototype, type Renderer } from '@proto.ui/core/authoring';
import { asSelectItem } from '@proto.ui/prototypes-base/select/item/proto';
import type { ShadcnSelectItemExposes, ShadcnSelectItemProps } from './types';
import {
  ITEM_INDICATOR_BASE,
  SELECT_ITEM_SURFACE,
  type SelectTranslucentStyle,
} from './recipes';

function renderCheck(renderer: Renderer, selected: boolean, profile: ShadcnStyleId) {
  const px = profile === 'mira' || profile === 'sera' ? 14 : 16;
  return renderer.el(
    'span',
    {
      // Mira takes its size from the SVG; the other profiles reserve the check's width.
      style:
        profile === 'mira'
          ? tw(ITEM_INDICATOR_BASE)
          : profile === 'new-york-v4'
            ? tw(ITEM_INDICATOR_BASE, 'size-3.5')
            : tw(ITEM_INDICATOR_BASE, 'size-4'),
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
    const { disabled, focused, focusVisible, pressed, active, selected } = asSelectItem();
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
    const paintProfile = (profile: SelectTranslucentStyle) =>
      def.rule({
        when: (w) => w.get(style) === profile,
        style: tw(SELECT_ITEM_SURFACE[profile]),
      });
    paintProfile('vega');
    paintProfile('nova');
    paintProfile('maia');
    paintProfile('lyra');
    paintProfile('mira');
    paintProfile('luma');
    paintProfile('sera');
    paintProfile('rhea');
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
