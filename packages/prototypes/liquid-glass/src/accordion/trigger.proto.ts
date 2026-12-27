import { definePrototype, tw, type Renderer } from '@proto.ui/core/authoring';
import { asAccordionTrigger } from '@proto.ui/prototypes-base/accordion';
import { DISCLOSURE_HELD, DISCLOSURE_ROW, DISCLOSURE_ROW_FINE } from '../disclosure-row';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';

const ARROW = 'pointer-events-none flex shrink-0 items-center transition-transform duration-200';

function arrowSvg(renderer: Renderer, fine: boolean, rtl: boolean) {
  const size = fine ? 10 : 14;
  return renderer.svg.root(
    {
      viewBox: '0 0 14 14',
      width: size,
      height: size,
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.1,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    [renderer.svg.path({ d: rtl ? 'M9.4 2.2 4.5 7l4.9 4.8' : 'M4.6 2.2 9.5 7l-4.9 4.8' })]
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
  name: 'liquid-glass-accordion-trigger',
  setup(def) {
    const { expanded, disabled, collapseBlocked, pressed, focusVisible, rtl } =
      asAccordionTrigger();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw(DISCLOSURE_ROW) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(DISCLOSURE_ROW_FINE) });
    def.rule({
      when: (read) =>
        read.get(pressed) &&
        !read.get(disabled) &&
        !read.get(collapseBlocked) &&
        read.get(profile) !== 'fine',
      style: tw(DISCLOSURE_HELD),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({ when: (read) => read.get(collapseBlocked), style: tw('cursor-default') });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-muted-foreground', COMMAND_DISABLED),
    });
    return (r) => {
      const fine = r.get(profile) === 'fine';
      const open = r.get(expanded);
      const isRtl = r.get(rtl);
      return fine
        ? open
          ? isRtl
            ? [
                r.el(
                  'span',
                  {
                    style: tw(
                      ARROW,
                      'motion-reduce:transition-none',
                      'text-muted-foreground',
                      '-rotate-90'
                    ),
                  },
                  [arrowSvg(r, fine, isRtl)]
                ),
                r.slot(),
              ]
            : [
                r.el(
                  'span',
                  {
                    style: tw(
                      ARROW,
                      'motion-reduce:transition-none',
                      'text-muted-foreground',
                      'rotate-90'
                    ),
                  },
                  [arrowSvg(r, fine, isRtl)]
                ),
                r.slot(),
              ]
          : [
              r.el(
                'span',
                {
                  style: tw(
                    ARROW,
                    'motion-reduce:transition-none',
                    'text-muted-foreground',
                    'rotate-0'
                  ),
                },
                [arrowSvg(r, fine, isRtl)]
              ),
              r.slot(),
            ]
        : open
          ? isRtl
            ? [
                r.slot(),
                r.el(
                  'span',
                  {
                    style: tw(ARROW, 'motion-reduce:transition-none', 'ms-auto', '-rotate-90'),
                  },
                  [arrowSvg(r, fine, isRtl)]
                ),
              ]
            : [
                r.slot(),
                r.el(
                  'span',
                  {
                    style: tw(ARROW, 'motion-reduce:transition-none', 'ms-auto', 'rotate-90'),
                  },
                  [arrowSvg(r, fine, isRtl)]
                ),
              ]
          : [
              r.slot(),
              r.el(
                'span',
                {
                  style: tw(ARROW, 'motion-reduce:transition-none', 'ms-auto', 'rotate-0'),
                },
                [arrowSvg(r, fine, isRtl)]
              ),
            ];
    };
  },
});
