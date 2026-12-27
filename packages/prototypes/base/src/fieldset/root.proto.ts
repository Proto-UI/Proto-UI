import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FIELDSET_CONTEXT, FIELDSET_FAMILY } from './shared';

export interface FieldsetHookResult {
  readonly disabled: StateHandle<boolean>;
}

export const asFieldsetRoot: AsHook<FieldsetHookResult> = defineAsHook<FieldsetHookResult>({
  name: 'as-fieldset-root',
  setup(def) {
    def.anatomy.claim(FIELDSET_FAMILY, { role: 'root' });
    const props = def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      ariaLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    const ancestor = def.context.consumeOptional(FIELDSET_CONTEXT);
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => {
        const a = read.get(ancestor);
        return read.get(props.disabled) || (a.kind === 'some' && a.value.disabled);
      },
    });
    const sync = def.action('sync', (run) => {
      const a = run.get(ancestor);
      run.set(disabled, run.get(props.disabled) || (a.kind === 'some' && a.value.disabled));
    });
    def.observe([props.disabled, ancestor], sync);
    def.lifecycle.onCreated(sync);
    def.context.provide(FIELDSET_CONTEXT, (read) => ({ disabled: read.get(disabled) }));
    const accessible = asAccessible();
    accessible.role('group');
    accessible.name(props.ariaLabel);
    accessible.state('disabled', disabled);
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: FIELDSET_FAMILY, role: 'legend', key: 'legend' },
    });
    accessible.relation('describedBy', {
      target: { kind: 'part', family: FIELDSET_FAMILY, role: 'description', key: 'description' },
    });
    def.expose.state('disabled', disabled);
    return { disabled };
  },
});

const fieldsetRoot = definePrototype({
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
  name: 'base-fieldset-root',
  setup() {
    asFieldsetRoot();
    return (r) => r.slot();
  },
});

export default fieldsetRoot;
