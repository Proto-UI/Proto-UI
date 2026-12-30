import type { Prototype } from '@proto.ui/core';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select';
import type { DuostrapSelectTriggerProps, DuostrapSelectTriggerExposes } from './types';
import { useButtonVisual } from './visual-authoring';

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
    const state = asSelectTrigger().stateHandles;
    if (!state)
      throw new Error('[duostrap-select-trigger] Required Base state handles are missing.');
    useButtonVisual({ state });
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
}) as Prototype<DuostrapSelectTriggerProps, DuostrapSelectTriggerExposes>;
