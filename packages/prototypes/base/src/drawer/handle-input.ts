import { defineHook } from '@proto.ui/core';
import { asAccessible, asAxisInput, asFocusable } from '@proto.ui/hooks';
import { DRAWER_FAMILY, type DrawerContentContextValue } from './shared';
import type { DrawerHandleExposes, DrawerHandleProps } from './types';

type Model = Omit<DrawerContentContextValue, 'snapPoints'> & { snapPoints: readonly number[] };
type SyncInput = (model: Model | undefined, disabled: boolean) => void;

// AxisInput 保留按下时的布局进度，切换尺寸模型时必须取消进行中的手势。
// 装饰模式还需撤销范围属性，0.4 的 accessible.state 尚不接受 when。
const useHandleInput = defineHook<
  DrawerHandleProps,
  DrawerHandleExposes,
  {},
  (sync: SyncInput) => void
>({
  name: 'useDrawerHandleInput',
  setup(def, bind) {
    const input = asAxisInput<DrawerHandleProps>();
    input.configure({ anatomy: DRAWER_FAMILY, inputRole: 'handle', geometryRole: 'content' });
    const focus = asFocusable<DrawerHandleProps>();
    const range = def.state.bool('snapHandle', false);
    const now = def.state.numberRange('valueNow', 100, { min: 0, max: 100 });
    const min = def.state.numberRange('valueMin', 0, { min: 0, max: 100 });
    const max = def.state.numberRange('valueMax', 100, { min: 0, max: 100 });
    const orientation = def.state.string('orientation', 'horizontal');
    const accessible = asAccessible();
    accessible.state('valueNow', now, { when: range });
    accessible.state('valueMin', min, { when: range });
    accessible.state('valueMax', max, { when: range });
    accessible.state('orientation', orientation, { when: range });
    let revision = -1;
    bind((model, disabled) => {
      if (!model) {
        input.sync({ disabled: true });
        return;
      }
      const intrinsic = model.extentMode === 'intrinsic';
      const horizontal = model.side === 'left' || model.side === 'right';
      const points = model.snapPoints;
      range.set(!intrinsic, 'reason: drawer handle range applicability');
      now.set(model.snapPoint * 100, 'reason: drawer handle size');
      min.set(model.dismissible ? 0 : points[0] * 100, 'reason: drawer handle minimum');
      max.set(points[points.length - 1] * 100, 'reason: drawer handle maximum');
      orientation.set(horizontal ? 'vertical' : 'horizontal', 'reason: drawer handle cross axis');
      if (revision !== model.contactRevision) {
        revision = model.contactRevision;
        input.sync({ disabled: true });
      }
      input.sync({
        contactBasis: intrinsic ? 'cancel-on-extent-change' : 'preserve-start',
        axis: horizontal ? 'horizontal' : 'vertical',
        direction: 'ltr',
        disabled,
        readOnly: false,
        reverse: model.side === 'bottom' || model.side === 'right',
      });
    });
    input.on((run, sample) => {
      if (sample.phase === 'start' && range.get()) focus.focusSelf({ reason: 'pointer' });
      try {
        const content = run.anatomy.partsOf(DRAWER_FAMILY, 'content')[0];
        const send = content?.getExpose('__onAxisInput');
        if (typeof send === 'function') send(sample);
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (code !== 'ANATOMY_CLAIM_INVALID' && code !== 'CONTEXT_DISCONNECTED') throw error;
      }
    });
  },
});

export function bindHandleInput(): SyncInput {
  let sync!: SyncInput;
  useHandleInput((callback) => {
    sync = callback;
  });
  return sync;
}
