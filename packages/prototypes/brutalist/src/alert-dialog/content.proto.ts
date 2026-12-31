import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupAlertDialogContent } from '@proto.ui/prototypes-base/alert-dialog/content/proto';

const alertDialogContent = definePrototype({
  name: 'brutalist-alert-dialog-content',
  setup(def) {
    const { open } = setupAlertDialogContent(def, { enterDuration: 150, leaveDuration: 150 });
    const props = def.props.define({
      size: { type: 'enum', options: ['default', 'sm'], default: 'default', empty: 'fallback' },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'rounded-base border-2 border-border bg-background text-foreground font-sans font-medium shadow-[4px_4px_0_0_#000] p-6 fixed z-50 left-[var(--proto-ui-available-region-center-x,50%)] top-[var(--proto-ui-available-region-center-y,50%)] -translate-x-1/2 -translate-y-1/2 w-full max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] overflow-y-auto grid gap-4 outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(props.size) === 'default',
      style: tw('max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'),
    });
    def.rule({
      when: (read) => read.get(props.size) === 'sm',
      style: tw('max-w-[min(20rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'),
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

export default alertDialogContent;
