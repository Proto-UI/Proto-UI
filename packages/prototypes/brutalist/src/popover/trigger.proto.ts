import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverTrigger } from '@proto.ui/prototypes-base/popover/trigger/proto';
import { BRUTALIST_CONTROL_TOKENS } from '../style';
import { setupPopoverCommandPaint } from './command-paint';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-popover-trigger',
  setup(def) {
    const command = asPopoverTrigger();
    const props = def.props.define({
      presentation: {
        type: 'enum',
        options: ['default', 'navigation'],
        default: 'default',
        empty: 'fallback',
      },
    });
    def.rule({
      when: (read) => read.get(props.presentation) === 'default',
      style: tw(
        BRUTALIST_CONTROL_TOKENS,
        'inline-flex items-center justify-center px-3 py-2 text-sm cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(props.presentation) === 'navigation',
      style: tw(
        BRUTALIST_CONTROL_TOKENS,
        'inline-flex shrink-0 items-center justify-center gap-2 size-10 whitespace-nowrap cursor-pointer outline-none'
      ),
    });
    setupPopoverCommandPaint(def, command);
    return (r) => r.slot();
  },
});
