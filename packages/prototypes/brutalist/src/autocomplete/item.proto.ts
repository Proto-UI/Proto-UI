import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteItem,
  type AutocompleteItemProps,
  type AutocompleteItemExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { baseFact } from '../select/authoring-facts';

export default definePrototype({
  name: 'brutalist-autocomplete-item',
  setup(def) {
    const behavior = asAutocompleteItem();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const active = baseFact(def, 'active', behavior.getState!('active')!);
    const selected = baseFact(def, 'selected', behavior.getState!('selected')!);

    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 w-full cursor-default select-none items-center justify-between gap-2 rounded-base px-3 py-2 text-sm font-sans font-medium break-words outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed pointer-events-none'),
    });
    def.rule({
      when: (read) => read.get(active) && !read.get(disabled),
      style: tw('bg-main text-main-foreground'),
    });
    def.rule({
      when: (read) => read.get(selected),
      style: tw('font-bold'),
    });

    return (renderer) =>
      renderer.el('div', {}, [
        renderer.el('span', { style: tw('min-w-0 flex-1 break-words') }, [renderer.slot()]),
        renderer.el(
          'span',
          { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
          renderer.get(selected)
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
      ]);
  },
}) as unknown as Prototype<AutocompleteItemProps, AutocompleteItemExposes>;
