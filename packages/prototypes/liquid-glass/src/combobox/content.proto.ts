import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxContent,
  type ComboboxContentProps as BaseComboboxContentProps,
  type ComboboxContentExposes,
} from '@proto.ui/prototypes-base/combobox';
import { bindBaseFact } from '../select/authoring-facts';

export type ComboboxContentProps = BaseComboboxContentProps & {
  material?: 'auto' | 'opaque';
};

export default definePrototype({
  name: 'liquid-glass-combobox-content',
  setup(def) {
    const behavior = asComboboxContent();
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'] as const,
        default: 'auto',
        empty: 'fallback',
      },
    });
    const motion = def.meta.preference('preference.reducedMotion');
    const open = def.state.define('open', { initialize: () => behavior.getState!('open')!.get() });
    bindBaseFact(def, 'open', open, behavior.getState!('open')!);
    def.rule({
      when: () => true,
      style: tw(
        'font-sans rounded-2xl border border-border ring-1 ring-inset ring-border bg-secondary text-secondary-foreground shadow-lg z-50 min-w-0 w-[max(var(--proto-ui-anchor-width,16rem),12rem)] max-w-[var(--proto-ui-available-width,100%)] max-h-[var(--proto-ui-available-height,20rem)] overflow-y-auto p-1'
      ),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => read.get(open) && read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass' },
    });
    def.rule({
      when: (read) => read.get(motion) === 'reduce',
      style: tw('duration-0'),
    });
    return (r) => r.slot();
  },
}) as Prototype<ComboboxContentProps, ComboboxContentExposes>;
