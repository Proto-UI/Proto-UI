import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaThumb } from '@proto.ui/prototypes-base/scroll-area/thumb/proto';

export const BrutalistScrollAreaThumb = definePrototype({
  name: 'brutalist-scroll-area-thumb',
  setup(def) {
    asScrollAreaThumb();
    const forcedColors = def.meta.preference('preference.forcedColors');
    // The track is a fixed lavender accent that does not flip with the theme, so
    // the fill has to be its paired foreground rather than the theme-global one.
    def.rule({
      when: () => true,
      style: tw('relative h-full w-full rounded-full bg-lavender-foreground'),
    });
    def.rule({
      when: (read) => read.get(forcedColors) === 'active',
      style: tw('box-border border border-current'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default BrutalistScrollAreaThumb;
