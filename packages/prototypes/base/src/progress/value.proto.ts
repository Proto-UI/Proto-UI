import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { PROGRESS_CONTEXT, PROGRESS_FAMILY, type ProgressContext } from './shared';
import type { ProgressValueHookResult } from './types';

export const asProgressValue: AsHook<ProgressValueHookResult> =
  defineAsHook<ProgressValueHookResult>({
    name: 'as-progress-value',
    setup(def) {
      def.anatomy.claim(PROGRESS_FAMILY, { role: 'value' });
      asAccessible().tree({ hidden: true });
      const value = def.state.define<number>('value', { initialize: () => 0 });
      const percentage = def.state.define<number>('percentage', {
        initialize: () => 0,
        constraints: { min: 0, max: 100 },
      });
      const indeterminate = def.state.define<boolean>('indeterminate', { initialize: () => false });
      const status = def.state.define<string>('status', { initialize: () => '' });
      const valueText = def.state.define<string>('valueText', { initialize: () => '' });
      const context = def.context.consume(PROGRESS_CONTEXT);
      const syncContext = def.action('syncContext', (run) => {
        const next: ProgressContext = run.get(context);
        run.set(value, next.value);
        run.set(percentage, next.percentage);
        run.set(indeterminate, next.indeterminate);
        run.set(status, next.status);
        run.set(valueText, next.valueText);
      });
      def.observe(context, syncContext);
      def.lifecycle.onCreated(syncContext);

      def.expose.state('value', value);
      def.expose.state('percentage', percentage);
      def.expose.state('indeterminate', indeterminate);
      def.expose.state('status', status);

      return { value, percentage, indeterminate, status, valueText };
    },
    projectHandle(captured, setupResult) {
      const textState = captured.getState?.('valueText') as
        | {
            get(): string;
            watch?(cb: (run: { update?: () => void }, ev: { type: string }) => void): () => void;
          }
        | undefined;
      if (typeof textState?.watch === 'function') {
        textState.watch((run, ev) => {
          if (ev.type === 'next') run.update?.();
        });
      }
      return {
        ...setupResult,
        render: () => (typeof textState?.get === 'function' ? textState.get() : ''),
      } as ProgressValueHookResult;
    },
  });

const progressValue = definePrototype({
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
  name: 'base-progress-value',
  setup() {
    const part = asProgressValue();
    return (r) => r.get(part.valueText);
  },
});

export default progressValue;
