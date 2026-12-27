import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch/root/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Extension: core Duostrap does not supply a Switch component.
const switchRoot = definePrototype({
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
  name: 'duostrap-switch-root',
  setup(def) {
    const { checked, hovered, pressed, disabled, focusVisible } = asSwitchRoot();

    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex h-6 w-10 shrink-0 items-center justify-start border border-[#b3b3b3] overflow-hidden bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x] select-none cursor-pointer rounded-[5px] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) => !read.get(checked) && read.get(hovered) && !read.get(disabled),
      style: tw('bg-[#e6e6e6_none_0_0_repeat-x]'),
    });
    def.rule({
      when: (read) => read.get(checked),
      style: tw('border-primary bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]'),
    });
    def.rule({
      when: (read) => read.get(checked) && read.get(hovered) && !read.get(disabled),
      style: tw('bg-[#04c_linear-gradient(#08c,#04c)_0_-15px_repeat-x]'),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw('shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'outline-none border-[rgb(82_168_236/80%)] ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 cursor-not-allowed'),
    });

    return (r) => r.slot();
  },
});

export default switchRoot;
