import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldTextControl,
  type FieldControlProps,
  type FieldControlExposes,
} from '@proto.ui/prototypes-base/field';
import { EDITOR_DISABLED } from '../content-surface';
import { fieldsetRow, setupFieldPaint } from '../field-paint';
import { projectBase, useBaseVisual } from './base-projection';

export type LiquidGlassFieldControlProps = FieldControlProps & { material?: 'auto' | 'opaque' };

const prototype = definePrototype({
  name: 'liquid-glass-field-control',
  setup(def) {
    const inherited = asFieldTextControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    if (!binding) throw new Error('[field-control] Base Field binding handle required.');
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    // The glass answers to the Base control's own disabled state, which stays a Core handle.
    useBaseVisual((base) => {
      base.rule({
        when: (w) =>
          w.all(
            w.prop('material').eq('auto'),
            w.state(state.disabled).eq(false),
            w.not(w.meta('preference.contrast').eq('more')),
            w.not(w.meta('preference.reducedTransparency').eq('reduce')),
            w.not(w.meta('preference.forcedColors').eq('active'))
          ),
        intent: (i) => i.feedback.material.use({ intent: 'liquid-glass', variant: 'regular' }),
      });
      setupFieldPaint(
        base,
        {
          focus: state.focusVisible,
          disabled: state.disabled,
          invalid: binding.state.invalid,
          row: fieldsetRow(base),
          disabledStyle: EDITOR_DISABLED,
          rowStyle: 'h-9 w-full rounded-full py-1 text-right',
        },
        'h-12 w-full min-w-0',
        'bg-secondary'
      );
    });
    // Base keeps the single host-owned physical editor.
    return () => null;
  },
});

export default projectBase<LiquidGlassFieldControlProps, FieldControlExposes>(
  prototype,
  asFieldTextControl.modules
);
