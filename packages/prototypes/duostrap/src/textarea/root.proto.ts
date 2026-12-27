import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTextareaRoot } from '@proto.ui/prototypes-base/textarea/root/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Upstream textarea: same forms.less text-control paint with AUTO height.
const textareaRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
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
  name: 'duostrap-textarea-root',
  setup(def) {
    const { disabled, readOnly, focused, focusVisible } = asTextareaRoot();
    def.rule({
      when: () => true,
      style: tw(
        'inline-block box-border w-[220px] max-w-full mb-[10px] rounded-[4px] border border-[#ccc] bg-white px-[6px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-[#555] placeholder:text-muted-foreground align-middle shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] outline-none transition-[border,box-shadow] duration-200 ease-linear',
        'h-auto',
        // Deliberate draft differences (criterion P-DUOSTRAP-TEXTAREA-VISUAL):
        // 64px minimum height and vertical resize; upstream reset.less/forms.less
        // set neither (upstream height is auto with no resize property).
        'min-h-16 resize-y placeholder:text-muted-foreground'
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

export default textareaRoot;
