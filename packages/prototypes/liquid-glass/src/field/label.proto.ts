import { definePrototype, tw } from '@proto.ui/core';
import { fieldsetRow } from '../field-paint';
import { TYPE_BODY } from '../type-scale';
import {
  asFieldLabel,
  type FieldLabelProps,
  type FieldLabelExposes,
} from '@proto.ui/prototypes-base/field';

export default definePrototype<FieldLabelProps, FieldLabelExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-field-label',
  modules: asFieldLabel.modules,
  setup(def) {
    const inherited = asFieldLabel();
    def.feedback.style.use(tw(`block px-1 ${TYPE_BODY} font-normal select-none break-words`));
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50 cursor-not-allowed')),
    });
    const row = fieldsetRow(def);
    def.rule({
      when: (w) => w.state(row).eq(true),
      intent: (i) => i.feedback.style.use(tw('px-0 mr-4')),
    });
    return inherited.render;
  },
});
