import { asAccessible, definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';

/** Icon-only form of the inherited Bootstrap close command. */
const dialogCloseIcon = definePrototype({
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
  name: 'duostrap-dialog-close-icon',
  setup(def) {
    const { disabled, hovered, focusVisible } = asDialogClose();
    asAccessible().name('Close');
    def.rule({
      when: () => true,
      style: tw(
        'absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-[3px] p-0 text-[20px] font-bold leading-[20px] text-foreground bg-transparent border-0 cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(hovered),
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 pointer-events-none cursor-not-allowed'),
    });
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
