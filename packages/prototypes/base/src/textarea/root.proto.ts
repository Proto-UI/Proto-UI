import {
  asAccessible,
  asControlLabel,
  asFocusable,
  defineAsHook,
  definePrototype,
  type AsHook,
  type Focusable,
  type Option,
  type StateHandle,
  type TextEditFacts,
} from '@proto.ui/core/authoring';

export interface TextareaRootHookResult {
  readonly value: StateHandle<string>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly composing: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
  readonly blurSelf: Focusable['blurSelf'];
}

const WRAP_MODES = ['soft', 'hard'] as const;

export const asTextareaRoot: AsHook<TextareaRootHookResult> = defineAsHook<TextareaRootHookResult>({
  name: 'as-textarea-root',
  setup(def) {
    const props = def.props.define({
      value: { type: 'string', optional: true },
      defaultValue: { type: 'string', default: '', empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      readOnly: { type: 'boolean', default: false, empty: 'fallback' },
      placeholder: { type: 'string', default: '', empty: 'fallback' },
      rows: { type: 'number', default: 2, empty: 'fallback' },
      required: { type: 'boolean', default: false, empty: 'fallback' },
      name: { type: 'string', default: '', empty: 'fallback' },
      autoComplete: { type: 'string', default: '', empty: 'fallback' },
      minLength: { type: 'number', default: -1, empty: 'fallback' },
      maxLength: { type: 'number', default: -1, empty: 'fallback' },
      wrap: { type: 'enum', options: WRAP_MODES, default: 'soft', empty: 'fallback' },
      ariaLabel: { type: 'string', default: '', empty: 'fallback' },
      labelledBy: { type: 'string', default: '', empty: 'fallback' },
      describedBy: { type: 'string', default: '', empty: 'fallback' },
    });

    const controlledMode = def.state.define<boolean>('__authoring_controlledMode', {
      initialize: (read) => read.get(props.value).kind === 'present',
    });
    const initialValue = def.state.define<string>('__authoring_initialValue', {
      initialize: (read) => {
        const controlled = read.get(props.value);
        return controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue);
      },
    });
    const value = def.state.define<string>('value', {
      initialize: (read) => {
        const controlled = read.get(props.value);
        return controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue);
      },
    });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const readOnly = def.state.define<boolean>('readOnly', {
      initialize: (read) => read.get(props.readOnly),
    });
    const composing = def.state.define<boolean>('composing', {
      initialize: () => false,
    });

    const focusable = asFocusable();
    focusable.configure({ disabled });

    const accessible = asAccessible();
    accessible.role('textbox');
    accessible.name(props.ariaLabel);
    accessible.state('disabled', disabled);
    accessible.state('readOnly', readOnly);
    accessible.relation('labelledBy', { target: props.labelledBy });
    accessible.relation('describedBy', { target: props.describedBy });

    const valueChange = def.expose.event<{
      value: string;
      composing: boolean;
      data: Option<string>;
      inputType: Option<string>;
    }>('valueChange');
    const change = def.expose.event<{ value: string }>('change');
    const compositionStart = def.expose.event<{ value: string; data: Option<string> }>(
      'compositionStart'
    );
    const compositionUpdate = def.expose.event<{ value: string; data: Option<string> }>(
      'compositionUpdate'
    );
    const compositionEnd = def.expose.event<{ value: string; data: Option<string> }>(
      'compositionEnd'
    );

    const onEdit = def.action<[TextEditFacts], void>('onEdit', (run, facts) => {
      run.set(composing, facts.composing);
      if (facts.type === 'reset') {
        run.set(value, facts.value);
        if (run.get(controlledMode)) {
          run.emit(valueChange, {
            value: run.get(initialValue),
            composing: false,
            data: facts.data,
            inputType: facts.inputType,
          });
        }
        return;
      }
      if (!run.get(controlledMode)) {
        run.set(value, facts.value);
      }
      if (facts.type === 'input') {
        run.emit(valueChange, {
          value: facts.value,
          composing: facts.composing,
          data: facts.data,
          inputType: facts.inputType,
        });
      }
      if (facts.type === 'change') {
        run.emit(change, { value: facts.value });
      }
      if (facts.type === 'compositionStart') {
        run.emit(compositionStart, { value: facts.value, data: facts.data });
      }
      if (facts.type === 'compositionUpdate') {
        run.emit(compositionUpdate, { value: facts.value, data: facts.data });
      }
      if (facts.type === 'compositionEnd') {
        run.emit(compositionEnd, { value: facts.value, data: facts.data });
      }
    });

    const syncProps = def.action('syncProps', (run) => {
      if (run.get(controlledMode)) {
        const controlled = run.get(props.value);
        if (controlled.kind === 'present') {
          run.set(value, controlled.value);
        }
      }
      run.set(disabled, run.get(props.disabled));
      run.set(readOnly, run.get(props.readOnly));
    });
    const retireComposition = def.action('retireComposition', (run) => {
      run.set(composing, false);
    });

    def.observe([props.value, props.disabled, props.readOnly], syncProps);
    def.lifecycle.onCreated(syncProps);
    def.lifecycle.onUnmounted(retireComposition);

    const native = def.native.textControl({
      lineMode: 'multiline',
      value: props.value,
      defaultValue: props.defaultValue,
      disabled,
      readOnly,
      placeholder: props.placeholder,
      required: props.required,
      name: props.name,
      autoComplete: props.autoComplete,
      minLength: props.minLength,
      maxLength: props.maxLength,
      rows: props.rows,
      wrap: props.wrap,
      onEdit,
    });

    def.expose.state('value', value);
    def.expose.state('disabled', disabled);
    def.expose.state('readOnly', readOnly);
    def.expose.state('composing', composing);
    def.expose.state('focused', focusable.focused);
    def.expose.state('focusVisible', focusable.focusVisible);
    def.expose.method('focusSelf', focusable.focusSelf);
    def.expose.method('blurSelf', focusable.blurSelf);
    def.expose.method('resetValue', native.resetValue);

    const onLabelActivate = def.action('onLabelActivate', () => {});
    asControlLabel().target(onLabelActivate);

    return {
      value,
      disabled,
      readOnly,
      composing,
      focused: focusable.focused,
      focusVisible: focusable.focusVisible,
      focusSelf: focusable.focusSelf,
      blurSelf: focusable.blurSelf,
    };
  },
  projectHandle(captured) {
    return { ...captured, render: () => null } as unknown as TextareaRootHookResult;
  },
});

const textareaRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-textarea-root',
  setup() {
    asTextareaRoot();
    return () => null;
  },
});

export default textareaRoot;
