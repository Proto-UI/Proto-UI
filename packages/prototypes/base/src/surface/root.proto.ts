import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';

export interface SurfaceRootHookResult {}

export const asSurfaceRoot: AsHook<SurfaceRootHookResult> = defineAsHook<SurfaceRootHookResult>({
  name: 'as-surface-root',
  setup(def) {
    def.props.define({
      variant: {
        type: 'enum',
        empty: 'fallback',
        options: ['transparent', 'outline', 'secondary', 'muted', 'accent', 'solid', 'scrim'],
        default: 'outline',
      },
      radius: {
        type: 'enum',
        empty: 'fallback',
        options: ['default', 'none', 'sm', 'md', 'lg', 'xl', 'full'],
        default: 'default',
      },
      border: { type: 'enum', empty: 'fallback', options: ['all', 'bottom', 'none'], default: 'all' },
      elevation: { type: 'enum', empty: 'fallback', options: ['none', 'raised'], default: 'none' },
      transitionState: {
        type: 'enum',
        empty: 'fallback',
        options: ['closed', 'preparing', 'entering', 'entered', 'leaving'],
        default: 'entered',
      },
      fade: { type: 'boolean', empty: 'fallback', default: false },
      hovered: { type: 'boolean', empty: 'fallback', default: false },
      focusVisible: { type: 'boolean', empty: 'fallback', default: false },
      pressed: { type: 'boolean', empty: 'fallback', default: false },
      current: { type: 'boolean', empty: 'fallback', default: false },
    });
    return {};
  },
});

export const surfaceRoot = definePrototype({
  name: 'base-surface-root',
  setup() {
    asSurfaceRoot();
    // P-BASE-SURFACE-PASSIVE: preserve authored content slot without synthesizing host elements.
    return (r) => r.slot();
  },
});

export default surfaceRoot;
