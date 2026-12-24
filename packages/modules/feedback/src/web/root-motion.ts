import { advanceSpring, isAtRest, type Spring, type SpringState } from '@proto.ui/core';

type StyledElement = Element & { style: CSSStyleDeclaration };
type Owned = 'scale' | 'translate';
const AT_REST: SpringState = { position: 1e-4, velocity: 2e-3 };
const validSpring = ({ response, damping }: Spring) =>
  Number.isFinite(response) && response > 0 && Number.isFinite(damping) && damping > 0;
const short = (value: number) => Math.round(value * 1e5) / 1e5;

/**
 * Moves the painted size of one root with a spring. The only writer of the CSS properties `scale`
 * and `translate` on it. The element's own transform and translate stay in effect.
 *
 * A change of target or spring keeps the size and speed of the last drawn frame. The size follows
 * from the time, not from the number of frames. An unusable spring, reduced or unknown motion and
 * a hidden page go to the target at once.
 */
export class RootMotion {
  #root: StyledElement | null = null;
  #target = 1;
  #scale = 1;
  #grow = 0;
  #spring: Spring = { response: 0, damping: 0 };
  #state: SpringState = { position: 1, velocity: 0 };
  #known = false;
  #time = 0;
  #frame: number | null = null;
  readonly #baseline = new Map<Owned, string>();
  readonly #written = new Map<Owned, string>();
  /** The element's own translate, and the translation inside its own transform, in px. */
  #place = { translate: 'none', x: 0, y: 0 };

  attach(root: Element, signal: AbortSignal): void {
    this.#release();
    if (!('style' in root) || !(root as StyledElement).style) return;
    this.#root = root as StyledElement;
    if (this.#known) {
      this.#target = this.#aim();
      this.#settle();
    }
    signal.addEventListener('abort', () => this.#root === root && this.#release(), { once: true });
  }

  /** `grow` is the growth of the longer side in CSS px. It multiplies with `scale`. */
  sync(scale = 1, response: number, damping: number, grow = 0): void {
    const first = !this.#known;
    if (
      !first &&
      Object.is(scale, this.#scale) &&
      Object.is(grow, this.#grow) &&
      response === this.#spring.response &&
      damping === this.#spring.damping
    )
      return;
    this.#known = true;
    this.#scale = scale;
    this.#grow = grow;
    this.#spring = { response, damping };
    if (!this.#root) return;
    const target = (this.#target = this.#aim());
    if (this.#written.has('scale')) this.#readPlace();
    // What the element shows first is no movement.
    if (first || !this.#moves()) return this.#settle();
    if (this.#frame === null && isAtRest(this.#state, target, AT_REST)) return;
    this.#time = this.#window!.performance.now();
    this.#frame ??= this.#window!.requestAnimationFrame(this.#step);
  }

  /** Reads the layout size, which no transform changes, and only while there is growth. */
  #aim(): number {
    let side = 0;
    if (this.#grow !== 0) {
      const { offsetWidth = 0, offsetHeight = 0 } = this.#root as unknown as Partial<HTMLElement>;
      side = Math.max(offsetWidth, offsetHeight);
    }
    const size = this.#scale * (side > 0 ? 1 + this.#grow / side : 1);
    return Number.isFinite(size) && size >= 0 ? size : 1;
  }

  get #window(): Window | null {
    return this.#root?.ownerDocument.defaultView ?? null;
  }

  #moves(): boolean {
    const win = this.#window;
    return (
      validSpring(this.#spring) &&
      typeof win?.requestAnimationFrame === 'function' &&
      this.#root!.ownerDocument.visibilityState !== 'hidden' &&
      win.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true
    );
  }

  readonly #step = (): void => {
    this.#frame = null;
    if (!this.#root) return;
    if (!this.#moves()) return this.#settle();
    const now = this.#window!.performance.now();
    this.#state = advanceSpring(
      this.#state,
      this.#target,
      this.#spring,
      Math.max(0, now - this.#time) / 1000
    );
    this.#time = now;
    if (isAtRest(this.#state, this.#target, AT_REST)) return this.#settle();
    this.#paint();
    if (this.#root) this.#frame = this.#window!.requestAnimationFrame(this.#step);
  };

  #cancel(): void {
    if (this.#frame !== null) this.#window?.cancelAnimationFrame(this.#frame);
    this.#frame = null;
  }

  #settle(): void {
    this.#cancel();
    this.#state = { position: this.#target, velocity: 0 };
    this.#paint();
  }

  #paint(): void {
    const size = Math.max(0, this.#state.position);
    if (size === 1) return this.#restore();
    if (!this.#written.has('scale')) this.#readPlace();
    this.#write('scale', String(short(size)));
    // CSS applies `scale` outside `transform`, so it would also stretch a translation in there.
    const { translate, x, y } = this.#place;
    if (x === 0 && y === 0) return;
    const [ownX = '0px', ownY = '0px'] = translate === 'none' ? [] : translate.split(' ');
    const shift = (own: string, inside: number) => `calc(${own} + ${short((1 - size) * inside)}px)`;
    this.#write('translate', `${shift(ownX, x)} ${shift(ownY, y)}`);
  }

  /** Reads the element's own values while ours are absent. */
  #readPlace(): void {
    const win = this.#window;
    if (!win?.getComputedStyle) return;
    const style = this.#root!.style;
    const ours = this.#written.get('translate');
    if (ours !== undefined) this.#put('translate', this.#baseline.get('translate') ?? '');
    const own = win.getComputedStyle(this.#root!);
    const matrix = /^matrix(3d)?\((.+)\)$/.exec(own.transform ?? '');
    const parts = matrix?.[2]!.split(',').map(Number) ?? [];
    const at = matrix?.[1] ? 12 : 4;
    this.#place = { translate: own.translate || 'none', x: parts[at] ?? 0, y: parts[at + 1] ?? 0 };
    if (ours !== undefined) style.setProperty('translate', ours);
  }

  #put(name: Owned, value: string): void {
    const style = this.#root!.style;
    if (value) style.setProperty(name, value);
    else style.removeProperty(name);
  }

  #write(name: Owned, value: string): void {
    if (!this.#root) return;
    const style = this.#root.style;
    const written = this.#written.get(name);
    // Somebody else set the property: it stays theirs until the next attachment.
    if (written !== undefined && style.getPropertyValue(name) !== written) {
      this.#written.delete(name);
      return this.#release();
    }
    if (written === undefined) this.#baseline.set(name, style.getPropertyValue(name));
    style.setProperty(name, value);
    this.#written.set(name, style.getPropertyValue(name));
  }

  #restore(): void {
    for (const [name, written] of this.#written)
      if (this.#root!.style.getPropertyValue(name) === written)
        this.#put(name, this.#baseline.get(name) ?? '');
    this.#written.clear();
    this.#baseline.clear();
  }

  #release(): void {
    this.#cancel();
    if (this.#root) this.#restore();
    this.#root = null;
  }
}
