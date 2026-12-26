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

/**
 * Leads an open surface to the other side of its anchor. It keeps the distance between the place
 * drawn and the place solved, and a spring takes that distance to zero. Each solve moves the
 * surface by its full step, so it follows its anchor without lag while it glides.
 */
export class PlacementGlide {
  #solved: SolvedPlace | null = null;
  #x: SpringState = { position: 0, velocity: 0 };
  #y: SpringState = { position: 0, velocity: 0 };
  #time = 0;
  #frame: number | null = null;
  #reveal: number | null = null;
  /** A frame has shown the surface, so the next change of side starts from a place that was seen. */
  #shown = false;
  #written: readonly [left: string, top: string] | null = null;

  constructor(readonly surface: HTMLElement) {}

  get positioned(): boolean {
    return this.#written !== null;
  }

  /** 固定定位的锚点平移立即生效，换边弹簧只保留相对锚点的位移。 */
  follow(anchor: { x: number; y: number }, current: () => boolean): void {
    const last = this.#solved;
    const { style } = this.surface;
    const [left, top] = this.#written ?? [];
    if (!last?.boxed || style.left !== left || style.top !== top || !current()) return;
    const dx = anchor.x - last.anchor.x;
    const dy = anchor.y - last.anchor.y;
    if (!dx && !dy) return;
    const x = last.x + dx;
    const y = last.y + dy;
    this.#solved = { ...last, x, y, anchor };
    if (dx) style.setProperty('left', `${x + this.#x.position}px`);
    if (!current()) return;
    if (dy) style.setProperty('top', `${y + this.#y.position}px`);
    if (current()) this.drawn();
  }

  /** Side and alignment that were seen. */
  get placement(): string | undefined {
    return this.#shown ? this.#solved?.placement : undefined;
  }

  /** The place to draw now. Until a frame has shown the surface it is the solved place itself. */
  solve(next: SolvedPlace): { x: number; y: number } {
    const last = this.#solved;
    this.#solved = next;
    if (!next.boxed) this.#hide();
    else if (!this.#shown) this.#awaitFrame();
    if (!this.#shown || !this.#moves()) this.#settle();
    else {
      const now = this.#window!.performance.now();
      if (this.#frame !== null) this.#advance(now);
      if (last && last.placement !== next.placement) {
        const step = (axis: 'x' | 'y') =>
          last[axis] - last.anchor[axis] - (next[axis] - next.anchor[axis]);
        this.#x = { ...this.#x, position: this.#x.position + step('x') };
        this.#y = { ...this.#y, position: this.#y.position + step('y') };
        this.#time = now;
        this.#frame ??= this.#window!.requestAnimationFrame(this.#step);
      }
    }
    return { x: next.x + this.#x.position, y: next.y + this.#y.position };
  }

  /** Tells what the surface holds after a solve, so that a frame never overwrites another writer. */
  drawn(): void {
    this.#written = [this.surface.style.left, this.surface.style.top];
  }

  /** Stops where the surface is drawn. */
  dispose(): void {
    this.#stop();
    this.#hide();
  }

  #stop(): void {
    if (this.#frame !== null) this.#window?.cancelAnimationFrame(this.#frame);
    this.#frame = null;
  }

  #hide(): void {
    if (this.#reveal !== null) this.#window?.cancelAnimationFrame(this.#reveal);
    this.#reveal = null;
    this.#shown = false;
  }

  /** The second callback comes after the first paint. */
  #awaitFrame(): void {
    const win = this.#window;
    if (this.#reveal !== null || typeof win?.requestAnimationFrame !== 'function') return;
    this.#reveal = win.requestAnimationFrame(() => {
      this.#reveal = win.requestAnimationFrame(() => {
        this.#reveal = null;
        this.#shown = true;
      });
    });
  }

  get #window(): Window | null {
    return this.surface.ownerDocument.defaultView;
  }

  #moves(): boolean {
    const win = this.#window;
    return (
      typeof win?.requestAnimationFrame === 'function' &&
      this.surface.ownerDocument.visibilityState !== 'hidden' &&
      win.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true
    );
  }

  #advance(now: number): void {
    const seconds = Math.max(0, now - this.#time) / 1000;
    this.#time = now;
    this.#x = advanceSpring(this.#x, 0, GLIDE, seconds);
    this.#y = advanceSpring(this.#y, 0, GLIDE, seconds);
  }

  #settle(): void {
    this.#stop();
    this.#x = this.#y = { position: 0, velocity: 0 };
  }

  readonly #step = (): void => {
    this.#frame = null;
    const { style } = this.surface;
    const [left, top] = this.#written ?? [];
    if (!this.#solved || style.left !== left || style.top !== top) return this.#settle();
    this.#advance(this.#window!.performance.now());
    if (!this.#moves() || (isAtRest(this.#x, 0, AT_REST) && isAtRest(this.#y, 0, AT_REST)))
      this.#settle();
    else this.#frame = this.#window!.requestAnimationFrame(this.#step);
    style.left = `${this.#solved.x + this.#x.position}px`;
    style.top = `${this.#solved.y + this.#y.position}px`;
    this.drawn();
  };
}
