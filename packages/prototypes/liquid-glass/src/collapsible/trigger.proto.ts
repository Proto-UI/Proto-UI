import { definePrototype, tw, type Renderer } from '@proto.ui/core/authoring';
import { asCollapsibleTrigger } from '@proto.ui/prototypes-base/collapsible';
import { DISCLOSURE_HELD, DISCLOSURE_ROW, DISCLOSURE_ROW_FINE } from '../disclosure-row';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';

const ARROW = 'pointer-events-none flex shrink-0 items-center transition-transform duration-200';

function arrowSvg(renderer: Renderer, fine: boolean) {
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
    [renderer.svg.path({ d: 'M4.6 2.2 9.5 7l-4.9 4.8' })]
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
  name: 'liquid-glass-collapsible-trigger',
  setup(def) {
    const { expanded, disabled, pressed, focusVisible } = asCollapsibleTrigger();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw(DISCLOSURE_ROW) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(DISCLOSURE_ROW_FINE) });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled) && read.get(profile) !== 'fine',
      style: tw(DISCLOSURE_HELD),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-muted-foreground', COMMAND_DISABLED),
    });
    return (r) => {
      const fine = r.get(profile) === 'fine';
      const open = r.get(expanded);
      // Static child order keeps the arrow lowerable for Web Components; on macOS flex order
      // places it visually before the label.
      return [
        r.slot(),
        r.el(
          'span',
          {
            style: fine
              ? open
                ? tw(
                    ARROW,
                    'motion-reduce:transition-none',
                    'text-muted-foreground',
                    'order-first',
                    'rotate-90'
                  )
                : tw(
                    ARROW,
                    'motion-reduce:transition-none',
                    'text-muted-foreground',
                    'order-first',
                    'rotate-0'
                  )
              : open
                ? tw(ARROW, 'motion-reduce:transition-none', 'ms-auto', 'rotate-90')
                : tw(ARROW, 'motion-reduce:transition-none', 'ms-auto', 'rotate-0'),
          },
          [arrowSvg(r, fine)]
        ),
      ];
    };
  },
});
