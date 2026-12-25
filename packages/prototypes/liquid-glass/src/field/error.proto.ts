import { definePrototype, tw } from '@proto.ui/core';
import { fieldsetRow } from '../field-paint';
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
    const row = fieldsetRow(def);
    def.rule({
      when: (w) => w.state(row).eq(true),
      intent: (i) => i.feedback.style.use(tw('col-span-full px-0 pb-3')),
    });
    return inherited.render;
  },
});
