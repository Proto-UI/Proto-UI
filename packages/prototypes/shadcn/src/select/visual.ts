import { tw, type Definition } from '@proto.ui/core/authoring';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { SELECT_VISUAL_04 } from './visual-authoring';

const profiles = [
  [
    'vega',
    'relative isolate z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-md bg-popover/70 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none duration-100 animate-none',
  ],
  [
    'nova',
    'relative isolate z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-lg bg-popover/70 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none duration-100 animate-none',
  ],
  [
    'maia',
    'relative isolate z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-[var(--pui-radius-2xl)] bg-popover/70 text-popover-foreground shadow-2xl ring-1 ring-foreground/5 outline-none duration-100 animate-none',
  ],
  [
    'lyra',
    'relative isolate z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-none bg-popover/70 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none duration-100 animate-none',
  ],
  [
    'mira',
    'relative isolate z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-lg bg-popover/70 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none duration-100 animate-none',
  ],
  [
    'luma',
    'relative isolate z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-[var(--pui-radius-3xl)] bg-popover/70 text-popover-foreground shadow-lg ring-1 outline-none duration-100 animate-none',
  ],
  [
    'sera',
    'relative isolate z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-none bg-popover/70 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none duration-100 animate-none',
  ],
  [
    'rhea',
    'relative isolate z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-[var(--pui-radius-2xl)] bg-popover/70 text-popover-foreground shadow-lg ring-1 outline-none duration-100 animate-none',
  ],
  [
    'new-york-v4',
    'relative z-50 flex flex-col box-border max-h-full overflow-x-hidden overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-md outline-none duration-150',
  ],
] as const;

const directions = [
  ['bottom', 'slide-in-from-top-2', 'translate-y-1'],
  ['top', 'slide-in-from-bottom-2', '-translate-y-1'],
  ['left', 'slide-in-from-right-2', '-translate-x-1'],
  ['right', 'slide-in-from-left-2', 'translate-x-1'],
] as const;

export function setupSelectPaint(def: Definition) {
  const style = setupShadcnProfilePaint04(def, profiles, 'new-york-v4');
  const visual = def.context.consume(SELECT_VISUAL_04);
  const scheme = def.meta.preference('preference.colorScheme');
  const backdrop = def.declareDecoration();
  def.rule({
    target: backdrop,
    when: (read) => read.get(style) !== 'new-york-v4',
    style: tw('absolute inset-0 -z-1 rounded-[inherit] backdrop-filter-[blur(40px)_saturate(1.5)]'),
  });
  def.rule({
    when: (read) => read.get(visual).position === 'popper' && read.get(style) === 'new-york-v4',
    style: tw('min-w-[8rem]'),
  });
  def.rule({
    when: (read) => read.get(visual).position === 'popper' && read.get(style) === 'mira',
    style: tw('min-w-32 w-[var(--proto-ui-anchor-width)]'),
  });
  def.rule({
    when: (read) =>
      read.get(visual).position === 'popper' &&
      read.get(style) !== 'mira' &&
      read.get(style) !== 'new-york-v4',
    style: tw('min-w-36 w-[var(--proto-ui-anchor-width)]'),
  });
  def.rule({
    when: (read) => read.get(visual).position === 'item-aligned',
    style: tw('min-w-0 w-full'),
  });
  def.rule({
    when: (read) =>
      (read.get(style) === 'luma' || read.get(style) === 'rhea') && read.get(scheme) === 'dark',
    style: tw('ring-foreground/10'),
  });
  def.rule({
    when: (read) =>
      (read.get(style) === 'luma' || read.get(style) === 'rhea') && read.get(scheme) !== 'dark',
    style: tw('ring-foreground/5'),
  });
  def.rule({
    when: (read) =>
      read.get(style) === 'new-york-v4' &&
      (read.get(visual).phase === 'entering' || read.get(visual).phase === 'entered'),
    style: tw('animate-in fade-in-0 zoom-in-95'),
  });
  for (let i = 0; i < directions.length; i++) {
    const side = directions[i]![0];
    const animation = directions[i]![1];
    const translation = directions[i]![2];
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(visual).position === 'popper' &&
        read.get(visual).side === side,
      style: tw(animation),
    });
    def.rule({
      when: (read) => read.get(visual).position === 'popper' && read.get(visual).side === side,
      style: tw(translation),
    });
  }
  return backdrop;
}
