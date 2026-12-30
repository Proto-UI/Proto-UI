import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asComboboxItem,
  type ComboboxItemProps,
  type ComboboxItemExposes,
} from '@proto.ui/prototypes-base/combobox';
import { bindBaseFact } from '../select/authoring-facts';

export default definePrototype({
  name: 'liquid-glass-combobox-item',
  setup(def) {
    const behavior = asComboboxItem();
    const motion = def.meta.preference('preference.reducedMotion');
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
    bindBaseFact(def, 'selected', selected, behavior.getState!('selected')!);
    def.rule({
      when: () => true,
      style: tw(
        'font-sans flex min-w-0 cursor-default select-none items-center rounded-xl px-3 py-2 text-sm break-words transition-colors'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-muted-foreground cursor-not-allowed'),
    });
    def.rule({
      when: (read) => read.get(selected) && !read.get(active) && !read.get(disabled),
      style: tw('font-semibold bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(selected) && read.get(active) && !read.get(disabled),
      style: tw('font-semibold'),
    });
    def.rule({
      when: (read) => read.get(active) && !read.get(disabled),
      style: tw('bg-primary text-primary-foreground'),
    });
    def.rule({
      when: (read) => read.get(motion) === 'reduce',
      style: tw('duration-0'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ComboboxItemProps, ComboboxItemExposes>;
