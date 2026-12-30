import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asContextMenuTrigger,
  type ContextMenuTriggerProps,
  type ContextMenuTriggerExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { useMenuTriggerPaint } from '../dropdown/menu-paint';
import { EDGE, FILL_DISABLED } from '../overlay-surface';
import { TYPE_BODY } from '../type-scale';

const contextMenuTrigger = definePrototype({
  name: 'liquid-glass-context-menu-trigger',
  setup(def) {
    const { disabled, focusVisible } = asContextMenuTrigger().stateHandles!;
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: () => true,
      style: tw(
        'rounded-[26px] inline-flex box-border min-w-0 items-center justify-center px-5 py-3.5 font-sans bg-secondary text-foreground outline-none whitespace-normal select-none',
        TYPE_BODY
      ),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    useMenuTriggerPaint({ disabled, focusVisible, disabledStyle: FILL_DISABLED });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default contextMenuTrigger as Prototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>;
