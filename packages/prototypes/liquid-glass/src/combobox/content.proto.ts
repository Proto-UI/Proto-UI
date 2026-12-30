import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxContent,
  type ComboboxContentProps as BaseComboboxContentProps,
  type ComboboxContentExposes,
} from '@proto.ui/prototypes-base/combobox';
import { useBaseVisual } from '../select/authoring-facts';

export type ComboboxContentProps = BaseComboboxContentProps & {
  material?: 'auto' | 'opaque';
};

export default definePrototype({
  name: 'liquid-glass-combobox-content',
  setup(def) {
    const behavior = asComboboxContent();
    def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'] as const,
        default: 'auto',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw(
        'font-sans rounded-2xl border border-border ring-1 ring-inset ring-border bg-secondary text-secondary-foreground shadow-lg z-50 min-w-0 w-[max(var(--proto-ui-anchor-width,16rem),12rem)] max-w-[var(--proto-ui-available-width,100%)] max-h-[var(--proto-ui-available-height,20rem)] overflow-y-auto p-1'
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
        when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
        intent: (i) => i.feedback.style.use(tw('duration-0')),
      });
    });
    return (r) => r.slot();
  },
}) as Prototype<ComboboxContentProps, ComboboxContentExposes>;
