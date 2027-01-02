import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select/trigger/proto';

import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';

/**
 * One Duostrap button-dropdown trigger paint shared by the ordinary
 * Select Trigger and the optional FieldSelectTrigger composition. The custom
 * trigger extends the upstream `.btn` + `.dropdown-toggle` recipe with the
 * caret glyph; it is a design-language extension, not a native select parity
 * claim. Base owns combobox semantics; Field (when composed) owns invalid.
 */
export default definePrototype({
  name: 'duostrap-select-trigger',
  setup(def) {
    const { disabled, hovered, focused, focusVisible, pressed } = asSelectTrigger();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center rounded-[4px] border px-[12px] py-[4px] font-sans text-[14px] font-normal leading-[20px] text-center align-middle select-none cursor-pointer'
      ),
    });
    def.rule({
      when: () => true,
      style: tw(
        'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({ when: () => true, style: tw(duostrapButtonRaised) });
    def.rule({
      when: (r) => !r.get(disabled) && !r.get(pressed) && !r.get(hovered) && !r.get(focused),
      style: tw(duostrapButtonRestFill.default),
    });
    def.rule({
      when: (r) => !r.get(disabled) && !r.get(pressed) && (r.get(hovered) || r.get(focused)),
      style: tw(duostrapButtonInteractiveFill.default),
    });
    def.rule({
      when: (r) => r.get(disabled) || (r.get(pressed) && !r.get(hovered) && !r.get(focused)),
      style: tw(duostrapButtonFlatFill.default),
    });
    def.rule({
      when: (r) => !r.get(disabled) && r.get(pressed) && (r.get(hovered) || r.get(focused)),
      style: tw(duostrapButtonPressedFill.default),
    });
    def.rule({ when: (r) => !r.get(disabled) && r.get(pressed), style: tw(duostrapButtonPressed) });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw(
        'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
      ),
    });
    def.rule({ when: (r) => r.get(disabled), style: tw('opacity-65 cursor-default shadow-none') });
    // The custom Select keeps long labels readable; its historical .btn paint
    // and 2px caret spacing retain the pinned pixel units.
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full justify-between gap-[2px] whitespace-normal text-start'),
    });

    return (renderer) =>
      renderer.el('div', {}, [
        renderer.slot(),
        renderer.el(
          'span',
          {
            style: tw(
              'pointer-events-none inline-flex w-[8px] h-[4px] shrink-0 items-center justify-center text-black'
            ),
          },
          [
            renderer.svg.root(
              {
                viewBox: '0 0 8 4',
                'aria-hidden': 'true',
                width: 8,
                height: 4,
                fill: 'currentColor',
              },
              renderer.svg.path({ d: 'M0 0h8L4 4z' })
            ),
          ]
        ),
      ]);
  },
});
