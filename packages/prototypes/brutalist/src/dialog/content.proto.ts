import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDialogContent } from '@proto.ui/prototypes-base/dialog/content/proto';
import { BRUTALIST_PANEL_TOKENS } from '../style';

/** P-BRUTALIST-DIALOG-CONTENT-ENTRY: the only public Dialog content entry in this slice. */
const dialogContent = definePrototype({
  name: 'brutalist-dialog-content',
  setup(def) {
    // P-BRUTALIST-DIALOG-CONTENT-BASE-INHERITANCE, P-BRUTALIST-DIALOG-CONTENT-PUBLIC-BOUNDARY,
    // P-BRUTALIST-DIALOG-CONTENT-TRANSITION
    const { open } = setupDialogContent(def, { enterDuration: 200, leaveDuration: 200 });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    // P-BRUTALIST-DIALOG-CONTENT-VISUAL-GRAMMAR: centered panel with a hard shadow.
    def.rule({
      when: () => true,
      style: tw(
        `fixed z-50 left-[var(--proto-ui-available-region-center-x,50%)] top-[var(--proto-ui-available-region-center-y,50%)] grid w-full max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))] max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] overflow-y-auto gap-4 -translate-x-1/2 -translate-y-1/2 p-6 outline-none ${BRUTALIST_PANEL_TOKENS} shadow-[4px_4px_0_0_#000]`
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'reduce',
      style: tw('transition-opacity duration-200'),
    });
    def.rule({
      when: (read) => read.get(open) && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-in fade-in-0 zoom-in-95'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-out fade-out-0 zoom-out-95'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogContent;
