import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox/root/proto';
import {
  CHECKBOX,
  CHOICE_DISABLED,
  CHOICE_ON,
  CHOICE_ON_STRONG,
  CHOICE_STRONG,
} from '../choice-paint';
import { COMMAND_FOCUS } from '../interactive-surface';

// Base owns checked and mixed, activation, cancellation, focus and disabled.
const checkboxRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-checkbox-root',
  setup(def) {
    const { checked, indeterminate, disabled, focusVisible } = asCheckboxRoot();
    const contrast = def.meta.preference('preference.contrast');

    def.rule({ when: () => true, style: tw(CHECKBOX) });
    def.rule({
      when: (read) =>
        !(read.get(checked) || read.get(indeterminate)) && read.get(contrast) === 'more',
      style: tw(CHOICE_STRONG),
    });
    def.rule({
      when: (read) => read.get(checked) || read.get(indeterminate),
      style: tw(CHOICE_ON),
    });
    def.rule({
      when: (read) =>
        (read.get(checked) || read.get(indeterminate)) && read.get(contrast) === 'more',
      style: tw(CHOICE_ON_STRONG),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({ when: (read) => read.get(disabled), style: tw(CHOICE_DISABLED) });

    return (r) => r.slot();
  },
});
export default checkboxRoot;
