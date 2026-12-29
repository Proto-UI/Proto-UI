import {
  tw,
  type Definition,
  type Renderer,
  type SvgFactories,
  type SvgNode,
} from '@proto.ui/core/authoring';
import type { CheckboxGroupItemHookResult } from '@proto.ui/prototypes-base/checkbox-group/item/proto';

import { BRUTALIST_DISABLED_TOKENS, BRUTALIST_FOCUS_TOKENS } from '../style';
const BOX =
  'pointer-events-none inline-flex size-5 shrink-0 items-center justify-center rounded-none border-2 border-border transition-none';
const SELECTED = 'bg-main text-main-foreground';
const EMPTY = 'bg-transparent text-foreground';

const GLYPHS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  checked: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'm20 6-11 11-5-5' })],
  mixed: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M5 12h14' })],
};

// Base owns membership and activation. The box is passive and only paints accepted state.
export function setupCheckboxRow(def: Definition, state: CheckboxGroupItemHookResult) {
  const glyph = def.derive<'none' | 'checked' | 'mixed'>('glyph', (read) =>
    read.get(state.indeterminate) ? 'mixed' : read.get(state.checked) ? 'checked' : 'none'
  );
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex min-h-6 min-w-0 items-center gap-2 font-sans text-sm font-medium leading-5 text-foreground select-none cursor-pointer outline-none transition-none'
    ),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw(BRUTALIST_DISABLED_TOKENS, 'cursor-not-allowed'),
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
                ? tw(BOX, EMPTY, BRUTALIST_FOCUS_TOKENS)
                : tw(BOX, EMPTY)
              : r.get(state.focusVisible)
                ? tw(BOX, SELECTED, BRUTALIST_FOCUS_TOKENS)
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
              strokeWidth: 3,
              strokeLinecap: 'square',
              strokeLinejoin: 'miter',
            },
            GLYPHS[r.get(glyph)](r.svg)
          ),
        ]
      ),
      r.el('span', { style: tw('min-w-0 whitespace-normal break-words') }, [r.slot()]),
    ]);
}
