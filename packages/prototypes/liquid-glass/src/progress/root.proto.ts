import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressRoot } from '@proto.ui/prototypes-base/progress/root/proto';
import { LIQUID_GLASS_PROGRESS_CONTEXT, LIQUID_GLASS_PROGRESS_PROMINENCES } from './context';

const PROGRESS_DIRECTIONS = ['', 'ltr', 'rtl'] as const;

const progressRoot = definePrototype({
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
  name: 'liquid-glass-progress-root',
  setup(def) {
    asProgressRoot();
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: LIQUID_GLASS_PROGRESS_PROMINENCES,
        default: 'regular',
        empty: 'fallback',
      },
      dir: {
        type: 'enum',
        options: PROGRESS_DIRECTIONS,
        default: '',
        empty: 'fallback',
      },
    });
    def.context.provide(LIQUID_GLASS_PROGRESS_CONTEXT, (read) => ({
      prominence: read.get(props.prominence),
    }));
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-wrap items-center gap-2 font-sans text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.dir) === 'rtl',
      style: tw('direction-rtl'),
    });
    def.rule({
      when: (read) => read.get(props.dir) === 'ltr',
      style: tw('direction-ltr'),
    });
    return (r) => r.slot();
  },
});

export default progressRoot;
