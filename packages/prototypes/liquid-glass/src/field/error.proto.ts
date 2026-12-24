import { definePrototype, tw } from '@proto.ui/core';
import { TYPE_FOOTNOTE } from '../type-scale';
import {
  asFieldError,
  type FieldErrorProps,
  type FieldErrorExposes,
} from '@proto.ui/prototypes-base/field';

export default definePrototype<FieldErrorProps, FieldErrorExposes>({
  name: 'liquid-glass-field-error',
  modules: asFieldError.modules,
  setup(def) {
    const inherited = asFieldError();
    def.feedback.style.use(
      tw(`block px-1 ${TYPE_FOOTNOTE} font-medium text-destructive-ink break-words`)
    );
    return inherited.render;
  },
});
