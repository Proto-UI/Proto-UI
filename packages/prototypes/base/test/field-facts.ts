import type { FieldValue } from '../src/field';

type Exposed = Record<string, { get(): unknown }>;

/** What a control tells the Field around it, as the Field's Root reads it. */
export function fieldFacts(exposes: unknown) {
  const read = <T>(name: string) => (exposes as Exposed)[name]!.get() as T;
  return {
    value: read<FieldValue>('__fieldValue'),
    initialValue: read<FieldValue>('__fieldInitialValue'),
    focused: read<boolean>('__fieldFocused'),
    composing: read<boolean>('__fieldComposing'),
    disabled: read<boolean>('__fieldOwnDisabled'),
    readOnly: read<boolean>('__fieldOwnReadOnly'),
    required: read<boolean>('__fieldOwnRequired'),
    active: read<boolean>('__fieldActive'),
  };
}
