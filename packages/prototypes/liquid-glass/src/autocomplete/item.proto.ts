import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteItem,
  type AutocompleteItemProps,
  type AutocompleteItemExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { baseFact, useBaseVisual } from '../select/authoring-facts';

export default definePrototype({
  name: 'liquid-glass-autocomplete-item',
  setup(def) {
    const behavior = asAutocompleteItem();
    const disabled = behavior.getState!('disabled')!;
    const active = behavior.getState!('active')!;
    const selected = behavior.getState!('selected')!;
    const selectedFact = baseFact(def, 'selected', selected, true);
    // Concentric with rounded-2xl (16px) content + p-1 (4px) padding -> rounded-xl (12px).
    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 w-full cursor-default select-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm text-start break-words outline-none'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.all(w.state(selected).eq(true), w.state(disabled).eq(false)),
        intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground font-medium')),
      });
      base.rule({
        when: (w) =>
          w.all(w.state(active).eq(true), w.state(selected).eq(false), w.state(disabled).eq(false)),
        intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('text-muted-foreground pointer-events-none cursor-not-allowed')),
      });
    });
    return (r) =>
      r.el('div', {}, [
        r.el('span', { style: tw('min-w-0 flex-1 break-words') }, [r.slot()]),
        r.el(
          'span',
          { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
          [
            r.get(selectedFact)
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
