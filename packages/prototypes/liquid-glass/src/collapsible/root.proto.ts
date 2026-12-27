import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleRoot } from '@proto.ui/prototypes-base/collapsible';
import { GROUP } from '../content-surface';

/** A card with one disclosure row. On macOS the row stands on the page itself. */
export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-collapsible-root',
  setup(def) {
    asCollapsibleRoot();
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    def.rule({
      when: () => true,
      style: tw('flex flex-col w-full min-w-0 max-w-full box-border overflow-hidden', GROUP),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more',
      style: tw('border-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw('gap-1 rounded-none border-transparent bg-transparent text-foreground'),
    });
    return (r) => r.slot();
  },
});
