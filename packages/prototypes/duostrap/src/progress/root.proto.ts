import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressRoot } from '@proto.ui/prototypes-base/progress/root/proto';
import { DUOSTRAP_PROGRESS_CONTEXT, DUOSTRAP_PROGRESS_VARIANTS } from './context';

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
  name: 'duostrap-progress-root',
  setup(def) {
    asProgressRoot();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: DUOSTRAP_PROGRESS_VARIANTS,
        default: 'default',
        empty: 'fallback',
      },
      dir: {
        type: 'enum',
        options: PROGRESS_DIRECTIONS,
        default: '',
        empty: 'fallback',
      },
    });
    def.context.provide(DUOSTRAP_PROGRESS_CONTEXT, (read) => ({
      variant: read.get(props.variant),
    }));
    // The semantic Root also carries .progress's 20px outer spacing. Label
    // and Value are Proto accessibility/readout parts, not upstream classes.
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 flex-wrap items-center gap-[5px] mb-[20px] font-sans text-[14px] leading-[20px] text-foreground'
      ),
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
