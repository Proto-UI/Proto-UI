import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asAutocompleteItem,
  type AutocompleteItemProps,
  type AutocompleteItemExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { baseFact, useVisualRules } from '../select/visual-authoring';

export default definePrototype({
  name: 'duostrap-autocomplete-item',
  setup(def) {
    const behavior = asAutocompleteItem();
    const disabled = behavior.getState!('disabled')!;
    const active = behavior.getState!('active')!;
    const selected = behavior.getState!('selected')!;
    const selectedFact = baseFact(def, 'selected', selected, true);

    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 w-full cursor-pointer select-none items-center justify-between gap-2 px-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap'
      ),
    });
    useVisualRules([
      {
        when: (w) => w.state(disabled).eq(true),
        style: tw('text-[#999] cursor-default'),
      },
      {
        when: (w) => w.all(w.state(active).eq(true), w.state(disabled).eq(false)),
        style: tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground'),
      },
      {
        when: (w) => w.all(w.state(selected).eq(true), w.state(disabled).eq(false)),
        style: tw('font-bold'),
      },
    ]);

    return (renderer) =>
      renderer.el('div', {}, [
        renderer.el('span', { style: tw('min-w-0 flex-1') }, [renderer.slot()]),
        renderer.el(
          'span',
          { style: tw('pointer-events-none flex size-3.5 shrink-0 items-center justify-center') },
          renderer.get(selectedFact)
            ? [
                renderer.svg.root(
                  {
                    viewBox: '0 0 24 24',
                    'aria-hidden': 'true',
                    width: 12,
                    height: 12,
                    fill: 'none',
                    stroke: 'currentColor',
                    strokeWidth: 2.5,
                    strokeLinecap: 'round',
                    strokeLinejoin: 'round',
                  },
                  renderer.svg.path({ d: 'm20 6-11 11-5-5' })
                ),
              ]
            : []
        ),
      ]);
  },
}) as unknown as Prototype<AutocompleteItemProps, AutocompleteItemExposes>;
