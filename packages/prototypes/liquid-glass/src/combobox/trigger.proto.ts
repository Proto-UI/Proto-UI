import { definePrototype } from '@proto.ui/core/authoring';
import { setupSearchGlass } from '../search-primitives/trigger';
import { asComboboxTrigger } from '@proto.ui/prototypes-base/combobox/trigger/proto';
import type { ComboboxTriggerProps as BaseComboboxTriggerProps } from '@proto.ui/prototypes-base/combobox/trigger/proto';

export type ComboboxTriggerProps = BaseComboboxTriggerProps & {
  prominence?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
};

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
  name: 'liquid-glass-combobox-trigger',
  setup(def) {
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'] as const,
        default: 'regular',
        empty: 'fallback',
      },
    });
    const behavior = asComboboxTrigger();
    setupSearchGlass(def, behavior, props.prominence);
    return (r) => r.slot();
  },
});
