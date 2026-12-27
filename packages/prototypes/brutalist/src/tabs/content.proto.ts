import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsContent } from '@proto.ui/prototypes-base/tabs';

const tabsContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  // P-BRUTALIST-TABS-CONTENT-ENTRY
  name: 'brutalist-tabs-content',
  setup(def) {
    // P-BRUTALIST-TABS-CONTENT-BASE-INHERITANCE
    const { hidden } = asTabsContent();

    // P-BRUTALIST-TABS-CONTENT-FOCUS-INDICATION — do not suppress the native
    // focus-visible outline when Base Tabs Content selects the root fallback.
    // P-BRUTALIST-TABS-CONTENT-VISUAL-GRAMMAR — content without a second compulsory frame.
    def.rule({
      when: () => true,
      style: tw(
        'block flex-1 w-full min-h-28 p-4 font-sans font-medium text-sm leading-6 text-foreground'
      ),
    });
    // P-BRUTALIST-TABS-CONTENT-HIDDEN-STATE — hidden collapses the panel via the `hidden` token.
    def.rule({
      when: (read) => read.get(hidden),
      style: tw('hidden'),
    });
    return (r) => r.slot();
  },
});

export default tabsContent;
