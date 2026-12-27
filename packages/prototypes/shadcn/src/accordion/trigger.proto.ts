import { definePrototype, tw, type Renderer } from '@proto.ui/core/authoring';
import { asAccordionTrigger } from '@proto.ui/prototypes-base/accordion';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const RECIPES = [
  ['vega', 'gap-4 rounded-md py-4 text-sm font-medium'],
  ['new-york-v4', 'gap-4 rounded-md py-4 text-sm font-medium'],
  ['nova', 'gap-4 rounded-lg py-2.5 text-sm font-medium'],
  ['lyra', 'gap-4 rounded-none py-2.5 text-xs font-medium'],
  ['maia', 'gap-6 p-4 text-sm font-medium'],
  ['luma', 'gap-6 p-4 text-sm font-medium'],
  ['rhea', 'gap-6 p-4 text-sm font-medium'],
  ['mira', 'gap-6 p-2 text-xs leading-relaxed font-medium'],
  ['sera', 'gap-6 rounded-none py-4 text-sm font-semibold'],
] as const;

// A Root with a border cuts off what lies outside it, so those presets draw an inset ring.
const FOCUS_RECIPES = [
  ['vega', 'border-ring ring-3 ring-ring/50'],
  ['nova', 'border-ring ring-3 ring-ring/50'],
  ['new-york-v4', 'border-ring ring-3 ring-ring/50'],
  ['lyra', 'border-ring ring-1 ring-ring/50'],
  ['sera', 'border-ring ring-2 ring-ring/30'],
  ['maia', 'border-ring ring-3 ring-inset ring-ring/50 forced-colors-focus-outline'],
  ['mira', 'border-ring ring-2 ring-inset ring-ring/30 forced-colors-focus-outline'],
  ['luma', 'border-ring ring-3 ring-inset ring-ring/30 forced-colors-focus-outline'],
  ['rhea', 'border-ring ring-3 ring-inset ring-ring/30 forced-colors-focus-outline'],
] as const;

function chevron(renderer: Renderer, expanded: boolean) {
  return renderer.svg.root(
    {
      viewBox: '0 0 24 24',
      width: '100%',
      height: '100%',
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    [renderer.svg.path({ d: expanded ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6' })]
  );
}

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-accordion-trigger',
  setup(def) {
    const { expanded, disabled, collapseBlocked, hovered, focusVisible } = asAccordionTrigger();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw(
        'relative flex flex-1 w-full min-w-0 items-start justify-between text-start whitespace-normal break-words cursor-pointer select-none outline-none transition-all'
      ),
    });
    for (let i = 0; i < RECIPES.length; i++) {
      const profile = RECIPES[i]![0];
      const tokens = RECIPES[i]![1];
      def.rule({ when: (read) => read.get(style) === profile, style: tw(tokens) });
    }
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4',
      style: tw('border border-transparent'),
    });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled) && !read.get(collapseBlocked),
      style: tw('underline'),
    });
    for (let i = 0; i < FOCUS_RECIPES.length; i++) {
      const profile = FOCUS_RECIPES[i]![0];
      const tokens = FOCUS_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(focusVisible) && read.get(style) === profile,
        style: tw(tokens),
      });
    }
    def.rule({ when: (read) => read.get(collapseBlocked), style: tw('cursor-not-allowed') });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 pointer-events-none') });
    return (r) => [
      r.slot(),
      r.get(style) === 'sera'
        ? [
            r.el(
              'span',
              {
                style: tw(
                  'pointer-events-none ms-auto translate-y-0.5 flex shrink-0 items-center text-muted-foreground',
                  'size-3.5'
                ),
              },
              [chevron(r, r.get(expanded))]
            ),
          ]
        : [
            r.el(
              'span',
              {
                style: tw(
                  'pointer-events-none ms-auto translate-y-0.5 flex shrink-0 items-center text-muted-foreground',
                  'size-4'
                ),
              },
              [chevron(r, r.get(expanded))]
            ),
          ],
    ];
  },
});
