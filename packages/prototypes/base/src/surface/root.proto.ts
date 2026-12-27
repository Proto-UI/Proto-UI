import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type PropHandle,
} from '@proto.ui/core/authoring';

export interface SurfaceRootHookResult {
  readonly variant: PropHandle<
    'transparent' | 'outline' | 'secondary' | 'muted' | 'accent' | 'solid' | 'scrim'
  >;
  readonly radius: PropHandle<'default' | 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'full'>;
  readonly border: PropHandle<'all' | 'bottom' | 'none'>;
  readonly elevation: PropHandle<'none' | 'raised'>;
  readonly transitionState: PropHandle<'closed' | 'preparing' | 'entering' | 'entered' | 'leaving'>;
  readonly fade: PropHandle<boolean>;
  readonly hovered: PropHandle<boolean>;
  readonly focusVisible: PropHandle<boolean>;
  readonly pressed: PropHandle<boolean>;
  readonly current: PropHandle<boolean>;
}

export const asSurfaceRoot: AsHook<SurfaceRootHookResult> = defineAsHook<SurfaceRootHookResult>({
  name: 'as-surface-root',
  setup(def) {
    const props = def.props.define({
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
      border: {
        type: 'enum',
        empty: 'fallback',
        options: ['all', 'bottom', 'none'],
        default: 'all',
      },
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
    return props;
  },
});

export const surfaceRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-surface-root',
  setup() {
    asSurfaceRoot();
    // P-BASE-SURFACE-PASSIVE: preserve authored content slot without synthesizing host elements.
    return (r) => r.slot();
  },
});

export default surfaceRoot;
