import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupHoverCardContent } from '@proto.ui/prototypes-base/hover-card/content/proto';
import { BRUTALIST_PANEL_TOKENS } from '../style';

const hoverCardContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-hover-card-content',
  setup(def) {
    // P-BRUTALIST-HOVER-CARD-CONTENT-BASE-INHERITANCE
    const hoverCard = setupHoverCardContent(def, { enterDuration: 200, leaveDuration: 200 });
    const { open, side } = hoverCard;
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // P-BRUTALIST-HOVER-CARD-CONTENT-VISUAL-GRAMMAR
    // Preserve the named flat-panel exception in the family depth grammar.
    def.rule({
      when: () => true,
      style: tw(
        `z-50 w-64 p-4 text-sm leading-6 text-start outline-none transition-none ${BRUTALIST_PANEL_TOKENS}`
      ),
    });

    // P-BRUTALIST-HOVER-CARD-CONTENT-TRANSITION
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'reduce',
      style: tw('duration-200'),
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
      when: (read) =>
        read.get(open) && read.get(side) === 'bottom' && read.get(reducedMotion) !== 'reduce',
      style: tw('slide-in-from-top-2'),
    });
    def.rule({
      when: (read) =>
        read.get(open) && read.get(side) === 'top' && read.get(reducedMotion) !== 'reduce',
      style: tw('slide-in-from-bottom-2'),
    });
    def.rule({
      when: (read) =>
        read.get(open) && read.get(side) === 'left' && read.get(reducedMotion) !== 'reduce',
      style: tw('slide-in-from-right-2'),
    });
    def.rule({
      when: (read) =>
        read.get(open) && read.get(side) === 'right' && read.get(reducedMotion) !== 'reduce',
      style: tw('slide-in-from-left-2'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    return (r) => r.slot();
  },
});

/** P-BRUTALIST-HOVER-CARD-CONTENT-ENTRY */

export default hoverCardContent;
