import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
} from '@proto.ui/core/authoring';
import { setupTextEditing, type TextEditingFacts, type TextEditingPolicy } from './text-editing';

export type InputRootHookResult = Pick<
  TextEditingFacts,
  | 'value'
  | 'disabled'
  | 'readOnly'
  | 'composing'
  | 'focused'
  | 'focusVisible'
  | 'focusSelf'
  | 'blurSelf'
>;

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

/** One native editor of one line. A Field around it passes its policy. */
export function setupInputEditor(def: Definition, policy?: TextEditingPolicy) {
  const own = def.props.define({
    inputMode: { type: 'enum', options: INPUT_MODES, default: '', empty: 'fallback' },
    enterKeyHint: { type: 'enum', options: ENTER_KEY_HINTS, default: '', empty: 'fallback' },
  });
  const inField = typeof policy !== 'undefined';
  const editing = setupTextEditing(def, false, policy);
  const native = def.native.textControl({
    lineMode: 'single',
    // In a Field the part itself holds the text, so that a Form can reset it.
    value: inField ? editing.value : editing.props.value,
    defaultValue: editing.props.defaultValue,
    disabled: editing.disabled,
    readOnly: editing.readOnly,
    placeholder: editing.props.placeholder,
    required: editing.policy.required,
    name: editing.props.name,
    autoComplete: editing.props.autoComplete,
    minLength: editing.policy.minLength,
    maxLength: editing.policy.maxLength,
    inputMode: own.inputMode,
    enterKeyHint: own.enterKeyHint,
    onEdit: editing.onEdit,
  });
  if (inField) def.expose.method('resetValue', editing.reset, { disposed: false });
  else def.expose.method('resetValue', native.resetValue);
  return editing;
}

/** Text editing protocol reusable by directly named controls with no independent Label pair. */
export const asInputEditor: AsHook<InputRootHookResult> = defineAsHook<InputRootHookResult>({
  name: 'as-input-editor',
  setup: (def) => setupInputEditor(def),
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
  name: 'base-input-root',
  setup() {
    asInputRoot();
    return (r) => r.nativeControl();
  },
});

export default inputRoot;
