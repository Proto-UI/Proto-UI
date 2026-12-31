import { defineAsHook } from '@proto.ui/core/authoring';
import { setupRadioGroupRoot } from '../radio-group/root.proto';
import { FIELD_CONTEXT } from './authoring';
import { asOptionalFieldControl } from './control-binding.proto';

// Field 的旧 owner 安装控件绑定，独立 RadioGroup 不依赖旧的控件实现。
export const asBoundRadioGroup = defineAsHook({
  name: 'as-field-radio-group',
  setup(def) {
    const binding = asOptionalFieldControl();
    const context = def.context.consumeOptional(FIELD_CONTEXT);
    const props = def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    });
    return setupRadioGroupRoot(def, {
      disabled: def.derive('radioFieldDisabled', (read) => {
        const field = read.get(context);
        return read.get(props.disabled) || (field.kind === 'some' && field.value.disabled);
      }),
      readOnly: def.derive('radioFieldReadOnly', (read) => {
        const field = read.get(context);
        return read.get(props.readOnly) || (field.kind === 'some' && field.value.readOnly);
      }),
      present: def.derive('radioFieldPresent', (read) => read.get(context).kind === 'some'),
      report: binding.report,
    });
  },
});
