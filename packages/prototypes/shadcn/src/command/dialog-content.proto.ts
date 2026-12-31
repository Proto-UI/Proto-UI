import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDialogContent } from '@proto.ui/prototypes-base/dialog/content/proto';
import { setupDialogRing } from '../dialog/paint';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import type { ShadcnStyleId } from '../style-scope/ids';

const MODERN =
  'top-[calc(var(--proto-ui-available-region-center-y,50vh)_-_var(--proto-ui-available-region-height,100vh)/6)] translate-y-0 max-w-[min(28rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))] max-h-[calc(var(--proto-ui-available-region-height,100vh)*2/3_-_1rem)] bg-popover text-popover-foreground shadow-xl ring-1 duration-100';

const PROFILES = [
  ['vega', `${MODERN} gap-4 rounded-xl text-sm ring-foreground/10`],
  ['nova', `${MODERN} gap-4 rounded-xl text-sm ring-foreground/10`],
  ['maia', `${MODERN} gap-4 rounded-[var(--pui-radius-4xl)] text-sm ring-foreground/10`],
  ['lyra', `${MODERN} gap-4 rounded-none text-xs ring-foreground/10`],
  ['mira', `${MODERN} gap-4 rounded-xl text-xs ring-foreground/10`],
  ['luma', `${MODERN} gap-6 rounded-[var(--pui-radius-4xl)] text-sm`],
  ['sera', `${MODERN} gap-4 rounded-none text-sm ring-foreground/10`],
  ['rhea', `${MODERN} gap-6 rounded-[var(--pui-radius-3xl)] text-sm`],
  [
    'new-york-v4',
    'top-[var(--proto-ui-available-region-center-y,50%)] -translate-y-1/2 max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))] max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] gap-4 rounded-lg border border-border bg-background text-foreground shadow-lg duration-200',
  ],
] as const satisfies readonly (readonly [ShadcnStyleId, string])[];

/** MIT visual reference: shadcn/ui3d98900e CommandDialog and style-rhea.css.
 *
 * The consumer binds both durations from the same selected profile as paint:
 * Rhea100ms; New York200ms. An inner CommandRoot scope cannot select its parent.
 */
const commandDialogContent = definePrototype({
  name: 'shadcn-command-dialog-content',
  setup(def) {
    // P-SHADCN-COMMAND-DIALOG-OWNERSHIP: inherit exactly one Dialog owner.
    const { open } = setupDialogContent(def, { enterDuration: 200, leaveDuration: 200 });
    const props = def.props.define({
      presentation: {
        type: 'enum',
        options: ['default', 'menu'],
        default: 'default',
        empty: 'fallback',
      },
    });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const plain = def.derive<boolean>(
      'plain',
      (read) => read.get(props.presentation) === 'default'
    );
    def.rule({
      when: () => true,
      style: tw(
        'fixed left-[var(--proto-ui-available-region-center-x,50%)] grid min-w-0 w-full -translate-x-1/2 overflow-hidden p-0 outline-none transition-none'
      ),
    });
    // P-SHADCN-COMMAND-DIALOG-PROFILE, P-SHADCN-COMMAND-DIALOG-GEOMETRY
    for (let i = 0; i < PROFILES.length; i++) {
      const profile = PROFILES[i]![0];
      const tokens = PROFILES[i]![1];
      def.rule({
        when: (read) => read.get(plain) && read.get(style) === profile,
        style: tw(tokens),
      });
    }
    setupDialogRing(def, style, plain);
    // Explicit website recipe: top15%/32rem; ordinary default above is unchanged.
    // Root-relative available-region bounds keep the authored footer in the panel.
    def.rule({
      when: (read) => !read.get(plain),
      style: tw(
        'top-[calc(var(--proto-ui-available-region-center-y,50vh)_-_var(--proto-ui-available-region-height,100vh)*0.35)] translate-y-0 max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))] max-h-[calc(var(--proto-ui-available-region-height,100vh)*0.85_-_1rem)] gap-0 rounded-xl border-0 bg-popover text-popover-foreground text-sm shadow-2xl ring-4 ring-border/80'
      ),
    });
    // Durations remain selected by the same public style profile and consumer.
    def.rule({
      when: (read) => !read.get(plain) && read.get(style) !== 'new-york-v4',
      style: tw('duration-100'),
    });
    def.rule({
      when: (read) => !read.get(plain) && read.get(style) === 'new-york-v4',
      style: tw('duration-200'),
    });
    // P-SHADCN-COMMAND-DIALOG-MOTION: do not rely on a timer to suppress CSS motion.
    def.rule({
      when: (read) => read.get(open) && read.get(reducedMotion) === 'no-preference',
      style: tw('animate-in fade-in-0 zoom-in-95'),
    });
    def.rule({
      when: (read) => !read.get(open) && read.get(reducedMotion) === 'no-preference',
      style: tw('animate-out fade-out-0 zoom-out-95'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default commandDialogContent;
