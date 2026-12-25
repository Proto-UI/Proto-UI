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
      initialize: (read) => {
        const ctx = read.get(context);
        return ctx.textValue !== ''
          ? ctx.textValue
          : ctx.value !== ''
            ? ctx.value
            : read.get(props.placeholder);
      },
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
  name: 'base-select-value',
  setup(def) {
    const { displayValue } = asSelectValue();
    const present = def.derive('present', (read) => read.get(displayValue) !== '');
    def.view.presence({ present, mode: 'immediate' });
    return (r) => r.el('div', {}, [r.get(displayValue)]);
  },
});

export default selectValue;
