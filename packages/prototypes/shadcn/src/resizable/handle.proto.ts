import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizableHandle } from '@proto.ui/prototypes-base/resizable/handle/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-resizable-handle',
  setup(def) {
    const state = asResizableHandle();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const props = def.props.define({
      withHandle: { type: 'boolean', default: false, empty: 'fallback' },
    });
    // A handle between panels side by side is an upright line.
    const upright = def.derive<boolean>(
      'resizableUpright',
      (read) => read.get(state.orientation) === 'vertical'
    );
    def.rule({
      when: () => true,
      style: tw(
        'relative flex shrink-0 items-center justify-center bg-border ring-offset-background outline-none select-none touch-none transition-colors'
      ),
    });
    def.rule({ when: (read) => read.get(upright), style: tw('w-px h-full') });
    def.rule({ when: (read) => !read.get(upright), style: tw('h-px w-full') });
    def.rule({
      when: (read) => read.get(upright) && !read.get(state.disabled),
      style: tw('cursor-ew-resize'),
    });
    def.rule({
      when: (read) => !read.get(upright) && !read.get(state.disabled),
      style: tw('cursor-ns-resize'),
    });
    def.rule({
      when: (read) => read.get(state.focusVisible),
      style: tw('z-10 ring-1 ring-ring ring-offset-1 forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(state.disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    const grip = def.derive<'none' | 'dots' | 'square' | 'round'>('resizableGrip', (read) => {
      const profile = read.get(style);
      if (!read.get(props.withHandle)) return 'none';
      if (profile === 'new-york-v4') return 'dots';
      return profile === 'lyra' || profile === 'sera' ? 'square' : 'round';
    });
    const svg = {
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
        // A wider, unseen area over the one pixel line takes the pointer. It is a plain child, so a
        // press on it reaches the handle, and it takes no room in the group.
        r.el('span', {
          style: r.get(upright)
            ? tw('absolute block top-0 left-1/2 -translate-x-1/2 h-full w-4 z-10 select-none')
            : tw('absolute block left-0 top-1/2 -translate-y-1/2 w-full h-4 z-10 select-none'),
        }),
        r.get(grip) === 'dots'
          ? [
              r.el(
                'div',
                {
                  style: r.get(upright)
                    ? tw(
                        'z-10 flex shrink-0 h-4 w-3 items-center justify-center rounded-xs border border-border bg-border text-foreground select-none'
                      )
                    : tw(
                        'z-10 flex shrink-0 h-3 w-4 items-center justify-center rounded-xs border border-border bg-border text-foreground select-none'
                      ),
                },
                [
                  r.el(
                    'span',
                    { style: tw('block size-2.5') },
                    r.get(upright)
                      ? [
                          r.svg.root(svg, [
                            r.svg.path({
                              d: 'M9 8h.01M9 12h.01M9 16h.01M15 8h.01M15 12h.01M15 16h.01',
                            }),
                          ]),
                        ]
                      : [
                          r.svg.root(svg, [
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
        r.get(grip) === 'square' || r.get(grip) === 'round'
          ? [
              r.el('div', {
                style: r.get(upright)
                  ? r.get(grip) === 'square'
                    ? tw('z-10 flex shrink-0 h-6 w-1 rounded-none bg-border select-none')
                    : tw('z-10 flex shrink-0 h-6 w-1 rounded-lg bg-border select-none')
                  : r.get(grip) === 'square'
                    ? tw('z-10 flex shrink-0 h-1 w-6 rounded-none bg-border select-none')
                    : tw('z-10 flex shrink-0 h-1 w-6 rounded-lg bg-border select-none'),
              }),
            ]
          : null,
        r.slot(),
      ]);
  },
});
