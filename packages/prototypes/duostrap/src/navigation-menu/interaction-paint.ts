import {
  defineHook,
  type DefHandle,
  tw,
  type AsHookResult,
  type ObservedStateHandle,
} from '@proto.ui/core';
import type { Definition } from '@proto.ui/core/authoring';
import type {
  NavigationMenuItemAsHookContract,
  NavigationMenuLinkAsHookContract,
  NavigationMenuTriggerAsHookContract,
  NavigationMenuTriggerProps,
  NavigationMenuItemProps,
  NavigationMenuLinkProps,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useMenuFocusPaint } from '../dropdown/menu-paint';
import { DUOSTRAP_NAVIGATION_CONTENT_PAINT } from './content.proto';

type Trigger = AsHookResult<NavigationMenuTriggerProps, NavigationMenuTriggerAsHookContract>;
type Entry =
  | AsHookResult<NavigationMenuItemProps, NavigationMenuItemAsHookContract>
  | AsHookResult<NavigationMenuLinkProps, NavigationMenuLinkAsHookContract>;
type EntryProps = NavigationMenuItemProps & Pick<NavigationMenuLinkProps, 'current'>;

// Base 暴露的是可观察的 Core State。禁用时立即撤销悬停，避免恢复可用时重放旧高亮。
function trackHover<P extends NavigationMenuItemProps>(
  def: DefHandle<P, {}>,
  disabled: ObservedStateHandle<boolean, Pick<NavigationMenuItemProps, 'disabled'>>
) {
  const hovered = def.state.bool('hovered', false);
  def.event.on('pointer.enter', () => {
    if (!disabled.get()) hovered.set(true, 'reason: pointer entered duostrap navigation');
  });
  const clear = () => hovered.set(false, 'reason: duostrap navigation pointer cleared');
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  disabled.watch((_, event) => {
    if (event.type === 'next' && event.next) clear();
  });
  def.lifecycle.onUnmounted(clear);
  return hovered;
}

export const useNavigationTriggerPaint = defineHook<NavigationMenuTriggerProps, {}, {}, Trigger>({
  name: 'useDuostrapNavigationTriggerPaint',
  setup(def, behavior) {
    const { disabled, expanded, focused, focusVisible } = behavior.stateHandles!;
    const hovered = trackHover(def, disabled);
    useMenuFocusPaint({ disabled, focusVisible });
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.state(expanded).eq(false),
          w.any(w.state(focused).eq(true), w.state(hovered).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw('bg-[#eee] text-[#005580]')),
    });
    def.rule({
      when: (w) => w.all(w.state(expanded).eq(true), w.state(disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('bg-[#999] text-primary-foreground')),
    });
  },
});

export const useNavigationEntryPaint = defineHook<
  EntryProps,
  {},
  {},
  { owner: Definition; behavior: Entry; link: boolean }
>({
  name: 'useDuostrapNavigationEntryPaint',
  setup(def, { owner, behavior, link }) {
    const { disabled, focused, focusVisible } = behavior.stateHandles!;
    const content = def.state.bool('navigationContentPaint', false);
    const boundary = owner.context.consumeOptional(DUOSTRAP_NAVIGATION_CONTENT_PAINT);
    const sync = owner.action('syncNavigationContentPaint', (run) => {
      const scope = run.get(boundary);
      content.set(
        scope.kind === 'some' && scope.value.content,
        'reason: owned Duostrap Navigation Content boundary'
      );
    });
    owner.observe(boundary, sync);
    owner.lifecycle.onCreated(sync);
    const hovered = trackHover(def, disabled);
    useMenuFocusPaint({ disabled, focusVisible });
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.any(
            w.state(focused).eq(true),
            w.all(w.state(content).eq(false), w.state(hovered).eq(true)),
            link ? w.prop('current').eq(true) : w.f()
          )
        ),
      intent: (i) =>
        i.feedback.style.use(tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground')),
    });
  },
});
