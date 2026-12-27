import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupIndicator } from '@proto.ui/prototypes-base/radio-group/indicator/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Renders a beveled 16px circular well when unchecked and a classic Bootstrap
// 2.3.2 blue vertical gradient with a crisp white center dot when checked.
const radioGroupIndicator = definePrototype({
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
  name: 'duostrap-radio-group-indicator',
  setup(def) {
    const { checked } = asRadioGroupIndicator();
    const colorScheme = def.meta.preference('preference.colorScheme');
    // Outer radio ring; the inner dot is painted by the renderer below.
    def.rule({
      when: () => true,
      style: tw(
        'pointer-events-none inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-[#ccc] bg-[linear-gradient(#f5f5f5,#f9f9f9)] shadow-[inset_0_1px_2px_rgb(0_0_0/10%)] transition-[border,box-shadow]'
      ),
    });
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark' && !read.get(checked),
      style: tw('border-border bg-secondary'),
    });
    def.rule({
      when: (read) => read.get(checked),
      style: tw(
        'border-primary bg-[linear-gradient(#08c,#0077b3)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
      ),
    });
    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.el('span', {
          style: r.get(checked)
            ? tw('block size-1.5 rounded-full bg-primary-foreground')
            : tw('hidden'),
        }),
      ]);
  },
});

export default radioGroupIndicator;
