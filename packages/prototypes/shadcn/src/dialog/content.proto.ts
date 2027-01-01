import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDialogContent } from '@proto.ui/prototypes-base/dialog/content/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { DIALOG_PANEL } from './recipes';
import { setupDialogRing } from './paint';

/** P-SHADCN-DIALOG-CONTENT-DIRECT-ENTRY; parity is bounded by P-SHADCN-DIALOG-CONTENT-COMPATIBILITY-SUBSET. */
const dialogContent = definePrototype({
  name: 'shadcn-dialog-content',
  setup(def) {
    // P-SHADCN-DIALOG-CONTENT-BASE-INHERITANCE,
    // P-SHADCN-DIALOG-CONTENT-PUBLIC-BOUNDARY-DEVIATION, P-SHADCN-DIALOG-CONTENT-TRANSITION
    const { open } = setupDialogContent(def, { enterDuration: 200, leaveDuration: 200 });
    // P-SHADCN-DIALOG-CONTENT-CURRENT-VISUAL-SURFACE
    def.rule({
      when: () => true,
      style: tw(
        'fixed z-50 left-[var(--proto-ui-available-region-center-x,50%)] top-[var(--proto-ui-available-region-center-y,50%)] grid grid-cols-1 w-full max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] overflow-y-auto -translate-x-1/2 -translate-y-1/2 outline-none transition-opacity'
      ),
    });
    const style = setupShadcnProfilePaint04(def, DIALOG_PANEL, 'new-york-v4');
    const ringed = def.derive<boolean>('ringed', () => true);
    setupDialogRing(def, style, ringed);
    def.rule({ when: (read) => read.get(open), style: tw('animate-in fade-in-0 zoom-in-95') });
    def.rule({ when: (read) => !read.get(open), style: tw('animate-out fade-out-0 zoom-out-95') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogContent;
