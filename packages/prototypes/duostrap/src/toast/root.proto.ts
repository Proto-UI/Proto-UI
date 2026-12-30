import { definePrototype } from '@proto.ui/core/authoring';
import type {
  ToastRootProps as BaseToastRootProps,
  ToastRootExposes,
} from '@proto.ui/prototypes-base/toast';
import { useToastRootPaint } from './paint';

export type DuostrapToastVariant = 'default' | 'info' | 'success' | 'error';

export type ToastRootProps = BaseToastRootProps & {
  variant?: DuostrapToastVariant;
};

export default definePrototype({
  name: 'duostrap-toast-root',
  setup() {
    useToastRootPaint();
    return (r) => r.slot();
  },
});
