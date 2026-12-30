import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteItem,
  type AutocompleteItemProps,
  type AutocompleteItemExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { baseFact, useBaseVisual } from '../select/authoring-facts';

export default definePrototype({
  name: 'brutalist-autocomplete-item',
  setup(def) {
    const behavior = asAutocompleteItem();
    const disabled = behavior.getState!('disabled')!;
    const active = behavior.getState!('active')!;
    const selectedState = behavior.getState!('selected')!;
    const selectedFact = baseFact(def, 'selected', selectedState, true);

    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 w-full cursor-default select-none items-center justify-between gap-2 rounded-base px-3 py-2 text-sm font-sans font-medium break-words outline-none'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed pointer-events-none')),
      });
      base.rule({
        when: (w) => w.all(w.state(active).eq(true), w.state(disabled).eq(false)),
        intent: (i) => i.feedback.style.use(tw('bg-main text-main-foreground')),
      });
      base.rule({
        when: (w) => w.state(selectedState).eq(true),
        intent: (i) => i.feedback.style.use(tw('font-bold')),
      });
    });

    return (renderer) =>
      renderer.el(
        'div',
        { style: tw('flex min-w-0 w-full items-center justify-between gap-2') },
        [
          renderer.el('span', { style: tw('min-w-0 flex-1 break-words') }, [renderer.slot()]),
          renderer.el(
            'span',
            { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
            renderer.get(selectedFact)
              ? [
                  renderer.svg.root(
                    {
                      viewBox: '0 0 24 24',
                      'aria-hidden': 'true',
                      width: 14,
                      height: 14,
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
        ]
      );
  },
}) as unknown as Prototype<AutocompleteItemProps, AutocompleteItemExposes>;
