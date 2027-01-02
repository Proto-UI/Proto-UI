import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import { asContextMenuTrigger } from '@proto.ui/prototypes-base/context-menu/trigger/proto';
import type {
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { COMMAND_BLOCKED, COMMAND_FOCUS_INSET } from '../interactive-surface';
import { EDGE, FILL_DISABLED } from '../overlay-surface';
import { TYPE_BODY } from '../type-scale';

const contextMenuTrigger = definePrototype({
  name: 'liquid-glass-context-menu-trigger',
  setup(def) {
    const { disabled, focusVisible } = asContextMenuTrigger();
    const contrast = def.meta.preference('preference.contrast');
    const forced = def.meta.preference('preference.forcedColors');
    def.rule({
      when: () => true,
      style: tw(
        'rounded-[26px] inline-flex box-border min-w-0 items-center justify-center px-5 py-3.5 font-sans bg-secondary text-foreground outline-none whitespace-normal select-none',
        TYPE_BODY
      ),
    });
    def.rule({
      when: (r) => r.get(contrast) === 'more' || r.get(forced) === 'active',
      style: tw(EDGE),
    });
    def.rule({ when: (r) => r.get(disabled), style: tw(COMMAND_BLOCKED, FILL_DISABLED) });
    def.rule({ when: (r) => r.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default contextMenuTrigger as Prototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>;
