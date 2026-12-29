import {
  tw,
  type Definition,
  type Renderer,
  type SvgFactories,
  type SvgNode,
} from '@proto.ui/core/authoring';
import type { CheckboxGroupItemHookResult } from '@proto.ui/prototypes-base/checkbox-group/item/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const GLYPHS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  checked: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'm20 6-11 11-5-5' })],
  mixed: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'M5 12h14' })],
};

const BOX = 'pointer-events-none inline-flex shrink-0 items-center justify-center border';
const CHECKED = 'border-primary bg-primary text-primary-foreground';
const EMPTY = 'border-input bg-transparent dark:bg-input/30 text-foreground';
const FOCUS = 'border-ring ring-ring/50 ring-3';
// Keep the possible token sets static while the inherited scope changes at runtime.
function profileBox(
  def: Definition,
  state: CheckboxGroupItemHookResult,
  name: string,
  shape: string,
  empty: string,
  focus: string
) {
  return def.derive(name, (read) => {
    const focused = read.get(state.focusVisible);
    if (read.get(state.checked) || read.get(state.indeterminate)) {
      return focused ? tw(BOX, shape, CHECKED, focus) : tw(BOX, shape, CHECKED);
    }
    return focused ? tw(BOX, shape, empty, focus) : tw(BOX, shape, empty);
  });
}

// Base owns membership and activation. The box is passive and only paints accepted state.
export function setupCheckboxRow(def: Definition, state: CheckboxGroupItemHookResult) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const glyphSize = def.derive<number>('glyphSize', (read) =>
    read.get(style) === 'new-york-v4' ? 16 : 14
  );
  const glyph = def.derive<'none' | 'checked' | 'mixed'>('glyph', (read) =>
    read.get(state.indeterminate) ? 'mixed' : read.get(state.checked) ? 'checked' : 'none'
  );
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex min-h-6 min-w-0 items-center gap-2 text-sm font-medium leading-5 text-foreground select-none cursor-pointer outline-none'
    ),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('opacity-50 cursor-not-allowed'),
  });
  def.rule({
    when: (read) => read.get(state.readOnly) && !read.get(state.disabled),
    style: tw('cursor-default'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw('forced-colors-focus-outline'),
  });
  const vega = profileBox(
    def,
    state,
    'vega',
    'size-4 rounded-[4px] shadow-xs transition-shadow',
    EMPTY,
    FOCUS
  );
  const nova = profileBox(
    def,
    state,
    'nova',
    'size-4 rounded-[4px] transition-colors',
    EMPTY,
    FOCUS
  );
  const maia = profileBox(
    def,
    state,
    'maia',
    'size-4 rounded-[6px] transition-shadow',
    EMPTY,
    'border-ring ring-ring/50 ring-[3px]'
  );
  const lyra = profileBox(
    def,
    state,
    'lyra',
    'size-4 rounded-none transition-colors',
    EMPTY,
    'border-ring ring-ring/50 ring-1'
  );
  const mira = profileBox(
    def,
    state,
    'mira',
    'size-4 rounded-[4px] transition-shadow',
    EMPTY,
    'border-ring ring-ring/30 ring-2'
  );
  const luma = profileBox(
    def,
    state,
    'luma',
    'size-4 rounded-[5px] transition-shadow',
    'border-transparent bg-input/90 text-foreground',
    'border-ring ring-ring/30 ring-3'
  );
  const sera = profileBox(
    def,
    state,
    'sera',
    'size-4.5 rounded-none transition-shadow',
    'border-input bg-transparent text-foreground',
    'border-ring ring-ring/30 ring-2'
  );
  const box = def.derive('rowBox', (read) => {
    const profile = read.get(style);
    if (profile === 'nova') return read.get(nova);
    if (profile === 'maia') return read.get(maia);
    if (profile === 'lyra') return read.get(lyra);
    if (profile === 'mira') return read.get(mira);
    if (profile === 'luma' || profile === 'rhea') return read.get(luma);
    if (profile === 'sera') return read.get(sera);
    return read.get(vega);
  });
  return (r: Renderer) =>
    r.el('div', {}, [
      r.el('span', { style: r.get(box) }, [
        r.svg.root(
          {
            viewBox: '0 0 24 24',
            width: r.get(glyphSize),
            height: r.get(glyphSize),
            'aria-hidden': 'true',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          },
          GLYPHS[r.get(glyph)](r.svg)
        ),
      ]),
      r.el('span', { style: tw('min-w-0 whitespace-normal break-words') }, [r.slot()]),
    ]);
}
