import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox/root/proto';
import {
  COMMAND_BLOCKED,
  COMMAND_FOCUS,
  COMMAND_HOVER,
  COMMAND_PRESS,
} from '../interactive-surface';

const MATERIAL_MODES = ['auto', 'opaque'] as const;

// Proto design-language projection guided by public Apple HIG checkmark
// selection and controlled optical material, not an Apple-native checkbox
// implementation. Base remains the only checked/mixed, activation, focus,
// cancellation and disabled owner; the Indicator stays a passive context part.
const checkboxRoot = definePrototype({
  name: 'liquid-glass-checkbox-root',
  setup(def) {
    const { checked, indeterminate, disabled, hovered, pressed, focusVisible } = asCheckboxRoot();
    const material = def.props.define({
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex size-5 shrink-0 items-center justify-center rounded-[4px] border border-border bg-secondary-background text-foreground shadow-sm outline-none select-none cursor-pointer'
      ),
    });
    def.rule({
      when: (r) => !r.get(disabled) && (r.get(checked) || r.get(indeterminate)),
      style: tw('border-primary bg-primary text-primary-foreground'),
    });
    def.rule({
      when: (r) => r.get(hovered) && !r.get(pressed) && !r.get(disabled) && !r.get(focusVisible),
      style: tw(COMMAND_HOVER),
    });
    def.rule({ when: (r) => r.get(pressed) && !r.get(disabled), style: tw(COMMAND_PRESS) });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (r) =>
        r.get(material.material) === 'auto' &&
        !r.get(disabled) &&
        !r.get(checked) &&
        !r.get(indeterminate) &&
        !r.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (r) =>
        r.get(material.material) === 'auto' &&
        !r.get(disabled) &&
        !r.get(checked) &&
        !r.get(indeterminate) &&
        r.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({
      when: (r) =>
        r.get(material.material) === 'auto' &&
        !r.get(disabled) &&
        (r.get(checked) || r.get(indeterminate)) &&
        !r.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (r) =>
        r.get(material.material) === 'auto' &&
        !r.get(disabled) &&
        (r.get(checked) || r.get(indeterminate)) &&
        r.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({ when: (r) => r.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({
      when: (r) => r.get(disabled),
      style: tw(COMMAND_BLOCKED, 'border-border bg-muted text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default checkboxRoot;
