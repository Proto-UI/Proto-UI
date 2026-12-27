import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { PROGRESS_CONTEXT, PROGRESS_FAMILY, type ProgressContext } from './shared';
import type { ProgressPartHookResult } from './types';

export const asProgressTrack: AsHook<ProgressPartHookResult> = defineAsHook<ProgressPartHookResult>(
  {
    name: 'as-progress-track',
    setup(def) {
      def.anatomy.claim(PROGRESS_FAMILY, { role: 'track' });
      asAccessible().tree({ hidden: true });
      const value = def.state.define<number>('value', { initialize: () => 0 });
      const percentage = def.state.define<number>('percentage', {
        initialize: () => 0,
        constraints: { min: 0, max: 100 },
      });
      const indeterminate = def.state.define<boolean>('indeterminate', { initialize: () => false });
      const status = def.state.define<string>('status', { initialize: () => '' });
      const context = def.context.consume(PROGRESS_CONTEXT);
      const syncContext = def.action('syncContext', (run) => {
        const next: ProgressContext = run.get(context);
        run.set(value, next.value);
        run.set(percentage, next.percentage);
        run.set(indeterminate, next.indeterminate);
        run.set(status, next.status);
      });
      def.observe(context, syncContext);
      def.lifecycle.onCreated(syncContext);

      def.expose.state('value', value);
      def.expose.state('percentage', percentage);
      def.expose.state('indeterminate', indeterminate);
      def.expose.state('status', status);

      return { value, percentage, indeterminate, status };
    },
  }
);

const progressTrack = definePrototype({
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
  name: 'base-progress-track',
  setup() {
    asProgressTrack();
    return (r) => r.slot();
  },
});

export default progressTrack;
