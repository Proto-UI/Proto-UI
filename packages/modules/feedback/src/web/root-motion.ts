import { TOUCH, advanceSpring, isAtRest, touchBack, touchGive, touchPull } from '@proto.ui/core';
import type { Spring, SpringState } from '@proto.ui/core';
import { TouchLight, readTouchLook, showTouchLight, watchGlassFill } from './touch-light';

type StyledElement = Element & { style: CSSStyleDeclaration };
type Owned = 'scale' | 'translate' | 'color' | 'opacity';
type Point = Readonly<{ x: number; y: number }>;
type Contact = {
  readonly id: number;
  /** Where the press began, and where the pointer is, in viewport px. */
  readonly from: Point;
  at: Point;
  /** Middle of the box at rest, and viewport px per layout px. */
  readonly middle: Point;
  readonly zoom: number;
  /** Whether a touch pulls the root, or pans what is around it. Set by its first move. */
  keeps?: boolean;
  /** Whether the active pointer has left the root box. */
  left?: boolean;
};
const AT_REST: SpringState = { position: 1e-4, velocity: 2e-3 };
/** One step of an 8-bit channel: what is left cannot be seen. */
const FADE_AT_REST: SpringState = { position: 1 / 256, velocity: 0.1 };
const PULL_AT_REST: SpringState = { position: 0.01, velocity: 0.1 };
const STILL: SpringState = { position: 0, velocity: 0 };
const validSpring = ({ response, damping }: Spring) =>
  Number.isFinite(response) && response > 0 && Number.isFinite(damping) && damping > 0;
/** Whether a finger that moves by `way` on this axis would scroll something around the element. */
function pans(element: Element, axis: 'x' | 'y', way: number): boolean {
  const document = element.ownerDocument;
  const page = document.scrollingElement ?? document.documentElement;
  const style = document.defaultView!.getComputedStyle.bind(document.defaultView);
  const overflow = (node: Element) => {
    const css = style(node);
    return axis === 'x' ? css.overflowX : css.overflowY;
  };
  for (
    let node: Element | null = element;
    node;
    node =
      node.assignedSlot ?? node.parentElement ?? ((node.getRootNode() as ShadowRoot).host || null)
  ) {
    // The page scrolls unless the overflow of `html` or `body`, which it takes over, says no.
    const scrolls =
      node === page
        ? ![document.documentElement, document.body].some((part) =>
            /hidden|clip/.test(overflow(part))
          )
        : node !== document.body && /auto|scroll/.test(overflow(node));
    if (!scrolls) continue;
    const room =
      axis === 'x' ? node.scrollWidth - node.clientWidth : node.scrollHeight - node.clientHeight;
    if (room < 1) continue;
    const at = axis === 'x' ? node.scrollLeft : node.scrollTop;
    // A reversed box at 0 does not tell which way its room is. The page must stay scrollable.
    if (at === 0 && /reverse/.test(style(node).flexDirection)) return true;
    // The place runs from 0 to `room`, or from -room to 0 where the content begins at the far side.
    const negative = at < 0 || (axis === 'x' && style(node).direction === 'rtl');
    const before = negative ? room + at : at;
    if (way > 0 ? before >= 1 : room - before >= 1) return true;
  }
  return false;
}
const short = (value: number) => Math.round(value * 1e5) / 1e5;

/**
 * Moves the painted size of one root with a spring, pulls it towards the pointer that holds it and
 * lights it there. The only writer of the CSS properties `scale` and `translate` on it, and of `opacity`
 * while the part fades. The element's own transform and translate stay in effect.
 *
 * A change of target or spring keeps the size and speed of the last drawn frame. The size follows
 * from the time, not from the number of frames. An unusable spring, reduced or unknown motion and
 * a hidden page go to the target at once and do not pull. Reduced motion keeps the fade.
 *
 * It never captures the pointer or activates anything. It keeps the browser from panning only while
 * a held part gives way to a touch along an axis on which nothing around it can scroll that way.
 * The inputs of the part decide when it is held.
 */
export class RootMotion {
  #root: StyledElement | null = null;
  #target = 1;
  #scale = 1;
  #grow = 0;
  #growAcross: number | undefined;
  /** Growth of width and height, as shares of the growth of the longer side. */
  #lean: Point = { x: 1, y: 1 };
  #spring: Spring = { response: 0, damping: 0 };
  #state: SpringState = { position: 1, velocity: 0 };
  /** Opacity of the root. It follows the spring of the size, also with reduced motion. */
  #fade: SpringState = { position: 1, velocity: 0 };
  #opacity = 1;
  readonly #waiting = new Set<() => void>();
  #known = false;
  #lit = false;
  #colors?: MutationObserver;
  #stopLight?: () => void;
  #time = 0;
  #frame: number | null = null;
  #pull = 0;
  /** Whether the part gives way to a finger at all. */
  #pulls = false;
  #light = 0;
  #watches = false;
  #signal: AbortSignal | null = null;
  #contact: Contact | null = null;
  /** What the part asked for after the pointer had left it. */
  #later: (() => void) | null = null;
  #pullX = STILL;
  #pullY = STILL;
  /** Leads the pull back. */
  #back: Spring = TOUCH.pullBack.short;
  readonly #glow = new TouchLight();
  /** Place of the spot in layout px, kept while the light fades. */
  #spot: Point = { x: 0, y: 0 };
  #label = '';
  #colorPriority = '';
  readonly #baseline = new Map<Owned, string>();
  readonly #written = new Map<Owned, string>();
  /** The element's own translate, and the translation inside its own transform, in px. */
  #place = { translate: 'none', x: 0, y: 0 };

  attach(root: Element, signal: AbortSignal): void {
    this.#release();
    if (!('style' in root) || !(root as StyledElement).style) return;
    this.#root = root as StyledElement;
    this.#signal = signal;
    if (this.#watches) this.#watch();
    if (this.#known) {
      this.#target = this.#aim();
      this.#settle();
    }
    const leave = () => {
      if (this.#root !== root) return;
      // The view has gone, which its owner hears by itself.
      this.#waiting.clear();
      this.#release();
    };
    signal.addEventListener('abort', leave, { once: true });
  }

  /**
   * `grow` is the growth of the longer side in CSS px, `growAcross` that of the other one, which
   * else grows in proportion. It multiplies with `scale`. `pull` and `light` are shares from 0 to 1
   * and work while a pointer is down on the root. `opacity` moves with the same spring.
   */
  sync(
    scale = 1,
    response: number,
    damping: number,
    grow = 0,
    pull?: number,
    light?: number,
    opacity = 1,
    growAcross?: number
  ): void {
    if (!this.#watches && (pull !== undefined || light !== undefined)) {
      this.#watches = true;
      if (this.#root) this.#watch();
    }
    // A mouse that leaves the part ends its pressed state. The body stays with the finger until the
    // pointer goes up, as it does under a touch.
    const answers = (pull ?? 0) > 0 || (light ?? 0) > 0;
    if (this.#contact && !answers && (this.#pull > 0 || this.#light > 0) && this.#left()) {
      this.#later = () =>
        this.sync(scale, response, damping, grow, pull, light, opacity, growAcross);
      return;
    }
    this.#later = null;
    const share = (value = 0) => (value > 0 ? Math.min(1, value) : 0);
    this.#pull = share(pull);
    this.#pulls = pull !== undefined;
    this.#touch(share(light));
    const first = !this.#known;
    if (
      !first &&
      Object.is(scale, this.#scale) &&
      Object.is(grow, this.#grow) &&
      Object.is(opacity, this.#opacity) &&
      Object.is(growAcross, this.#growAcross) &&
      response === this.#spring.response &&
      damping === this.#spring.damping
    )
      return;
    this.#known = true;
    this.#scale = scale;
    this.#grow = grow;
    this.#opacity = share(opacity);
    this.#growAcross = growAcross;
    this.#spring = { response, damping };
    if (!this.#root) return;
    const target = (this.#target = this.#aim());
    if (this.#written.has('scale')) this.#readPlace();
    // What the element shows first is no movement.
    if (first || !(this.#moves() || (this.#springs() && this.#fades()))) return this.#settle();
    if (this.#frame === null && isAtRest(this.#state, target, AT_REST) && !this.#fades()) return;
    this.#run();
    this.#time = this.#window!.performance.now();
  }

  /**
   * Calls `done` when the motion asked for so far has come to rest. A host may pass a new target
   * on only with its next view, so the first look comes after two frames. Something that has faded
   * out is at rest, whatever its size does.
   */
  settled(done: () => void): () => void {
    this.#waiting.add(done);
    const look = () => {
      if (this.#waiting.has(done) && (this.#frame === null || this.#gone())) this.#arrive();
    };
    const win = this.#window;
    if (win && this.#root && this.#springs())
      win.requestAnimationFrame(() => win.requestAnimationFrame(look));
    else queueMicrotask(look);
    return () => void this.#waiting.delete(done);
  }

  #arrive(): void {
    const waiting = [...this.#waiting];
    this.#waiting.clear();
    for (const done of waiting) done();
  }

  #fades(): boolean {
    return !isAtRest(this.#fade, this.#opacity, FADE_AT_REST);
  }

  #gone(): boolean {
    return this.#opacity === 0 && this.#fade.position <= FADE_AT_REST.position;
  }

  #run(resetTime = true): void {
    const win = this.#window;
    if (this.#frame !== null || typeof win?.requestAnimationFrame !== 'function') return;
    if (resetTime) this.#time = win.performance.now();
    this.#frame = win.requestAnimationFrame(this.#step);
  }

  #watch(): void {
    const root = this.#root! as unknown as HTMLElement;
    const win = this.#window;
    const signal = this.#signal!;
    if (!win || signal.aborted) return;
    root.addEventListener('touchmove', this.#hold, { passive: false, signal });
    const passive = { capture: true, passive: true, signal };
    root.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0 || event.isPrimary === false || this.#root !== (root as unknown))
          return;
        const box = root.getBoundingClientRect();
        const { width = 0 } = this.#side();
        const zoom = box.width / (width * Math.max(this.#state.position, 0.01)) || 1;
        const from = { x: event.clientX, y: event.clientY };
        this.#contact = {
          id: event.pointerId,
          from,
          at: from,
          middle: {
            x: box.x + box.width / 2 - this.#pullX.position * zoom,
            y: box.y + box.height / 2 - this.#pullY.position * zoom,
          },
          zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1,
        };
        const end = new AbortController();
        const over = () => {
          end.abort();
          if (this.#contact?.id !== event.pointerId) return;
          this.#contact = null;
          this.#touch(this.#light);
          const later = this.#later;
          this.#later = null;
          later?.();
          this.#run();
        };
        const on = { capture: true, passive: true, signal: end.signal };
        signal.addEventListener('abort', over, { once: true, signal: end.signal });
        for (const type of ['pointerup', 'pointercancel'] as const)
          win.addEventListener(type, (last) => last.pointerId === event.pointerId && over(), on);
        const track = (event: Event) => {
          const pointer = event as PointerEvent;
          const contact = this.#contact;
          if (!contact || pointer.pointerId !== contact.id) return;
          if (pointer.type !== 'pointermove') {
            if (pointer.target !== root) return;
            contact.left = pointer.type === 'pointerleave';
          }
          contact.at = { x: pointer.clientX, y: pointer.clientY };
          if (this.#pull > 0 || this.#light > 0) this.#run();
        };
        win.addEventListener('pointermove', track, on);
        // 在原型的目标监听器同步提交释放前记录离界。enter/leave 不穿过 Shadow DOM。
        const tree = root.getRootNode();
        tree.addEventListener('pointerleave', track, on);
        tree.addEventListener('pointerenter', track, on);
        // Elements that lose the focus pass here too, for example when this press takes it.
        // Treat any non-Node blur target (such as window or a Window proxy in happy-dom) as a window blur.
        win.addEventListener(
          'blur',
          (lost) =>
            (lost.target === win || (lost.target != null && !('nodeType' in lost.target))) &&
            over(),
          on
        );
        this.#touch(this.#light);
        if (this.#light > 0) this.#run();
      },
      passive
    );
  }

  /**
   * The first move of a touch decides. A browser that pans cancels the pointer, which ends the pull
   * and the light.
   * This listener has to be there before the touch: browsers settle at its start who may stop them.
   */
  readonly #hold = (event: TouchEvent): void => {
    const contact = this.#contact;
    if (!contact || (this.#pull <= 0 && this.#light <= 0) || !event.cancelable) return;
    if (contact.keeps === undefined) {
      const [touch] = event.touches;
      if (!touch) return;
      const x = touch.clientX - contact.from.x;
      const y = touch.clientY - contact.from.y;
      if (x === 0 && y === 0) return;
      const across = Math.abs(x) > Math.abs(y);
      contact.keeps =
        event.touches.length === 1 &&
        this.#moves() &&
        !pans(this.#root!, across ? 'x' : 'y', across ? x : y);
    }
    if (contact.keeps) event.preventDefault();
  };

  #left(): boolean {
    return this.#contact?.left === true && !(this.#root as Element).matches(':hover');
  }

  /** The light is on while the part asks for it and a pointer is down. */
  #touch(light: number): void {
    this.#light = light;
    const glow = this.#glow;
    if (light > 0 && this.#contact && this.#root) {
      if (this.#lit) return;
      this.#lit = true;
      const { width, height } = this.#side();
      glow.press(light, Math.max(width, height));
    } else if (this.#lit) {
      this.#lit = false;
      glow.release();
    } else return;
    this.#run();
  }

  /** The scheme that CSS gives the root. An open choice follows the preference. */
  #dark(css: CSSStyleDeclaration | undefined): boolean {
    const [scheme, other] = (css?.colorScheme ?? '').replace('only', '').trim().split(/\s+/);
    if (!other && (scheme === 'dark' || scheme === 'light')) return scheme === 'dark';
    return this.#window?.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
  }

  /** Way of the finger from the pressed point, in layout px. */
  #way(): Point {
    const { from, at, zoom } = this.#contact!;
    return { x: (at.x - from.x) / zoom, y: (at.y - from.y) / zoom };
  }

  /** Where the root is led to now. */
  #lead(): Point {
    if (!this.#contact || this.#pull <= 0) return { x: 0, y: 0 };
    const { width, height } = this.#side();
    const give = touchGive(width, height);
    this.#back = touchBack(Math.max(width, height));
    const way = this.#way();
    const { from, middle, zoom } = this.#contact;
    const lead = (d: number, side: number, start: number) =>
      this.#pull * touchPull(d, side, side * this.#target, give, start / zoom);
    return {
      x: lead(way.x, width, from.x - middle.x),
      y: lead(way.y, height, from.y - middle.y),
    };
  }

  #side(): { width: number; height: number } {
    const { offsetWidth = 0, offsetHeight = 0 } = this.#root as unknown as Partial<HTMLElement>;
    return { width: offsetWidth, height: offsetHeight };
  }

  /** Reads the layout size, which no transform changes, and only while there is growth. */
  #aim(): number {
    let side = 0;
    if (this.#grow !== 0) {
      const { width, height } = this.#side();
      side = Math.max(width, height);
      this.#back = touchBack(side);
      // The way back to the laid-out size keeps the shares of the growth.
      const across = ((this.#growAcross ?? NaN) * side) / Math.min(width, height) / this.#grow;
      const other = Number.isFinite(across) ? across : 1;
      this.#lean = width < height ? { x: other, y: 1 } : { x: 1, y: other };
    }
    const size = this.#scale * (side > 0 ? 1 + this.#grow / side : 1);
    return Number.isFinite(size) && size >= 0 ? size : 1;
  }

  get #window(): Window | null {
    return this.#root?.ownerDocument.defaultView ?? null;
  }

  #springs(): boolean {
    return (
      validSpring(this.#spring) &&
      typeof this.#window?.requestAnimationFrame === 'function' &&
      this.#root!.ownerDocument.visibilityState !== 'hidden'
    );
  }

  #moves(): boolean {
    return (
      this.#springs() &&
      this.#window!.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true
    );
  }

  readonly #step = (): void => {
    this.#frame = null;
    if (!this.#root) return;
    const now = this.#window!.performance.now();
    const seconds = Math.max(0, now - this.#time) / 1000;
    this.#time = now;
    if (this.#contact) {
      const way = this.#way();
      this.#glow.reach(Math.hypot(way.x, way.y));
    }
    this.#glow.advance(seconds);
    const lead = this.#moves() ? this.#lead() : null;
    this.#fade =
      this.#springs() && this.#fades()
        ? advanceSpring(this.#fade, this.#opacity, this.#spring, seconds)
        : { position: this.#opacity, velocity: 0 };
    if (this.#gone()) this.#fade = { position: 0, velocity: 0 };
    if (lead) {
      // Size and place of a long shape come back together, calmer than a short one.
      const calm = this.#pulls && this.#grow === 0 && this.#back === TOUCH.pullBack.long;
      const size = calm ? this.#back : this.#spring;
      this.#state = advanceSpring(this.#state, this.#target, size, seconds);
      // Speed stays when the spring changes, so a flick carries on for a moment.
      const spring = this.#contact && this.#pull > 0 ? TOUCH.pullSpring : this.#back;
      this.#pullX = advanceSpring(this.#pullX, lead.x, spring, seconds);
      this.#pullY = advanceSpring(this.#pullY, lead.y, spring, seconds);
    }
    const still =
      !lead ||
      (isAtRest(this.#state, this.#target, AT_REST) &&
        isAtRest(this.#pullX, lead.x, PULL_AT_REST) &&
        isAtRest(this.#pullY, lead.y, PULL_AT_REST));
    if (this.#gone() || (still && !this.#fades())) {
      this.#rest(lead ?? { x: 0, y: 0 });
      this.#arrive();
      if (!this.#glow.moves) return;
    } else if (!lead) {
      this.#state = { position: this.#target, velocity: 0 };
      this.#pullX = this.#pullY = STILL;
      this.#paint();
    } else this.#paint();
    if (this.#root) this.#run(false);
  };

  #rest(lead: Point): void {
    this.#state = { position: this.#target, velocity: 0 };
    this.#fade = { position: this.#opacity, velocity: 0 };
    this.#pullX = { position: lead.x, velocity: 0 };
    this.#pullY = { position: lead.y, velocity: 0 };
    this.#paint();
  }

  #cancel(): void {
    if (this.#frame !== null) this.#window?.cancelAnimationFrame(this.#frame);
    this.#frame = null;
  }

  #settle(): void {
    this.#cancel();
    this.#rest({ x: 0, y: 0 });
    this.#arrive();
    if (this.#glow.moves) this.#run();
  }

  #paint(): void {
    const size = Math.max(0, this.#state.position);
    const pull = { x: this.#pullX.position, y: this.#pullY.position };
    const lit = this.#glow.on;
    // Consume any authored changes before writing the motion's own inline styles.
    const changed = !!this.#colors?.takeRecords().length;
    if (!lit) this.#unlight();
    const fade = Math.min(1, Math.max(0, this.#fade.position));
    if (size === 1 && pull.x === 0 && pull.y === 0 && !lit && fade === 1) return this.#restore();
    if (fade !== 1 || this.#written.has('opacity')) this.#write('opacity', String(short(fade)));
    if (!this.#written.has('scale')) this.#readPlace();
    // The body stretches along the pull and gives way across it. Its area stays the same.
    const { x: wide, y: tall } = this.#lean;
    let across = 1 + (size - 1) * wide;
    let down = 1 + (size - 1) * tall;
    if (pull.x !== 0 || pull.y !== 0) {
      const { width, height } = this.#side();
      const a = 1 + Math.abs(pull.x) / (width * across) || 1;
      const b = 1 + Math.abs(pull.y) / (height * down) || 1;
      across = (across * a) / b;
      down = (down * b) / a;
    }
    this.#write('scale', across === down ? String(short(size)) : `${short(across)} ${short(down)}`);
    // CSS applies `scale` outside `transform`, so it would also stretch a translation in there.
    const { translate, x, y } = this.#place;
    if (x !== 0 || y !== 0 || pull.x !== 0 || pull.y !== 0 || this.#written.has('translate')) {
      const [ownX = '0px', ownY = '0px'] = translate === 'none' ? [] : translate.split(' ');
      const shift = (own: string, by: number) => `calc(${own} + ${short(by)}px)`;
      this.#write(
        'translate',
        `${shift(ownX, (1 - across) * x + pull.x)} ${shift(ownY, (1 - down) * y + pull.y)}`
      );
    }
    if (lit && this.#root) this.#shine(changed);
  }

  #watchLight(): void {
    const root = this.#root!;
    const refresh = () => this.#shine(true);
    const observer = (this.#colors = new MutationObserver(refresh));
    const attributeFilter = ['data-pui-style', 'class', 'style', 'data-theme', 'color-scheme'];
    // The scheme and palette can be inherited, including across a shadow boundary.
    for (
      let node: Element | null = root;
      node;
      node = node.parentElement ?? (node.getRootNode() as ShadowRoot).host
    ) {
      observer.observe(node, { attributeFilter });
    }
    const scheme = this.#window?.matchMedia?.('(prefers-color-scheme: dark)');
    scheme?.addEventListener?.('change', refresh);
    const stop = watchGlassFill(root, { refresh, unlitColor: () => this.#unlitColor() });
    this.#stopLight = () => {
      observer.disconnect();
      this.#colors = undefined;
      scheme?.removeEventListener?.('change', refresh);
      stop();
    };
  }

  #shine(changed: boolean): void {
    if (!this.#stopLight || changed) {
      // Read the cascade without our previous mix. Restore the new mix before the browser paints,
      // even if the click or a theme change arrives after the last animation callback.
      if (!this.#stopLight) this.#watchLight();
      this.#giveBackColor();
      const root = this.#root!;
      this.#colorPriority = root.style.getPropertyPriority('color');
      const css = this.#window?.getComputedStyle?.(root);
      this.#label = css?.color ?? '';
      this.#glow.look = readTouchLook(root, css?.backgroundColor ?? '', this.#dark(css));
    }
    const { width, height } = this.#side();
    const contact = this.#contact;
    if (contact) {
      const { at, middle, zoom } = contact;
      const place = (way: number, side: number) =>
        Math.min(side, Math.max(0, side / 2 + way / zoom || 0));
      // The spot is part of the body. It stays on its place of the material while the body grows.
      this.#spot = { x: place(at.x - middle.x, width), y: place(at.y - middle.y, height) };
    }
    const glow = this.#glow;
    showTouchLight(
      this.#root! as unknown as HTMLElement,
      glow.paint(this.#spot.x, this.#spot.y, Math.min(width, height))
    );
    if (this.#label) {
      const { solid, white } = glow.label;
      this.#write(
        'color',
        `color-mix(in srgb, color-mix(in srgb, ${this.#label}, white ${short(100 * white)}%) ${short(100 * solid)}%, transparent)`
      );
    }
    // Ignore the scale, spot and label just written by this paint.
    this.#colors?.takeRecords();
  }

  #unlight(): void {
    if (!this.#stopLight) return;
    this.#stopLight();
    this.#stopLight = undefined;
    this.#label = '';
    showTouchLight(this.#root! as unknown as HTMLElement, null);
    this.#giveBackColor();
  }

  #suspendColor(): string | undefined {
    const written = this.#written.get('color');
    const style = this.#root!.style;
    if (
      written === undefined ||
      style.getPropertyValue('color') !== written ||
      style.getPropertyPriority('color')
    )
      return;
    const before = this.#baseline.get('color');
    if (before) style.setProperty('color', before, this.#colorPriority);
    else style.removeProperty('color');
    return written;
  }

  #unlitColor(): string | undefined {
    const written = this.#suspendColor();
    if (written === undefined) return;
    try {
      // A theme or class change may precede delivery of the mutation observer.
      return this.#window?.getComputedStyle(this.#root!).color;
    } finally {
      this.#put('color', written);
    }
  }

  #giveBackColor(): void {
    this.#suspendColor();
    this.#written.delete('color');
    this.#baseline.delete('color');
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
    this.#arrive();
    this.#contact = null;
    this.#lit = false;
    this.#glow.clear();
    this.#pullX = this.#pullY = STILL;
    if (this.#root) {
      this.#unlight();
      this.#restore();
    }
    this.#root = null;
    // 离界后卸载时仍需提交延后的输入，避免下次挂载沿用按住时的值。
    this.#later?.();
  }
}
