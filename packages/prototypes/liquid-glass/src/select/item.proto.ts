import {
  definePrototype,
  tw,
  type Prototype,
  type SvgFactories,
  type SvgNode,
} from '@proto.ui/core/authoring';
import { asSelectItem } from '@proto.ui/prototypes-base/select/item/proto';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';
import {
  MENU_INK_FAINT_FINE,
  MENU_INK_FINE,
  MENU_INSET_TICK,
  MENU_INSET_TICK_FINE,
  MENU_ROW,
  MENU_ROW_ACTIVE,
  MENU_ROW_ACTIVE_FINE,
  MENU_ROW_ACTIVE_FINE_STRONG,
  MENU_ROW_FINE,
} from '../overlay-surface';
import type { LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes } from './types';

const MARKS = {
  none: (_svg: SvgFactories): readonly SvgNode[] => [],
  tick: (svg: SvgFactories): readonly SvgNode[] => [svg.path({ d: 'm2.7 8.5 3.5 4 5.9-9' })],
};
/** The menu always reserves a check column. The label remains slotted when selection changes. */
const prototype = definePrototype({
  name: 'liquid-glass-select-item',
  setup(def) {
    const { active: focused, hovered, pressed, selected, focusVisible, disabled } = asSelectItem();
    const mark = def.derive<'none' | 'tick'>('liquidSelectMark', (read) =>
      read.get(selected) ? 'tick' : 'none'
    );
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const marked = def.derive(
      'liquidSelectCurrentRow',
      (r) =>
        !r.get(disabled) &&
        (r.get(pressed) ||
          r.get(focusVisible) ||
          (r.get(focused) && (r.get(hovered) || r.get(profile) === 'fine')))
    );
    def.rule({ when: () => true, style: tw(MENU_ROW, MENU_INSET_TICK) });
    def.rule({
      when: (r) => r.get(profile) === 'fine',
      style: tw(MENU_ROW_FINE, MENU_INSET_TICK_FINE),
    });
    def.rule({ when: (r) => r.get(marked), style: tw(MENU_ROW_ACTIVE) });
    def.rule({
      when: (r) => r.get(profile) === 'fine' && r.get(contrast) === 'no-preference',
      style: tw(MENU_INK_FINE),
    });
    def.rule({
      when: (r) => r.get(profile) === 'fine' && r.get(marked),
      style: tw(MENU_ROW_ACTIVE_FINE_STRONG),
    });
    def.rule({
      when: (r) =>
        r.get(profile) === 'fine' && r.get(marked) && r.get(contrast) === 'no-preference',
      style: tw(MENU_ROW_ACTIVE_FINE),
    });
    def.rule({ when: (r) => r.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({ when: (r) => r.get(disabled), style: tw(COMMAND_DISABLED) });
    def.rule({
      when: (r) =>
        r.get(disabled) && !(r.get(profile) === 'fine' && r.get(contrast) === 'no-preference'),
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (r) =>
        r.get(disabled) && r.get(profile) === 'fine' && r.get(contrast) === 'no-preference',
      style: tw(MENU_INK_FAINT_FINE),
    });
    return (r) =>
      r.el('div', {}, [
        r.el(
          'span',
          { style: tw('pointer-events-none absolute left-[2px] flex size-4 items-center') },
          [
            r.svg.root(
              {
                viewBox: '0 0 16 16',
                'aria-hidden': 'true',
                width: 16,
                height: 16,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.7,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              },
              MARKS[r.get(mark)](r.svg)
            ),
          ]
        ),
        r.slot(),
      ]);
  },
});
export default prototype as Prototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes>;
