import { definePrototype } from '@proto.ui/core/authoring';
import { asPopoverTrigger } from '@proto.ui/prototypes-base/popover/trigger/proto';
import { setupGlassTrigger } from './command-paint';

const popoverTrigger = definePrototype({
  name: 'liquid-glass-popover-trigger',
  setup(def) {
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    setupGlassTrigger(def, asPopoverTrigger(), props.prominence);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverTrigger;
