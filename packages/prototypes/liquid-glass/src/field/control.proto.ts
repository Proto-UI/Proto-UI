import { definePrototype } from '@proto.ui/core';
import {
  asFieldTextControl,
  type FieldControlProps,
  type FieldControlExposes,
} from '@proto.ui/prototypes-base/field';
import { EDITOR_DISABLED } from '../content-surface';
import { fieldsetRow, setupFieldPaint } from '../field-paint';

export type LiquidGlassFieldControlProps = FieldControlProps & { material?: 'auto' | 'opaque' };

export default definePrototype<LiquidGlassFieldControlProps, FieldControlExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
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
  name: 'liquid-glass-field-control',
  modules: asFieldTextControl.modules,
  setup(def) {
    const inherited = asFieldTextControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    if (!binding) throw new Error('[field-control] Base Field binding handle required.');
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ material: 'auto' });
    def.feedback.material.declare({
      version: 2,
      shape: { kind: 'rounded-rect', geometry: 'style' },
      source: { kind: 'in-app-backdrop' },
      fallback: { fill: 'style', foreground: 'style' },
    });
    def.rule({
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
      def,
      {
        focus: state.focusVisible,
        disabled: state.disabled,
        invalid: binding.state.invalid,
        row: fieldsetRow(def),
        disabledStyle: EDITOR_DISABLED,
        rowStyle: 'h-9 w-full rounded-full py-1 text-right',
      },
      'h-12 w-full min-w-0',
      'bg-secondary'
    );
    return inherited.render;
  },
});
