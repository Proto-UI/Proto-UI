import { definePrototype, tw, type Renderer } from '@proto.ui/core/authoring';
import { asAccordionTrigger } from '@proto.ui/prototypes-base/accordion';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

function arrow(renderer: Renderer) {
  return renderer.svg.root(
    {
      viewBox: '0 0 24 24',
      width: 20,
      height: 20,
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    [renderer.svg.path({ d: 'm6 9 6 6 6-6' })]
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
  name: 'brutalist-accordion-trigger',
  setup(def) {
    const { expanded, disabled, collapseBlocked, pressed, focusVisible } = asAccordionTrigger();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const held = def.derive(
      'held',
      (read) => read.get(pressed) && !read.get(disabled) && !read.get(collapseBlocked)
    );
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 items-center justify-between gap-4 p-4 text-start text-base font-heading font-bold bg-main text-main-foreground border-border leading-relaxed whitespace-normal break-words cursor-pointer select-none outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-3 ring-inset ring-ring forced-colors-focus-outline'),
    });
    def.rule({ when: (read) => read.get(held), style: tw('shadow-[inset_0_0_0_2px_#000]') });
    def.rule({
      when: (read) => read.get(held) && read.get(reducedMotion) !== 'reduce',
      style: tw('translate-y-px'),
    });
    def.rule({ when: (read) => read.get(collapseBlocked), style: tw('cursor-not-allowed') });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    return (r) => [
      r.slot(),
      ...(r.get(expanded)
        ? [
            r.el(
              'span',
              {
                style: tw(
                  'pointer-events-none ms-auto flex shrink-0 items-center transition-transform duration-200 ease-out motion-reduce:transition-none',
                  'rotate-180'
                ),
              },
              [arrow(r)]
            ),
          ]
        : [
            r.el(
              'span',
              {
                style: tw(
                  'pointer-events-none ms-auto flex shrink-0 items-center transition-transform duration-200 ease-out motion-reduce:transition-none',
                  'rotate-0'
                ),
              },
              [arrow(r)]
            ),
          ]),
    ];
  },
});
