import {
  tw,
  type Definition,
  type Renderer,
  type SvgFactories,
  type SvgNode,
} from '@proto.ui/core/authoring';
import type { CheckboxGroupItemHookResult } from '@proto.ui/prototypes-base/checkbox-group/item/proto';

import {
  CHECKBOX,
  CHECK_MARK,
  MIXED_MARK,
  CHOICE_ON,
  CHOICE_STRONG,
  CHOICE_ON_STRONG,
  CHOICE_DISABLED,
} from '../choice-paint';
import { COMMAND_FOCUS } from '../interactive-surface';

const GLYPHS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  checked: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: CHECK_MARK })],
  mixed: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: MIXED_MARK })],
};

// Base owns membership and activation. The box is passive and only paints accepted state.
export function setupCheckboxRow(def: Definition, state: CheckboxGroupItemHookResult) {
  const contrast = def.meta.preference('preference.contrast');
  const glyph = def.derive<'none' | 'checked' | 'mixed'>('glyph', (read) =>
    read.get(state.indeterminate) ? 'mixed' : read.get(state.checked) ? 'checked' : 'none'
  );
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex min-h-6 min-w-0 items-center gap-1.5 text-sm font-medium leading-5 text-foreground select-none cursor-pointer outline-none'
    ),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw(CHOICE_DISABLED),
  });
  def.rule({
    when: (read) => read.get(state.readOnly) && !read.get(state.disabled),
    style: tw('cursor-default'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw('forced-colors-focus-outline'),
  });
  const box = def.derive('rowBox', (read) => {
    const focused = read.get(state.focusVisible);
    const strong = read.get(contrast) === 'more';
    if (read.get(glyph) !== 'none') {
      if (strong)
        return focused
          ? tw('pointer-events-none', CHECKBOX, CHOICE_ON, CHOICE_ON_STRONG, COMMAND_FOCUS)
          : tw('pointer-events-none', CHECKBOX, CHOICE_ON, CHOICE_ON_STRONG);
      return focused
        ? tw('pointer-events-none', CHECKBOX, CHOICE_ON, COMMAND_FOCUS)
        : tw('pointer-events-none', CHECKBOX, CHOICE_ON);
    }
    if (strong)
      return focused
        ? tw('pointer-events-none', CHECKBOX, CHOICE_STRONG, COMMAND_FOCUS)
        : tw('pointer-events-none', CHECKBOX, CHOICE_STRONG);
    return focused
      ? tw('pointer-events-none', CHECKBOX, COMMAND_FOCUS)
      : tw('pointer-events-none', CHECKBOX);
  });
  return (r: Renderer) =>
    r.el('div', {}, [
      r.el(
        'span',
        {
          style: r.get(box),
        },
        [
          r.svg.root(
            {
              viewBox: '0 0 16 16',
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
