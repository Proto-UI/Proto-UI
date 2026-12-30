import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { INPUT_SHELL_PAINT_04 } from '../input-shell/paint-context';
import { PROFILES } from './profiles';

export function inputGrouped(def: Definition) {
  const shell = def.context.consumeOptional(INPUT_SHELL_PAINT_04);
  return def.derive('insideInputShell', (read) => {
    const value = read.get(shell);
    return value.kind === 'some' && value.value.grouped;
  });
}

export function setupSearchInputPaint(
  def: Definition,
  state: {
    disabled: ReadHandle<boolean>;
    focusVisible: ReadHandle<boolean>;
    invalid: ReadHandle<boolean>;
  },
  mode: 'single' | 'multiline' = 'single'
) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const grouped = inputGrouped(def);
  const scheme = def.meta.preference('preference.colorScheme');
  const motion = def.meta.preference('preference.reducedMotion');
  const viewport = def.meta.preference('preference.viewport');
  def.rule({
    when: () => true,
    style: tw('min-w-0 w-full grow text-foreground outline-none placeholder:text-muted-foreground'),
  });
  for (const id of SHADCN_STYLE_IDS) {
    const recipe = PROFILES[id];
    def.rule({
      when: (read) => read.get(style) === id,
      style:
        mode === 'multiline'
          ? tw(recipe.input, 'h-auto min-h-16 py-2 flex-1 resize-y')
          : tw(recipe.input),
    });
    def.rule({
      when: (read) => read.get(style) === id && !read.get(grouped),
      style: tw('border', recipe.shape),
    });
    def.rule({
      when: (read) =>
        read.get(style) === id &&
        !read.get(grouped) &&
        read.get(state.focusVisible) &&
        !read.get(state.invalid),
      style: tw(recipe.focus),
    });
    def.rule({
      when: (read) => read.get(style) === id && read.get(viewport) === 'wide',
      style: tw(id === 'lyra' ? 'text-xs' : id === 'mira' ? 'text-xs leading-relaxed' : 'text-sm'),
    });
  }
  def.rule({
    when: (read) =>
      read.get(style) === 'rhea' && !read.get(grouped) && read.get(motion) !== 'reduce',
    style: tw('duration-200'),
  });
  def.rule({
    when: (read) => read.get(grouped),
    style: tw('rounded-none border-0 bg-transparent shadow-none ring-0'),
  });
  for (const id of ['vega', 'nova', 'lyra', 'mira', 'new-york-v4'] as const) {
    def.rule({
      when: (read) => read.get(style) === id && !read.get(grouped) && read.get(scheme) === 'dark',
      style: tw('bg-input/30'),
    });
  }
  def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('cursor-not-allowed opacity-50'),
  });
}

export function setupSearchContentPaint(def: Definition, open: ReadHandle<boolean>) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const scheme = def.meta.preference('preference.colorScheme');
  const motion = def.meta.preference('preference.reducedMotion');
  const { side } = def.props.define({
    side: {
      type: 'enum',
      empty: 'fallback',
      options: ['top', 'right', 'bottom', 'left'],
      default: 'bottom',
    },
  });
  def.rule({
    when: () => true,
    style: tw(
      'z-50 bg-popover text-popover-foreground w-[var(--proto-ui-anchor-width)] min-w-[calc(var(--proto-ui-anchor-width)+1.75rem)] max-w-[var(--proto-ui-available-width)] overflow-x-hidden overflow-y-auto outline-none'
    ),
  });
  def.rule({ when: (read) => read.get(motion) !== 'reduce', style: tw('duration-100') });
  for (const id of SHADCN_STYLE_IDS) {
    def.rule({
      when: (read) => read.get(style) === id,
      style: tw(
        PROFILES[id].surface,
        id === 'new-york-v4'
          ? 'max-h-[min(24rem,var(--proto-ui-available-height))]'
          : 'max-h-[min(18rem,var(--proto-ui-available-height))]',
        id === 'lyra'
          ? 'scroll-py-1'
          : id === 'luma' || id === 'sera'
            ? 'p-1.5 scroll-py-1.5'
            : 'p-1 scroll-py-1'
      ),
    });
    if (id === 'luma' || id === 'rhea') {
      def.rule({
        when: (read) => read.get(style) === id && read.get(scheme) !== 'dark',
        style: tw('ring-foreground/5'),
      });
      def.rule({
        when: (read) => read.get(style) === id && read.get(scheme) === 'dark',
        style: tw('ring-foreground/10'),
      });
    }
  }
  def.rule({
    when: (read) => read.get(open) && read.get(motion) !== 'reduce',
    style: tw('animate-in fade-in-0 zoom-in-95'),
  });
  def.rule({
    when: (read) => !read.get(open) && read.get(motion) !== 'reduce',
    style: tw('animate-out fade-out-0 zoom-out-95'),
  });
  for (const [placement, token] of [
    ['bottom', 'slide-in-from-top-2'],
    ['top', 'slide-in-from-bottom-2'],
    ['left', 'slide-in-from-right-2'],
    ['right', 'slide-in-from-left-2'],
  ] as const) {
    def.rule({
      when: (read) =>
        read.get(open) && read.get(side) === placement && read.get(motion) !== 'reduce',
      style: tw(token),
    });
  }
  def.rule({
    when: (read) => read.get(motion) === 'reduce',
    style: tw('animate-none transition-none'),
  });
}

export function setupSearchItemPaint(
  def: Definition,
  state: {
    disabled: ReadHandle<boolean>;
    active: ReadHandle<boolean>;
    selected?: ReadHandle<boolean>;
  }
) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  def.rule({
    when: () => true,
    style: tw(
      'relative flex min-w-0 w-full cursor-default select-none items-center outline-none break-words'
    ),
  });
  for (const id of SHADCN_STYLE_IDS) {
    def.rule({ when: (read) => read.get(style) === id, style: tw(PROFILES[id].item) });
  }
  const selected = state.selected;
  if (selected) {
    def.rule({
      when: (read) => read.get(selected) && !read.get(state.active) && !read.get(state.disabled),
      style: tw('font-medium text-foreground'),
    });
    def.rule({
      when: (read) => read.get(selected) && read.get(state.active) && !read.get(state.disabled),
      style: tw('font-medium'),
    });
  }
  def.rule({
    when: (read) => read.get(state.active),
    style: tw('bg-accent text-accent-foreground'),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('pointer-events-none opacity-50'),
  });
}
