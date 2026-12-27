import {
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { SELECT_AUTHORING_CONTEXT, SELECT_FAMILY } from './authoring';

export type SelectValueHookResult = { readonly displayValue: StateHandle<string> };

export const asSelectValue: AsHook<SelectValueHookResult> = defineAsHook<SelectValueHookResult>({
  name: 'as-select-value',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'value' });
    const props = def.props.define({
      placeholder: { type: 'string', default: '', empty: 'fallback' },
    });
    const context = def.context.consume(SELECT_AUTHORING_CONTEXT);
    const displayValue = def.state.define<string>('displayValue', {
      // Seed from the placeholder so bridge inference sees a string state; the
      // initializer dry-run cannot resolve context, and a failed dry-run falls
      // back to a boolean bridge state (publishing data-display-value="").
      initialize: (read) => read.get(props.placeholder),
    });
    const syncDisplayValue = def.action('syncDisplayValue', (run) => {
      const ctx = run.get(context);
      run.set(
        displayValue,
        ctx.textValue !== ''
          ? ctx.textValue
          : ctx.value !== ''
            ? ctx.value
            : run.get(props.placeholder)
      );
    });
    def.observe([context, props.placeholder], syncDisplayValue);
    def.lifecycle.onCreated(syncDisplayValue);
    def.rule({ when: () => true, style: tw('pointer-events-none') });
    def.expose.state('displayValue', displayValue);
    return { displayValue };
  },
});

const selectValue = definePrototype({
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
  name: 'base-select-value',
  setup(def) {
    const { displayValue } = asSelectValue();
    const present = def.derive('present', (read) => read.get(displayValue) !== '');
    def.view.presence({ present, mode: 'immediate' });
    return (r) => r.get(displayValue);
  },
});

export default selectValue;
