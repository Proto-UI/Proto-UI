import { definePrototype } from '@proto.ui/core';
import { asFormReset, type FormActionExposes } from '@proto.ui/prototypes-base/form';
import { setupContentActionVisual } from '../content-action';
import { FORM_ACTION_VARIANTS, type LiquidGlassFormActionProps } from './types';

export default definePrototype<LiquidGlassFormActionProps, FormActionExposes>({
  name: 'liquid-glass-form-reset',
  modules: asFormReset.modules,
  setup(def) {
    const inherited = asFormReset();
    def.props.define({
      variant: { type: 'enum', options: [...FORM_ACTION_VARIANTS], empty: 'fallback' },
    });
    def.props.setDefaults({ variant: 'regular' });
    setupContentActionVisual(def, inherited.stateHandles!, FORM_ACTION_VARIANTS);
    return inherited.render;
  },
});
