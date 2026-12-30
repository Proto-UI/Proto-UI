import type { ObservedStateHandle, State } from '@proto.ui/core';

/** Lines of the pile that look out behind the front card, and how much smaller each card is. */
const PEEL = 12;
const STEP = 0.06;
/** Layout width of the viewport. A narrower screen makes the share of the growth larger. */
const WIDTH = 368;
/** The distance of the viewport from its edge of the screen, and the end of the shadow. */
const BEYOND = 48;
/**
 * The banner of iOS 26.2 (`experiments/apple-glass-reference/controls.md`, "Notification banner"):
 * it comes from beyond the edge as a narrow, blurred card of full height. The width follows the same
 * spring as the place, but later. Both pass their end once and come to rest.
 */
const ENTER = { response: 0.6, damping: 0.68, sizeDelay: 0.09 };
const NARROW = 0.46;
/** Blur beyond the edge, in px. Apple's is about 0.065 of the way that is left. */
const BLUR = 8.5;
/** Cards that make room, spread or close up. They pass their place only a little. */
const MOVE = { response: 0.42, damping: 0.86, sizeDelay: 0 };
const LEAVE = { response: 0.36, damping: 1, sizeDelay: 0 };

export type ToastFacts = Readonly<{
  open: boolean;
  limited: boolean;
  expanded: boolean;
  swiping: boolean;
  /** -1 while the card is not in the pile. */
  index: number;
  /** Way of the cards in front of it, in px. */
  offset: number;
  swipe: number;
  /** The axis of a swipe, and the side to which it dismisses. */
  axis: 'x' | 'y';
  away: 1 | -1;
  /** Away from the edge of the screen: up at the bottom, down at the top. */
  inward: 1 | -1;
  size: number;
  moves: boolean;
  /** The card has just come and is not at rest yet. */
  enters: boolean;
}>;

/** A pull against the way out gives in less and less, as a scroll view does past its end. */
const resist = (way: number, size: number) =>
  size > 0 ? size * (1 - 1 / ((way * 0.55) / size + 1)) : 0;

const PLACE = {
  grow: 0,
  blur: 0,
  offsetX: 0,
  offsetY: 0,
  slideX: 0,
  slideY: 0,
  followX: 0,
  followY: 0,
};

/** Beyond the edge of the screen that the viewport stands at. */
export const outside = (facts: ToastFacts) => ({
  ...PLACE,
  ...ENTER,
  // Only the width: the text lines keep their height.
  grow: facts.moves ? (NARROW - 1) * WIDTH : 0,
  growAcross: (facts.moves ? 0 : undefined) as number | undefined,
  opacity: facts.moves ? 1 : 0,
  blur: facts.moves ? BLUR : 0,
  offsetY: facts.moves ? -facts.inward * BEYOND : 0,
  slideY: facts.moves ? -facts.inward : 0,
});

export type ToastPlace = ReturnType<typeof outside>;

/** Where a card stands or goes. `last` is the place it had while it was open. */
export function toastPlace(facts: ToastFacts, last: ToastPlace): ToastPlace {
  const { index, inward, axis, away, swipe } = facts;
  if (!facts.open) {
    const still = { ...last, followX: 0, followY: 0, opacity: 0 };
    if (!facts.moves) return still;
    // The hand has thrown it, so it goes on that way.
    if (swipe !== 0)
      return axis === 'x'
        ? { ...still, ...LEAVE, opacity: 1, offsetX: away * BEYOND, slideX: away }
        : {
            ...still,
            ...LEAVE,
            opacity: 1,
            offsetY: last.offsetY - swipe + away * BEYOND,
            slideY: away,
          };
    // The front card leaves by the edge. One behind or above it must not cross the others.
    if (last.grow === 0 && last.offsetY === 0) return { ...outside(facts), ...LEAVE };
    return { ...still, ...LEAVE, grow: last.grow - 0.08 * WIDTH };
  }
  const depth = Math.max(0, index);
  const spread = facts.expanded || depth === 0;
  const way = swipe * away >= 0 ? swipe : -away * resist(Math.abs(swipe), facts.size);
  const follow = facts.swiping ? 1 : 0;
  return {
    ...PLACE,
    ...(facts.enters ? ENTER : MOVE),
    grow: spread ? 0 : -Math.min(1, depth * STEP) * WIDTH,
    growAcross: undefined,
    opacity: facts.limited ? 0 : 1,
    offsetX: axis === 'x' ? way : 0,
    offsetY: inward * (spread ? facts.offset : depth * PEEL) + (axis === 'y' ? way : 0),
    followX: axis === 'x' ? follow : 0,
    followY: axis === 'y' ? follow : 0,
  };
}

/** Leads the card with springs, and hands the speed of a swipe over to them. */
export function watchToastPlace(
  states: readonly ObservedStateHandle<any, any>[],
  read: () => ToastFacts,
  move: (values: ToastPlace) => void
) {
  let last: ToastPlace | null = null;
  const sync = () => {
    if (!last) return;
    const facts = read();
    const next = toastPlace(facts, last);
    // The place of the open card stays known until it is open again.
    if (facts.open) last = next;
    move(next);
  };
  for (const state of states)
    state.watch((_run, event) => {
      if (event.type === 'next') sync();
    });
  return {
    sync,
    enter() {
      const facts = read();
      last = outside(facts);
      move(last);
      sync();
    },
  };
}
