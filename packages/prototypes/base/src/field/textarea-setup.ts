import {
  asAccessible,
  asControlLabel,
  asFocusable,
  type ActionContext,
  type AuthoringTemplateNode,
  type Definition,
  type FocusRequestOptions,
  type Option,
  type Renderer,
  type StateHandle,
  type TextEditFacts,
} from '@proto.ui/core/authoring';
import { createControlledEditReport } from '../field/controlled-edit-report';
import { asOptionalFieldControl } from '../field/control-binding.proto';
import { FIELD_LABEL_PAIR } from '../field/shared';
import type { FieldControlReport } from '../field/types';
import type { TextareaRootExposes, TextareaRootProps } from '../textarea/types';

export type {
  TextareaChangeDetail,
  TextareaCompositionDetail,
  TextareaRootAsHookContract,
  TextareaRootExposes,
  TextareaRootProps,
  TextareaRootStateHandles,
  TextareaValueChangeDetail,
} from '../textarea/types';

export type TextareaRootSetupOptions = Readonly<{ fieldBinding?: boolean }>;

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

type TextareaHookResult = {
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

const WRAP_MODES = ['soft', 'hard'] as const;

function optionText(value: Option<string> | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  return value.kind === 'some' ? value.value : null;
}

/** Definition-time composition only. The ordinary Textarea entry keeps explicit label associations. */
export function setupTextareaRoot(
  def: Definition,
  options: TextareaRootSetupOptions = {}
): TextareaHookResult {
  const binding = options.fieldBinding ? (asOptionalFieldControl() as unknown as Binding) : null;
  const bindingState = binding ? binding.authoringState ?? binding.state : null;
  const accessible = asAccessible();
  const propsSpec: Record<string, unknown> = {
    value: { type: 'string', optional: true },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    placeholder: { type: 'string', default: '', empty: 'fallback' },
    rows: { type: 'number', default: 2, empty: 'fallback' },
    name: { type: 'string', default: '', empty: 'fallback' },
    autoComplete: { type: 'string', default: '', empty: 'fallback' },
    minLength: { type: 'number', default: -1, empty: 'fallback' },
    maxLength: { type: 'number', default: -1, empty: 'fallback' },
    wrap: { type: 'enum', options: WRAP_MODES, default: 'soft', empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
    labelledBy: { type: 'string', default: '', empty: 'fallback' },
    describedBy: { type: 'string', default: '', empty: 'fallback' },
  };
  if (!binding) {
    propsSpec.disabled = { type: 'boolean', default: false, empty: 'fallback' };
    propsSpec.readOnly = { type: 'boolean', default: false, empty: 'fallback' };
    propsSpec.required = { type: 'boolean', default: false, empty: 'fallback' };
  }
  const props = def.props.define(propsSpec as never) as unknown as Record<
    string,
    StateHandle<unknown>
  >;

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
  const ariaLabel = def.state.define<string>('textareaAriaLabel', {
    initialize: (read) => (read.get(props.ariaLabel) as string | undefined) ?? '',
  });
  const labelledBy = def.state.define<string>('textareaLabelledBy', {
    initialize: (read) => (read.get(props.labelledBy) as string | undefined) ?? '',
  });
  const describedBy = def.state.define<string>('textareaDescribedBy', {
    initialize: (read) => (read.get(props.describedBy) as string | undefined) ?? '',
  });
  const requiredState = def.state.define<boolean>('__authoring_required', {
    initialize: () => false,
  });
  const focusDisabled = def.state.define<boolean>('__authoring_focusDisabled', {
    initialize: () => false,
  });
  const stageSignal = def.state.define<number>('__authoring_fieldTextareaStage', {
    initialize: () => 0,
  });
  const focusSignal = def.state.define<number>('__authoring_fieldTextareaFocus', {
    initialize: () => 0,
  });

  const focusable = asFocusable();
  focusable.configure({ disabled: focusDisabled });

  accessible.role('textbox');
  accessible.name(ariaLabel);
  if (!binding) {
    accessible.state('disabled', disabled);
    accessible.state('readOnly', readOnly);
    accessible.relation('labelledBy', { target: labelledBy });
    accessible.relation('describedBy', { target: describedBy });
  }

  const valueChange = def.expose.event<{
    value: string;
    composing: boolean;
    data: string | null;
    inputType: string | null;
  }>('valueChange');
  const change = def.expose.event<{ value: string }>('change');
  const compositionStart = def.expose.event<{ value: string; data: string | null }>(
    'compositionStart'
  );
  const compositionUpdate = def.expose.event<{ value: string; data: string | null }>(
    'compositionUpdate'
  );
  const compositionEnd = def.expose.event<{ value: string; data: string | null }>('compositionEnd');

  let mounted = false;
  let viewEpoch = 0;
  let editingEpoch = 0;
  let syncRevision = 0;
  let jsValue = '';
  let jsComposing = false;
  let jsFocused = false;
  let pendingFocus: { options?: FocusRequestOptions; view: number } | null = null;
  const stageQueue: Array<(run: ActionContext) => void> = [];

  const stageDrain = def.action('fieldTextareaStageDrain', (run) => {
    const next = stageQueue.shift();
    if (next) next(run);
  });
  def.observe(stageSignal, stageDrain);
  const stage = (run: ActionContext, next: (run: ActionContext) => void) => {
    stageQueue.push(next);
    run.set(stageSignal, (run.get(stageSignal) as number) + 1);
  };

  const readPolicy = (run: ActionContext) => {
    if (binding) return binding.readPolicy(run);
    return {
      disabled: Boolean(run.get(props.disabled)),
      readOnly: Boolean(run.get(props.readOnly)),
      required: Boolean(run.get(props.required)),
    };
  };

  const processFocus = def.action('fieldTextareaFocus', (run) => {
    const pending = pendingFocus;
    if (!pending) return;
    if (!mounted || pending.view !== viewEpoch) {
      pendingFocus = null;
      return;
    }
    if (readPolicy(run).disabled) {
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
  const retryFocus = def.action('fieldTextareaRetryFocus', (run) => {
    const pending = pendingFocus;
    if (!pending) return;
    if (!mounted || pending.view !== viewEpoch) {
      pendingFocus = null;
      return;
    }
    if (run.get(focusDisabled) || readPolicy(run).disabled) return;
    pendingFocus = null;
    if (pending.options !== undefined) run.focusSelf(pending.options);
    else run.focusSelf();
  });
  def.observe(focusDisabled, retryFocus);

  const focusSelfAction = def.action<[FocusRequestOptions?], void>('focusSelf', (run, options) => {
    pendingFocus = options !== undefined ? { options, view: viewEpoch } : { view: viewEpoch };
    run.set(focusSignal, (run.get(focusSignal) as number) + 1);
  });

  const reportField = (run: ActionContext, reason: FieldControlReport['reason'] = 'sync') => {
    if (!binding) return;
    binding.report(
      {
        value: run.get(value) as string,
        focused: run.get(focusable.focused) as boolean,
        composing: run.get(composing) as boolean,
        reason,
      },
      run
    );
  };
  const reportEdit = (reason: 'input' | 'change' | 'compositionend' | 'sync') => {
    if (!mounted || !binding) return;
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
    if (!binding || !isCurrent(epoch, edit)) return;
    if (run.get(creationControlled) as boolean) {
      const revision = controlledReports.revision();
      reportField(run, 'sync');
      if (isCurrent(epoch, edit) && controlledReports.revision() === revision)
        controlledReports.schedule(reason);
    } else {
      reportField(run, reason);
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
          notifyEdit(r3, 'input', epoch, edit);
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
        notifyEdit(r2, 'change', epoch, edit);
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
      reportField(r1, 'sync');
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
      const nextValue = controlled || locked ? (r1.get(value) as string) : facts.value;
      jsValue = nextValue;
      r1.set(value, nextValue);
      stage(r1, (r2) => {
        if (!isCurrent(epoch, edit)) return;
        r2.emit(
          compositionEnd,
          Object.freeze({ value: facts.value, data: optionText(facts.data) })
        );
        stage(r2, (r3) => {
          if (!isCurrent(epoch, edit)) return;
          notifyEdit(r3, 'compositionend', epoch, edit);
        });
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
    jsComposing = false;
    run.set(composing, false);
    stage(run, (r1) => {
      if (!isCurrent(epoch, edit)) return;
      jsValue = facts.value;
      r1.set(value, facts.value);
      stage(r1, (r2) => {
        if (!isCurrent(epoch, edit)) return;
        if (!changed && controlled) {
          r2.emit(
            valueChange,
            Object.freeze({
              value: r2.get(initialValue) as string,
              composing: false,
              data: null,
              inputType: null,
            })
          );
        }
        stage(r2, (r3) => {
          if (!isCurrent(epoch, edit)) return;
          jsValue = facts.value;
          r3.set(value, facts.value);
          if (binding) reportField(r3, 'sync');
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
    lineMode: 'multiline',
    value: props.value as never,
    defaultValue: initialValue,
    disabled,
    readOnly,
    placeholder: props.placeholder as never,
    rows: props.rows as never,
    required: requiredState,
    name: props.name as never,
    autoComplete: props.autoComplete as never,
    minLength: props.minLength as never,
    maxLength: props.maxLength as never,
    wrap: props.wrap as never,
    onEdit,
  });

  const syncIn = (run: ActionContext, report = true) => {
    const revision = ++syncRevision;
    if (
      binding &&
      (Boolean(run.get(props.labelledBy)) || Boolean(run.get(props.describedBy)))
    )
      throw new Error(
        '[field-textarea] Field owns label and description relationships; external ID inputs are not admitted.'
      );
    const policy = readPolicy(run);
    const nextDisabled = policy.disabled;
    const nextReadOnly = policy.readOnly;
    const nextRequired = policy.required;
    if (
      (run.get(disabled) as boolean) !== nextDisabled ||
      (run.get(readOnly) as boolean) !== nextReadOnly
    )
      controlledReports.cancel();
    run.set(disabled, nextDisabled);
    run.set(readOnly, nextReadOnly);
    run.set(requiredState, nextRequired);
    run.set(focusDisabled, nextDisabled);
    run.set(ariaLabel, (run.get(props.ariaLabel) as string | undefined) ?? '');
    run.set(labelledBy, (run.get(props.labelledBy) as string | undefined) ?? '');
    run.set(describedBy, (run.get(props.describedBy) as string | undefined) ?? '');
    if (run.get(creationControlled) as boolean) {
      const provided = run.get(props.value) as { kind: 'present' | 'omitted'; value?: string };
      if (provided.kind === 'present') run.set(value, provided.value ?? '');
    }
    jsValue = run.get(value) as string;
    jsComposing = run.get(composing) as boolean;
    jsFocused = run.get(focusable.focused) as boolean;
    if (revision !== syncRevision) return;
    if (report) reportField(run, 'sync');
  };
  const syncAction = def.action('syncFieldTextarea', (run) => syncIn(run, true));

  const observedProps = Object.values(props);
  def.observe(observedProps as never, syncAction);
  if (binding)
    def.observe(
      [bindingState!.fieldDisabled, bindingState!.fieldReadOnly, bindingState!.fieldRequired] as never,
      syncAction
    );
  def.lifecycle.onCreated(
    def.action('createdFieldTextarea', (run) => {
      syncIn(run, true);
    })
  );
  def.lifecycle.onMounted(
    def.action('mountedFieldTextarea', (run) => {
      mounted = true;
      const epoch = ++viewEpoch;
      jsComposing = false;
      run.set(composing, false);
      stage(run, (r1) => {
        if (!mounted || viewEpoch !== epoch) return;
        jsValue = r1.get(value) as string;
        jsFocused = r1.get(focusable.focused) as boolean;
        if (binding) reportField(r1, 'sync');
      });
    })
  );
  def.lifecycle.onUnmounted(
    def.action('unmountedFieldTextarea', (run) => {
      controlledReports.cancel();
      mounted = false;
      viewEpoch++;
      editingEpoch++;
      stageQueue.length = 0;
      jsComposing = false;
      jsFocused = false;
      run.set(composing, false);
    })
  );
  def.lifecycle.onBeforeDispose(
    def.action('disposeFieldTextarea', () => {
      controlledReports.cancel();
      mounted = false;
      viewEpoch++;
      syncRevision++;
      editingEpoch++;
      stageQueue.length = 0;
    })
  );
  def.observe(
    focusable.focused,
    def.action('focusFieldTextarea', (run) => {
      const next = run.get(focusable.focused) as boolean;
      jsFocused = next;
      if (binding)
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
    def.action<[], void>('fieldTextareaLabelActivate', () => {}),
    options.fieldBinding ? FIELD_LABEL_PAIR : undefined
  );

  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.state('composing', composing);
  def.expose.action('focusSelf', focusSelfAction);
  def.expose.method('blurSelf', focusable.blurSelf);
  def.expose.method('resetValue', native.resetValue);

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
