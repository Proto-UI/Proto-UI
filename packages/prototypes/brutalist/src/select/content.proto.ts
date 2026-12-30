import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { BRUTALIST_CONTROL_TOKENS } from '../style';
import { asSelectContent } from '@proto.ui/prototypes-base/select';
import type { BrutalistSelectContentExposes, BrutalistSelectContentProps } from './types';
import { baseFact } from './authoring-facts';

const selectContent = definePrototype({
  name: 'brutalist-select-content',
  setup(def) {
    // P-BRUTALIST-SELECT-CONTENT-BASE-INHERITANCE: inherit Base Select Content open/transitionState/side states once.
    const select = asSelectContent();
    const { side } = def.props.define({
      position: {
        type: 'enum',
        empty: 'fallback',
        options: ['popper', 'item-aligned'],
        default: 'popper',
      },
      side: {
        type: 'enum',
        empty: 'fallback',
        options: ['top', 'right', 'bottom', 'left'],
        default: 'bottom',
      },
      align: {
        type: 'enum',
        empty: 'fallback',
        options: ['start', 'center', 'end'],
        default: 'center',
      },
    });
    // P-BRUTALIST-SELECT-CONTENT-DEFAULTS: keep Base defaults: sideOffset: 4, align: 'center'.
    // P-BRUTALIST-SELECT-CONTENT-TRANSITION: enter 150ms / leave 100ms; side slide + fade zoom enter/leave.
    select.asTransition.configure({ enterDuration: 150, leaveDuration: 100, interrupt: 'reverse' });
    const open = baseFact(def, 'open', select.stateHandles.open, true);
    const transitionState = baseFact(def, 'transitionState', select.asTransition.transitionState, true);
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // P-BRUTALIST-SELECT-CONTENT-VISUAL-GRAMMAR: high-contrast Neo-Brutalist paper surface with 2px black frame and 4px offset shadow.
    def.rule({
      when: () => true,
      style: tw(
        `relative z-50 flex flex-col gap-0.5 w-[var(--proto-ui-anchor-width)] min-w-[var(--proto-ui-anchor-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto p-1.5 outline-none transition-none duration-150 ${BRUTALIST_CONTROL_TOKENS}`
      ),
    });
    // P-BRUTALIST-SELECT-CONTENT-TRANSITION (enter/leave fade + zoom + side slide).
    def.rule({
      when: (read) =>
        read.get(transitionState) === 'entering' && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-in fade-in-0 zoom-in-95 duration-150'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(reducedMotion) !== 'reduce',
      style: tw('animate-out fade-out-0 zoom-out-95 duration-100'),
    });
    def.rule({
      when: (read) =>
        (read.get(transitionState) === 'entering' || !read.get(open)) &&
        read.get(side) === 'bottom' &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('slide-in-from-top-2'),
    });
    def.rule({
      when: (read) =>
        (read.get(transitionState) === 'entering' || !read.get(open)) &&
        read.get(side) === 'top' &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('slide-in-from-bottom-2'),
    });
    def.rule({
      when: (read) =>
        (read.get(transitionState) === 'entering' || !read.get(open)) &&
        read.get(side) === 'left' &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('slide-in-from-right-2'),
    });
    def.rule({
      when: (read) =>
        (read.get(transitionState) === 'entering' || !read.get(open)) &&
        read.get(side) === 'right' &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('slide-in-from-left-2'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<BrutalistSelectContentProps, BrutalistSelectContentExposes>;

// P-BRUTALIST-SELECT-CONTENT-ENTRY: `brutalist-select-content` is the only public Select content entry in this slice.

export default selectContent;
