import { definePrototype } from '@proto.ui/core';
import { asTransition } from './as-transition.proto';

/**
 * Transition prototype.
 *
 * State-machine-driven presence lifecycle primitive for overlays such as
 * Dialog, Toast, and Dropdown that coordinate enter and leave transitions.
 *
 * States: closed -> entering -> entered -> leaving -> closed.
 */
export const transition = definePrototype({
  name: 'base-transition',
  setup() {
    // P-BASE-TRANSITION-AUTHORING-ENTRIES, P-BASE-TRANSITION-STANDALONE
    asTransition();
    // P-BASE-TRANSITION-HOST-NEUTRAL
    // Transition renders no semantic element or host animation engine; it transparently preserves caller content.
    return (r) => r.slot();
  },
});

export default transition;
