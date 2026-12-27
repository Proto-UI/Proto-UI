import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { METER_CONTEXT, METER_FAMILY, type MeterContext } from './shared';
import type { MeterValueHookResult } from './types';

export const asMeterValue: AsHook<MeterValueHookResult> = defineAsHook<MeterValueHookResult>({
  name: 'as-meter-value',
  setup(def) {
    def.anatomy.claim(METER_FAMILY, { role: 'value' });
    asAccessible().tree({ hidden: true });
    const value = def.state.define<number>('value', { initialize: () => 0 });
    const percentage = def.state.define<number>('percentage', {
      initialize: () => 0,
      constraints: { min: 0, max: 100 },
    });
    const indeterminate = def.state.define<boolean>('indeterminate', { initialize: () => false });
    const status = def.state.define<string>('status', { initialize: () => '' });
    const valueText = def.state.define<string>('valueText', { initialize: () => '' });
    const context = def.context.consume(METER_CONTEXT);
    const syncContext = def.action('syncContext', (run) => {
      const next: MeterContext = run.get(context);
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
    } as MeterValueHookResult;
  },
});

const meterValue = definePrototype({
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
  name: 'base-meter-value',
  setup() {
    const part = asMeterValue();
    return (r) => r.get(part.valueText);
  },
});

export default meterValue;
