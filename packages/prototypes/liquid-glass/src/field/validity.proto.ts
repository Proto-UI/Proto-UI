import { definePrototype, tw } from '@proto.ui/core';
import { TYPE_FOOTNOTE } from '../type-scale';
import {
  asFieldValidity,
  type FieldValidityProps,
  type FieldValidityExposes,
} from '@proto.ui/prototypes-base/field';

export default definePrototype<FieldValidityProps, FieldValidityExposes>({
  name: 'liquid-glass-field-validity',
  modules: asFieldValidity.modules,
  setup(def) {
    const inherited = asFieldValidity();
    def.feedback.style.use(tw(`block px-1 ${TYPE_FOOTNOTE} text-muted-foreground`));
    return inherited.render;
  },
});
