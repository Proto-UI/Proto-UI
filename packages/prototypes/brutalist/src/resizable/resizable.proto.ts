import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizableRoot } from '@proto.ui/prototypes-base/resizable/root/proto';
import { asResizablePanel } from '@proto.ui/prototypes-base/resizable/panel/proto';
import { asResizableHandle } from '@proto.ui/prototypes-base/resizable/handle/proto';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

export const resizableRoot = definePrototype({
  name: 'brutalist-resizable-root',
  setup(def) {
    asResizableRoot();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['default', 'nested'],
        default: 'default',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw(
        'h-full w-full min-w-0 min-h-0 max-w-full overflow-hidden text-foreground font-sans font-medium'
      ),
    });
    def.rule({
      when: (r) => r.get(props.variant) === 'default',
      style: tw(
        'rounded-base border-2 border-black bg-secondary-background shadow-[4px_4px_0_0_#000]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const resizablePanel = definePrototype({
  name: 'brutalist-resizable-panel',
  setup(def) {
    asResizablePanel();
    // Keep padding in children so the panel can collapse completely.
    def.rule({
      when: () => true,
      style: tw('min-w-0 min-h-0 max-w-full overflow-hidden text-foreground font-sans font-medium'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export const resizableHandle = definePrototype({
  name: 'brutalist-resizable-handle',
  setup(def) {
    const { orientation, focusVisible, disabled } = asResizableHandle();
    const props = def.props.define({
      withHandle: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw(
        'relative flex shrink-0 items-center justify-center bg-black text-foreground outline-none select-none touch-none'
      ),
    });
    // Base reports the separator's axis (perpendicular to the group layout).
    def.rule({ when: (r) => r.get(orientation) === 'vertical', style: tw('w-0.5 h-full') });
    def.rule({ when: (r) => r.get(orientation) === 'horizontal', style: tw('h-0.5 w-full') });
    def.rule({
      when: (r) => r.get(orientation) === 'vertical' && !r.get(disabled),
      style: tw('cursor-ew-resize'),
    });
    def.rule({
      when: (r) => r.get(orientation) === 'horizontal' && !r.get(disabled),
      style: tw('cursor-ns-resize'),
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw('z-10', BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    });
    def.rule({ when: (r) => r.get(disabled), style: tw('opacity-50 cursor-not-allowed') });
    return (r) => {
      const horizontalSeparator = r.get(orientation) === 'horizontal';

      return r.el('div', {}, [
        r.el(
          'span',
          {
            style: horizontalSeparator
              ? tw('absolute block left-0 top-1/2 -translate-y-1/2 w-full h-4 z-10 select-none')
              : tw('absolute block top-0 left-1/2 -translate-x-1/2 h-full w-4 z-10 select-none'),
          },
          []
        ),
        r.get(props.withHandle)
          ? [
              r.el(
                'div',
                {
                  style: horizontalSeparator
                    ? tw(
                        'z-10 flex shrink-0 h-3.5 w-5 items-center justify-center rounded-base border-2 border-black bg-main text-main-foreground select-none'
                      )
                    : tw(
                        'z-10 flex shrink-0 h-5 w-3.5 items-center justify-center rounded-base border-2 border-black bg-main text-main-foreground select-none'
                      ),
                },
                [
                  r.el('span', { style: tw('block size-2.5') }, [
                    r.svg.root(
                      {
                        viewBox: '0 0 24 24',
                        width: '100%',
                        height: '100%',
                        'aria-hidden': 'true',
                        fill: 'none',
                        stroke: 'currentColor',
                        strokeWidth: 2,
                        strokeLinecap: 'round',
                      },
                      [
                        r.svg.path({
                          d: horizontalSeparator
                            ? 'M8 9h.01M12 9h.01M16 9h.01M8 15h.01M12 15h.01M16 15h.01'
                            : 'M9 8h.01M9 12h.01M9 16h.01M15 8h.01M15 12h.01M15 16h.01',
                        }),
                      ]
                    ),
                  ]),
                ]
              ),
            ]
          : null,
        r.slot(),
      ]);
    };
  },
});

export default resizableRoot;
