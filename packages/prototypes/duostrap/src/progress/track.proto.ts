import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressTrack } from '@proto.ui/prototypes-base/progress/track/proto';

const progressTrack = definePrototype({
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
  name: 'duostrap-progress-track',
  setup(def) {
    asProgressTrack();
    // less/progress-bars.less .progress, exact px units and complete fill.
    def.rule({
      when: () => true,
      style: tw(
        'block h-[20px] w-full overflow-hidden rounded-[4px] bg-[#f7f7f7_linear-gradient(#f5f5f5,#f9f9f9)_0_0_repeat-x] shadow-[inset_0_1px_2px_rgb(0_0_0/10%)]'
      ),
    });
    return (r) => r.slot();
  },
});

export default progressTrack;
