import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterTrack } from '@proto.ui/prototypes-base/meter/track/proto';

const MATERIAL_MODES = ['auto', 'opaque'] as const;

const meterTrack = definePrototype({
  name: 'liquid-glass-meter-track',
  setup(def) {
    const props = def.props.define({
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
        empty: 'fallback',
      },
    });
    asMeterTrack();
    def.rule({
      when: () => true,
      style: tw(
        'block h-2.5 w-full overflow-hidden rounded-full border border-border bg-muted text-foreground shadow-inner'
      ),
    });
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) => read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default meterTrack;
