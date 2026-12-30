import { definePrototype } from '@proto.ui/core/authoring';
import type {
  ToastViewportProps,
  ToastViewportExposes,
} from '@proto.ui/prototypes-base/toast';
import { useToastViewportPaint } from './paint';

export default definePrototype({
  name: 'duostrap-toast-viewport',
  setup() {
    useToastViewportPaint();
    return (r) => r.slot();
  },
});
