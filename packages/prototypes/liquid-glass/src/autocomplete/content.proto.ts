import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteContent,
  type AutocompleteContentProps,
  type AutocompleteContentExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { useBaseVisual } from '../select/authoring-facts';

export type LiquidGlassAutocompleteContentProps = AutocompleteContentProps & {
  material?: 'auto' | 'opaque';
};

export default definePrototype({
  name: 'liquid-glass-autocomplete-content',
  setup(def) {
    const behavior = asAutocompleteContent();
    def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'] as const,
        default: 'auto',
        empty: 'fallback',
      },
    });
    // Concentric corner geometry: rounded-2xl (16px) outer + p-1 (4px) padding -> rounded-xl (12px) items.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-2xl border border-border bg-secondary text-secondary-foreground shadow-md z-50 min-w-0 w-[max(var(--proto-ui-anchor-width,16rem),12rem)] max-w-[var(--proto-ui-available-width,100%)] max-h-[var(--proto-ui-available-height,20rem)] overflow-y-auto p-1 outline-none'
      ),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    useBaseVisual((base) => {
      base.rule({
        when: (w) =>
          w.all(w.state(behavior.getState!('open')!).eq(true), w.prop('material').eq('auto')),
        intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
      });
      base.rule({
        when: (w) => w.prop('material').eq('opaque'),
        intent: (i) => i.feedback.style.use(tw('shadow-lg')),
      });
    });
    return (r) => r.slot();
  },
}) as Prototype<LiquidGlassAutocompleteContentProps, AutocompleteContentExposes>;
