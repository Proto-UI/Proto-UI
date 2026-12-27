import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { METER_CONTEXT, METER_FAMILY, type MeterContext } from './shared';
import type { MeterPartHookResult } from './types';

export const asMeterIndicator: AsHook<MeterPartHookResult> = defineAsHook<MeterPartHookResult>({
  name: 'as-meter-indicator',
  setup(def) {
    def.anatomy.claim(METER_FAMILY, { role: 'indicator' });
    asAccessible().tree({ hidden: true });
    const value = def.state.define<number>('value', { initialize: () => 0 });
    const percentage = def.state.define<number>('percentage', {
      initialize: () => 0,
      constraints: { min: 0, max: 100 },
    });
    const indeterminate = def.state.define<boolean>('indeterminate', { initialize: () => false });
    const status = def.state.define<string>('status', { initialize: () => '' });
    const context = def.context.consume(METER_CONTEXT);
    const syncContext = def.action('syncContext', (run) => {
      const next: MeterContext = run.get(context);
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
});

const meterIndicator = definePrototype({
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
  name: 'base-meter-indicator',
  setup() {
    asMeterIndicator();
    return (r) => r.slot();
  },
});

export default meterIndicator;
