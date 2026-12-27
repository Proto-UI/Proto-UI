import { asAccessible, definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_ACTION_FOCUS, SHADCN_MODERN_ACTION_STYLES } from '../button/profiles';

const CLOSE_ICON_RECIPES: Record<ShadcnStyleId, string> = {
  vega: 'absolute top-4 end-4 size-8 rounded-[min(var(--pui-radius-md),10px)] text-sm font-medium border border-transparent bg-clip-padding outline-none transition-all',
  nova: 'absolute top-2 end-2 size-7 rounded-[min(var(--pui-radius-md),12px)] text-sm font-medium border border-transparent bg-clip-padding outline-none transition-all',
  maia: 'absolute top-4 end-4 size-8 rounded-[var(--pui-radius-4xl)] text-sm font-medium border border-transparent bg-clip-padding outline-none transition-all',
  lyra: 'absolute top-2 end-2 size-7 rounded-none text-xs font-medium border border-transparent bg-clip-padding outline-none transition-all',
  mira: 'absolute top-2 end-2 size-6 rounded-md text-xs leading-relaxed font-medium border border-transparent bg-clip-padding outline-none transition-all',
  luma: 'absolute top-4 end-4 size-8 rounded-[var(--pui-radius-4xl)] bg-secondary text-sm font-medium border border-transparent bg-clip-padding outline-none transition-all',
  sera: 'absolute top-5 end-5 size-9 rounded-none bg-secondary text-xs font-semibold uppercase tracking-widest border border-transparent bg-clip-padding outline-none transition-all',
  rhea: 'absolute top-4 end-4 size-7 rounded-[var(--pui-radius-2xl)] bg-secondary text-sm font-medium border border-transparent bg-clip-padding outline-none transition-all',
  'new-york-v4':
    'absolute right-4 top-4 rounded-sm opacity-70 transition-opacity outline-none ring-offset-0',
};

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
  name: 'shadcn-dialog-close-icon',
  setup(def) {
    const accessible = asAccessible();
    const { disabled, hovered, focusVisible, pressed } = asDialogClose();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const colorScheme = def.meta.preference('preference.colorScheme');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    accessible.name('Close');
    def.rule({
      when: () => true,
      style: tw('inline-flex items-center justify-center'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(CLOSE_ICON_RECIPES[profile]),
      });
    }
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(hovered),
      style: tw('opacity-100'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
      const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(hovered),
        style: tw('bg-muted text-foreground'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(hovered) && read.get(colorScheme) === 'dark',
        style: tw('bg-muted/50'),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(focusVisible),
        style: tw(SHADCN_ACTION_FOCUS[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(pressed) &&
          !read.get(disabled) &&
          read.get(reducedMotion) !== 'reduce',
        style: tw('translate-y-px'),
      });
    }
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });

    return (r) => [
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
    ];
  },
});

export default dialogCloseIcon;
