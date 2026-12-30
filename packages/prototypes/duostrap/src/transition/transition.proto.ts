import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asTransition,
  type TransitionProps,
  type TransitionExposes,
} from '@proto.ui/prototypes-base/transition';

// Standalone presence protocol, not a .fade or .collapse widget. Those pinned
// Bootstrap recipes have different trajectories/durations; selecting either
// here would invent an animation for the caller's otherwise transparent slot.
export const transition = definePrototype({
  name: 'duostrap-transition',
  setup() {
    asTransition();
    return (render) => render.slot();
  },
}) as unknown as Prototype<TransitionProps, TransitionExposes>;

export default transition;
