import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import type { ActionHandle, ReadHandle, StateHandle } from '@proto.ui/core/authoring';
import { asSwitchRoot } from '../switch/root.proto';
import { FIELD_CONTEXT, FIELD_FAMILY } from './shared';
import type { FieldContext, FieldControlSnapshot } from './shared';
import type {
  FieldControlBindingHandles,
  FieldControlBindingProps,
  FieldControlReport,
  FieldValue,
} from './types';
import type { SwitchRootHookResult, SwitchRootProps } from '../switch/types';

type CapturedMethods = { getMethod?: (name: string) => unknown };

export type FieldSwitchProps = SwitchRootProps & FieldControlBindingProps;
export type FieldSwitchHookResult = SwitchRootHookResult & {
  readonly invalid: StateHandle<boolean>;
  readonly pending: StateHandle<boolean>;
  readonly resetValue: ActionHandle<[], boolean>;
  readonly getAsHookHandle: (name: string) => FieldControlBindingHandles | undefined;
};
export type FieldSwitchAsHookContract = {};

const optionalContext = (value: unknown): FieldContext | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const option = value as { kind?: string; value?: FieldContext };
  return option.kind === 'some' ? option.value : undefined;
};

export const asFieldSwitch: AsHook<FieldSwitchHookResult> = defineAsHook<FieldSwitchHookResult>({
  name: 'as-field-switch',
  setup(def) {
    const localProps = def.props.define({
      readOnly: { type: 'boolean', default: false },
      required: { type: 'boolean', default: false },
    });
    const inherited = asSwitchRoot();
    const context = def.context.consumeOptional(FIELD_CONTEXT as never);
    const parent = (read: { get<T>(handle: ReadHandle<T>): T }) =>
      optionalContext(read.get(context));
    const fieldDisabled = def.state.define('fieldDisabled', {
      initialize: (read) => read.get(inherited.disabled) || !!parent(read)?.disabled,
    });
    const fieldReadOnly = def.state.define('fieldReadOnly', {
      initialize: (read) => read.get(localProps.readOnly) || !!parent(read)?.readOnly,
    });
    const fieldRequired = def.state.define('fieldRequired', {
      initialize: (read) => read.get(localProps.required) || !!parent(read)?.required,
    });
    const invalid = def.state.define('invalid', { initialize: (read) => !!parent(read)?.invalid });
    const pending = def.state.define('pending', { initialize: (read) => !!parent(read)?.pending });
    const initialValue = def.state.define<FieldValue>('fieldInitialValue', {
      initialize: (read) => read.get(inherited.checked) as FieldValue,
    });
    const reportedValue = def.state.define<FieldValue>('fieldReportedValue', {
      initialize: (read) => read.get(inherited.checked) as FieldValue,
    });
    const focused = def.state.define('fieldFocused', {
      initialize: (read) => read.get(inherited.focused),
    });
    const composing = def.state.define('fieldComposing', { initialize: () => false });
    const sync = def.action('syncFieldState', (run) => {
      const next = parent(run);
      run.set(fieldDisabled, run.get(inherited.disabled) || !!next?.disabled);
      run.set(fieldReadOnly, run.get(localProps.readOnly) || !!next?.readOnly);
      run.set(fieldRequired, run.get(localProps.required) || !!next?.required);
      run.set(invalid, !!next?.invalid);
      run.set(pending, !!next?.pending);
      run.set(focused, run.get(inherited.focused));
    });
    def.observe([context, inherited.disabled, localProps.readOnly, localProps.required], sync);
    def.lifecycle.onCreated(sync);

    const resetValue = inherited.resetChecked;
    const report = def.action('reportField', (run, input: FieldControlReport): boolean => {
      if (!input || typeof input !== 'object' || typeof input.value !== 'boolean') return false;
      run.set(reportedValue, input.value);
      run.set(focused, input.focused ?? run.get(inherited.focused));
      run.set(composing, input.composing ?? run.get(composing));
      return true;
    });
    const snapshot = def.action('fieldSnapshot', (run): FieldControlSnapshot => ({
      value: run.get(reportedValue) as FieldValue,
      initialValue: run.get(initialValue) as FieldValue,
      focused: run.get(focused),
      composing: run.get(composing),
      disabled: run.get(fieldDisabled),
      readOnly: run.get(fieldReadOnly),
      required: run.get(fieldRequired),
      active: true,
    }));
    const setPolicy = def.action(
      'fieldSetPolicy',
      (run, next: { disabled?: boolean; readOnly?: boolean; required?: boolean }): boolean => {
        if (!next || typeof next !== 'object') return false;
        if (
          (next.disabled !== undefined && typeof next.disabled !== 'boolean') ||
          (next.readOnly !== undefined && typeof next.readOnly !== 'boolean') ||
          (next.required !== undefined && typeof next.required !== 'boolean')
        )
          return false;
        run.set(fieldDisabled, next.disabled ?? run.get(fieldDisabled));
        run.set(fieldReadOnly, next.readOnly ?? run.get(fieldReadOnly));
        run.set(fieldRequired, next.required ?? run.get(fieldRequired));
        return true;
      }
    );
    const reportChecked = def.action('reportChecked', (run) => {
      run.set(reportedValue, run.get(inherited.checked) as FieldValue);
      const roots = run.anatomy.order.partsOf(FIELD_FAMILY as never, 'root' as never);
      if (roots.length === 1) roots.at(0).call('__fieldNotify' as never, 'change' as never);
    });
    def.observe(inherited.checked, reportChecked);

    def.expose.state('invalid', invalid);
    def.expose.state('pending', pending);
    def.expose.action('resetValue', resetValue);
    def.expose.action('__fieldSnapshot', snapshot);
    def.expose.action('reportField', report);
    def.expose.action('__fieldSetPolicy', setPolicy);
    const setupBinding = {
      state: { fieldDisabled, fieldReadOnly, fieldRequired, invalid, pending },
      report,
      setPolicy,
    } as unknown as FieldControlBindingHandles;
    return {
      ...inherited,
      invalid,
      pending,
      resetValue,
      getAsHookHandle(name: string) {
        return name === 'as-optional-field-control' ? setupBinding : undefined;
      },
    };
  },
  projectHandle(captured, setupResult) {
    const binding = setupResult.getAsHookHandle('as-optional-field-control');
    if (!binding) throw new Error('[asFieldSwitch] missing Field binding.');
    const methods = captured as CapturedMethods;
    const report = methods.getMethod?.('reportField');
    const setPolicy = methods.getMethod?.('__fieldSetPolicy');
    if (typeof report !== 'function' || typeof setPolicy !== 'function')
      throw new Error('[asFieldSwitch] missing projected Field methods.');
    return {
      ...setupResult,
      getAsHookHandle(name: string) {
        if (name !== 'as-optional-field-control') return undefined;
        return { ...binding, report, setPolicy } as FieldControlBindingHandles;
      },
    };
  },
});

const fieldSwitchAuthoring = definePrototype({
  name: 'base-field-switch',
  setup() {
    asFieldSwitch();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default fieldSwitchAuthoring;
