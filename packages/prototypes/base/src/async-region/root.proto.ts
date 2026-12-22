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
  name: 'base-async-region-root',
  setup() {
    asAsyncRegionRoot();
    // P-BASE-ASYNC-REGION-CONTENT: authored descendants and focus are preserved on prop-only transitions.
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default asyncRegionRoot;
