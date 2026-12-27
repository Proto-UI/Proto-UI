import { definePrototype, tw } from '@proto.ui/core';
import { asDialogContent } from '@proto.ui/prototypes-base/dialog';
import type { ShadcnDialogContentExposes, ShadcnDialogContentProps } from './types';
import { setupOverlayDarkRing, setupOverlayPaint } from './style';
import { DIALOG_PANEL } from './recipes';

const dialogContent = definePrototype<ShadcnDialogContentProps, ShadcnDialogContentExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-dialog-content',
  setup(def) {
    // P-SHADCN-DIALOG-CONTENT-BASE-INHERITANCE,
    // P-SHADCN-DIALOG-CONTENT-PUBLIC-BOUNDARY-DEVIATION
    const dialog = asDialogContent();
    // P-SHADCN-DIALOG-CONTENT-TRANSITION
    dialog.asTransition.configure({ enterDuration: 200, leaveDuration: 200 });
    const dialogState = dialog.stateHandles;
    const { open } = dialogState;
    const style = setupOverlayPaint(def, DIALOG_PANEL);
    setupOverlayDarkRing(def, style);
    // P-SHADCN-DIALOG-CONTENT-CURRENT-VISUAL-SURFACE
    def.feedback.style.use(
      tw(
        'fixed z-50 left-[var(--proto-ui-available-region-center-x,50%)] top-[var(--proto-ui-available-region-center-y,50%)] grid grid-cols-1 w-full max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] overflow-y-auto -translate-x-1/2 -translate-y-1/2 outline-none transition-opacity'
      )
    );

    def.rule({
      when: (w) => w.state(open).eq(true),
      intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95')),
    });

    def.rule({
      when: (w) => w.state(open).eq(false),
      intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95')),
    });
  },
});

/** P-SHADCN-DIALOG-CONTENT-DIRECT-ENTRY; parity is bounded by P-SHADCN-DIALOG-CONTENT-COMPATIBILITY-SUBSET. */

export default dialogContent;
