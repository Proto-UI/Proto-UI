import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type AsHook,
  type PropHandle,
} from '@proto.ui/core/authoring';

export interface LiveRegionRootHookResult {
  readonly politeness: PropHandle<'polite' | 'assertive'>;
  readonly atomic: PropHandle<boolean>;
}

// P-BASE-LIVE-REGION-NO-INTERACTION: no focus, event, or command channel.
export const asLiveRegionRoot: AsHook<LiveRegionRootHookResult> =
  defineAsHook<LiveRegionRootHookResult>({
    name: 'as-live-region-root',
    setup(def) {
      // P-BASE-LIVE-REGION-POLITENESS, P-BASE-LIVE-REGION-ATOMIC
      const props = def.props.define({
        politeness: {
          type: 'enum',
          empty: 'fallback',
          options: ['polite', 'assertive'],
          default: 'polite',
        },
        atomic: {
          type: 'boolean',
          empty: 'fallback',
          default: true,
        },
      });

      // P-BASE-LIVE-REGION-SEMANTICS, P-BASE-LIVE-REGION-DYNAMIC
      const role = def.derive<'alert' | 'status'>('role', (read) =>
        read.get(props.politeness) === 'assertive' ? 'alert' : 'status'
      );

      const accessible = asAccessible();
      accessible.role(role);
      accessible.state('live', props.politeness);
      accessible.state('atomic', props.atomic);

      return props;
    },
  });

export const liveRegionRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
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
  name: 'base-live-region-root',
  setup() {
    asLiveRegionRoot();
    // P-BASE-LIVE-REGION-CONTENT: authored descendants are the announcement payload.
    return (r) => r.slot();
  },
});

export default liveRegionRoot;
