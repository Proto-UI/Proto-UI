import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { setupOverlayRoot } from '../behaviors/overlay-root';
import { POPOVER_CONTEXT, POPOVER_FAMILY } from './authoring';

export type PopoverRoot = { open: StateHandle<boolean>; openSessionId: StateHandle<number> };

export const asPopoverRoot: AsHook<PopoverRoot> = defineAsHook<PopoverRoot>({
  name: 'as-popover-root',
  setup(def) {
    def.anatomy.claim(POPOVER_FAMILY, { role: 'root' });
    const root = setupOverlayRoot(def);
    const { open, openSessionId, requestReason, focusReason } = root;
    def.context.provide(POPOVER_CONTEXT, (read) => ({
      open: read.get(open),
      openSessionId: read.get(openSessionId),
      disabled: read.get(root.disabled),
      a11yLabel: read.get(root.a11yLabel),
      requestReason: read.get(requestReason),
      focusReason: read.get(focusReason),
    }));

    // The closed panel asks for the focus to go back to the trigger. That is a step of its own,
    // because an owner who heard of the close may have opened the root again before.
    const returning = def.state.define<boolean>('returning', { initialize: () => false });
    const returnFocus = def.action('returnFocus', (run) => run.set(returning, true));
    const focusTrigger = def.action('focusTrigger', (run) => {
      if (!run.get(returning)) return;
      run.set(returning, false);
      const reason = run.get(requestReason);
      // The person has already gone somewhere else.
      if (run.get(open) || reason === 'outside.press' || reason === 'focus.outside') return;
      const triggers = run.anatomy.order.partsOf(POPOVER_FAMILY, 'trigger');
      if (triggers.length === 0) return;
      const target = triggers.at(0);
      const how = run.get(focusReason);
      if (how === 'keyboard') target.focusSelf({ reason: 'keyboard' });
      else if (how === 'pointer') target.focusSelf({ reason: 'pointer' });
      else target.focusSelf({ reason: 'programmatic' });
    });
    def.observe(returning, focusTrigger);
    def.expose.action('returnFocus', returnFocus);
    def.expose.method('openPopover', root.openByMethod);
    return { open, openSessionId };
  },
});

const popoverRoot = definePrototype({
  name: 'base-popover-root',
  setup() {
    asPopoverRoot();
    return (r) => r.slot();
  },
});

export default popoverRoot;
