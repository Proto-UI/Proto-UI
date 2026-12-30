import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asContextMenuItem } from '@proto.ui/prototypes-base/context-menu';
import type { ContextMenuItemProps, ContextMenuItemExposes } from './types';
import { setupMenuItemPaint } from '../dropdown/visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const contextMenuItem = definePrototype({
  name: 'shadcn-context-menu-item',
  setup(def) {
    const behavior = asContextMenuItem();
    const disabled = behavior.getState!('disabled')!;
    const focused = behavior.getState!('focused')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    const active = behavior.getState!('active')!;
    const pressed = behavior.getState!('pressed')!;
    useAuthoringCompat((raw) => {
      setupMenuItemPaint(
        raw,
        {
          disabled,
          focused,
          focusVisible,
          active,
          pressed,
        },
        'context-menu'
      );

      // Pointer navigation reaches active through Base Focus handoff; hovered alone
      // must not leave a second painted row behind when focus moves elsewhere.
      raw.rule({
        when: (w) =>
          w.all(
            w.prop('variant').eq('default'),
            w.state(disabled).eq(false),
            w.state(active).eq(true)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
      });
      raw.rule({
        when: (w) =>
          w.all(
            w.prop('variant').eq('destructive'),
            w.state(disabled).eq(false),
            w.state(active).eq(true)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-destructive/10 text-destructive')),
      });
      raw.rule({
        when: (w) =>
          w.all(
            w.prop('variant').eq('destructive'),
            w.state(disabled).eq(false),
            w.meta('colorScheme').eq('dark'),
            w.state(active).eq(true)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-destructive/20')),
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuItemProps, ContextMenuItemExposes>;
contextMenuItem.modules = asContextMenuItem.modules;

export default contextMenuItem;
