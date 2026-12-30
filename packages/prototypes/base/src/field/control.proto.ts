import {
  asAccessible,
  asControlLabel,
  asFocusable,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type AuthoringTemplateNode,
  type Definition,
  type FocusRequestOptions,
  type Option,
  type Renderer,
  type StateHandle,
  type TextEditFacts,
} from '@proto.ui/core/authoring';
import { asFieldControl } from './control-binding.proto';
import { FIELD_LABEL_PAIR } from './shared';
import { createControlledEditReport } from './controlled-edit-report';
import type {
  FieldControlChangeDetail,
  FieldControlCompositionDetail,
  FieldControlReport,
  FieldControlValueChangeDetail,
} from './types';

type Binding = {
  state: {
    fieldDisabled: StateHandle<boolean>;
    fieldReadOnly: StateHandle<boolean>;
    fieldRequired: StateHandle<boolean>;
    invalid: StateHandle<boolean>;
    pending: StateHandle<boolean>;
  };
  authoringState?: Binding['state'];
  fieldContext: unknown;
  report: (next: FieldControlReport, run?: ActionContext) => boolean;
  setPolicy: (
    policy: { disabled?: boolean; readOnly?: boolean; required?: boolean },
    run?: ActionContext
  ) => boolean;
  readPolicy: (run: ActionContext) => {
    disabled: boolean;
    readOnly: boolean;
    required: boolean;
  };
};

const INPUT_MODES = [
  '',
  'none',
  'text',
  'tel',
  'url',
  'email',
  'numeric',
  'decimal',
  'search',
] as const;
const ENTER_KEY_HINTS = ['', 'enter', 'done', 'go', 'next', 'previous', 'search', 'send'] as const;

function optionText(value: Option<string> | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  return value.kind === 'some' ? value.value : null;
}

type FieldControlHookResult = {
  readonly value: StateHandle<string>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly composing: StateHandle<boolean>;
  readonly focused: unknown;
  readonly focusVisible: unknown;
  readonly focusSelf: unknown;
  readonly blurSelf: unknown;
  readonly resetValue: unknown;
  readonly render: (renderer: Renderer) => AuthoringTemplateNode | null;
};

function setupFieldControl(def: Definition): FieldControlHookResult {
  const binding = asFieldControl() as unknown as Binding;
  const bindingState = binding.authoringState ?? binding.state;
  const accessible = asAccessible();
  const props = def.props.define({
    value: { type: 'string', optional: true },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    placeholder: { type: 'string', default: '', empty: 'fallback' },
    name: { type: 'string', default: '', empty: 'fallback' },
    autoComplete: { type: 'string', default: '', empty: 'fallback' },
    inputMode: { type: 'enum', options: INPUT_MODES, default: '', empty: 'fallback' },
    enterKeyHint: { type: 'enum', options: ENTER_KEY_HINTS, default: '', empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
  }) as unknown as Record<string, StateHandle<unknown>>;

  const creationControlled = def.state.define<boolean>('__authoring_controlledMode', {
    initialize: (read) => (read.get(props.value) as { kind: string }).kind === 'present',
  });
  const initialValue = def.state.define<string>('__authoring_initialValue', {
    initialize: (read) => {
      const controlled = read.get(props.value) as { kind: 'present' | 'omitted'; value?: string };
      return controlled.kind === 'present'
        ? (controlled.value ?? '')
        : ((read.get(props.defaultValue) as string | undefined) ?? '');
    },
  });
  const value = def.state.define<string>('value', {
    initialize: (read) => {
      const controlled = read.get(props.value) as { kind: 'present' | 'omitted'; value?: string };
      return controlled.kind === 'present'
        ? (controlled.value ?? '')
        : ((read.get(props.defaultValue) as string | undefined) ?? '');
    },
  });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const composing = def.state.define<boolean>('composing', { initialize: () => false });
  const ariaLabel = def.state.define<string>('inputAriaLabel', {
    initialize: (read) => (read.get(props.ariaLabel) as string | undefined) ?? '',
  });
  const minLength = def.state.define<number>('__authoring_minLength', { initialize: () => -1 });
  const maxLength = def.state.define<number>('__authoring_maxLength', { initialize: () => -1 });
  const requiredState = def.state.define<boolean>('__authoring_required', {
    initialize: () => false,
  });
  const focusDisabled = def.state.define<boolean>('__authoring_focusDisabled', {
    initialize: () => false,
  });
  const stageSignal = def.state.define<number>('__authoring_fieldControlStage', {
    initialize: () => 0,
  });
  const focusSignal = def.state.define<number>('__authoring_fieldControlFocus', {
    initialize: () => 0,
  });

  const focusable = asFocusable();
  focusable.configure({ disabled: focusDisabled });

  accessible.role('textbox');
  accessible.name(ariaLabel);

  const valueChange = def.expose.event<FieldControlValueChangeDetail>('valueChange');
  const change = def.expose.event<FieldControlChangeDetail>('change');
  const compositionStart = def.expose.event<FieldControlCompositionDetail>('compositionStart');
  const compositionUpdate = def.expose.event<FieldControlCompositionDetail>('compositionUpdate');
  const compositionEnd = def.expose.event<FieldControlCompositionDetail>('compositionEnd');

  let mounted = false;
  let viewEpoch = 0;
  let editingEpoch = 0;
  let syncRevision = 0;
  let jsValue = '';
  let jsComposing = false;
  let jsFocused = false;
  let pendingFocus: { options?: FocusRequestOptions; view: number } | null = null;
  const stageQueue: Array<(run: ActionContext) => void> = [];

  const stageDrain = def.action('fieldControlStageDrain', (run) => {
    const next = stageQueue.shift();
    if (next) next(run);
  });
  def.observe(stageSignal, stageDrain);
  const stage = (run: ActionContext, next: (run: ActionContext) => void) => {
    stageQueue.push(next);
    run.set(stageSignal, (run.get(stageSignal) as number) + 1);
  };

  const processFocus = def.action('fieldControlFocus', (run) => {
    const pending = pendingFocus;
    if (!pending) return;
    if (!mounted || pending.view !== viewEpoch) {
      pendingFocus = null;
      return;
    }
    if (binding.readPolicy(run).disabled) {
      queueMicrotask(() => {
        if (pendingFocus === pending) pendingFocus = null;
      });
      return;
    }
    pendingFocus = null;
    if (pending.options !== undefined) run.focusSelf(pending.options);
    else run.focusSelf();
  });
  def.observe(focusSignal, processFocus);
  const retryFocus = def.action('fieldControlRetryFocus', (run) => {
    const pending = pendingFocus;
    if (!pending) return;
    if (!mounted || pending.view !== viewEpoch) {
      pendingFocus = null;
      return;
    }
    if (run.get(focusDisabled) || binding.readPolicy(run).disabled) return;
    pendingFocus = null;
    if (pending.options !== undefined) run.focusSelf(pending.options);
    else run.focusSelf();
  });
  def.observe(focusDisabled, retryFocus);

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    pendingFocus = options !== undefined ? { options, view: viewEpoch } : { view: viewEpoch };
    run.set(focusSignal, (run.get(focusSignal) as number) + 1);
  });

  const reportEdit = (reason: 'input' | 'change' | 'compositionend' | 'sync') => {
    if (!mounted) return;
    binding.report({
      value: jsValue,
      focused: jsFocused,
      composing: jsComposing,
      reason,
    });
  };
  const controlledReports = createControlledEditReport(reportEdit);

  const isCurrent = (epoch: number, edit: number) =>
    mounted && viewEpoch === epoch && editingEpoch === edit;

  const notifyEdit = (
    run: ActionContext,
    reason: 'input' | 'change' | 'compositionend',
    epoch: number,
    edit: number
  ) => {
    if (!isCurrent(epoch, edit)) return;
    const currentValueProp = run.get(props.value) as { kind: string };
    const nextValue = run.get(value) as string;
    const nextFocused = run.get(focusable.focused) as boolean;
    const nextComposing = run.get(composing) as boolean;
    if (currentValueProp.kind === 'present') {
      const revision = controlledReports.revision();
      binding.report(
        { value: nextValue, focused: nextFocused, composing: nextComposing, reason: 'sync' },
        run
      );
      if (isCurrent(epoch, edit) && controlledReports.revision() === revision)
        controlledReports.schedule(reason);
    } else {
      binding.report(
        { value: nextValue, focused: nextFocused, composing: nextComposing, reason },
        run
      );
    }
  };

  const handleInput = (run: ActionContext, facts: TextEditFacts) => {
    const epoch = viewEpoch;
    const edit = ++editingEpoch;
    const controlled = run.get(creationControlled) as boolean;
    const locked = Boolean(run.get(readOnly)) || Boolean(run.get(disabled));
    const nextValue = controlled || locked ? (run.get(value) as string) : facts.value;
    jsValue = nextValue;
    run.set(value, nextValue);
    stage(run, (r1) => {
      if (!isCurrent(epoch, edit)) return;
      jsComposing = facts.composing;
      r1.set(composing, facts.composing);
      stage(r1, (r2) => {
        if (!isCurrent(epoch, edit)) return;
        r2.emit(
          valueChange,
          Object.freeze({
            value: facts.value,
            composing: facts.composing,
            data: optionText(facts.data),
            inputType: optionText(facts.inputType),
          })
        );
        stage(r2, (r3) => {
          if (!isCurrent(epoch, edit)) return;
          if (!(r3.get(creationControlled) as boolean)) {
            jsValue = facts.value;
            r3.set(value, facts.value);
          } else {
            jsValue = r3.get(value) as string;
          }
          stage(r3, (r4) => notifyEdit(r4, 'input', epoch, edit));
        });
      });
    });
  };

  const handleChange = (run: ActionContext, facts: TextEditFacts) => {
    const epoch = viewEpoch;
    const edit = ++editingEpoch;
    const controlled = run.get(creationControlled) as boolean;
    const locked = Boolean(run.get(readOnly)) || Boolean(run.get(disabled));
    const nextValue = controlled || locked ? (run.get(value) as string) : facts.value;
    jsValue = nextValue;
    run.set(value, nextValue);
    stage(run, (r1) => {
      if (!isCurrent(epoch, edit)) return;
      r1.emit(change, Object.freeze({ value: facts.value }));
      stage(r1, (r2) => {
        if (!isCurrent(epoch, edit)) return;
        if (!(r2.get(creationControlled) as boolean)) {
          jsValue = facts.value;
          r2.set(value, facts.value);
        } else {
          jsValue = r2.get(value) as string;
        }
        stage(r2, (r3) => notifyEdit(r3, 'change', epoch, edit));
      });
    });
  };

  const handleCompositionStart = (run: ActionContext, facts: TextEditFacts) => {
    controlledReports.cancel();
    const epoch = viewEpoch;
    const edit = ++editingEpoch;
    jsComposing = true;
    run.set(composing, true);
    stage(run, (r1) => {
      if (!isCurrent(epoch, edit)) return;
      binding.report(
        {
          value: r1.get(value) as string,
          composing: true,
          reason: 'sync',
        },
        r1
      );
      stage(r1, (r2) => {
        if (!isCurrent(epoch, edit)) return;
        r2.emit(
          compositionStart,
          Object.freeze({ value: facts.value, data: optionText(facts.data) })
        );
      });
    });
  };

  const handleCompositionEnd = (run: ActionContext, facts: TextEditFacts) => {
    const epoch = viewEpoch;
    const edit = ++editingEpoch;
    jsComposing = false;
    run.set(composing, false);
    stage(run, (r1) => {
      if (!isCurrent(epoch, edit)) return;
      const controlled = r1.get(creationControlled) as boolean;
      const locked = Boolean(r1.get(readOnly)) || Boolean(r1.get(disabled));
      const nextValue =
        controlled || locked ? (r1.get(value) as string) : facts.value;
      jsValue = nextValue;
      r1.set(value, nextValue);
      stage(r1, (r2) => {
        if (!isCurrent(epoch, edit)) return;
        r2.emit(
          compositionEnd,
          Object.freeze({ value: facts.value, data: optionText(facts.data) })
        );
        stage(r2, (r3) => notifyEdit(r3, 'compositionend', epoch, edit));
      });
    });
  };

  const handleReset = (run: ActionContext, facts: TextEditFacts) => {
    if (!mounted) return;
    const epoch = viewEpoch;
    const edit = ++editingEpoch;
    controlledReports.cancel();
    const controlled = run.get(creationControlled) as boolean;
    const changed = !controlled;
    const currentValueProp = run.get(props.value) as { kind: string };
    if (!changed && currentValueProp.kind === 'present') {
      run.emit(
        valueChange,
        Object.freeze({
          value: run.get(initialValue) as string,
          composing: false,
          data: null,
          inputType: null,
        })
      );
    }
    stage(run, (r1) => {
      if (!isCurrent(epoch, edit)) return;
      jsValue = facts.value;
      r1.set(value, facts.value);
      stage(r1, (r2) => {
        if (!isCurrent(epoch, edit)) return;
        jsComposing = false;
        r2.set(composing, false);
        stage(r2, (r3) => {
          if (!isCurrent(epoch, edit)) return;
          jsValue = r3.get(value) as string;
          jsComposing = false;
          jsFocused = r3.get(focusable.focused) as boolean;
          binding.report(
            { value: jsValue, focused: jsFocused, composing: false, reason: 'sync' },
            r3
          );
        });
      });
    });
  };

  const onEdit = def.action<[TextEditFacts], void>('onEdit', (run, facts) => {
    if (facts.type === 'selectionChange') return;
    if (facts.type === 'compositionUpdate') {
      editingEpoch++;
      run.emit(
        compositionUpdate,
        Object.freeze({ value: facts.value, data: optionText(facts.data) })
      );
      return;
    }
    if (facts.type === 'reset') {
      handleReset(run, facts);
      return;
    }
    if (facts.type === 'compositionStart') {
      handleCompositionStart(run, facts);
      return;
    }
    if (facts.type === 'compositionEnd') {
      handleCompositionEnd(run, facts);
      return;
    }
    if (facts.type === 'change') {
      handleChange(run, facts);
      return;
    }
    if (facts.type === 'input') handleInput(run, facts);
  });

  const native = def.native.textControl({
    lineMode: 'single',
    value: props.value as never,
    defaultValue: initialValue,
    disabled,
    readOnly,
    placeholder: props.placeholder as never,
    required: requiredState,
    name: props.name as never,
    autoComplete: props.autoComplete as never,
    minLength,
    maxLength,
    inputMode: props.inputMode as never,
    enterKeyHint: props.enterKeyHint as never,
    onEdit,
  });

  const syncIn = (run: ActionContext) => {
    const revision = ++syncRevision;
    const policy = binding.readPolicy(run);
    const rawCtx = run.get(binding.fieldContext as never) as
      | {
          kind?: string;
          value?: { minLength?: number; maxLength?: number };
          minLength?: number;
          maxLength?: number;
        }
      | null
      | undefined;
    const ctx =
      rawCtx && typeof rawCtx === 'object' && rawCtx.kind !== undefined
        ? rawCtx.kind === 'some'
          ? rawCtx.value
          : null
        : rawCtx;
    const nextMin = typeof ctx?.minLength === 'number' ? ctx.minLength : -1;
    const nextMax = typeof ctx?.maxLength === 'number' ? ctx.maxLength : -1;
    const nextDisabled = policy.disabled;
    const nextReadOnly = policy.readOnly;
    if (
      (run.get(disabled) as boolean) !== nextDisabled ||
      (run.get(readOnly) as boolean) !== nextReadOnly
    )
      controlledReports.cancel();
    run.set(disabled, nextDisabled);
    run.set(readOnly, nextReadOnly);
    run.set(requiredState, policy.required);
    run.set(focusDisabled, nextDisabled);
    run.set(ariaLabel, (run.get(props.ariaLabel) as string | undefined) ?? '');
    run.set(minLength, nextMin);
    run.set(maxLength, nextMax);
    if (run.get(creationControlled) as boolean) {
      const provided = run.get(props.value) as { kind: 'present' | 'omitted'; value?: string };
      if (provided.kind === 'present') run.set(value, provided.value ?? '');
    }
    jsValue = run.get(value) as string;
    jsComposing = run.get(composing) as boolean;
    jsFocused = run.get(focusable.focused) as boolean;
    if (revision !== syncRevision) return;
    binding.report(
      { value: jsValue, focused: jsFocused, composing: jsComposing, reason: 'sync' },
      run
    );
  };
  const syncAction = def.action('syncFieldControl', syncIn);

  def.observe(
    [
      props.value,
      props.defaultValue,
      props.placeholder,
      props.name,
      props.autoComplete,
      props.inputMode,
      props.enterKeyHint,
      props.ariaLabel,
      bindingState.fieldDisabled,
      bindingState.fieldReadOnly,
      bindingState.fieldRequired,
    ] as never,
    syncAction
  );
  def.observe(binding.fieldContext as never, syncAction);
  def.lifecycle.onCreated(
    def.action('createdFieldControl', (run) => {
      syncIn(run);
    })
  );
  def.lifecycle.onMounted(
    def.action('mountedFieldControl', () => {
      mounted = true;
    })
  );
  def.lifecycle.onUnmounted(
    def.action('unmountedFieldControl', (run) => {
      controlledReports.cancel();
      viewEpoch++;
      editingEpoch++;
      mounted = false;
      stageQueue.length = 0;
      jsComposing = false;
      jsFocused = false;
      run.set(composing, false);
    })
  );
  def.lifecycle.onBeforeDispose(
    def.action('disposeFieldControl', () => {
      controlledReports.cancel();
      viewEpoch++;
      syncRevision++;
      editingEpoch++;
      mounted = false;
      stageQueue.length = 0;
    })
  );
  def.observe(
    focusable.focused,
    def.action('focusFieldControl', (run) => {
      const next = run.get(focusable.focused) as boolean;
      jsFocused = next;
      binding.report(
        {
          value: run.get(value) as string,
          focused: next,
          composing: run.get(composing) as boolean,
          reason: next ? 'sync' : 'blur',
        },
        run
      );
    })
  );

  asControlLabel().target(
    def.action<[], void>('fieldControlLabelActivate', () => {}),
    FIELD_LABEL_PAIR
  );

  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.state('composing', composing);
  def.expose.state('required', bindingState.fieldRequired);
  def.expose.action('focusSelf', focusSelfAction);
  def.expose.method('blurSelf', focusable.blurSelf);
  def.expose.method('resetValue', native.resetValue);
  def.expose.value('__implicitSubmitEligible', () => mounted && jsFocused && !jsComposing);

  return {
    value,
    disabled,
    readOnly,
    composing,
    focused: focusable.focused,
    focusVisible: focusable.focusVisible,
    focusSelf: focusSelfAction,
    blurSelf: focusable.blurSelf,
    resetValue: native.resetValue,
    render: (renderer) => renderer.nativeControl(),
  };
}

export const asFieldTextControl: AsHook<FieldControlHookResult> =
  defineAsHook<FieldControlHookResult>({
    name: 'as-field-text-control',
    setup: (def) => setupFieldControl(def),
    projectHandle(captured) {
      return {
        stateHandles: captured.stateHandles,
        getState: captured.getState,
        getMethod: captured.getMethod,
        getAsHookHandle: captured.getAsHookHandle,
        render: (renderer: Renderer) => renderer.nativeControl(),
      } as unknown as FieldControlHookResult;
    },
  });

const fieldControl = definePrototype({
  name: 'base-field-control',
  setup(def) {
    return setupFieldControl(def).render;
  },
});

export default fieldControl;
