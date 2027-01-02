import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupRoot } from '@proto.ui/prototypes-base/radio-group/root/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Extension: upstream 2.3.2 uses the native radio control; the custom Proto
// Root/Item/Indicator parts are design-language extensions, not DOM parity.
export default definePrototype({
  name: 'duostrap-radio-group-root',
  setup(def) {
    // Base alone owns value, collection order, roving focus and controlled requests.
    asRadioGroupRoot();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-2 text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
