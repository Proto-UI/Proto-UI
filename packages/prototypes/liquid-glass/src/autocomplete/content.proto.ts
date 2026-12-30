import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asAutocompleteContent,
  type AutocompleteContentProps,
  type AutocompleteContentExposes,
} from '@proto.ui/prototypes-base/autocomplete';
import { bindBaseFact } from '../select/authoring-facts';

export type LiquidGlassAutocompleteContentProps = AutocompleteContentProps & {
  material?: 'auto' | 'opaque';
};

export default definePrototype({
  name: 'liquid-glass-autocomplete-content',
  setup(def) {
    const behavior = asAutocompleteContent();
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'] as const,
        default: 'auto',
        empty: 'fallback',
      },
    });
    const open = def.state.define('open', { initialize: () => behavior.getState!('open')!.get() });
    bindBaseFact(def, 'open', open, behavior.getState!('open')!);
    // Concentric corner geometry: rounded-2xl (16px) outer + p-1 (4px) padding -> rounded-xl (12px) items.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-2xl border border-border bg-secondary text-secondary-foreground shadow-md z-50 min-w-0 w-[max(var(--proto-ui-anchor-width,16rem),12rem)] max-w-[var(--proto-ui-available-width,100%)] max-h-[var(--proto-ui-available-height,20rem)] overflow-y-auto p-1 outline-none'
      ),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => read.get(open) && read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass' },
    });
    def.rule({
      when: (read) => read.get(props.material) === 'opaque',
      style: tw('shadow-lg'),
    });
    return (r) => r.slot();
  },
}) as Prototype<LiquidGlassAutocompleteContentProps, AutocompleteContentExposes>;
