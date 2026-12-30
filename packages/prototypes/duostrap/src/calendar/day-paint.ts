import { text, tw, type Definition, type Renderer } from '@proto.ui/core/authoring';
import type { AsHookBorrowedStates } from '@proto.ui/core';
import type { CalendarDayContract, CalendarDayProps } from '@proto.ui/prototypes-base/calendar';
import { baseFact, useVisualRules } from '../select/visual-authoring';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonPressed,
} from '../button/paint';

type DayStates = AsHookBorrowedStates<CalendarDayProps, CalendarDayContract['state']>;

// Calendar and DatePicker remain distinct Base owners. Only their passive day
// grammar is shared: condensed table copy and selected .btn-primary paint.
// Duostrap did not ship either modern component; the 30px minimum is
// this extension's 20px line + 8px padding + 2px border, not an upstream calendar.
export function applyDuostrapCalendarDayPaint(def: Definition, state: DayStates) {
  const date = baseFact(def, 'date', state.date);
  def.rule({
    when: () => true,
    style: tw(
      'relative inline-flex min-w-[30px] shrink-0 items-center justify-center rounded-[4px] border px-[5px] py-[4px] text-center text-[14px] font-normal leading-[20px] select-none cursor-pointer'
    ),
  });
  useVisualRules([
    {
      when: (w) => w.state(state.selected).eq(false),
      style: tw('border-transparent text-foreground'),
    },
    {
      when: (w) =>
        w.all(
          w.state(state.selected).eq(false),
          w.state(state.today).eq(false),
          w.any(
            w.state(state.disabled).eq(true),
            w.all(w.state(state.hovered).eq(false), w.state(state.pressed).eq(false))
          )
        ),
      style: tw('bg-transparent'),
    },
    {
      when: (w) =>
        w.all(
          w.state(state.selected).eq(false),
          w.state(state.today).eq(true),
          w.any(
            w.state(state.disabled).eq(true),
            w.all(w.state(state.hovered).eq(false), w.state(state.pressed).eq(false))
          )
        ),
      style: tw('bg-muted border-border font-bold'),
    },
    {
      when: (w) =>
        w.all(
          w.state(state.selected).eq(false),
          w.state(state.disabled).eq(false),
          w.state(state.hovered).eq(true),
          w.state(state.pressed).eq(false)
        ),
      style: tw('bg-secondary'),
    },
    {
      when: (w) =>
        w.all(
          w.state(state.selected).eq(false),
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(true)
        ),
      style: tw('bg-muted', duostrapButtonPressed),
    },
    {
      when: (w) => w.all(w.state(state.selected).eq(true), w.state(state.rangeMiddle).eq(false)),
      style: tw(
        'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]'
      ),
    },
    {
      when: (w) =>
        w.all(
          w.state(state.rangeStart).eq(true),
          w.state(state.rangeEnd).eq(false),
          w.state(state.rangePending).eq(false)
        ),
      style: tw('rounded-none rounded-l-[4px]'),
    },
    {
      when: (w) => w.all(w.state(state.rangeEnd).eq(true), w.state(state.rangeStart).eq(false)),
      style: tw('rounded-none rounded-r-[4px]'),
    },
    {
      when: (w) => w.state(state.rangePending).eq(true),
      style: tw('ring-2 ring-ring'),
    },
    {
      when: (w) =>
        w.all(
          w.all(w.state(state.selected).eq(true), w.state(state.rangeMiddle).eq(false)),
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(false),
          w.state(state.hovered).eq(false),
          w.not(w.state(state.focused).eq(true))
        ),
      style: tw(duostrapButtonRestFill.primary),
    },
    {
      when: (w) =>
        w.all(
          w.all(w.state(state.selected).eq(true), w.state(state.rangeMiddle).eq(false)),
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(false),
          w.any(w.state(state.hovered).eq(true), w.state(state.focused).eq(true))
        ),
      style: tw(duostrapButtonInteractiveFill.primary),
    },
    {
      when: (w) =>
        w.all(
          w.all(w.state(state.selected).eq(true), w.state(state.rangeMiddle).eq(false)),
          w.any(
            w.state(state.disabled).eq(true),
            w.all(
              w.state(state.pressed).eq(true),
              w.state(state.hovered).eq(false),
              w.not(w.state(state.focused).eq(true))
            )
          )
        ),
      style: tw(duostrapButtonFlatFill.primary),
    },
    {
      when: (w) =>
        w.all(
          w.all(w.state(state.selected).eq(true), w.state(state.rangeMiddle).eq(false)),
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(true),
          w.any(w.state(state.hovered).eq(true), w.state(state.focused).eq(true))
        ),
      style: tw(duostrapButtonPressedFill.primary, duostrapButtonPressed),
    },
    {
      when: (w) => w.state(state.rangeMiddle).eq(true),
      style: tw('rounded-none border-transparent bg-accent text-accent-foreground'),
    },
    {
      when: (w) => w.all(w.state(state.outside).eq(true), w.state(state.selected).eq(false)),
      style: tw('text-muted-foreground'),
    },
    {
      when: (w) => w.state(state.disabled).eq(true),
      style: tw('opacity-65 cursor-default shadow-none'),
    },
    {
      when: (w) => w.state(state.focusVisible).eq(true),
      style: tw(
        'z-10 outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
      ),
    },
  ]);

  // Base shows the day of month without its leading zero; the 0.4 renderer
  // reads text through the authoring text operations only.
  const render = (renderer: Renderer) => {
    const value = renderer.get(date);
    if (value === '') return null;
    const length = text.utf16Length(value);
    const tail = text.sliceUtf16(value, length > 2 ? length - 2 : 0, length);
    const label = text.sliceUtf16(tail, 0, 1) === '0' ? text.sliceUtf16(tail, 1, 2) : tail;
    return renderer.el('span', {}, [label]);
  };
  return { render };
}
