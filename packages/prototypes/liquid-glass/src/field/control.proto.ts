import { EDITOR_DISABLED } from '../content-surface';
import { setupFieldPaint04 } from '../field/paint04';
import { asFieldTextControl } from '@proto.ui/prototypes-base/field/control/proto';
import type { Prototype } from '@proto.ui/core/authoring';
import { definePrototype } from '@proto.ui/core/authoring';
import { type FieldControlProps, type FieldControlExposes } from '@proto.ui/prototypes-base/field';

export type LiquidGlassFieldControlProps = FieldControlProps & { material?: 'auto' | 'opaque' };

const prototype = definePrototype({
  name: 'liquid-glass-field-control',
  setup(def) {
    const state = asFieldTextControl();
    const props = def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    const contrast = def.meta.preference('preference.contrast');
    const transparency = def.meta.preference('preference.reducedTransparency');
    const forced = def.meta.preference('preference.forcedColors');
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (r) =>
        r.get(props.material) === 'auto' &&
        !r.get(state.disabled) &&
        r.get(contrast) !== 'more' &&
        r.get(transparency) !== 'reduce' &&
        r.get(forced) !== 'active',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    setupFieldPaint04(
      def,
      state.focusVisible,
      state.disabled,
      state.invalid,
      'h-12 w-full min-w-0',
      'bg-secondary',
      'h-9 w-full rounded-full py-1 text-right',
      EDITOR_DISABLED,
      true
    );
    return (r) => r.nativeControl();
  },
});

export default prototype as Prototype<LiquidGlassFieldControlProps, FieldControlExposes>;
