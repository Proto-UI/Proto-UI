import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectItem } from '@proto.ui/prototypes-base/select/item/proto';

export default definePrototype({
  name: 'duostrap-select-item',
  setup(def) {
    const { active, selected, focused, focusVisible, disabled } = asSelectItem();
    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 w-full items-center justify-between gap-[8px] px-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-[#333] whitespace-normal wrap-anywhere text-start cursor-pointer select-none outline-none'
      ),
    });
    def.rule({
      when: (r) => !r.get(disabled) && (r.get(selected) || r.get(active) || r.get(focused)),
      style: tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground'),
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw('forced-colors-focus-outline ring-2 ring-ring ring-inset'),
    });
    def.rule({ when: (r) => r.get(disabled), style: tw('text-[#999] cursor-default') });
    // A trailing non-interactive indicator follows logical direction without
    // physical left/right offsets; changing selection retains the slotted label.
    return (renderer) =>
      renderer.el('div', {}, [
        renderer.el('span', { style: tw('min-w-0 flex-1 whitespace-normal wrap-anywhere') }, [
          renderer.slot(),
        ]),
        renderer.el(
          'span',
          {
            style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center'),
          },
          renderer.get(selected)
            ? [
                renderer.svg.root(
                  {
                    viewBox: '0 0 24 24',
                    'aria-hidden': 'true',
                    width: 16,
                    height: 16,
                    fill: 'none',
                    stroke: 'currentColor',
                    strokeWidth: 2,
                    strokeLinecap: 'round',
                    strokeLinejoin: 'round',
                  },
                  renderer.svg.path({ d: 'm20 6-11 11-5-5' })
                ),
              ]
            : []
        ),
      ]);
  },
});
