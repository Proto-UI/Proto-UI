import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizableHandle } from '@proto.ui/prototypes-base/resizable/handle/proto';

export default definePrototype({
  name: 'duostrap-resizable-handle',
  setup(def) {
    const facts = asResizableHandle();
    const props = def.props.define({
      withHandle: { type: 'boolean', default: false, empty: 'fallback' },
    });
    // The orientation describes the divider, perpendicular to its group's layout.
    const upright = def.derive<boolean>(
      'uprightDivider',
      (read) => read.get(facts.orientation) === 'vertical'
    );
    def.rule({
      when: () => true,
      style: tw(
        'relative flex shrink-0 items-center justify-center basis-[6px] border border-[#ccc] bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)] text-muted-foreground outline-none select-none touch-none transition-[border,box-shadow]'
      ),
    });
    def.rule({
      when: (read) => read.get(upright) && !read.get(facts.disabled),
      style: tw('cursor-ew-resize'),
    });
    def.rule({
      when: (read) => !read.get(upright) && !read.get(facts.disabled),
      style: tw('cursor-ns-resize'),
    });
    def.rule({
      when: (read) => read.get(facts.focusVisible),
      style: tw(
        'z-10 border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)] forced-colors-focus-outline'
      ),
    });
    def.rule({
      when: (read) => read.get(facts.disabled),
      style: tw('bg-[#e6e6e6] opacity-65 cursor-not-allowed shadow-none'),
    });
    const icon = {
      viewBox: '0 0 24 24',
      width: '100%',
      height: '100%',
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
    } as const;
    return (r) =>
      r.el('div', {}, [
        r.el('span', {
          style: r.get(upright)
            ? tw('absolute block top-0 left-1/2 -translate-x-1/2 h-full w-4 z-10 select-none')
            : tw('absolute block left-0 top-1/2 -translate-y-1/2 w-full h-4 z-10 select-none'),
        }),
        r.get(props.withHandle)
          ? [
              r.el(
                'div',
                {
                  style: r.get(upright)
                    ? tw(
                        'z-10 flex shrink-0 h-5 w-3 items-center justify-center rounded-[3px] border border-[#bbb] bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_#fff] text-muted-foreground select-none'
                      )
                    : tw(
                        'z-10 flex shrink-0 h-3 w-5 items-center justify-center rounded-[3px] border border-[#bbb] bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_#fff] text-muted-foreground select-none'
                      ),
                },
                [
                  r.el(
                    'span',
                    { style: tw('block size-2.5') },
                    r.get(upright)
                      ? [
                          r.svg.root(icon, [
                            r.svg.path({
                              d: 'M9 8h.01M9 12h.01M9 16h.01M15 8h.01M15 12h.01M15 16h.01',
                            }),
                          ]),
                        ]
                      : [
                          r.svg.root(icon, [
                            r.svg.path({
                              d: 'M8 9h.01M12 9h.01M16 9h.01M8 15h.01M12 15h.01M16 15h.01',
                            }),
                          ]),
                        ]
                  ),
                ]
              ),
            ]
          : null,
        r.slot(),
      ]);
  },
});
