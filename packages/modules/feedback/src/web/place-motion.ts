import { advanceSpring, isAtRest, type Spring, type SpringState } from '@proto.ui/core';

type Point = Readonly<{ x: number; y: number }>;

/** Where a root is painted, from the place that layout gives it, and how sharp it is. */
export type PlaceValues = Readonly<{
  /** In CSS px. */
  offsetX?: number;
  offsetY?: number;
  /** In sizes of the root. */
  slideX?: number;
  slideY?: number;
  /** Above 0 while something moves the root along this axis by hand. */
  followX?: number;
  followY?: number;
  /** Above 0 where layout already has the offset and slide: only the way there is painted. */
  laidOut?: number;
  /** Standard deviation of the blur of the whole root, in CSS px. */
  blur?: number;
  /** Share of its height that the root hides at the side away from its anchor. */
  fold?: number;
}>;

const STILL: SpringState = { position: 0, velocity: 0 };
/** Half a device pixel of a dense screen, in px and px per second. */
const AT_REST: SpringState = { position: 0.15, velocity: 4 };
/** Half a px of a panel as high as a screen, as a share of its height. */
const FOLD_AT_REST: SpringState = { position: 0.0005, velocity: 0.02 };
/** How far back the speed of a hand is taken, in ms. A hand that rests longer has none. */
const MEMORY = 80;
const finite = (value: number | undefined) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

const carry = (state: SpringState, way: number, speed = 0): SpringState => ({
  position: state.position + way,
  velocity: state.velocity + speed,
});

/** One axis. Offset and slide have springs of their own, because a size can change on the way. */
function axis() {
  let offset = STILL;
  let slide = STILL;
  let target = { offset: 0, slide: 0 };
  let trace: { at: number; offset: number; slide: number }[] = [];
  const settle = () => {
    offset = { position: target.offset, velocity: 0 };
    slide = { position: target.slide, velocity: 0 };
  };
  return {
    aim(nextOffset: number, nextSlide: number, follows: boolean, now: number): boolean {
      const changed = nextOffset !== target.offset || nextSlide !== target.slide;
      if (trace.length && !follows) {
        // The hand has let go: the springs carry on with its speed.
        const last = trace[trace.length - 1]!;
        const first = trace.find((sample) => now - sample.at <= MEMORY) ?? last;
        const seconds = (last.at - first.at) / 1000;
        if (now - last.at <= MEMORY && seconds > 0) {
          offset = carry(offset, 0, (last.offset - first.offset) / seconds);
          slide = carry(slide, 0, (last.slide - first.slide) / seconds);
        }
        trace = [];
      }
      if (follows) {
        // The hand moves the root along. What is left of an older way still runs out on its spring.
        offset = carry(offset, nextOffset - target.offset);
        slide = carry(slide, nextSlide - target.slide);
      }
      target = { offset: nextOffset, slide: nextSlide };
      if (follows) {
        if (changed || !trace.length) trace.push({ at: now, ...target });
        if (trace.length > 24) trace.shift();
      }
      return changed;
    },
    advance(spring: Spring, seconds: number): void {
      offset = advanceSpring(offset, target.offset, spring, seconds);
      slide = advanceSpring(slide, target.slide, spring, seconds);
    },
    rests(size: number): boolean {
      const share = size > 0 ? size : 1;
      return (
        isAtRest(offset, target.offset, AT_REST) &&
        isAtRest(slide, target.slide, {
          position: AT_REST.position / share,
          velocity: AT_REST.velocity / share,
        })
      );
    },
    settle,
    speed: (size: number) => offset.velocity + slide.velocity * size,
    moved: (laidOut: boolean) =>
      offset.position !== (laidOut ? target.offset : 0) ||
      slide.position !== (laidOut ? target.slide : 0),
    place: (size: number, laidOut: boolean) =>
      offset.position -
      (laidOut ? target.offset : 0) +
      (slide.position - (laidOut ? target.slide : 0)) * size,
  };
}

/** The painted place of a root: led by springs, or by a hand whose speed the springs take over. */
export function createPlaceMotion() {
  const x = axis();
  const y = axis();
  let blur = STILL;
  let softness = 0;
  let fold = STILL;
  let folded = 0;
  let laidOut = false;
  const settle = () => {
    x.settle();
    y.settle();
  };
  return {
    /** Says whether a target changed. */
    aim(values: PlaceValues, now: number): boolean {
      const { offsetX, offsetY, slideX, slideY, followX, followY } = values;
      const soft = Math.max(0, finite(values.blur));
      const refocused = soft !== softness;
      softness = soft;
      const cut = Math.min(1, Math.max(0, finite(values.fold)));
      const refolded = cut !== folded;
      folded = cut;
      laidOut = finite(values.laidOut) > 0;
      const across = x.aim(finite(offsetX), finite(slideX), finite(followX) > 0, now);
      const down = y.aim(finite(offsetY), finite(slideY), finite(followY) > 0, now);
      return across || down || refocused || refolded;
    },
    /** Without a spring the root goes to its place at once; its blur and fold take their time. */
    advance(spring: Spring | null, seconds: number, soft: Spring): void {
      if (spring) {
        x.advance(spring, seconds);
        y.advance(spring, seconds);
      } else settle();
      blur = advanceSpring(blur, softness, spring ?? soft, seconds);
      fold = advanceSpring(fold, folded, spring ?? soft, seconds);
    },
    rests: (size: { width: number; height: number }) =>
      x.rests(size.width) &&
      y.rests(size.height) &&
      isAtRest(blur, softness, AT_REST) &&
      isAtRest(fold, folded, FOLD_AT_REST),
    /** The place alone goes to its target at once. */
    jump: settle,
    settle(): void {
      settle();
      blur = { position: softness, velocity: 0 };
      fold = { position: folded, velocity: 0 };
    },
    get moved() {
      return x.moved(laidOut) || y.moved(laidOut);
    },
    /** A spring that passes its end does not blur again, and what is left cannot be seen. */
    get blur() {
      return blur.position < 0.05 ? 0 : blur.position;
    },
    get fold() {
      return Math.min(1, Math.max(0, fold.position));
    },
    /** How fast its spring takes the root along the longer side, in px per second. */
    speed: ({ width, height }: { width: number; height: number }): number =>
      width >= height ? x.speed(width) : y.speed(height),
    place: (size: { width: number; height: number }): Point => ({
      x: x.place(size.width, laidOut),
      y: y.place(size.height, laidOut),
    }),
  };
}
