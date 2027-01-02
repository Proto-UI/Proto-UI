import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asContextMenuTrigger } from '@proto.ui/prototypes-base/context-menu';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import type { ContextMenuTriggerProps, ContextMenuTriggerExposes } from './types';

const contextMenuTrigger = definePrototype({
  name: 'shadcn-context-menu-trigger',
  setup(def) {
    asContextMenuTrigger();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({ when: (read) => read.get(style) !== 'new-york-v4', style: tw('select-none') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>;

export default contextMenuTrigger;
