import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
} from '@proto.ui/core/authoring';
import {
  setupTextEditing,
  type TextEditingFacts,
  type TextEditingPolicy,
} from '../input/text-editing';

export type TextareaRootHookResult = Pick<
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

const WRAP_MODES = ['soft', 'hard'] as const;

/** One native editor of many lines. A Field around it passes its policy. */
export function setupTextareaEditor(def: Definition, policy?: TextEditingPolicy) {
  const own = def.props.define({
    rows: { type: 'number', default: 2, empty: 'fallback' },
    wrap: { type: 'enum', options: WRAP_MODES, default: 'soft', empty: 'fallback' },
  });
  const inField = typeof policy !== 'undefined';
  const editing = setupTextEditing(def, true, policy);
  const native = def.native.textControl({
    lineMode: 'multiline',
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
    rows: own.rows,
    wrap: own.wrap,
    onEdit: editing.onEdit,
  });
  if (inField) def.expose.method('resetValue', editing.reset, { disposed: false });
  else def.expose.method('resetValue', native.resetValue);
  return editing;
}

export const asTextareaRoot: AsHook<TextareaRootHookResult> = defineAsHook<TextareaRootHookResult>({
  name: 'as-textarea-root',
  setup(def) {
    const editing = setupTextareaEditor(def);
    const onLabelActivate = def.action('onLabelActivate', () => {});
    asControlLabel().target(onLabelActivate);
    return editing;
  },
  projectHandle(captured) {
    return { ...captured, render: () => null } as unknown as TextareaRootHookResult;
  },
});

const textareaRoot = definePrototype({
  name: 'base-textarea-root',
  setup() {
    asTextareaRoot();
    return (r) => r.nativeControl();
  },
});

export default textareaRoot;
