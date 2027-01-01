import type { Prototype } from '@proto.ui/core';
import { defineAsHook, definePrototype, tw } from '@proto.ui/core/authoring';
import { setupSelectContent } from '@proto.ui/prototypes-base/select/content/proto';
import { BRUTALIST_CONTROL_TOKENS } from '../style';
import type { BrutalistSelectContentExposes, BrutalistSelectContentProps } from './types';

// Keep Base's private runtime presentation handles within a native hook,
// just as asSelectContent does. No legacy presentation adaptation is needed.
const asBrutalistSelectContent = defineAsHook({
  name: 'as-brutalist-select-content',
  setup: (def) =>
    setupSelectContent(def, {
      position: 'popper',
      overAnchor: false,
      sideOffset: 4,
      enterDuration: 150,
      leaveDuration: 100,
    }),
});

const selectContent = definePrototype({
  name: 'brutalist-select-content',
  setup(def) {
    // The Base owner defines the positioning and presence facts once. The skin
    // selects its initial timings without preventing per-instance overrides.
    const { open, transitionState, side } = asBrutalistSelectContent();
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({
      when: () => true,
      style: tw(
        `relative z-50 flex flex-col gap-0.5 w-[var(--proto-ui-anchor-width)] min-w-[var(--proto-ui-anchor-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto p-1.5 outline-none transition-none duration-150 ${BRUTALIST_CONTROL_TOKENS}`
      ),
    });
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<BrutalistSelectContentProps, BrutalistSelectContentExposes>;

export default selectContent;
