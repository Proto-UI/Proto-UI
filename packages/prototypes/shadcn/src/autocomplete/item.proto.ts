import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from '../combobox/base-facts';
import { asAutocompleteItem } from '@proto.ui/prototypes-base/autocomplete';
import type { AutocompleteItemProps, AutocompleteItemExposes } from './types';
import { setupSearchItemPaint } from '../combobox/visual';

export default definePrototype({
  name: 'shadcn-autocomplete-item',
  setup(def) {
    const behavior = asAutocompleteItem();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const active = baseFact(def, 'active', behavior.getState!('active')!);
    const selected = baseFact(def, 'selected', behavior.getState!('selected')!);

    setupSearchItemPaint(def, {
      disabled,
      active,
    });
    def.rule({
      when: (read) => read.get(selected),
      style: tw('font-medium'),
    });

    return (renderer) =>
      renderer.el('div', {}, [
        renderer.el('span', { style: tw('min-w-0 flex-1 break-words') }, [renderer.slot()]),
        renderer.el(
          'span',
          {
            style: tw(
              'pointer-events-none absolute right-2 flex size-4 shrink-0 items-center justify-center'
            ),
          },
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
                    strokeWidth: 2,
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
