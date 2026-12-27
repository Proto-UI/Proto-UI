import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
const inputRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-input-root',
  setup(def) {
    const { disabled, readOnly, focused, focusVisible } = asInputRoot();
    def.rule({
      when: () => true,
      style: tw(
        'inline-block box-border w-[220px] max-w-full mb-[10px] rounded-[4px] border border-[#ccc] bg-white px-[6px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-[#555] placeholder:text-muted-foreground align-middle shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] outline-none transition-[border,box-shadow] duration-200 ease-linear',
        'h-[30px]'
      ),
    });
    def.rule({
      when: (r) => r.get(focused),
      style: tw(
        'border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
      ),
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw('forced-colors-focus-outline'),
    });
    def.rule({
      when: (r) => r.get(disabled) || r.get(readOnly),
      style: tw('bg-[#eee] cursor-not-allowed'),
    });
    return () => null;
  },
});

export default inputRoot;
