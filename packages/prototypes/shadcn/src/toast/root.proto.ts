import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupToastRoot } from '@proto.ui/prototypes-base/toast/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { TOAST_ROOT_RECIPES } from './visual-authoring';

const ICON = 'inline-flex shrink-0 items-center justify-center mt-0.5';

export default definePrototype({
  name: 'shadcn-toast-root',
  setup(def) {
    const toast = setupToastRoot(def, { hideOverflow: false });
    const props = def.props.define({
      richColors: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const style = setupShadcnStyleScope04(def);
    const colorScheme = def.meta.preference('preference.colorScheme');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const rich = def.derive<boolean>('toastRichColors', (read) => read.get(props.richColors));

    // The top of the screen mirrors the bottom.
    const top = def.derive<boolean>('toastAtTop', (read) => {
      const position = read.get(toast.position);
      return position === 'top-left' || position === 'top-center' || position === 'top-right';
    });
    const vertical = def.derive<boolean>(
      'toastSwipesVertically',
      (read) => read.get(toast.swipeAxis) === 'vertical'
    );
    const place = def.derive<'closed' | 'front' | 'piled' | 'spread'>('toastPlace', (read) => {
      if (!read.get(toast.open)) return 'closed';
      if (read.get(toast.stackIndex) < 1) return 'front';
      return read.get(toast.expanded) ? 'spread' : 'piled';
    });

    // One coordinate space for the whole pile: a card never changes between the flow and an
    // absolute place, so its transform and height can move smoothly.
    def.rule({
      when: () => true,
      style: tw(
        'absolute left-0 right-0 w-full border border-border shadow-[0_4px_12px_rgb(0_0_0/10%)] flex items-center gap-2.5 min-w-0 max-w-full p-4 text-start transition-[transform,opacity,height,visibility] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]'
      ),
    });

    // Without a selected style the card keeps the colors of the page.
    def.rule({
      when: (read) => read.get(style) === 'inherit',
      style: tw('rounded-md bg-background text-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'inherit',
      style: tw('bg-popover text-popover-foreground'),
    });
    for (let index = 0; index < TOAST_ROOT_RECIPES.length; index++) {
      const profile = TOAST_ROOT_RECIPES[index]![0];
      const tokens = TOAST_ROOT_RECIPES[index]![1];
      def.rule({ when: (read) => read.get(style) === profile, style: tw(tokens) });
    }
    def.rule({
      when: (read) =>
        (read.get(style) === 'luma' || read.get(style) === 'rhea') &&
        read.get(colorScheme) !== 'dark',
      style: tw('ring-foreground/5'),
    });
    def.rule({
      when: (read) =>
        (read.get(style) === 'luma' || read.get(style) === 'rhea') &&
        read.get(colorScheme) === 'dark',
      style: tw('ring-foreground/10'),
    });
    def.rule({
      when: (read) => read.get(toast.type) === 'error' && !read.get(rich),
      style: tw('border-destructive/50'),
    });
    def.rule({
      when: (read) => read.get(toast.type) === 'error' && read.get(rich),
      style: tw('border-destructive bg-destructive text-destructive-foreground'),
    });
    def.rule({
      when: (read) => read.get(toast.type) === 'success' && read.get(rich),
      style: tw('border-primary/40 bg-secondary text-secondary-foreground'),
    });
    def.rule({
      when: (read) => read.get(toast.type) === 'info' && read.get(rich),
      style: tw('border-border bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) => read.get(toast.type) === 'warning' && read.get(rich),
      style: tw('border-ring/50 bg-muted text-foreground'),
    });

    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce' || read.get(toast.swiping),
      style: tw('transition-none'),
    });
    // The origin lies away from the anchor, so that each card behind shows the same 14 px
    // whatever the height of the front card is.
    def.rule({ when: (read) => !read.get(top), style: tw('bottom-0 origin-top') });
    def.rule({ when: (read) => read.get(top), style: tw('top-0 origin-bottom') });
    def.rule({
      when: (read) => !read.get(vertical),
      style: tw('translate-x-[calc(var(--pui-swipe-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(toast.open),
      style: tw('order-[var(--pui-stack-index)] z-[calc(1000_-_var(--pui-stack-index))]'),
    });
    // Limited cards retain their place without competing with the hiding rule in the cascade.
    def.rule({
      when: (read) => read.get(toast.open) && !read.get(toast.limited),
      style: tw('pointer-events-auto visible'),
    });
    def.rule({
      when: (read) =>
        read.get(toast.open) &&
        read.get(toast.transitionState) === 'entering' &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('animate-in fade-in-0 duration-300'),
    });

    def.rule({
      when: (read) => read.get(place) === 'front' && !read.get(vertical),
      style: tw('translate-y-0 scale-[1] opacity-100'),
    });
    def.rule({
      when: (read) => read.get(place) === 'front' && read.get(vertical),
      style: tw('translate-y-[calc(var(--pui-swipe-offset)*1px)] scale-[1] opacity-100'),
    });

    // A card behind gets smaller and has at most the height of the front card.
    def.rule({
      when: (read) => read.get(place) === 'piled',
      style: tw(
        'scale-[calc(1_-_var(--pui-stack-index)*0.05)] opacity-[calc(1_-_var(--pui-stack-index)*0.08)]'
      ),
    });
    def.rule({
      when: (read) => read.get(place) === 'piled' && read.get(toast.frontHeight) >= 1,
      style: tw('h-[calc(var(--pui-front-height)*1px)] overflow-hidden'),
    });
    def.rule({
      when: (read) => read.get(place) === 'piled' && !read.get(vertical) && !read.get(top),
      style: tw('translate-y-[calc(var(--pui-stack-index)*-14px)]'),
    });
    def.rule({
      when: (read) => read.get(place) === 'piled' && read.get(vertical) && !read.get(top),
      style: tw('translate-y-[calc(var(--pui-stack-index)*-14px_+_var(--pui-swipe-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(place) === 'piled' && !read.get(vertical) && read.get(top),
      style: tw('translate-y-[calc(var(--pui-stack-index)*14px)]'),
    });
    def.rule({
      when: (read) => read.get(place) === 'piled' && read.get(vertical) && read.get(top),
      style: tw('translate-y-[calc(var(--pui-stack-index)*14px_+_var(--pui-swipe-offset)*1px)]'),
    });

    // In the open pile each card goes to the sum of the heights before it.
    def.rule({
      when: (read) => read.get(place) === 'spread',
      style: tw('scale-[1] opacity-100'),
    });
    def.rule({
      when: (read) => read.get(place) === 'spread' && !read.get(vertical) && !read.get(top),
      style: tw('translate-y-[calc(var(--pui-stack-offset)*-1px)]'),
    });
    def.rule({
      when: (read) => read.get(place) === 'spread' && read.get(vertical) && !read.get(top),
      style: tw('translate-y-[calc(var(--pui-stack-offset)*-1px_+_var(--pui-swipe-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(place) === 'spread' && !read.get(vertical) && read.get(top),
      style: tw('translate-y-[calc(var(--pui-stack-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(place) === 'spread' && read.get(vertical) && read.get(top),
      style: tw('translate-y-[calc(var(--pui-stack-offset)*1px_+_var(--pui-swipe-offset)*1px)]'),
    });

    // A card past the visible ones fades and leaves the Tab order.
    def.rule({
      when: (read) => read.get(toast.open) && read.get(toast.limited),
      style: tw('pointer-events-none opacity-0 invisible'),
    });
    // A closed card stays painted below the live ones until it has left, from where it was let go.
    def.rule({ when: (read) => !read.get(toast.open), style: tw('z-0 pointer-events-none') });
    def.rule({
      when: (read) => !read.get(toast.open) && read.get(toast.transitionState) === 'leaving',
      style: tw('opacity-0 scale-[0.95]'),
    });

    const svg = {
      viewBox: '0 0 24 24',
      width: '16',
      height: '16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    } as const;
    return (r) =>
      r.el('div', {}, [
        r.get(toast.type) === 'default'
          ? null
          : [
              r.el(
                'span',
                {
                  style:
                    r.get(toast.type) === 'loading'
                      ? tw(ICON, 'text-muted-foreground animate-spin')
                      : r.get(rich)
                        ? tw(ICON, 'text-current')
                        : r.get(toast.type) === 'error'
                          ? tw(ICON, 'text-destructive')
                          : tw(ICON, 'text-foreground'),
                },
                r.get(toast.type) === 'success'
                  ? [
                      r.svg.root(svg, [
                        r.svg.circle({ cx: 12, cy: 12, r: 10 }),
                        r.svg.path({ d: 'm9 12 2 2 4-4' }),
                      ]),
                    ]
                  : r.get(toast.type) === 'info'
                    ? [
                        r.svg.root(svg, [
                          r.svg.circle({ cx: 12, cy: 12, r: 10 }),
                          r.svg.path({ d: 'M12 16v-4' }),
                          r.svg.path({ d: 'M12 8h.01' }),
                        ]),
                      ]
                    : r.get(toast.type) === 'warning'
                      ? [
                          r.svg.root(svg, [
                            r.svg.path({
                              d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
                            }),
                            r.svg.path({ d: 'M12 9v4' }),
                            r.svg.path({ d: 'M12 17h.01' }),
                          ]),
                        ]
                      : r.get(toast.type) === 'error'
                        ? [
                            r.svg.root(svg, [
                              r.svg.circle({ cx: 12, cy: 12, r: 10 }),
                              r.svg.path({ d: 'm15 9-6 6' }),
                              r.svg.path({ d: 'm9 9 6 6' }),
                            ]),
                          ]
                        : [r.svg.root(svg, [r.svg.path({ d: 'M21 12a9 9 0 1 1-6.219-8.56' })])]
              ),
            ],
        r.el('div', { style: tw('grid gap-1 min-w-0 flex-1') }, [r.slot()]),
      ]);
  },
});
