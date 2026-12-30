import { defineHook, tw, type RunHandle } from '@proto.ui/core';
import type {
  asNavigationMenuItem,
  asNavigationMenuTrigger,
  NavigationMenuItemProps,
  NavigationMenuLinkProps,
} from '@proto.ui/prototypes-base/navigation-menu';
import {
  COMMAND_DISABLED,
  COMMAND_FOCUS_INSET,
  COMMAND_HOVER,
  COMMAND_PRESS,
} from '../interactive-surface';
import { LIQUID_GLASS_NAVIGATION_CONTENT_PAINT } from './content.proto';
import type { LiquidGlassNavigationMenuTriggerProps } from './trigger.proto';

// 只在 Base 可用时接受指针状态，失效、取消和卸载都要清除旧按压。
export const useNavigationTriggerPaint = defineHook<
  LiquidGlassNavigationMenuTriggerProps,
  {},
  {},
  NonNullable<ReturnType<typeof asNavigationMenuTrigger>['stateHandles']>
>({
  name: 'liquid-glass-navigation-trigger-paint',
  setup(def, { disabled, expanded, focused, focusVisible }) {
    const hovered = def.state.bool('hovered', false);
    const pressed = def.state.bool('pressed', false);
    def.event.on('pointer.enter', () => {
      if (!disabled.get()) hovered.set(true, 'reason: pointer entered navigation trigger');
    });
    const clearPointer = () => {
      hovered.set(false, 'reason: navigation trigger pointer cleared');
      pressed.set(false, 'reason: navigation trigger pointer cleared');
    };
    def.event.on('pointer.leave', clearPointer);
    def.event.on('pointer.down', () => {
      if (!disabled.get()) pressed.set(true, 'reason: pointer pressed navigation trigger');
    });
    def.event.on('pointer.up', () => pressed.set(false, 'reason: navigation trigger released'));
    def.event.on('pointer.cancel', clearPointer);
    disabled.watch((_, event) => {
      if (event.type === 'next' && event.next) clearPointer();
    });
    def.lifecycle.onUnmounted(clearPointer);
    def.rule({
      when: (w) => w.all(w.prop('prominence').eq('prominent'), w.state(disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('prominence').eq('regular'),
          w.state(disabled).eq(false),
          w.any(w.state(expanded).eq(true), w.state(focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.state(hovered).eq(true),
          w.state(pressed).eq(false),
          w.state(focusVisible).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw(COMMAND_HOVER)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('prominence').eq('regular'),
          w.state(disabled).eq(false),
          w.state(hovered).eq(true)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
    });
    def.rule({
      when: (w) => w.all(w.state(disabled).eq(false), w.state(pressed).eq(true)),
      intent: (i) => i.feedback.style.use(tw(COMMAND_PRESS)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(`${COMMAND_DISABLED} text-muted-foreground`)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
  },
});

type EntryProps = NavigationMenuItemProps & Pick<NavigationMenuLinkProps, 'current'>;
type EntryStates = NonNullable<ReturnType<typeof asNavigationMenuItem>['stateHandles']>;

export const useNavigationEntryPaint = defineHook<
  EntryProps,
  {},
  {},
  { states: EntryStates; link: boolean }
>({
  name: 'liquid-glass-navigation-entry-paint',
  setup(def, { states: { disabled, focused, focusVisible }, link }) {
    // Content 内只跟随焦点，避免指针停在上一项时出现双重高亮。
    const content = def.state.bool('navigationContentPaint', false);
    const syncContent = (run: RunHandle<EntryProps>) =>
      content.set(
        run.context.tryRead(LIQUID_GLASS_NAVIGATION_CONTENT_PAINT)?.content === true,
        'reason: owned Liquid Glass Navigation Content boundary'
      );
    def.context.trySubscribe(LIQUID_GLASS_NAVIGATION_CONTENT_PAINT, syncContent);
    def.lifecycle.onCreated(syncContent);
    def.lifecycle.onMounted(syncContent);
    def.lifecycle.onUpdated(syncContent);
    const hovered = def.state.bool('hovered', false);
    def.event.on('pointer.enter', () => {
      if (!disabled.get()) hovered.set(true, 'reason: pointer entered navigation entry');
    });
    const clearHovered = () => hovered.set(false, 'reason: navigation entry pointer cleared');
    def.event.on('pointer.leave', clearHovered);
    def.event.on('pointer.cancel', clearHovered);
    disabled.watch((_, event) => {
      if (event.type === 'next' && event.next) clearHovered();
    });
    def.lifecycle.onUnmounted(clearHovered);
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(`${COMMAND_DISABLED} text-muted-foreground`)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.any(
            w.state(focused).eq(true),
            w.all(w.state(content).eq(false), w.state(hovered).eq(true))
          )
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
    });
    if (link) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(disabled).eq(false),
            w.prop('current').eq(true),
            w.state(focused).eq(false),
            w.any(w.state(content).eq(true), w.state(hovered).eq(false))
          ),
        intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground')),
      });
    }
  },
});
