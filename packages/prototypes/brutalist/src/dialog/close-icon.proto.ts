import { asAccessible, definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';
import { BRUTALIST_PRESS_TOKENS } from '../style';
import { setupDialogCommandPaint } from './command-paint';

// P-BRUTALIST-DIALOG-CLOSE-ICON-ENTRY
const dialogCloseIcon = definePrototype({
  name: 'brutalist-dialog-close-icon',
  setup(def) {
    const accessible = asAccessible();
    // P-BRUTALIST-DIALOG-CLOSE-ICON-BASE-INHERITANCE
    const command = asDialogClose();
    // P-BRUTALIST-DIALOG-CLOSE-ICON-A11Y-NAME
    accessible.name('Close');
    // P-BRUTALIST-DIALOG-CLOSE-ICON-VISUAL-GRAMMAR + P-BRUTALIST-DIALOG-CLOSE-ICON-PAIR-INVARIANT
    def.rule({
      when: () => true,
      style: tw(
        'absolute right-4 top-4 inline-flex size-9 items-center justify-center rounded-base border-2 border-black bg-canary text-canary-foreground shadow-[4px_4px_0_0_#000] outline-none transition-none'
      ),
    });
    // P-BRUTALIST-DIALOG-CLOSE-ICON-INTERACTION
    setupDialogCommandPaint(
      def,
      command,
      tw('bg-coral text-coral-foreground shadow-[4px_4px_0_0_#000]'),
      tw(BRUTALIST_PRESS_TOKENS, 'hit-envelope-translate-1')
    );
    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.svg.root(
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
          [r.svg.path({ d: 'M18 6 6 18' }), r.svg.path({ d: 'm6 6 12 12' })]
        ),
      ]);
  },
});

export default dialogCloseIcon;
