import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteItem,
  type AutocompleteItemProps,
  type AutocompleteItemExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { bindBaseFact } from '../select/authoring-facts';

export default definePrototype({
  name: 'liquid-glass-autocomplete-item',
  setup(def) {
    const behavior = asAutocompleteItem();
    const disabled = def.state.define('disabled', {
      initialize: () => behavior.getState!('disabled')!.get(),
    });
    bindBaseFact(def, 'disabled', disabled, behavior.getState!('disabled')!);
    const active = def.state.define('active', {
      initialize: () => behavior.getState!('active')!.get(),
    });
    bindBaseFact(def, 'active', active, behavior.getState!('active')!);
    const selected = def.state.define('selected', {
      initialize: () => behavior.getState!('selected')!.get(),
    });
    bindBaseFact(def, 'selected', selected, behavior.getState!('selected')!, true);
    // Concentric with rounded-2xl (16px) content + p-1 (4px) padding -> rounded-xl (12px).
    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 w-full cursor-default select-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm text-start break-words outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(selected) && !read.get(disabled),
      style: tw('bg-primary text-primary-foreground font-medium'),
    });
    def.rule({
      when: (read) => read.get(active) && !read.get(selected) && !read.get(disabled),
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-muted-foreground pointer-events-none cursor-not-allowed'),
    });
    return (r) =>
      r.el('div', {}, [
        r.el('span', { style: tw('min-w-0 flex-1 break-words') }, [r.slot()]),
        r.el(
          'span',
          { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
          [
            r.get(selected)
              ? r.svg.root(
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
                  r.svg.path({ d: 'm20 6-11 11-5-5' })
                )
              : null,
          ]
        ),
      ]);
  },
}) as unknown as Prototype<AutocompleteItemProps, AutocompleteItemExposes>;
