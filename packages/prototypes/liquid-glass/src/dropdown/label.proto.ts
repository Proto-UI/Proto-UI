import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownLabel } from '@proto.ui/prototypes-base/dropdown/label/proto';
import { MENU_TICKS } from '../menu-family';
import {
  MENU_INK_FAINT_FINE,
  MENU_INSET,
  MENU_INSET_FINE,
  MENU_INSET_ICON,
  MENU_INSET_ICON_FINE,
  MENU_INSET_TICK,
  MENU_INSET_TICK_FINE,
  MENU_INSET_TICK_ICON,
  MENU_INSET_TICK_ICON_FINE,
  MENU_LABEL,
  MENU_LABEL_FINE,
  MENU_LABEL_INK,
} from '../overlay-surface';

export interface DropdownLabelProps {
  inset?: boolean;
}

const dropdownLabel = definePrototype({
  name: 'liquid-glass-dropdown-label',
  setup(def) {
    const props = def.props.define({
      inset: { type: 'boolean', default: false, empty: 'fallback' },
    });
    asDropdownLabel();
    def.rule({
      when: () => true,
      style: tw(MENU_LABEL),
    });
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const panel = def.context.consume(MENU_TICKS);
    const ticks = def.derive('tickColumn', (read) => read.get(panel).rows > 0);
    // The label starts where the labels of the rows do.
    def.rule({ when: (read) => !read.get(ticks) && !read.get(props.inset), style: tw(MENU_INSET) });
    def.rule({
      when: (read) => !read.get(ticks) && read.get(props.inset),
      style: tw(MENU_INSET_ICON),
    });
    def.rule({
      when: (read) => read.get(ticks) && !read.get(props.inset),
      style: tw(MENU_INSET_TICK),
    });
    def.rule({
      when: (read) => read.get(ticks) && read.get(props.inset),
      style: tw(MENU_INSET_TICK_ICON),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'no-preference',
      style: tw(MENU_LABEL_INK),
    });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(MENU_LABEL_FINE) });
    def.rule({
      when: (read) => read.get(profile) === 'fine' && !read.get(ticks) && !read.get(props.inset),
      style: tw(MENU_INSET_FINE),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine' && !read.get(ticks) && read.get(props.inset),
      style: tw(MENU_INSET_ICON_FINE),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine' && read.get(ticks) && !read.get(props.inset),
      style: tw(MENU_INSET_TICK_FINE),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine' && read.get(ticks) && read.get(props.inset),
      style: tw(MENU_INSET_TICK_ICON_FINE),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine' && read.get(contrast) === 'no-preference',
      style: tw(MENU_INK_FAINT_FINE),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownLabel;
