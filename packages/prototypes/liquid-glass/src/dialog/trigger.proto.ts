import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogTrigger } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupGlassTrigger } from '../popover/command-paint';

export type LiquidGlassDialogTriggerProps = {
  disabled?: boolean;
  prominence?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
};

const dialogTrigger = definePrototype({
  name: 'liquid-glass-dialog-trigger',
  setup(def) {
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    setupGlassTrigger(def, asDialogTrigger(), props.prominence);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogTrigger;
