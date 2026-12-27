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

export interface InputRootHookResult {
  readonly value: StateHandle<string>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly composing: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
  readonly blurSelf: Focusable['blurSelf'];
}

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

/** Text editing protocol reusable by directly named controls with no independent Label pair. */
export const asInputEditor: AsHook<InputRootHookResult> = defineAsHook<InputRootHookResult>({
  name: 'as-input-editor',
  setup(def) {
    const props = def.props.define({
      value: { type: 'string', optional: true },
      defaultValue: { type: 'string', default: '', empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      readOnly: { type: 'boolean', default: false, empty: 'fallback' },
      placeholder: { type: 'string', default: '', empty: 'fallback' },
      required: { type: 'boolean', default: false, empty: 'fallback' },
      name: { type: 'string', default: '', empty: 'fallback' },
      autoComplete: { type: 'string', default: '', empty: 'fallback' },
      minLength: { type: 'number', default: -1, empty: 'fallback' },
      maxLength: { type: 'number', default: -1, empty: 'fallback' },
      inputMode: { type: 'enum', options: INPUT_MODES, default: '', empty: 'fallback' },
      enterKeyHint: { type: 'enum', options: ENTER_KEY_HINTS, default: '', empty: 'fallback' },
      ariaLabel: { type: 'string', default: '', empty: 'fallback' },
      labelledBy: { type: 'string', default: '', empty: 'fallback' },
      describedBy: { type: 'string', default: '', empty: 'fallback' },
    });

    const controlledMode = def.state.define<boolean>('__authoring_controlledMode', {
      initialize: (read) => read.get(props.value).kind === 'present',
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
      lineMode: 'single',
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
      inputMode: props.inputMode,
      enterKeyHint: props.enterKeyHint,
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
    return { ...captured, render: () => null } as unknown as InputRootHookResult;
  },
});

export const asInputRoot: AsHook<InputRootHookResult> = defineAsHook<InputRootHookResult>({
  name: 'as-input-root',
  setup(def) {
    const editor = asInputEditor();
    const onLabelActivate = def.action('onLabelActivate', () => {});
    asControlLabel().target(onLabelActivate);
    return editor;
  },
  projectHandle(captured) {
    const editor = captured.getAsHookHandle?.('as-input-editor');
    if (typeof editor === 'undefined') {
      throw '[as-input-root] editing handle projection is required.';
    }
    return {
      ...captured,
      stateHandles: editor.stateHandles,
      getState: editor.getState,
      render: () => null,
    } as unknown as InputRootHookResult;
  },
});

const inputRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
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
  name: 'base-input-root',
  setup() {
    asInputRoot();
    return () => null;
  },
});

export default inputRoot;
