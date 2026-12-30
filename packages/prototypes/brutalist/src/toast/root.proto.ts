import { definePrototype, tw, type ContextKey } from '@proto.ui/core/authoring';
import {
  asToastRoot,
  TOAST_VIEWPORT_CONTEXT,
  type ToastRootProps as BaseToastRootProps,
  type ToastRootExposes,
  type ToastType,
  type ToastViewportContextValue,
} from '@proto.ui/prototypes-base/toast';
import { baseState, type Prototype } from '../transition/base-bridge';
import { useToastRootDefaults } from './defaults';

export type BrutalistToastType = ToastType;
export type ToastRootProps = BaseToastRootProps;

export default definePrototype({
  name: 'brutalist-toast-root',
  setup(def) {
    const behavior = asToastRoot();
    useToastRootDefaults();
    const state = behavior.stateHandles!;
    const transition = behavior.getAsHookHandle!('asTransition')!;
    const phase = baseState(def, 'phase', transition.transitionState);
    const open = baseState(def, 'open', state.open);
    const type = baseState(def, 'type', state.type);
    const position = baseState(def, 'position', state.position);
    const swiping = baseState(def, 'swiping', state.swiping);
    const limited = baseState(def, 'limited', state.limited);
    const expanded = baseState(def, 'expanded', state.expanded);
    const stackIndex = baseState(def, 'stackIndex', state.stackIndex);
    const frontHeight = baseState(def, 'frontHeight', state.frontHeight);
    const motion = def.meta.preference('preference.reducedMotion');
    const viewport = def.context.consumeOptional(
      TOAST_VIEWPORT_CONTEXT as ContextKey<ToastViewportContextValue>
    );
    const vertical = def.derive('verticalSwipe', (read) => {
      const owner = read.get(viewport);
      if (owner.kind === 'none') return false;
      const direction = owner.value.swipeDirection;
      return direction === 'up' || direction === 'down';
    });
    const bottom = def.derive('bottom', (read) => {
      const side = read.get(position);
      return side === 'bottom-left' || side === 'bottom-center' || side === 'bottom-right';
    });
    const front = def.derive('front', (read) => read.get(open) && read.get(stackIndex) < 1);
    const stacked = def.derive('stacked', (read) => read.get(open) && read.get(stackIndex) >= 1);
    const collapsed = def.derive('collapsed', (read) => read.get(stacked) && !read.get(expanded));
    const spread = def.derive('spread', (read) => read.get(stacked) && read.get(expanded));

    def.rule({
      when: () => true,
      style: tw(
        'absolute left-0 right-0 w-full rounded-base border-2 border-foreground shadow-[3px_3px_0_0_var(--pui-foreground)] font-sans font-medium grid gap-2 min-w-0 max-w-full p-4 text-start transition-[transform,opacity,height,visibility] duration-200 ease-out'
      ),
    });
    def.rule({
      when: (read) => read.get(motion) === 'reduce' || read.get(swiping),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(type) === 'default',
      style: tw('bg-background text-foreground'),
    });
    def.rule({
      when: (read) => read.get(type) === 'success',
      style: tw('bg-mint text-mint-foreground'),
    });
    def.rule({
      when: (read) => read.get(type) === 'info',
      style: tw('bg-sky text-sky-foreground'),
    });
    def.rule({
      when: (read) => read.get(type) === 'warning',
      style: tw('bg-canary text-canary-foreground'),
    });
    def.rule({
      when: (read) => read.get(type) === 'error',
      style: tw('bg-coral text-coral-foreground'),
    });
    def.rule({
      when: (read) => read.get(type) === 'loading',
      style: tw('bg-lavender text-lavender-foreground'),
    });
    def.rule({ when: (read) => read.get(bottom), style: tw('bottom-0 origin-top') });
    def.rule({ when: (read) => !read.get(bottom), style: tw('top-0 origin-bottom') });
    def.rule({
      when: (read) => !read.get(vertical),
      style: tw('translate-x-[calc(var(--pui-swipe-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(open),
      style: tw('order-[var(--pui-stack-index)] z-[calc(1000_-_var(--pui-stack-index))]'),
    });
    // 普通令牌没有暴露态选择器的优先级，溢出和可见样式必须互斥。
    def.rule({
      when: (read) => read.get(open) && !read.get(limited),
      style: tw('pointer-events-auto visible opacity-100'),
    });
    def.rule({
      when: (read) =>
        read.get(open) && read.get(phase) === 'entering' && read.get(motion) !== 'reduce',
      style: tw('animate-in fade-in-0 duration-200'),
    });
    def.rule({
      when: (read) => read.get(front) && !read.get(vertical),
      style: tw('translate-y-0 scale-[1]'),
    });
    def.rule({
      when: (read) => read.get(front) && read.get(vertical),
      style: tw('translate-y-[calc(var(--pui-swipe-offset)*1px)] scale-[1]'),
    });
    def.rule({
      when: (read) => read.get(collapsed),
      style: tw('scale-[calc(1_-_var(--pui-stack-index)*0.04)]'),
    });
    def.rule({
      when: (read) => read.get(collapsed) && read.get(frontHeight) >= 1,
      style: tw('h-[calc(var(--pui-front-height)*1px)] overflow-hidden'),
    });
    def.rule({
      when: (read) => read.get(collapsed) && !read.get(vertical) && read.get(bottom),
      style: tw('translate-y-[calc(var(--pui-stack-index)*-12px)]'),
    });
    def.rule({
      when: (read) => read.get(collapsed) && read.get(vertical) && read.get(bottom),
      style: tw('translate-y-[calc(var(--pui-stack-index)*-12px_+_var(--pui-swipe-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(collapsed) && !read.get(vertical) && !read.get(bottom),
      style: tw('translate-y-[calc(var(--pui-stack-index)*12px)]'),
    });
    def.rule({
      when: (read) => read.get(collapsed) && read.get(vertical) && !read.get(bottom),
      style: tw('translate-y-[calc(var(--pui-stack-index)*12px_+_var(--pui-swipe-offset)*1px)]'),
    });
    def.rule({ when: (read) => read.get(spread), style: tw('scale-[1]') });
    def.rule({
      when: (read) => read.get(spread) && !read.get(vertical) && read.get(bottom),
      style: tw('translate-y-[calc(var(--pui-stack-offset)*-1px)]'),
    });
    def.rule({
      when: (read) => read.get(spread) && read.get(vertical) && read.get(bottom),
      style: tw('translate-y-[calc(var(--pui-stack-offset)*-1px_+_var(--pui-swipe-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(spread) && !read.get(vertical) && !read.get(bottom),
      style: tw('translate-y-[calc(var(--pui-stack-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(spread) && read.get(vertical) && !read.get(bottom),
      style: tw('translate-y-[calc(var(--pui-stack-offset)*1px_+_var(--pui-swipe-offset)*1px)]'),
    });
    def.rule({
      when: (read) => read.get(open) && read.get(limited),
      style: tw('pointer-events-none opacity-0 invisible'),
    });
    def.rule({ when: (read) => !read.get(open), style: tw('z-0 pointer-events-none') });
    def.rule({
      when: (read) => !read.get(open) && read.get(phase) === 'leaving',
      style: tw('opacity-0 scale-[0.95]'),
    });
    return (r) => r.slot();
  },
}) as Prototype<ToastRootProps, ToastRootExposes>;
