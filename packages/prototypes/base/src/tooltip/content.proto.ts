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
  setupOverlayPresenceWithInstant,
  type OverlayPresence,
} from '../behaviors/overlay-presence';
import { TOOLTIP_CONTEXT, TOOLTIP_FAMILY } from './authoring';
import type { TooltipSide } from './types';

export type { TooltipContentProps } from './types';

export type TooltipContent = OverlayPresence & {
  open: DerivedHandle<boolean>;
  side: DerivedHandle<TooltipSide>;
};

export type TooltipContentDefaults = {
  side: TooltipSide;
  sideOffset: number;
  enterDuration: number;
  leaveDuration: number;
};

/** The panel of a tooltip. Each library supplies its own defaults and paint. */
export function setupTooltipContent(
  def: Definition,
  defaults: TooltipContentDefaults
): TooltipContent {
  def.anatomy.claim(TOOLTIP_FAMILY, { role: 'content' });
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
    avoidCollisions: { type: 'boolean', default: true, empty: 'fallback' },
    collisionPadding: { type: 'number', default: 0, empty: 'fallback' },
  });
  const context = def.context.consumeOptional(TOOLTIP_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(context);
    return facts.kind === 'some' && facts.value.open;
  });
  const handoff = def.derive<boolean>('handoff', (read) => {
    const facts = read.get(context);
    return facts.kind === 'some' && facts.value.groupHandoff;
  });
  const effectiveOpen = def.derive<boolean>(
    'effectiveOpen',
    (read) => read.get(open) && !read.get(handoff)
  );
  def.expose.state('open', open);

  def.view.overlay({ open: effectiveOpen, family: TOOLTIP_FAMILY, trigger: 'trigger' });
  def.view.positioning({
    placement: props.side,
    align: props.align,
    sideOffset: props.sideOffset,
    alignOffset: props.alignOffset,
    collisionPadding: props.collisionPadding,
    avoidCollisions: props.avoidCollisions,
    strategy: 'fixed',
  });
  const dismiss = def.action<[DismissReason], void>('dismiss', (run, reason) => {
    if (reason !== 'escape') return;
    const roots = run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'root');
    if (roots.length === 0) return;
    roots.at(0).call('__dismissFromEscape');
  });
  def.view.boundary({
    closeOnEscape: true,
    closeOnOutsidePress: false,
    closeOnFocusOutside: false,
    onDismiss: dismiss,
  });
  const presence = setupOverlayPresenceWithInstant(def, effectiveOpen, defaults, handoff);

  const interactionOwner = def.state.define<string>('interactionOwner', {
    initialize: () => '',
  });
  const pointerEnter = def.action('contentPointerEnter', (run) => {
    const facts = run.get(context);
    if (facts.kind === 'none' || facts.value.disabled) return;
    const stored = run.get(interactionOwner);
    const owner = stored !== '' ? stored : run.anatomy.order.idOfSelf(TOOLTIP_FAMILY);
    if (owner === '') return;
    run.set(interactionOwner, owner);
    const roots = run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'root');
    if (roots.length === 0) return;
    roots.at(0).call('__updateContentInteraction', owner, true, 'content.pointerenter');
  });
  const pointerLeave = def.action('contentPointerLeave', (run) => {
    const facts = run.get(context);
    if (facts.kind === 'none' || facts.value.disabled) return;
    const stored = run.get(interactionOwner);
    const owner = stored !== '' ? stored : run.anatomy.order.idOfSelf(TOOLTIP_FAMILY);
    if (owner === '') return;
    run.set(interactionOwner, owner);
    const roots = run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'root');
    if (roots.length === 0) return;
    roots.at(0).call('__updateContentInteraction', owner, false, 'content.pointerleave');
  });
  def.event.on('pointer.enter', pointerEnter);
  def.event.on('pointer.leave', pointerLeave);

  const clearDisabledHover = def.action('clearDisabledHover', (run) => {
    const facts = run.get(context);
    if (facts.kind === 'none' || !facts.value.disabled || !facts.value.contentHovered) return;
    const stored = run.get(interactionOwner);
    const owner = stored !== '' ? stored : run.anatomy.order.idOfSelf(TOOLTIP_FAMILY);
    if (owner === '') return;
    run.set(interactionOwner, owner);
    const roots = run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'root');
    if (roots.length === 0) return;
    roots.at(0).call('__updateContentInteraction', owner, false, 'content.pointerleave');
  });
  def.observe(context, clearDisabledHover);
  def.lifecycle.onCreated(clearDisabledHover);

  const accessible = asAccessible();
  accessible.part(TOOLTIP_FAMILY, { key: 'content' });
  accessible.role('tooltip');
  def.rule({
    when: (read) => !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  const side = def.derive<TooltipSide>('side', (read) => read.get(props.side));
  return { ...presence, open, side };
}

export const asTooltipContent: AsHook<TooltipContent> = defineAsHook<TooltipContent>({
  name: 'as-tooltip-content',
  setup: (def) =>
    setupTooltipContent(def, {
      side: 'top',
      sideOffset: 4,
      enterDuration: 300,
      leaveDuration: 200,
    }),
});

const tooltipContent = definePrototype({
  name: 'base-tooltip-content',
  setup(def) {
    setupTooltipContent(def, {
      side: 'top',
      sideOffset: 4,
      enterDuration: 300,
      leaveDuration: 200,
    });
    def.rule({ when: () => true, style: tw('absolute z-50') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tooltipContent;
