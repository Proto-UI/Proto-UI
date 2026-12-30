import { definePrototype, tw } from '@proto.ui/core/authoring';
import { baseState, type Prototype } from './base-bridge';
import {
  asTransition,
  type TransitionExposes,
  type TransitionProps,
} from '@proto.ui/prototypes-base/transition';

/**
 * Brutalist standalone Transition projection over the exact Base phase
 * machine. The flat/fade boundary binds the borrowed phase to endpoint opacity
 * only: no zoom, slide, translate, shadow or invented motion vocabulary is
 * admitted, and no timer, host animation engine, semantic or anchor owner is
 * added. Base keeps phase sequencing, presence, controls, interrupts, fallback
 * completion and the reduced-motion duration collapse.
 */
export const transition = definePrototype({
  name: 'brutalist-transition',
  setup(def) {
    const { transitionState } = asTransition();
    const phase = baseState(def, 'phase', transitionState);
    // P-BRUTALIST-TRANSITION-FLAT-FADE-BOUNDARY: endpoint visibility only.
    def.rule({
      when: (read) => read.get(phase) === 'entering' || read.get(phase) === 'entered',
      style: tw('opacity-100'),
    });
    def.rule({
      when: (read) =>
        read.get(phase) === 'closed' ||
        read.get(phase) === 'preparing' ||
        read.get(phase) === 'leaving',
      style: tw('opacity-0'),
    });
    // The caller's authored content is preserved transparently; this part owns
    // no slot of its own and no native anchor ownership is intercepted.
    return (render) => render.slot();
  },
}) as Prototype<TransitionProps, TransitionExposes>;

export default transition;
