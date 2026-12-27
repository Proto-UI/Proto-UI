import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressTrack } from '@proto.ui/prototypes-base/progress/track/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

// shadcn-ui/ui@3d98900e, style-*.css .cn-progress*; independent
// new-york-v4/ui/progress.tsx. Existing h-3 compatibility paint is retained
// through Luma selection; this does not retroactively assign it provenance.
const progressTrack = definePrototype({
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
  name: 'shadcn-progress-track',
  setup(def) {
    asProgressTrack();
    const style = setupShadcnStyleSelection04(def, 'luma');
    def.rule({
      when: () => true,
      style: tw('relative flex w-full items-center overflow-hidden'),
    });
    def.rule({
      when: (read) => read.get(style) === 'vega',
      style: tw('h-1.5 rounded-full bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) === 'nova',
      style: tw('h-1 rounded-full bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) === 'maia',
      style: tw('h-3 rounded-[var(--pui-radius-4xl)] bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('h-1 rounded-none bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('h-1 rounded-md bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) === 'luma',
      style: tw('h-3 rounded-full bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('h-0.5 rounded-none bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) === 'rhea',
      style: tw('h-2 rounded-[var(--pui-radius-2xl)] bg-muted'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('h-2 rounded-full bg-primary/20'),
    });
    return (r) => r.slot();
  },
});

export default progressTrack;
