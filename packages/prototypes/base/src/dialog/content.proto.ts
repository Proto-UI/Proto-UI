import { consumeProvider } from '@proto.ui/core/internal';
import { defineAsHook, definePrototype, tw, type AsHook } from '@proto.ui/core/authoring';
import { DIALOG_FAMILY } from './command';
import { setupContentAccessibility } from './content-accessibility';
import { useDialogLayer } from './content-layer';
import { createDialogPartId, dialogOwner as DIALOG_CONTEXT } from './shared';
import type { DialogContentHandles } from './types';

export const asDialogContent: AsHook<DialogContentHandles> = defineAsHook<DialogContentHandles>({
  name: 'as-dialog-content',
  setup(def) {
    def.anatomy.claim(DIALOG_FAMILY, { role: 'content' });
    def.props.define({
      focusEntry: {
        type: 'enum',
        options: ['auto', 'manual', 'content'],
        default: 'auto',
        empty: 'fallback',
      },
    });
    setupContentAccessibility(
      def,
      DIALOG_FAMILY,
      consumeProvider(def.context, DIALOG_CONTEXT, true),
      (id) => createDialogPartId(id, 'content'),
      '[base-dialog-content] Alert Dialog requires a Dialog Description containing its primary message.'
    );
    const layer = useDialogLayer();
    const open = layer.getState?.('open');
    const asTransition = layer.getAsHookHandle?.('asTransition');
    if (!open || !asTransition) throw new Error('[as-dialog-content] missing layer handles.');
    return { stateHandles: { open }, asTransition };
  },
});

export default definePrototype({
  name: 'base-dialog-content',
  setup(def) {
    asDialogContent();
    def.rule({
      when: () => true,
      style: tw(
        'fixed z-50 left-[var(--proto-ui-available-region-center-x,50%)] top-[var(--proto-ui-available-region-center-y,50%)] max-w-[var(--proto-ui-available-region-width,100%)] max-h-[var(--proto-ui-available-region-height,100%)] overflow-y-auto -translate-x-1/2 -translate-y-1/2'
      ),
    });
    return (r) => r.slot();
  },
});
