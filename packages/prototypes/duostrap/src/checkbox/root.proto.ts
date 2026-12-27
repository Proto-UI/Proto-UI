import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox/root/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Custom parts and glyph; not the upstream browser-native checkbox skin.
const checkboxRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-checkbox-root',
  setup(def) {
    const { hovered, pressed, disabled, readOnly, focusVisible } = asCheckboxRoot();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex w-[14px] h-[14px] shrink-0 items-center justify-center rounded-[2px] border border-foreground bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] text-[#333] select-none cursor-pointer shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
      ),
    });
    def.rule({
      when: (r) => r.get(hovered) && !r.get(pressed) && !r.get(disabled),
      style: tw('bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x]'),
    });
    def.rule({
      when: (r) => r.get(pressed) && !r.get(disabled) && !r.get(readOnly),
      style: tw(
        'bg-[#e6e6e6_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw(
        'outline-none border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)] ring-2 ring-ring forced-colors-focus-outline'
      ),
    });
    def.rule({
      when: (r) => r.get(disabled),
      style: tw('bg-[#e6e6e6_none_0_0_repeat-x] opacity-65 cursor-not-allowed shadow-none'),
    });
    return (r) => r.slot();
  },
});
export default checkboxRoot;
