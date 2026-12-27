import {
  asAccessible,
  asControlLabel,
  asFocusable,
  defineAsHook,
  definePrototype,
  type AsHook,
  type Focusable,
  type StateHandle,
} from '@proto.ui/core/authoring';

export interface NativeFileInputHookResult {
  readonly disabled: StateHandle<boolean>;
  readonly required: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
  readonly blurSelf: Focusable['blurSelf'];
}

/** Control policy for one physical native file input. The host owns its picker,
 * FileList, accept/multiple options, change transport and clearing the selection. */
export const asNativeFileInput: AsHook<NativeFileInputHookResult> =
  defineAsHook<NativeFileInputHookResult>({
    name: 'as-native-file-input',
    setup(def) {
      const props = def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        required: { type: 'boolean', default: false, empty: 'fallback' },
        ariaLabel: { type: 'string', default: '', empty: 'fallback' },
      });

      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const focusDisabled = def.state.define<boolean>('focusDisabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const required = def.state.define<boolean>('required', {
        initialize: (read) => read.get(props.required),
      });
      const label = def.state.define<string>('fileInputLabel', {
        initialize: (read) => read.get(props.ariaLabel),
      });

      // Expose policy states before focus participation so blur observers see accepted
      // disabled state and a reentrant disabled rejection cancels focus disabling.
      def.expose.state('disabled', disabled);
      def.expose.state('required', required);

      const focus = asFocusable();
      focus.configure({ disabled: focusDisabled });

      const accessible = asAccessible();
      // Preserve the native file input's platform role and activation semantics.
      accessible.name(label);
      accessible.state('disabled', disabled);
      accessible.state('required', required);

      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.method('focusSelf', focus.focusSelf);
      def.expose.method('blurSelf', focus.blurSelf);

      const onLabelActivate = def.action('onLabelActivate', () => {});
      asControlLabel().target(onLabelActivate);

      const syncProps = def.action('syncProps', (run) => {
        run.set(disabled, run.get(props.disabled));
        run.set(required, run.get(props.required));
        run.set(label, run.get(props.ariaLabel));
      });
      const syncFocus = def.action('syncFocus', (run) => {
        run.set(focusDisabled, run.get(props.disabled));
      });
      def.observe([props.disabled, props.required, props.ariaLabel], syncProps);
      def.observe(disabled, syncFocus);
      def.lifecycle.onCreated(syncProps);

      return {
        disabled,
        required,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
        focusSelf: focus.focusSelf,
        blurSelf: focus.blurSelf,
      };
    },
  });

const nativeFileInput = definePrototype({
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
  name: 'base-native-file-input',
  setup(def) {
    const policy = asNativeFileInput();
    def.native.filePicker({ disabled: policy.disabled });
    return () => null;
  },
});

export default nativeFileInput;
