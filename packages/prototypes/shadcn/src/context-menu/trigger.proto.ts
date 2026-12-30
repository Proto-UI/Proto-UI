import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asContextMenuTrigger } from '@proto.ui/prototypes-base/context-menu';
import type { ContextMenuTriggerProps, ContextMenuTriggerExposes } from './types';
import { setupMenuStyle } from '../dropdown/visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const contextMenuTrigger = definePrototype({
  name: 'shadcn-context-menu-trigger',
  setup(def) {
    const behavior = asContextMenuTrigger();
    useAuthoringCompat((raw) => {
      const style = setupMenuStyle(raw);
      // Source trigger is headless; the old dashed demo-sized box was not part
      // of either source. Do not install Button semantics to decorate it.
      raw.rule({
        when: (w) => w.not(w.state(style).eq('new-york-v4')),
        intent: (i) => i.feedback.style.use(tw('select-none')),
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>;
contextMenuTrigger.modules = asContextMenuTrigger.modules;

export default contextMenuTrigger;
