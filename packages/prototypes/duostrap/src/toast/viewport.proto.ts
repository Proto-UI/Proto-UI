import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asToastViewport,
  type ToastViewportProps,
  type ToastViewportExposes,
} from '@proto.ui/prototypes-base/toast';
import { useToastViewportPaint } from './paint';

export default definePrototype({
  name: 'duostrap-toast-viewport',
  setup() {
    const behavior = asToastViewport();
    const state = behavior.stateHandles!;
    useToastViewportPaint({ state });
    return (r) => r.slot();
  },
}) as unknown as Prototype<ToastViewportProps, ToastViewportExposes>;
