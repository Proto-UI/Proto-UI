import { tw, type DefHandle, type State } from '@proto.ui/core';
import {
  SHADCN_STYLE_IDS,
  setupShadcnStyleSelection,
  setupShadcnStyleScope,
  type ShadcnStyleId,
  type ShadcnStyleProps,
} from '../style-scope';

import { MENU_PROFILES } from './menu-recipes';
export { MENU_PROFILES } from './menu-recipes';

export function setupMenuStyle<Props extends ShadcnStyleProps, Exposes = Record<string, unknown>>(
  def: DefHandle<Props, Exposes>,
  fallback: ShadcnStyleId = 'new-york-v4',
  root = false
) {
  if (root) setupShadcnStyleScope(def);
  return setupShadcnStyleSelection(def, fallback);
}

type MenuKind = 'dropdown' | 'context-menu' | 'menubar';
export function setupMenuSurface<Props extends ShadcnStyleProps, Exposes = Record<string, unknown>>(
  def: DefHandle<Props, Exposes>,
  kind: MenuKind
) {
  const style = setupMenuStyle(def, kind === 'dropdown' ? 'nova' : 'new-york-v4');
  // Entry/exit use keyframes. duration-* also sets transition-duration, so
  // explicitly exclude positioning geometry and surface paint from transitions.
  def.feedback.style.use(
    tw(
      'z-50 bg-popover text-popover-foreground max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none transition-none'
    )
  );
  for (const id of SHADCN_STYLE_IDS) {
    const width =
      kind === 'dropdown'
        ? ['maia', 'luma', 'sera'].includes(id)
          ? 'min-w-48'
          : 'min-w-32'
        : kind === 'menubar' && id === 'new-york-v4'
          ? 'min-w-48'
          : MENU_PROFILES[`${id}-width`];
    def.rule({
      when: (w) => w.state(style).eq(id),
      intent: (i) =>
        i.feedback.style.use(
          tw(MENU_PROFILES[`${id}-surface`], width, id === 'new-york-v4' ? '' : 'duration-100')
        ),
    });
    if (id === 'rhea' || id === 'luma' || (id === 'maia' && kind === 'dropdown')) {
      def.rule({
        when: (w) => w.all(w.state(style).eq(id), w.not(w.meta('colorScheme').eq('dark'))),
        intent: (i) => i.feedback.style.use(tw('ring-foreground/5')),
      });
      def.rule({
        when: (w) => w.all(w.state(style).eq(id), w.meta('colorScheme').eq('dark')),
        intent: (i) => i.feedback.style.use(tw('ring-foreground/10')),
      });
    } else if (id === 'maia') {
      def.rule({
        when: (w) => w.state(style).eq(id),
        intent: (i) => i.feedback.style.use(tw('ring-foreground/5')),
      });
    }
  }
  return style;
}

/** Uses the inherited open fact. Collision-resolved side/transform-origin and
 * per-channel native trajectories remain separate Host/Adapter prerequisites. */
export function setupMenuOpenPaint<
  Props extends ShadcnStyleProps & { side?: 'top' | 'right' | 'bottom' | 'left' },
  Exposes = Record<string, unknown>,
>(
  def: DefHandle<Props, Exposes>,
  open: State<boolean>,
  hasSide: boolean,
  options?: { respectReducedMotion?: boolean }
) {
  const cdef = def as unknown as DefHandle<
    ShadcnStyleProps & { side?: 'top' | 'right' | 'bottom' | 'left' }
  >;
  const motionOk = options?.respectReducedMotion === true;
  cdef.rule({
    when: (w) =>
      motionOk
        ? w.all(w.state(open).eq(true), w.not(w.meta('preference.reducedMotion').eq('reduce')))
        : w.state(open).eq(true),
    intent: (i) => i.feedback.style.use(tw('animate-in fade-in-0 zoom-in-95')),
  });
  cdef.rule({
    when: (w) =>
      motionOk
        ? w.all(w.state(open).eq(false), w.not(w.meta('preference.reducedMotion').eq('reduce')))
        : w.state(open).eq(false),
    intent: (i) => i.feedback.style.use(tw('animate-out fade-out-0 zoom-out-95')),
  });
  if (hasSide) {
    for (const [side, token] of [
      ['bottom', 'slide-in-from-top-2'],
      ['top', 'slide-in-from-bottom-2'],
      ['left', 'slide-in-from-right-2'],
      ['right', 'slide-in-from-left-2'],
    ] as const) {
      cdef.rule({
        when: (w) =>
          motionOk
            ? w.all(
                w.state(open).eq(true),
                w.prop('side').eq(side),
                w.not(w.meta('preference.reducedMotion').eq('reduce'))
              )
            : w.all(w.state(open).eq(true), w.prop('side').eq(side)),
        intent: (i) => i.feedback.style.use(tw(token)),
      });
    }
  }
}

type MenuItemStates = {
  disabled: State<boolean>;
  focused: State<boolean>;
  focusVisible: State<boolean>;
  active?: State<boolean>;
  hovered?: State<boolean>;
  pressed?: State<boolean>;
};
export function setupMenuItemPaint<
  Props extends ShadcnStyleProps & { inset?: boolean; variant?: 'default' | 'destructive' },
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>, states: MenuItemStates, kind: MenuKind) {
  const cdef = def as unknown as DefHandle<
    ShadcnStyleProps & { inset?: boolean; variant?: 'default' | 'destructive' }
  >;
  const style = setupMenuStyle(def);
  cdef.props.define({
    inset: { type: 'boolean', empty: 'fallback' },
    variant: { type: 'enum', options: ['default', 'destructive'], empty: 'fallback' },
  });
  cdef.props.setDefaults({ inset: false, variant: 'default' });
  cdef.feedback.style.use(
    tw('relative flex min-w-0 cursor-default select-none items-center outline-none break-words')
  );
  for (const id of SHADCN_STYLE_IDS) {
    // Menubar Sera is text-sm without the Dropdown/Context uppercase recipe.
    const body =
      kind === 'menubar' && id === 'sera'
        ? 'gap-2.5 rounded-none py-2 text-sm'
        : MENU_PROFILES[`${id}-item`];
    const inset = kind === 'menubar' && id === 'lyra' ? 'pl-8' : MENU_PROFILES[`${id}-inset`];
    cdef.rule({
      when: (w) => w.state(style).eq(id),
      intent: (i) => i.feedback.style.use(tw(body, MENU_PROFILES[`${id}-right`])),
    });
    cdef.rule({
      when: (w) => w.all(w.state(style).eq(id), w.prop('inset').eq(false)),
      intent: (i) => i.feedback.style.use(tw(MENU_PROFILES[`${id}-left`])),
    });
    cdef.rule({
      when: (w) => w.all(w.state(style).eq(id), w.prop('inset').eq(true)),
      intent: (i) => i.feedback.style.use(tw(inset)),
    });
  }
  // Menubar item focus must be a pure exposed-state rule. A prop gate or any()
  // stays in the evaluator and writes resolved bg-accent, so
  // rule-expose-state-web never emits data-[focused]:bg-accent.
  // Focused and focus-visible are the same exposed focus fact for this item;
  // native policy refuses the focus: variant and keeps the data- attribute.
  if (kind === 'menubar') {
    cdef.rule({
      when: (w) => w.state(states.focused).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
    });
  } else {
    cdef.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('default'),
          w.any(w.state(states.focused).eq(true), w.state(states.focusVisible).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
    });
  }
  cdef.rule({
    when: (w) => w.prop('variant').eq('destructive'),
    intent: (i) => i.feedback.style.use(tw('text-destructive')),
  });
  cdef.rule({
    when: (w) =>
      w.all(
        w.prop('variant').eq('destructive'),
        w.any(w.state(states.focused).eq(true), w.state(states.focusVisible).eq(true))
      ),
    intent: (i) => i.feedback.style.use(tw('bg-destructive/10 text-destructive')),
  });
  cdef.rule({
    when: (w) =>
      w.all(
        w.prop('variant').eq('destructive'),
        w.any(w.state(states.focused).eq(true), w.state(states.focusVisible).eq(true)),
        w.meta('colorScheme').eq('dark')
      ),
    intent: (i) => i.feedback.style.use(tw('bg-destructive/20')),
  });
  // Pointer navigation reaches active through Base; hovered alone must not
  // retain a second painted row after keyboard focus moves while the pointer
  // remains stationary. Apply active highlight consistently across all
  // Shadcn style profiles while preserving New York's pressed surface tint.
  if (kind === 'dropdown' && states.active && states.pressed) {
    const { active, pressed } = states;
    cdef.rule({
      when: (w) => w.all(w.prop('variant').eq('default'), w.state(active).eq(true)),
      intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
    });
    cdef.rule({
      when: (w) =>
        w.all(
          w.state(style).eq('new-york-v4'),
          w.prop('variant').eq('default'),
          w.state(pressed).eq(true)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-accent/80')),
    });
    cdef.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('destructive'),
          w.any(w.state(active).eq(true), w.state(pressed).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw('bg-destructive/10 text-destructive')),
    });
    cdef.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('destructive'),
          w.meta('colorScheme').eq('dark'),
          w.any(w.state(active).eq(true), w.state(pressed).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw('bg-destructive/20')),
    });
  }
  cdef.rule({
    when: (w) => w.state(states.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
  });
  return style;
}
