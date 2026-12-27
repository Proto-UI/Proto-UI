import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asLabelRoot } from '@proto.ui/prototypes-base/label/proto';
import type { LabelRootProps } from '@proto.ui/prototypes-base/label';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';

export type ShadcnLabelRootProps = LabelRootProps & {
  styleProfile?: ShadcnStyleId | 'new-york' | 'inherit';
};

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
  name: 'shadcn-label-root',
  setup(def) {
    asLabelRoot();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    // .cn-label layout and ink. Target disabled projection remains owned by Base.
    def.rule({
      when: () => true,
      style: tw('flex w-fit max-w-full items-center gap-2 text-start break-words text-foreground'),
    });
    def.rule({
      when: (read) => {
        const s = read.get(style);
        return s !== 'lyra' && s !== 'mira' && s !== 'sera';
      },
      style: tw('text-sm font-medium leading-none'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('text-xs leading-none'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('text-xs font-medium leading-none'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-xs font-semibold leading-relaxed uppercase tracking-wide'),
    });
    // Naming and activation remain independently configured by Base. In
    // particular, passive naming-only labels retain selectable authored text.
    return (r) => r.slot();
  },
});
