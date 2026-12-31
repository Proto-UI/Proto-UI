import { defineAsHook } from '@proto.ui/core/authoring';

/** 组合在同一实例上的根部件共享这两个输入。 */
export const asRootLabel = defineAsHook({
  name: 'as-root-label',
  setup(def) {
    return def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
  },
});
