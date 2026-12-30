import { defineAsHook } from '@proto.ui/core';

type SelectContentDefaultsProps = {
  position?: 'popper' | 'item-aligned' | 'auto';
  overAnchor?: boolean;
};

/**
 * Base Select Content owns the `position` and `overAnchor` defaults. The glass list takes the
 * place of its control, so these defaults are applied after Base's through the borrowed legacy
 * props kernel that 0.4 authoring still wraps.
 */
export const applySelectContentDefaults = defineAsHook<SelectContentDefaultsProps>({
  name: 'liquid-glass-select-content-defaults',
  setup(def) {
    def.props.setDefaults({ position: 'auto', overAnchor: true });
  },
});
