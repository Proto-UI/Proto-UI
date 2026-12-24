import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressRoot } from '@proto.ui/prototypes-base/progress/root/proto';
import { LIQUID_GLASS_PROGRESS_CONTEXT, LIQUID_GLASS_PROGRESS_PROMINENCES } from './shared';

const progressRoot = definePrototype({
  name: 'liquid-glass-progress-root',
  setup(def) {
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: LIQUID_GLASS_PROGRESS_PROMINENCES,
        default: 'regular',
        empty: 'fallback',
      },
      // The empty value keeps the direction of the surrounding content.
      dir: {
        type: 'enum',
        options: ['', 'ltr', 'rtl'] as const,
        default: '',
        empty: 'fallback',
      },
    });
    asProgressRoot();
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default progressRoot;
