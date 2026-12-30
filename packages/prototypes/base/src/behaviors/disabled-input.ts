import { defineAsHook } from '@proto.ui/core/authoring';

// 同一控件同时安装 Field 绑定和命令行为时，只声明一次宿主输入。
export const asDisabledInput = defineAsHook({
  name: 'as-disabled-input',
  setup(def) {
    return def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
    });
  },
});
