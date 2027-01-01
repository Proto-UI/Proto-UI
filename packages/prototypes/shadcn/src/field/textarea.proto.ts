import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import type { FieldTextareaExposes, FieldTextareaProps } from '@proto.ui/prototypes-base/field';
import { asFieldTextarea } from '@proto.ui/prototypes-base/field/textarea/proto';
import type { ShadcnStyleProps } from '../style-scope/context';
import { setupTextareaVisual04 } from '../textarea/visual04';

export type ShadcnFieldTextareaProps = FieldTextareaProps & ShadcnStyleProps;
export type ShadcnFieldTextareaExposes = FieldTextareaExposes;
/** The Base editor and the paint of the ordinary Textarea, with what the Field says. */
export default definePrototype({
  name: 'shadcn-field-textarea',
  setup(def) {
    const state = asFieldTextarea();
    setupTextareaVisual04(def, state, { kind: 'some', value: state.invalid });
    return (r) => r.nativeControl();
  },
}) as Prototype<ShadcnFieldTextareaProps, ShadcnFieldTextareaExposes>;
