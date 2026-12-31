import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type Definition,
  type DerivedHandle,
  type DismissReason,
} from '@proto.ui/core/authoring';
import {
  setupOverlayPresence,
  type OverlayPresence,
  type OverlayTiming,
} from '../behaviors/overlay-presence';
import { POPOVER_CONTEXT, POPOVER_FAMILY, type PopoverOpenFocusReason } from './authoring';

export type { OverlayPresence };
export type PopoverContent = OverlayPresence & {
  open: DerivedHandle<boolean>;
  side: DerivedHandle<'top' | 'right' | 'bottom' | 'left'>;
};
export type PopoverContentDefaults = OverlayTiming & {
  side: 'top' | 'right' | 'bottom' | 'left';
  sideOffset: number;
  /** The arrow towards the trigger. `sideOffset` has to leave room for it. */
  arrow?: {
    arrowWidth: number | DerivedHandle<number>;
    arrowHeight: number | DerivedHandle<number>;
    arrowRadius?: number | DerivedHandle<number>;
    arrowPadding: number;
  };
};

/** The panel of a popover. A library that draws it differently gives its own defaults. */
export function setupPopoverContent(
  def: Definition,
  defaults: PopoverContentDefaults
): PopoverContent {
  def.anatomy.claim(POPOVER_FAMILY, { role: 'content' });
  const props = def.props.define({
    side: {
      type: 'enum',
      options: ['top', 'right', 'bottom', 'left'],
      default: defaults.side,
      empty: 'fallback',
    },
    align: {
      type: 'enum',
      options: ['start', 'center', 'end'],
      default: 'center',
      empty: 'fallback',
    },
    sideOffset: { type: 'number', default: defaults.sideOffset, empty: 'fallback' },
    alignOffset: { type: 'number', default: 0, empty: 'fallback' },
    collisionPadding: { type: 'number', default: 8, empty: 'fallback' },
  });
  const popover = def.context.consumeOptional(POPOVER_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(popover);
    return facts.kind === 'some' && facts.value.open;
  });
  const focusReason = def.derive<PopoverOpenFocusReason>('focusReason', (read) => {
    const facts = read.get(popover);
    return facts.kind === 'some' ? facts.value.focusReason : 'programmatic';
  });
  const wasOpen = def.state.define<boolean>('wasOpen', { initialize: (read) => read.get(open) });
  const hasTitle = def.state.define<boolean>('hasTitle', { initialize: () => false });
  def.expose.state('open', open);

  def.view.overlay({ open, family: POPOVER_FAMILY, trigger: 'trigger' });
  def.view.positioning({
    placement: props.side,
    align: props.align,
    sideOffset: props.sideOffset,
    alignOffset: props.alignOffset,
    collisionPadding: props.collisionPadding,
    avoidCollisions: true,
    strategy: 'fixed',
    ...defaults.arrow,
  });
  const dismiss = def.action<[DismissReason], void>('dismiss', (run, reason) => {
    const roots = run.anatomy.order.partsOf(POPOVER_FAMILY, 'root');
    if (roots.length === 0) return;
    // A focus that went elsewhere does not say which device moved it.
    const source =
      reason === 'escape' ? 'keyboard' : reason === 'outside.press' ? 'pointer' : 'programmatic';
    roots.at(0).call('request', false, reason, source);
  });
  def.view.boundary({
    closeOnEscape: true,
    closeOnOutsidePress: true,
    closeOnFocusOutside: true,
    onDismiss: dismiss,
  });
  def.view.focusScope({ entry: 'first', restore: 'none', reason: focusReason });
  const presence = setupOverlayPresence(def, open, defaults);

  const handBack = def.action('handBack', (run) => {
    const next = run.get(open);
    if (run.get(wasOpen) === next) return;
    run.set(wasOpen, next);
    const roots = run.anatomy.order.partsOf(POPOVER_FAMILY, 'root');
    if (!next && roots.length > 0) roots.at(0).call('returnFocus');
  });
  def.observe(open, handBack);

  // A framework can attach the title before the content. The subscription reports only what follows.
  def.lifecycle.onCreated(
    def.action('seekTitle', (run) => {
      if (run.get(popover).kind === 'none') return;
      run.set(hasTitle, run.anatomy.order.partsOf(POPOVER_FAMILY, 'title').length > 0);
    })
  );
  def.anatomy.subscribeParts(POPOVER_FAMILY, 'title', (run, titles) =>
    run.set(hasTitle, titles.length > 0)
  );
  const label = def.derive<string>('label', (read) => {
    const facts = read.get(popover);
    return read.get(hasTitle) || facts.kind === 'none' ? '' : facts.value.a11yLabel;
  });
  const modal = def.derive<boolean>('modal', () => false);
  const accessible = asAccessible();
  accessible.part(POPOVER_FAMILY, { key: 'content' });
  accessible.role('dialog');
  accessible.name(label);
  accessible.state('modal', modal);
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: POPOVER_FAMILY, role: 'title', key: 'title' },
  });
  accessible.relation('describedBy', {
    target: { kind: 'part', family: POPOVER_FAMILY, role: 'description', key: 'description' },
  });
  def.rule({
    when: (read) => !read.get(open) && !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  const side = def.derive<'top' | 'right' | 'bottom' | 'left'>('side', (read) =>
    read.get(props.side)
  );
  return { ...presence, open, side };
}

export const asPopoverContent: AsHook<PopoverContent> = defineAsHook<PopoverContent>({
  name: 'as-popover-content',
  setup: (def) =>
    setupPopoverContent(def, {
      side: 'bottom',
      sideOffset: 4,
      enterDuration: 300,
      leaveDuration: 200,
    }),
});

const popoverContent = definePrototype({
  name: 'base-popover-content',
  setup() {
    asPopoverContent();
    return (r) =>
      r.el(
        'div',
        {
          style: tw(
            'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto'
          ),
        },
        [r.slot()]
      );
  },
});

export default popoverContent;
