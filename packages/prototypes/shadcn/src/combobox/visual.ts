import { PROFILES } from './profiles';
import { tw, type DefHandle, type State } from '@proto.ui/core';
import { SHADCN_STYLE_IDS, setupShadcnStyleSelection, type ShadcnStyleProps } from '../style-scope';
import { setupInputShellContainment } from '../input-shell/context';
import { setupMenuOpenPaint } from '../dropdown/visual';

export function setupSearchInputPaint<
  Props extends ShadcnStyleProps & { invalid?: boolean },
  Exposes = Record<string, unknown>,
>(
  def: DefHandle<Props, Exposes>,
  state: { disabled: State<boolean>; focusVisible: State<boolean> }
) {
  const style = setupShadcnStyleSelection(def, 'new-york-v4');
  const grouped = setupInputShellContainment(def);
  const cdef = def as unknown as DefHandle<ShadcnStyleProps & { invalid?: boolean }>;
  def.feedback.style.use(
    tw('min-w-0 w-full grow text-foreground outline-none placeholder:text-muted-foreground')
  );
  for (const id of SHADCN_STYLE_IDS) {
    const recipe = PROFILES[id];
    def.rule({
      when: (w) => w.state(style).eq(id),
      intent: (i) => i.feedback.style.use(tw(recipe.input)),
    });
    def.rule({
      when: (w) => w.all(w.state(style).eq(id), w.state(grouped).eq(false)),
      intent: (i) => i.feedback.style.use(tw('border', recipe.shape)),
    });
    cdef.rule({
      when: (w) =>
        w.all(
          w.state(style).eq(id),
          w.state(grouped).eq(false),
          w.state(state.focusVisible).eq(true),
          w.prop('invalid').eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw(recipe.focus)),
    });
    def.rule({
      when: (w) => w.all(w.state(style).eq(id), w.meta('viewport.width').gte(768)),
      intent: (i) =>
        i.feedback.style.use(
          tw(id === 'lyra' ? 'text-xs' : id === 'mira' ? 'text-xs leading-relaxed' : 'text-sm')
        ),
    });
  }
  def.rule({
    when: (w) =>
      w.all(
        w.state(style).eq('rhea'),
        w.state(grouped).eq(false),
        w.not(w.meta('preference.reducedMotion').eq('reduce'))
      ),
    intent: (i) => i.feedback.style.use(tw('duration-200')),
  });
  def.rule({
    when: (w) => w.state(grouped).eq(true),
    intent: (i) =>
      i.feedback.style.use(tw('rounded-none border-0 bg-transparent shadow-none ring-0')),
  });
  for (const id of ['vega', 'nova', 'lyra', 'mira', 'new-york-v4'] as const) {
    def.rule({
      when: (w) =>
        w.all(w.state(style).eq(id), w.state(grouped).eq(false), w.meta('colorScheme').eq('dark')),
      intent: (i) => i.feedback.style.use(tw('bg-input/30')),
    });
  }
  def.rule({
    when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
    intent: (i) => i.feedback.style.use(tw('transition-none')),
  });
  def.rule({
    when: (w) => w.state(state.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('cursor-not-allowed opacity-50')),
  });
}

export function setupSearchContentPaint<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>, open: State<boolean>) {
  const style = setupShadcnStyleSelection(def, 'new-york-v4');
  def.feedback.style.use(
    tw(
      'z-50 bg-popover text-popover-foreground w-[var(--proto-ui-anchor-width)] min-w-[calc(var(--proto-ui-anchor-width)+1.75rem)] max-w-[var(--proto-ui-available-width)] overflow-x-hidden overflow-y-auto outline-none'
    )
  );
  def.rule({
    when: (w) => w.not(w.meta('preference.reducedMotion').eq('reduce')),
    intent: (i) => i.feedback.style.use(tw('duration-100')),
  });
  for (const id of SHADCN_STYLE_IDS) {
    def.rule({
      when: (w) => w.state(style).eq(id),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            PROFILES[id].surface,
            id === 'new-york-v4'
              ? 'max-h-[min(24rem,var(--proto-ui-available-height))]'
              : 'max-h-[min(18rem,var(--proto-ui-available-height))]',
            id === 'lyra'
              ? 'scroll-py-1'
              : id === 'luma' || id === 'sera'
                ? 'p-1.5 scroll-py-1.5'
                : 'p-1 scroll-py-1'
          )
        ),
    });
    if (id === 'luma' || id === 'rhea') {
      def.rule({
        when: (w) => w.all(w.state(style).eq(id), w.not(w.meta('colorScheme').eq('dark'))),
        intent: (i) => i.feedback.style.use(tw('ring-foreground/5')),
      });
      def.rule({
        when: (w) => w.all(w.state(style).eq(id), w.meta('colorScheme').eq('dark')),
        intent: (i) => i.feedback.style.use(tw('ring-foreground/10')),
      });
    }
  }
  setupMenuOpenPaint(def, open, true, { respectReducedMotion: true });
  def.rule({
    when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
    intent: (i) => i.feedback.style.use(tw('animate-none transition-none')),
  });
}

export function setupSearchItemPaint<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(
  def: DefHandle<Props, Exposes>,
  state: { disabled: State<boolean>; active: State<boolean>; selected?: State<boolean> }
) {
  const style = setupShadcnStyleSelection(def, 'new-york-v4');
  def.feedback.style.use(
    tw(
      'relative flex min-w-0 w-full cursor-default select-none items-center outline-none break-words'
    )
  );
  for (const id of SHADCN_STYLE_IDS) {
    def.rule({
      when: (w) => w.state(style).eq(id),
      intent: (i) => i.feedback.style.use(tw(PROFILES[id].item)),
    });
  }
  if (state.selected) {
    const selectedState = state.selected;
    def.rule({
      when: (w) =>
        w.all(
          w.state(selectedState).eq(true),
          w.state(state.active).eq(false),
          w.state(state.disabled).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('font-medium text-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(selectedState).eq(true),
          w.state(state.active).eq(true),
          w.state(state.disabled).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('font-medium')),
    });
  }
  def.rule({
    when: (w) => w.state(state.active).eq(true),
    intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
  });
  def.rule({
    when: (w) => w.state(state.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
  });
}
