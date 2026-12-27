import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterTrack } from '@proto.ui/prototypes-base/meter/track/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

// Meter is a Proto extension: there is no meter.tsx in the pinned upstream
// component inventory. Paint adapts .cn-progress* from shadcn-ui/ui@3d98900e;
// the distinct Base Meter still owns range, optimum and quality status.
const meterTrack = definePrototype({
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
  name: 'shadcn-meter-track',
  setup(def) {
    asMeterTrack();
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

export default meterTrack;
