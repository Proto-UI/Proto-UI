import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseState } from '../transition/base-state';
import { useToastViewportDefaults } from './defaults';
import {
  asToastViewport,
  type ToastViewportProps,
  type ToastViewportExposes,
} from '@proto.ui/prototypes-base/toast';

const VIEWPORT_PLACEMENTS = [
  ['top-left', tw('top-6 left-6')],
  ['top-center', tw('top-6 left-1/2 -translate-x-1/2')],
  ['top-right', tw('top-6 right-6')],
  ['bottom-left', tw('bottom-6 left-6')],
  ['bottom-center', tw('bottom-6 left-1/2 -translate-x-1/2')],
  ['bottom-right', tw('bottom-6 right-6')],
] as const;

export default definePrototype({
  name: 'brutalist-toast-viewport',
  setup(def) {
    const behavior = asToastViewport();
    const state = behavior.stateHandles!;
    useToastViewportDefaults();
    const current = baseState(def, 'position', state.position);
    const hasOpen = baseState(def, 'hasOpen', state.hasOpen);
    const expanded = baseState(def, 'expanded', state.expanded);
    const stackHeight = baseState(def, 'stackHeight', state.stackHeight);
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'fixed z-50 block w-[368px] max-w-[calc(100vw_-_2rem)] transition-[height] duration-200 ease-out'
      ),
    });
    def.rule({
      when: (w) => w.get(motion) === 'reduce',
      style: tw('transition-none'),
    });
    for (const [position, placement] of VIEWPORT_PLACEMENTS) {
      def.rule({
        when: (w) => w.get(current) === position,
        style: placement,
      });
    }
    def.rule({
      when: (w) => !w.get(hasOpen),
      style: tw('h-0'),
    });
    def.rule({
      when: (w) => !w.get(hasOpen) || !w.get(expanded),
      style: tw('pointer-events-none'),
    });
    def.rule({
      when: (w) => w.get(hasOpen) && w.get(expanded),
      style: tw('pointer-events-auto'),
    });
    def.rule({
      when: (w) => w.get(hasOpen) && w.get(stackHeight) >= 1,
      style: tw('h-[calc(var(--pui-stack-height)*1px)]'),
    });
    return (r) => r.slot();
  },
}) as Prototype<ToastViewportProps, ToastViewportExposes>;
