import {
  defineAsHook,
  definePrototype,
  list,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT, FIELD_FAMILY } from './authoring';

export interface FieldValidityHookResult {
  readonly invalid: StateHandle<boolean>;
  readonly pending: StateHandle<boolean>;
  readonly dirty: StateHandle<boolean>;
  readonly touched: StateHandle<boolean>;
  readonly filled: StateHandle<boolean>;
  readonly focused: StateHandle<boolean>;
}

export const asFieldValidity: AsHook<FieldValidityHookResult> =
  defineAsHook<FieldValidityHookResult>({
    name: 'as-field-validity',
    setup(def) {
      def.anatomy.claim(FIELD_FAMILY, { role: 'validity' });
      const context = def.context.consumeOptional(FIELD_CONTEXT);
      const invalid = def.state.define<boolean>('invalid', { initialize: () => false });
      const pending = def.state.define<boolean>('pending', { initialize: () => false });
      const dirty = def.state.define<boolean>('dirty', { initialize: () => false });
      const touched = def.state.define<boolean>('touched', { initialize: () => false });
      const filled = def.state.define<boolean>('filled', { initialize: () => false });
      const focused = def.state.define<boolean>('focused', { initialize: () => false });
      const sync = def.action('syncValidity', (run) => {
        const current = run.get(context);
        run.set(invalid, current.kind === 'some' && current.value.invalid);
        run.set(pending, current.kind === 'some' && current.value.pending);
        run.set(dirty, current.kind === 'some' && current.value.dirty);
        run.set(touched, current.kind === 'some' && current.value.touched);
        run.set(filled, current.kind === 'some' && current.value.filled);
        run.set(focused, current.kind === 'some' && current.value.focused);
      });
      def.observe(context, sync);
      def.lifecycle.onCreated(sync);
      const getValidity = def.action('getValidity', (run) => {
        const current = run.get(context);
        return {
          status: current.kind === 'some' ? current.value.status : 'unvalidated',
          invalid: run.get(invalid),
          pending: run.get(pending),
          dirty: run.get(dirty),
          touched: run.get(touched),
          filled: run.get(filled),
          focused: run.get(focused),
          flags: current.kind === 'some' ? list.copy(current.value.flags) : [],
          errors: current.kind === 'some' ? list.copy(current.value.errors) : [],
        };
      });
      def.expose.action('getValidity', getValidity);
      def.expose.state('invalid', invalid);
      def.expose.state('pending', pending);
      def.expose.state('dirty', dirty);
      def.expose.state('touched', touched);
      def.expose.state('filled', filled);
      def.expose.state('focused', focused);
      return { invalid, pending, dirty, touched, filled, focused };
    },
    projectHandle(_captured, result) {
      return { ...result, render: (renderer: { slot(): unknown }) => renderer.slot() };
    },
  });
const fieldValidity = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-field-validity',
  setup() {
    asFieldValidity();
    return (r) => r.slot();
  },
});
export default fieldValidity;
