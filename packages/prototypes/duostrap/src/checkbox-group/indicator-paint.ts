import {
  tw,
  type Definition,
  type Renderer,
  type SvgFactories,
  type SvgNode,
} from '@proto.ui/core/authoring';
import type { CheckboxGroupItemHookResult } from '@proto.ui/prototypes-base/checkbox-group/item/proto';

const BOX =
  'pointer-events-none inline-flex w-[20px] h-[20px] shrink-0 items-center justify-center rounded-[4px] border shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]';
const SELECTED = 'border-primary bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground';
const EMPTY = 'border-[#ccc] bg-white text-[#333]';
const FOCUS = 'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background';

const GLYPHS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  checked: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M5 12L10 17L19 7' })],
  mixed: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M5 12H19' })],
};

// Base owns membership and activation. The box is passive and only paints accepted state.
export function setupCheckboxRow(def: Definition, state: CheckboxGroupItemHookResult) {
  const glyph = def.derive<'none' | 'checked' | 'mixed'>('glyph', (read) =>
    read.get(state.indeterminate) ? 'mixed' : read.get(state.checked) ? 'checked' : 'none'
  );
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex min-h-[20px] min-w-0 mb-[5px] items-center gap-[5px] font-normal text-[14px] leading-[20px] text-foreground select-none cursor-pointer outline-none'
    ),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('opacity-65 cursor-not-allowed'),
  });
  def.rule({
    when: (read) => read.get(state.readOnly) && !read.get(state.disabled),
    style: tw('cursor-default'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw('forced-colors-focus-outline'),
  });
  return (r: Renderer) =>
    r.el('div', {}, [
      r.el(
        'span',
        {
          style:
            r.get(glyph) === 'none'
              ? r.get(state.focusVisible)
                ? tw(BOX, EMPTY, FOCUS)
                : tw(BOX, EMPTY)
              : r.get(state.focusVisible)
                ? tw(BOX, SELECTED, FOCUS)
                : tw(BOX, SELECTED),
        },
        [
          r.svg.root(
            {
              viewBox: '0 0 24 24',
              width: 16,
              height: 16,
              'aria-hidden': 'true',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            },
            GLYPHS[r.get(glyph)](r.svg)
          ),
        ]
      ),
      r.el('span', { style: tw('min-w-0 whitespace-normal break-words') }, [r.slot()]),
    ]);
}
