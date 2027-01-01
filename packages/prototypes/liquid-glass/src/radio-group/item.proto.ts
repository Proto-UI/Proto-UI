import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupItem } from '@proto.ui/prototypes-base/radio-group/item/proto';
import {
  CHOICE_DISABLED,
  CHOICE_ON,
  CHOICE_ON_STRONG,
  CHOICE_STRONG,
  RADIO,
} from '../choice-paint';
import { COMMAND_FOCUS } from '../interactive-surface';

// The Base item owns selection, focus and cancellation. This skin only paints its live facts.
export default definePrototype({
  name: 'liquid-glass-radio-group-item',
  setup(def) {
    const { checked, disabled, focusVisible } = asRadioGroupItem();
    const contrast = def.meta.preference('preference.contrast');
    def.rule({ when: () => true, style: tw(RADIO) });
    def.rule({
      when: (read) => !read.get(checked) && read.get(contrast) === 'more',
      style: tw(CHOICE_STRONG),
    });
    def.rule({ when: (read) => read.get(checked), style: tw(CHOICE_ON) });
    def.rule({
      when: (read) => read.get(checked) && read.get(contrast) === 'more',
      style: tw(CHOICE_ON_STRONG),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({ when: (read) => read.get(disabled), style: tw(CHOICE_DISABLED) });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
