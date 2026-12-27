import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';

export interface AsyncRegionRootHookResult {
  readonly busy: StateHandle<boolean>;
}

// P-BASE-ASYNC-REGION-NO-INTERACTION: no focus, event, or command channel.
export const asAsyncRegionRoot: AsHook<AsyncRegionRootHookResult> =
  defineAsHook<AsyncRegionRootHookResult>({
    name: 'as-async-region-root',
    setup(def) {
      // P-BASE-ASYNC-REGION-BUSY
      const props = def.props.define({
        busy: { type: 'boolean', empty: 'fallback', default: false },
      });

      // P-BASE-ASYNC-REGION-BUSY
      const busy = def.state.define<boolean>('busy', {
        initialize: (read) => read.get(props.busy),
      });

      // P-BASE-ASYNC-REGION-BUSY, P-BASE-ASYNC-REGION-DYNAMIC
      const syncBusy = def.action('syncBusy', (run) => {
        run.set(busy, run.get(props.busy));
      });
      def.observe(props.busy, syncBusy);

      const accessible = asAccessible();
      accessible.state('busy', busy);

      def.expose.state('busy', busy);

      return { busy };
    },
  });

const asyncRegionRoot = definePrototype({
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
  name: 'base-async-region-root',
  setup() {
    asAsyncRegionRoot();
    // P-BASE-ASYNC-REGION-CONTENT: authored descendants and focus are preserved on prop-only transitions.
    return (r) => r.slot();
  },
});

export default asyncRegionRoot;
