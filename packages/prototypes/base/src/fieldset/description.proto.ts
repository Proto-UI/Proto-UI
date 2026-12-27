import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { FIELDSET_CONTEXT, FIELDSET_FAMILY } from './shared';
import type { FieldsetHookResult } from './root.proto';

export const asFieldsetDescription: AsHook<FieldsetHookResult> = defineAsHook<FieldsetHookResult>({
  name: 'as-fieldset-description',
  setup(def) {
    def.anatomy.claim(FIELDSET_FAMILY, { role: 'description' });
    asAccessible().part(FIELDSET_FAMILY, { key: 'description' });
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

const fieldsetDescription = definePrototype({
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
  name: 'base-fieldset-description',
  setup() {
    asFieldsetDescription();
    return (r) => r.slot();
  },
});

export default fieldsetDescription;
