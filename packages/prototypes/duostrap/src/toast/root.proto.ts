import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asToastRoot,
  type ToastRootProps as BaseToastRootProps,
  type ToastRootExposes,
} from '@proto.ui/prototypes-base/toast';
import { useToastRootPaint } from './paint';

export type DuostrapToastVariant = 'default' | 'info' | 'success' | 'error';

export type ToastRootProps = BaseToastRootProps & {
  variant?: DuostrapToastVariant;
};

export default definePrototype({
  name: 'duostrap-toast-root',
  setup() {
    const behavior = asToastRoot();
    const state = behavior.stateHandles!;
    const transitionState = behavior.getAsHookHandle!('asTransition')!.transitionState;
    useToastRootPaint({ state, transitionState });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ToastRootProps, ToastRootExposes>;
