import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { FIELDSET_CONTEXT, FIELDSET_FAMILY } from './shared';
import type { FieldsetHookResult } from './root.proto';

export const asFieldsetLegend: AsHook<FieldsetHookResult> = defineAsHook<FieldsetHookResult>({
  name: 'as-fieldset-legend',
  setup(def) {
    def.anatomy.claim(FIELDSET_FAMILY, { role: 'legend' });
    asAccessible().part(FIELDSET_FAMILY, { key: 'legend' });
    const context = def.context.consume(FIELDSET_CONTEXT);
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(context).disabled,
    });
    const sync = def.action('sync', (run) => {
      run.set(disabled, run.get(context).disabled);
    });
    def.observe(context, sync);
    def.lifecycle.onCreated(sync);
    def.expose.state('disabled', disabled);
    return { disabled };
  },
});

const fieldsetLegend = definePrototype({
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
  name: 'base-fieldset-legend',
  setup() {
    asFieldsetLegend();
    return (r) => r.slot();
  },
});

export default fieldsetLegend;
