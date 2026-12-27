import { definePrototype, type RunHandle, tw } from '@proto.ui/core';
import {
  asNavigationMenuLink,
  type NavigationMenuLinkProps,
  type NavigationMenuLinkExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { DUOSTRAP_NAVIGATION_CONTENT_PAINT } from './content.proto';

export default definePrototype<NavigationMenuLinkProps, NavigationMenuLinkExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'a' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-navigation-menu-link',
  modules: asNavigationMenuLink.modules,
  setup(def) {
    const behavior = asNavigationMenuLink();
    const disabled = behavior.getState!('disabled')!;
    const focused = behavior.getState!('focused')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    const content = def.state.bool('navigationContentPaint', false);
    const syncContent = (run: RunHandle<NavigationMenuLinkProps>) =>
      content.set(
        run.context.tryRead(DUOSTRAP_NAVIGATION_CONTENT_PAINT)?.content === true,
        'reason: owned Duostrap Navigation Content boundary'
      );
    def.context.trySubscribe(DUOSTRAP_NAVIGATION_CONTENT_PAINT, syncContent);
    def.lifecycle.onCreated(syncContent);
    def.lifecycle.onMounted(syncContent);
    def.lifecycle.onUpdated(syncContent);
    const hovered = def.state.bool('hovered', false);
    def.event.on('pointer.enter', () => {
      if (!disabled.get()) hovered.set(true, 'reason: pointer entered duostrap nav link');
    });
    const clearHovered = () => hovered.set(false, 'reason: duostrap nav link pointer cleared');
    def.event.on('pointer.leave', clearHovered);
    def.event.on('pointer.cancel', clearHovered);
    disabled.watch((_, event) => {
      if (event.type === 'next' && event.next) clearHovered();
    });
    def.lifecycle.onUnmounted(clearHovered);
    def.feedback.style.use(
      tw(
        'block min-w-0 px-[20px] py-[4px] text-[14px] font-normal leading-[20px] text-foreground no-underline cursor-pointer outline-none break-words'
      )
    );
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-[#999] cursor-default')),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw('ring-2 ring-inset ring-ring')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.any(
            w.state(focused).eq(true),
            w.all(w.state(content).eq(false), w.state(hovered).eq(true)),
            w.prop('current').eq(true)
          ),
          w.state(disabled).eq(false)
        ),
      intent: (i) =>
        i.feedback.style.use(tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground')),
    });
    return behavior.render;
  },
});
