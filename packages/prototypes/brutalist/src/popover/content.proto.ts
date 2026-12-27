import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { BRUTALIST_PANEL_TOKENS } from '../style';

const popoverContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-popover-content',
  setup(def) {
    // Same enter and leave timing as the other anchored panels.
    const { open, transitionState } = setupPopoverContent(def, {
      side: 'bottom',
      sideOffset: 4,
      enterDuration: 150,
      leaveDuration: 100,
    });
    const props = def.props.define({
      presentation: {
        type: 'enum',
        options: ['default', 'navigation'],
        default: 'default',
        empty: 'fallback',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({ when: () => true, style: tw('shadow-[3px_3px_0_0_var(--pui-foreground)]') });
    def.rule({
      when: (read) => read.get(props.presentation) === 'default',
      style: tw(
        BRUTALIST_PANEL_TOKENS,
        'p-4 z-50 w-72 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto flex flex-col gap-4 outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(props.presentation) === 'navigation',
      style: tw(
        BRUTALIST_PANEL_TOKENS,
        'z-50 w-[var(--proto-ui-available-width)] h-[var(--proto-ui-available-height)] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto overscroll-contain p-0 outline-none'
      ),
    });
    def.rule({
      when: (read) =>
        (read.get(transitionState) === 'entering' || read.get(transitionState) === 'entered') &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('animate-in fade-in-0 zoom-in-95'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-out fade-out-0 zoom-out-95'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none'),
    });
    return (r) => r.slot();
  },
});

export default popoverContent;
