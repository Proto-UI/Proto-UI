import { defineAsHook } from '@proto.ui/core/authoring';
import { setupRadioGroupRoot } from '../radio-group/root.proto';
import { asControlLabel } from '@proto.ui/hooks';
import { FIELD_CONTEXT, FIELD_LABEL_PAIR } from './authoring';
import { asOptionalFieldControl } from './control-binding.proto';

// Field 的旧 owner 安装控件绑定，独立 RadioGroup 不依赖旧的控件实现。
// 桥接依赖尚未迁到 0.4 的旧控件绑定，作为 hook 工厂放在普通 .ts 模块中，避免进入官方部件源码闭包。
export function createBoundRadioGroupHook(name: string) {
  return defineAsHook({
    name,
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
    projectHandle(captured, group) {
      const focusSelf = captured.getMethod('focusSelf');
      asControlLabel().target((_, request) => {
        if (request.isCurrent()) focusSelf();
      }, FIELD_LABEL_PAIR);
      return group;
    },
  });
}

export const asBoundRadioGroup = createBoundRadioGroupHook('as-field-radio-group');
