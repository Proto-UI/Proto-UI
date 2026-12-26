import { advanceSpring, isAtRest, type SpringState } from '@proto.ui/core';

/** Our own choice, not a measured one: no overshoot, so the surface never crosses its anchor. */
const GLIDE = { response: 0.35, damping: 1 };
const AT_REST: SpringState = { position: 0.1, velocity: 4 };

export type SolvedPlace = Readonly<{
  /** Where the surface belongs, in the coordinates of its left and top. */
  x: number;
  y: number;
  /** The anchor in the same coordinates. */
  anchor: Readonly<{ x: number; y: number }>;
  /** Side and alignment. Only a change of these is a jump; everything else follows at once. */
  placement: string;
  /** False while the surface has no box, for example under `display: none`. */
  boxed: boolean;
}>;

export type PlacementGlide = ReturnType<typeof createPlacementGlide>;

/**
 * 每个浮层单独保留相对锚点的弹簧位移。锚点移动时立即跟随，只有换边或对齐变化才滑动。
 * 回调与定位操作共享同一份状态，每次调度都读取浮层当前所属的窗口。
 */
export function createPlacementGlide(surface: HTMLElement) {
  let solved: SolvedPlace | null = null;
  let x: SpringState = { position: 0, velocity: 0 };
  let y: SpringState = { position: 0, velocity: 0 };
  let time = 0;
  let frame: number | null = null;
  let reveal: number | null = null;
  let shown = false;
  let written: readonly [left: string, top: string] | null = null;
  const view = () => surface.ownerDocument.defaultView;

  function drawn() {
    written = [surface.style.left, surface.style.top];
  }

  function stop() {
    if (frame !== null) view()?.cancelAnimationFrame(frame);
    frame = null;
  }

  function hide() {
    if (reveal !== null) view()?.cancelAnimationFrame(reveal);
    reveal = null;
    shown = false;
  }

  // 第二次回调发生在首次绘制之后，届时才能从已显示的位置开始滑动。
  function awaitFrame() {
    const win = view();
    if (reveal !== null || typeof win?.requestAnimationFrame !== 'function') return;
    reveal = win.requestAnimationFrame(() => {
      reveal = win.requestAnimationFrame(() => {
        reveal = null;
        shown = true;
      });
    });
  }

  function moves() {
    const win = view();
    return (
      typeof win?.requestAnimationFrame === 'function' &&
      surface.ownerDocument.visibilityState !== 'hidden' &&
      win.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true
    );
  }

  function advance(now: number) {
    const seconds = Math.max(0, now - time) / 1000;
    time = now;
    x = advanceSpring(x, 0, GLIDE, seconds);
    y = advanceSpring(y, 0, GLIDE, seconds);
  }

  function settle() {
    stop();
    x = y = { position: 0, velocity: 0 };
  }

  // 外部写入接管位置后，后续帧和锚点跟随都不能覆盖它。
  function ownsPosition(style: CSSStyleDeclaration) {
    return style.left === written?.[0] && style.top === written?.[1];
  }

  function step() {
    frame = null;
    const { style } = surface;
    if (!solved || !ownsPosition(style)) return settle();
    advance(view()!.performance.now());
    if (!moves() || (isAtRest(x, 0, AT_REST) && isAtRest(y, 0, AT_REST))) settle();
    else frame = view()!.requestAnimationFrame(step);
    style.left = `${solved.x + x.position}px`;
    style.top = `${solved.y + y.position}px`;
    drawn();
  }

  return {
    surface,
    drawn,
    get positioned() {
      return written !== null;
    },
    get placement() {
      return shown ? solved?.placement : undefined;
    },
    follow(anchor: { x: number; y: number }, current: () => boolean) {
      const last = solved;
      const { style } = surface;
      if (!last?.boxed || !ownsPosition(style) || !current()) return;
      const dx = anchor.x - last.anchor.x;
      const dy = anchor.y - last.anchor.y;
      if (!dx && !dy) return;
      const left = last.x + dx;
      const top = last.y + dy;
      solved = { ...last, x: left, y: top, anchor };
      if (dx) style.setProperty('left', `${left + x.position}px`);
      if (!current()) return;
      if (dy) style.setProperty('top', `${top + y.position}px`);
      if (current()) drawn();
    },
    solve(next: SolvedPlace) {
      const last = solved;
      solved = next;
      if (!next.boxed) hide();
      else if (!shown) awaitFrame();
      if (!shown || !moves()) settle();
      else {
        const now = view()!.performance.now();
        if (frame !== null) advance(now);
        if (last && last.placement !== next.placement) {
          const offset = (axis: 'x' | 'y') =>
            last[axis] - last.anchor[axis] - (next[axis] - next.anchor[axis]);
          x = { ...x, position: x.position + offset('x') };
          y = { ...y, position: y.position + offset('y') };
          time = now;
          frame ??= view()!.requestAnimationFrame(step);
        }
      }
      return { x: next.x + x.position, y: next.y + y.position };
    },
    dispose() {
      stop();
      hide();
    },
  };
}
