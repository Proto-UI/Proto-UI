import { asAccessible } from '@proto.ui/hooks';
import { definePrototype, tw } from '@proto.ui/core';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';
import type { BrutalistDialogCloseExposes, BrutalistDialogCloseProps } from './types';
import { setupBrutalistActionMotion } from '../motion';

const dialogCloseIcon = definePrototype<BrutalistDialogCloseProps, BrutalistDialogCloseExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-dialog-close-icon',
  setup(def) {
    const accessible = asAccessible();
    // P-BRUTALIST-DIALOG-CLOSE-ICON-BASE-INHERITANCE: inherit Base Dialog Close (close/disabled/hovered/focusVisible/pressed) once, as precomposed close-icon variant.
    const state = asDialogClose().stateHandles;
    if (!state) throw new Error('[brutalist-dialog-close-icon] command states are required.');
    const { disabled, hovered, focusVisible, pressed } = state;

    // P-BRUTALIST-DIALOG-CLOSE-ICON-A11Y-NAME: a11y accessible name 'Close'.
    accessible.name('Close');
    // P-BRUTALIST-DIALOG-CLOSE-ICON-VISUAL-GRAMMAR + P-BRUTALIST-DIALOG-CLOSE-ICON-PAIR-INVARIANT: fixed bg-canary/text-canary-foreground surface, 5px rounded border-2 black, hard shadow-4, trailing X icon.
    def.feedback.style.use(
      tw(
        'absolute right-4 top-4 inline-flex size-9 items-center justify-center rounded-base border-2 border-black bg-canary text-canary-foreground shadow-[4px_4px_0_0_#000] outline-none transition-none'
      )
    );
    setupBrutalistActionMotion(def);
    // P-BRUTALIST-DIALOG-CLOSE-ICON-INTERACTION: hover → bg-coral with its own paired foreground; press → sink into shadow; focus-visible → crisp offset ring; disabled → opacity-50 pointer-events-none.
    def.rule({
      when: (w) => w.state(hovered).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('bg-coral text-coral-foreground shadow-[4px_4px_0_0_#000]')),
    });
    def.rule({
      when: (w) => w.state(pressed).eq(true),
      intent: (i) => i.feedback.style.use(tw(`${BRUTALIST_PRESS_TOKENS} hit-envelope-translate-1`)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(BRUTALIST_DISABLED_TOKENS)),
    });

    return (renderer) => [
      renderer.r.slot(),
      renderer.svg.root(
        {
          viewBox: '0 0 24 24',
          width: 16,
          height: 16,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        [renderer.svg.path({ d: 'M18 6 6 18' }), renderer.svg.path({ d: 'm6 6 12 12' })]
      ),
    ];
  },
});

// P-BRUTALIST-DIALOG-CLOSE-ICON-ENTRY: `brutalist-dialog-close-icon` is the only public Dialog close-icon entry in this slice.

export default dialogCloseIcon;
