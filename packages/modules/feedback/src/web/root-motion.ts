import { webFolds, webMotionBoxes, webMotionScales } from '@proto.ui/module-base';
import { TOUCH, advanceSpring, isAtRest, touchBack, touchGive, touchPull } from '@proto.ui/core';
import type { Spring, SpringState } from '@proto.ui/core';
import { anchorOf, openAnchorMorph, overlayStyle, type AnchorMorphView } from './anchor-morph-view';
import { createPlaceMotion, type PlaceValues } from './place-motion';
import { createTouchLight, readTouchLook, showTouchLight, watchGlassFill } from './touch-light';

type StyledElement = Element & { style: CSSStyleDeclaration };
type Owned = 'scale' | 'translate' | 'color' | 'opacity' | 'filter' | 'height' | 'margin-top';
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
// iOS 26.5 水平滑块的急停曲线。两条轨道跟随同一速度，阻尼差产生前冲和反向回弹。
const STRETCH: Spring = { response: 0.52, damping: 0.46 };
const STRETCH_DRAG: Spring = { response: 0.51, damping: 0.95 };
const STRETCH_AT_REST: SpringState = { position: 0.001, velocity: 0.02 };
const AT_REST: SpringState = { position: 1e-4, velocity: 2e-3 };
/** One step of an 8-bit channel: what is left cannot be seen. */
const FADE_AT_REST: SpringState = { position: 1 / 256, velocity: 0.1 };
const PULL_AT_REST: SpringState = { position: 0.01, velocity: 0.1 };
const ORIGIN: Point = { x: 0, y: 0 };
const stillAt = (position: number): SpringState => ({ position, velocity: 0 });
const STILL = stillAt(0);
/** Frames until a panel that nobody places opens without coming out of its anchor. */
const WAITS = 12;
/** A busy page starts a morph late rather than in the middle, in seconds. */
const MOST_OWED = 2 / 60;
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
const share = (value = 0) => (value > 0 ? Math.min(1, value) : 0);
const short = (value: number) => Math.round(value * 1e5) / 1e5;
const pulled = new WeakSet<Element>();

/**
 * Moves the painted size of one root with a spring, pulls it towards the pointer that holds it and
 * lights it there. The only writer of the CSS properties `scale` and `translate` on it, of `opacity`
 * while the part fades and of `filter` while it is blurred. The element's own transform and translate stay in effect.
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
  /** 仅标记触点造成的形变，直到回弹结束。光斑可能先于回弹消退。 */
  static isPulled(root: Element): boolean {
    return pulled.has(root);
  }

  // ES2020 对每个原生私有字段生成独立的 WeakMap。将状态留在闭包里，帧内直接读写局部变量。
  readonly #motion = createMotion();

  attach(root: Element, signal: AbortSignal): void {
    return this.#motion.attach(root, signal);
  }

  /**
   * `grow` is the growth of the longer side in CSS px, `growAcross` that of the other one, which
   * else grows in proportion. It multiplies with `scale`. `pull` and `light` are shares from 0 to 1
   * and work while a pointer is down on the root. `opacity` moves with the same spring. `fromAnchor` is
   * 1 while a positioned root stands in the box of its anchor. The offsets and slides move the
   * painted root, on the spring of the place if there is one, and `blur` blurs it. With `laidOut`
   * layout has that place already and only the way there is painted. A new size waits `sizeDelay`
   * seconds before its spring leads there.
   *
   * The order is that of AUTHORING_MOTION_INPUTS: compiled parts pass their inputs by position.
   */
  sync(
    scale = 1,
    response: number,
    damping: number,
    grow = 0,
    pull?: number,
    light?: number,
    opacity = 1,
    growAcross?: number,
    stretch?: number,
    hoverLight?: number,
    fromAnchor?: number,
    offsetX?: number,
    offsetY?: number,
    slideX?: number,
    slideY?: number,
    followX?: number,
    followY?: number,
    sizeDelay?: number,
    blur?: number,
    fold?: number,
    placeResponse?: number,
    placeDamping?: number,
    laidOut?: number
  ): void {
    return this.#motion.sync(
      scale,
      response,
      damping,
      grow,
      pull,
      light,
      opacity,
      growAcross,
      stretch,
      hoverLight,
      fromAnchor,
      { offsetX, offsetY, slideX, slideY, followX, followY, blur, fold, laidOut },
      sizeDelay,
      placeResponse === undefined && placeDamping === undefined
        ? undefined
        : { response: placeResponse ?? NaN, damping: placeDamping ?? NaN }
    );
  }

  /**
   * Calls `done` when the motion asked for so far has come to rest. A host may pass a new target
   * on only with its next view, so the first look comes after two frames. Something that has faded
   * out is at rest, whatever its size does.
   */
  settled(done: () => void): () => void {
    return this.#motion.settled(done);
  }
}

function createMotion() {
  let element: StyledElement | null = null;
  let targetScale = 1;
  let scaleFactor = 1;
  let growth = 0;
  let crossGrowth: number | undefined;
  /** Growth of width and height, as shares of the growth of the longer side. */
  let lean: Point = { x: 1, y: 1 };
  let sizeSpring: Spring = { response: 0, damping: 0 };
  let state: SpringState = stillAt(1);
  /** The size that is kept for that many seconds more, before the spring leads to the new one. */
  let waiting: { size: number; seconds: number } | null = null;
  /** Opacity of the root. It follows the spring of the size, also with reduced motion. */
  let fadeState: SpringState = stillAt(1);
  let targetOpacity = 1;
  const callbacks = new Set<() => void>();
  let known = false;
  let illuminated = 0;
  let hoverStrength: number | undefined;
  let hoverAt: Point | null = null;
  let watchingHover = false;
  let colors: MutationObserver | undefined;
  let stopLight: (() => void) | undefined;
  let time = 0;
  let frame: number | null = null;
  let pullStrength = 0;
  let stretchStrength = 0;
  let stretch = STILL;
  let drag = STILL;
  let travel = 0;
  /** Whether the part gives way to a finger at all. */
  let pulls = false;
  let lightStrength = 0;
  let watches = false;
  let canHoldTouch = false;
  let lifetime: AbortSignal | null = null;
  let activeContact: Contact | null = null;
  /** What the part asked for after the pointer had left it. */
  let deferredSync: (() => void) | null = null;
  let place: ReturnType<typeof createPlaceMotion> | null = null;
  /** The height of a root that is folded now, without its borders. */
  let foldable = 0;
  /** Leads the place where the part gives it a spring of its own. An unusable one leads nowhere. */
  let placeSpring: Spring | undefined;
  /** Up to when its own spring has led the place. */
  let placeTime = 0;
  let pullX = STILL;
  let pullY = STILL;
  /** Leads the pull back. */
  let back: Spring = TOUCH.pullBack.short;
  /** Whether the root stands in the box of its anchor, and the way between both. */
  let inAnchor = false;
  let morph: AnchorMorphView | null = null;
  /** Hides the anchor while the root stands in for it. */
  let veil: ReturnType<typeof overlayStyle> | null = null;
  /** Frames that a morph still waits for its root to be placed. */
  let waits = 0;
  /** Seconds since a morph was asked for that it has not drawn yet. */
  let owed = 0;
  const touchLight = createTouchLight();
  /** Place of the spot in layout px, kept while the light fades. */
  let spot: Point = { x: 0, y: 0 };
  let label = '';
  let colorPriority = '';
  const applied = new Map<Owned, { baseline: string; written: string }>();
  /** The element's own translate, and the translation inside its own transform, in px. */
  let placement = { translate: 'none', x: 0, y: 0 };

  function attach(root: Element, signal: AbortSignal): void {
    release();
    if (!('style' in root) || !(root as StyledElement).style) return;
    element = root as StyledElement;
    lifetime = signal;
    if (watches) watch();
    if (hoverStrength !== undefined) watchHover();
    if (known) {
      targetScale = aim();
      settle();
    }
    const leave = () => {
      if (element !== root) return;
      // The view has gone, which its owner hears by itself.
      callbacks.clear();
      release();
    };
    signal.addEventListener('abort', leave, { once: true });
  }

  function sync(
    scale: number,
    response: number,
    damping: number,
    grow: number,
    pull: number | undefined,
    light: number | undefined,
    opacity: number,
    growAcross?: number,
    stretchInput?: number,
    hoverLight?: number,
    fromAnchor?: number,
    placeValues?: PlaceValues,
    sizeDelay = 0,
    nextPlaceSpring?: Spring
  ): void {
    if ((hoverStrength === undefined) !== (hoverLight === undefined)) {
      // 切换局部光模式时归还旧的文字颜色，并按新模式重新计算光强。
      unlight();
      touchLight.clear();
      illuminated = 0;
      hoverAt = null;
    }
    hoverStrength = hoverLight === undefined ? undefined : share(hoverLight);
    if (element && hoverStrength !== undefined && !watchingHover) watchHover();
    if (!canHoldTouch && (pull !== undefined || light !== undefined)) {
      canHoldTouch = true;
      if (watches && element) watchTouch();
    }
    if (!watches && (canHoldTouch || stretchInput !== undefined || hoverLight !== undefined)) {
      watches = true;
      if (element) watch();
    }
    // A mouse that leaves the part ends its pressed state. The body stays with the finger until the
    // pointer goes up, as it does under a touch.
    const answers = (pull ?? 0) > 0 || (light ?? 0) > 0;
    if (activeContact && !answers && (pullStrength > 0 || lightStrength > 0) && left()) {
      deferredSync = () =>
        sync(
          scale,
          response,
          damping,
          grow,
          pull,
          light,
          opacity,
          growAcross,
          stretchInput,
          hoverLight,
          fromAnchor,
          placeValues,
          sizeDelay,
          nextPlaceSpring
        );
      return;
    }
    deferredSync = null;
    stretchStrength = share(stretchInput);
    if (!stretchStrength) travel = 0;

    pullStrength = share(pull);
    pulls = pull !== undefined;
    updateLight(share(light));
    const first = !known;
    const stands = share(fromAnchor) >= 0.5;
    const turned = !first && stands !== inAnchor;
    inAnchor = stands;
    if (turned && element) {
      if (morph) morph.turn(!stands);
      else if (moves()) {
        waits = WAITS;
        owed = 0;
      }
      run();
    }
    if (!place && placeValues && Object.values(placeValues).some(Number.isFinite))
      place = createPlaceMotion();
    // A hand sets a new place in almost every frame, so the way up to now counts for the old one.
    if (placeSpring && place && moves()) leadPlace(view()!.performance.now());
    const moved = place?.aim(placeValues ?? {}, view()?.performance.now() ?? 0) ?? false;
    const turnedPlace =
      nextPlaceSpring?.response !== placeSpring?.response ||
      nextPlaceSpring?.damping !== placeSpring?.damping;
    if (nextPlaceSpring && !placeSpring) placeTime = view()?.performance.now() ?? 0;
    placeSpring = nextPlaceSpring;
    if (placeSpring && !validSpring(placeSpring)) place?.jump();
    if (
      !first &&
      !moved &&
      !turnedPlace &&
      Object.is(scale, scaleFactor) &&
      Object.is(grow, growth) &&
      Object.is(opacity, targetOpacity) &&
      Object.is(growAcross, crossGrowth) &&
      response === sizeSpring.response &&
      damping === sizeSpring.damping
    )
      return;
    known = true;
    scaleFactor = scale;
    growth = grow;
    targetOpacity = share(opacity);
    crossGrowth = growAcross;
    sizeSpring = { response, damping };
    if (!element) return;
    const before = waiting?.size ?? targetScale;
    const target = targetScale;
    targetScale = aim();
    if (targetScale !== target)
      waiting =
        Number.isFinite(sizeDelay) && sizeDelay > 0 ? { size: before, seconds: sizeDelay } : null;
    if (applied.has('scale')) readPlace();
    // What the element shows first is no movement.
    if (first || !(moves() || (springs() && fades()))) return settle();
    if (frame === null && isAtRest(state, targetScale, AT_REST) && !fades() && placed()) {
      // Something else moved the root to its new place, so there is no way left.
      if (moved) paint();
      return;
    }
    // Layout has moved the root already, so the way back is due in the same frame.
    if (moved && (placeValues?.laidOut ?? 0) > 0) paint();
    run();
    time = view()!.performance.now();
  }

  /** Leads the place on to `now` with its own spring. */
  function leadPlace(now: number): void {
    const own = placeSpring && validSpring(placeSpring) ? placeSpring : null;
    place?.advance(own, Math.max(0, now - placeTime) / 1000, sizeSpring);
    placeTime = now;
  }

  function placed(): boolean {
    return place?.rests(dimensions()) ?? true;
  }

  function settled(done: () => void): () => void {
    callbacks.add(done);
    const look = () => {
      if (callbacks.has(done) && (frame === null || gone())) arrive();
    };
    const win = view();
    if (win && element && springs())
      win.requestAnimationFrame(() => win.requestAnimationFrame(look));
    else queueMicrotask(look);
    return () => void callbacks.delete(done);
  }

  function arrive(): void {
    const waiting = [...callbacks];
    callbacks.clear();
    for (const done of waiting) done();
  }

  function fades(): boolean {
    return !isAtRest(fadeState, targetOpacity, FADE_AT_REST);
  }

  function gone(): boolean {
    return targetOpacity === 0 && fadeState.position <= FADE_AT_REST.position;
  }

  function run(resetTime = true): void {
    const win = view();
    if (frame !== null || typeof win?.requestAnimationFrame !== 'function') return;
    if (resetTime) time = win.performance.now();
    frame = win.requestAnimationFrame(advanceFrame);
  }

  // 悬停只提供绘制坐标。它不建立接触，不捕获指针，也不参与手势仲裁。
  function watchHover(): void {
    const root = element! as unknown as HTMLElement;
    const win = view();
    const signal = lifetime!;
    if (!win || signal.aborted) return;
    watchingHover = true;
    const passive = { passive: true, signal };
    const clear = () => {
      if (!hoverAt || element !== root) return;
      hoverAt = null;
      updateLight(lightStrength);
    };
    const follow = (event: PointerEvent) => {
      if (element !== root || activeContact || !event.isPrimary || event.pointerType === 'touch')
        return;
      if (event.buttons || !hoverStrength) return clear();
      hoverAt = { x: event.clientX, y: event.clientY };
      updateLight(lightStrength);
      run();
    };
    for (const type of ['pointerenter', 'pointermove', 'pointerup'] as const)
      root.addEventListener(type, follow, passive);
    for (const type of ['pointerleave', 'pointercancel'] as const)
      root.addEventListener(type, (event) => event.isPrimary && clear(), passive);
    win.addEventListener('blur', clear, passive);
  }

  function watchTouch(): void {
    const root = element! as unknown as HTMLElement;
    root.addEventListener('touchmove', holdTouch, { passive: false, signal: lifetime! });
  }

  function watch(): void {
    const root = element! as unknown as HTMLElement;
    const win = view();
    const signal = lifetime!;
    if (!win || signal.aborted) return;
    if (canHoldTouch) watchTouch();
    const passive = { capture: true, passive: true, signal };
    root.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0 || event.isPrimary === false || element !== (root as unknown))
          return;
        const box = root.getBoundingClientRect();
        const { width, height } = dimensions();
        const stretchAxis = width >= height ? 'x' : 'y';
        travel = 0;
        const zoom = box.width / (width * Math.max(state.position, 0.01)) || 1;
        const from = { x: event.clientX, y: event.clientY };
        hoverAt = null;
        activeContact = {
          id: event.pointerId,
          from,
          at: from,
          middle: {
            x: box.x + box.width / 2 - pullX.position * zoom,
            y: box.y + box.height / 2 - pullY.position * zoom,
          },
          zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1,
        };
        const end = new AbortController();
        const over = () => {
          end.abort();
          if (activeContact?.id !== event.pointerId) return;
          activeContact = null;
          updateLight(lightStrength);
          const later = deferredSync;
          deferredSync = null;
          later?.();
          run();
        };
        const on = { capture: true, passive: true, signal: end.signal };
        signal.addEventListener('abort', over, { once: true, signal: end.signal });
        for (const type of ['pointerup', 'pointercancel'] as const)
          win.addEventListener(type, (last) => last.pointerId === event.pointerId && over(), on);
        // 边界事件也会更新 contact.at，但只有 pointermove 能推进速度采样。
        let lastMove = from[stretchAxis];
        const track = (event: Event) => {
          const pointer = event as PointerEvent;
          const contact = activeContact;
          if (!contact || pointer.pointerId !== contact.id) return;
          if (pointer.type !== 'pointermove') {
            if (pointer.target !== root) return;
            contact.left = pointer.type === 'pointerleave';
          }
          const at = { x: pointer.clientX, y: pointer.clientY };
          if (pointer.type === 'pointermove') {
            if (stretchStrength) travel += (at[stretchAxis] - lastMove) / contact.zoom;
            lastMove = at[stretchAxis];
          }
          contact.at = at;
          if (pullStrength > 0 || lightStrength > 0 || travel !== 0) run();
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
        updateLight(lightStrength);
        if (lightStrength > 0) run();
      },
      passive
    );
  }

  /**
   * The first move of a touch decides. A browser that pans cancels the pointer, which ends the pull
   * and the light.
   * This listener has to be there before the touch: browsers settle at its start who may stop them.
   */
  const holdTouch = (event: TouchEvent): void => {
    const contact = activeContact;
    if (!contact || (pullStrength <= 0 && lightStrength <= 0) || !event.cancelable) return;
    if (contact.keeps === undefined) {
      const [touch] = event.touches;
      if (!touch) return;
      const x = touch.clientX - contact.from.x;
      const y = touch.clientY - contact.from.y;
      if (x === 0 && y === 0) return;
      const across = Math.abs(x) > Math.abs(y);
      contact.keeps =
        event.touches.length === 1 &&
        moves() &&
        !pans(element!, across ? 'x' : 'y', across ? x : y);
    }
    if (contact.keeps) event.preventDefault();
  };

  function left(): boolean {
    return activeContact?.left === true && !(element as Element).matches(':hover');
  }

  function updateLight(light: number): void {
    lightStrength = light;
    const level = activeContact ? light : hoverAt ? (hoverStrength ?? 0) : 0;
    if (level === illuminated || !element) return;
    illuminated = level;
    if (level > 0) {
      const { width, height } = dimensions();
      // 局部光斑只覆盖指针附近，同高的按钮应有相同的峰值亮度。
      touchLight.press(
        level,
        hoverStrength === undefined ? Math.max(width, height) : Math.min(width, height)
      );
    } else if (hoverStrength !== undefined) touchLight.clear();
    else touchLight.release();
    run();
  }

  /** The scheme that CSS gives the root. An open choice follows the preference. */
  function dark(css: CSSStyleDeclaration | undefined): boolean {
    const [scheme, other] = (css?.colorScheme ?? '').replace('only', '').trim().split(/\s+/);
    if (!other && (scheme === 'dark' || scheme === 'light')) return scheme === 'dark';
    return view()?.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
  }

  /** Way of the finger from the pressed point, in layout px. */
  function direction(): Point {
    const { from, at, zoom } = activeContact!;
    return { x: (at.x - from.x) / zoom, y: (at.y - from.y) / zoom };
  }

  /** Where the root is led to now. */
  function displacement(): Point {
    if (!activeContact || pullStrength <= 0) return { x: 0, y: 0 };
    const { width, height } = dimensions();
    const give = touchGive(width, height);
    back = touchBack(Math.max(width, height));
    const way = direction();
    const { from, middle, zoom } = activeContact;
    const lead = (d: number, side: number, start: number) =>
      pullStrength * touchPull(d, side, side * targetScale, give, start / zoom);
    return {
      x: lead(way.x, width, from.x - middle.x),
      y: lead(way.y, height, from.y - middle.y),
    };
  }

  function dimensions(): { width: number; height: number } {
    const { offsetWidth = 0, offsetHeight = 0 } = element as unknown as Partial<HTMLElement>;
    return { width: offsetWidth, height: offsetHeight };
  }

  /** Reads the layout size, which no transform changes, and only while there is growth. */
  function aim(): number {
    let side = 0;
    if (growth !== 0) {
      const { width, height } = dimensions();
      side = Math.max(width, height);
      back = touchBack(side);
      // The way back to the laid-out size keeps the shares of the growth.
      const across = ((crossGrowth ?? NaN) * side) / Math.min(width, height) / growth;
      const other = Number.isFinite(across) ? across : 1;
      lean = width < height ? { x: other, y: 1 } : { x: 1, y: other };
    }
    const size = scaleFactor * (side > 0 ? 1 + growth / side : 1);
    return Number.isFinite(size) && size >= 0 ? size : 1;
  }

  function view(): Window | null {
    return element?.ownerDocument.defaultView ?? null;
  }

  function springs(): boolean {
    return (
      validSpring(sizeSpring) &&
      typeof view()?.requestAnimationFrame === 'function' &&
      element!.ownerDocument.visibilityState !== 'hidden'
    );
  }

  function moves(): boolean {
    return (
      springs() && view()!.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true
    );
  }

  const advanceFrame = (): void => {
    frame = null;
    if (!element) return;
    const now = view()!.performance.now();
    const seconds = Math.max(0, now - time) / 1000;
    time = now;
    if (activeContact) {
      const way = direction();
      touchLight.reach(Math.hypot(way.x, way.y));
    }
    touchLight.advance(seconds);
    if ((morph || waits > 0) && morphs(seconds)) return void run(false);
    const lead = moves() ? displacement() : null;
    // 同一帧的位移合并估速。下一帧没有移动时目标自动归零，按住不动也能回弹。
    if (travel !== 0 || stretch !== STILL) {
      const velocity = activeContact ? travel / Math.max(seconds, 1 / 120) : 0;
      travel = 0;
      const target = stretchStrength * 0.5 * Math.tanh(velocity / 865);
      if (lead) {
        stretch = advanceSpring(stretch, target, STRETCH, seconds);
        drag = advanceSpring(drag, target * 0.95, STRETCH_DRAG, seconds);
      }
      if (
        !lead ||
        (!target && isAtRest(stretch, 0, STRETCH_AT_REST) && isAtRest(drag, 0, STRETCH_AT_REST))
      )
        stretch = drag = STILL;
    }
    fadeState =
      springs() && fades()
        ? advanceSpring(fadeState, targetOpacity, sizeSpring, seconds)
        : stillAt(targetOpacity);
    if (gone()) fadeState = STILL;
    if (lead) {
      // Size and place of a long shape come back together, calmer than a short one.
      const calm = pulls && growth === 0 && back === TOUCH.pullBack.long;
      const size = calm ? back : sizeSpring;
      const held = waiting ? Math.min(waiting.seconds, seconds) : 0;
      if (waiting) {
        state = advanceSpring(state, waiting.size, size, held);
        waiting.seconds -= held;
        if (waiting.seconds <= 0) waiting = null;
      }
      state = advanceSpring(state, targetScale, size, seconds - held);
      // Speed stays when the spring changes, so a flick carries on for a moment.
      const spring = activeContact && pullStrength > 0 ? TOUCH.pullSpring : back;
      if (placeSpring) leadPlace(now);
      else place?.advance(sizeSpring, seconds, sizeSpring);
      pullX = advanceSpring(pullX, lead.x, spring, seconds);
      pullY = advanceSpring(pullY, lead.y, spring, seconds);
    }
    const still =
      !lead ||
      (stretch === STILL &&
        !waiting &&
        isAtRest(state, targetScale, AT_REST) &&
        placed() &&
        isAtRest(pullX, lead.x, PULL_AT_REST) &&
        isAtRest(pullY, lead.y, PULL_AT_REST));
    if (gone() || (still && !fades())) {
      rest(lead ?? { x: 0, y: 0 });
      arrive();
      if (!touchLight.moves) return;
    } else if (!lead) {
      waiting = null;
      state = stillAt(targetScale);
      place?.settle();
      pullX = pullY = STILL;
      paint();
    } else paint();
    if (element) run(false);
  };

  /** Draws the root on its way out of its anchor or back. Says whether that goes on. */
  function morphs(seconds: number): boolean {
    if (!morph) {
      waits--;
      owed += seconds;
      const root = element! as unknown as HTMLElement;
      // The first frames can belong to the layout, and a closed panel has nothing to show.
      if (!root.offsetWidth || view()!.getComputedStyle(root).visibility === 'hidden')
        return waits > 0;
      waits = 0;
      const anchor = anchorOf(root);
      if (!anchor || !moves()) return false;
      veil ??= overlayStyle(anchor);
      morph = openAnchorMorph(root, anchor, veil, !inAnchor);
      // The morph has the opacity of the content. Below it, the root itself is there.
      fadeState = stillAt(1);
      state = stillAt(targetScale);
      paint();
      // The first picture is already on the way. Setting up the drawing is no part of the way.
      morph.advance(sizeSpring, Math.min(owed, MOST_OWED));
      time = view()!.performance.now();
      return true;
    }
    if (moves() && !morph.advance(sizeSpring, seconds)) return true;
    endMorph();
    state = stillAt(targetScale);
    fadeState = stillAt(targetOpacity);
    return false;
  }

  function endMorph(): void {
    waits = 0;
    morph?.release();
    morph = null;
    if (inAnchor || !element) unveil();
    else veil?.set({ opacity: '0' });
  }

  function unveil(): void {
    veil?.release();
    veil = null;
  }

  function rest(lead: Point): void {
    travel = 0;
    stretch = drag = STILL;
    waiting = null;
    state = stillAt(targetScale);
    fadeState = stillAt(targetOpacity);
    place?.settle();
    pullX = stillAt(lead.x);
    pullY = stillAt(lead.y);
    paint();
  }

  function cancel(): void {
    if (frame !== null) view()?.cancelAnimationFrame(frame);
    frame = null;
  }

  function settle(): void {
    cancel();
    endMorph();
    rest({ x: 0, y: 0 });
    arrive();
    if (touchLight.moves) run();
  }

  function paint(): void {
    const size = Math.max(0, state.position);
    const dx = pullX.position;
    const dy = pullY.position;
    const away = place?.moved ? place.place(dimensions()) : ORIGIN;
    const blur = place?.blur ?? 0;
    // What has faded out is measured anew when it comes back.
    const fold = place && fadeState.position > 0 && moves() ? place.fold : 0;
    const lit = touchLight.on;
    // Consume any authored changes before writing the motion's own inline styles.
    const changed = !!colors?.takeRecords().length;
    if (!lit) unlight();
    const fade = Math.min(1, Math.max(0, fadeState.position));
    if (
      size === 1 &&
      dx === 0 &&
      dy === 0 &&
      away === ORIGIN &&
      stretch === STILL &&
      !lit &&
      fade === 1 &&
      blur === 0 &&
      fold === 0
    )
      return restore();
    if (fade !== 1 || applied.has('opacity')) write('opacity', String(short(fade)));
    if (blur) write('filter', `blur(${short(blur)}px)`);
    else giveBack('filter');
    foldTo(fold);
    if (!applied.has('scale')) readPlace();
    // The body stretches along the pull and gives way across it. Its area stays the same.
    const { x: wide, y: tall } = lean;
    let across = 1 + (size - 1) * wide;
    let down = 1 + (size - 1) * tall;
    if (dx !== 0 || dy !== 0) {
      const { width, height } = dimensions();
      const a = 1 + Math.abs(dx) / (width * across) || 1;
      const b = 1 + Math.abs(dy) / (height * down) || 1;
      across = (across * a) / b;
      down = (down * b) / a;
    }
    if (stretch !== STILL) {
      // 用对数宽度表示形变。向右拉宽、向上拉高，反向运动互为倒数，连续换向也有界。
      const ratio = Math.exp(Math.max(-0.18, Math.min(0.18, stretch.position - drag.position)));
      across *= ratio;
      down /= ratio;
    }
    write('scale', across === down ? String(short(size)) : `${short(across)} ${short(down)}`);
    // CSS applies `scale` outside `transform`, so it would also stretch a translation in there.
    const { translate, x, y } = placement;
    if (x !== 0 || y !== 0 || dx !== 0 || dy !== 0 || away !== ORIGIN || applied.has('translate')) {
      const [ownX = '0px', ownY = '0px'] = translate === 'none' ? [] : translate.split(' ');
      const shift = (own: string, by: number) => `calc(${own} + ${short(by)}px)`;
      write(
        'translate',
        `${shift(ownX, (1 - across) * x + dx + away.x)} ${shift(ownY, (1 - down) * y + dy + away.y)}`
      );
    }
    if (element) webMotionBoxes.set(element, { across, down, x: dx + away.x, y: dy + away.y });
    if (
      element &&
      placement.translate === 'none' &&
      ((activeContact && pullStrength > 0) || dx !== 0 || dy !== 0)
    )
      pulled.add(element);
    if (lit && element) shine(changed);
  }

  function watchLight(): void {
    const root = element!;
    const refresh = () => shine(true);
    const observer = (colors = new MutationObserver(refresh));
    const attributeFilter = ['data-pui-style', 'class', 'style', 'data-theme', 'color-scheme'];
    // The scheme and palette can be inherited, including across a shadow boundary.
    for (
      let node: Element | null = root;
      node;
      node = node.parentElement ?? (node.getRootNode() as ShadowRoot).host
    ) {
      observer.observe(node, { attributeFilter });
    }
    const scheme = view()?.matchMedia?.('(prefers-color-scheme: dark)');
    scheme?.addEventListener?.('change', refresh);
    const stop = watchGlassFill(root, { refresh, unlitColor });
    stopLight = () => {
      observer.disconnect();
      colors = undefined;
      scheme?.removeEventListener?.('change', refresh);
      stop();
    };
  }

  function shine(changed: boolean): void {
    if (!stopLight || changed) {
      // Read the cascade without our previous mix. Restore the new mix before the browser paints,
      // even if the click or a theme change arrives after the last animation callback.
      if (!stopLight) watchLight();
      giveBackColor();
      const root = element!;
      colorPriority = root.style.getPropertyPriority('color');
      const css = view()?.getComputedStyle?.(root);
      label = css?.color ?? '';
      const look = readTouchLook(root, css?.backgroundColor ?? '', dark(css));
      touchLight.look = hoverStrength === undefined ? look : { ...look, even: 0, filled: false };
    }
    const { width, height } = dimensions();
    const contact = activeContact;
    if (contact) {
      const { at, middle, zoom } = contact;
      const place = (way: number, side: number) =>
        Math.min(side, Math.max(0, side / 2 + way / zoom || 0));
      // The spot is part of the body. It stays on its place of the material while the body grows.
      spot = { x: place(at.x - middle.x, width), y: place(at.y - middle.y, height) };
    } else if (hoverAt) {
      const box = element!.getBoundingClientRect();
      spot = {
        x: (hoverAt.x - box.x) * (width / box.width || 1),
        y: (hoverAt.y - box.y) * (height / box.height || 1),
      };
    }
    showTouchLight(
      element! as unknown as HTMLElement,
      touchLight.paint(spot.x, spot.y, Math.min(width, height))
    );
    if (label && hoverStrength === undefined) {
      const { solid, white } = touchLight.label;
      write(
        'color',
        `color-mix(in srgb, color-mix(in srgb, ${label}, white ${short(100 * white)}%) ${short(100 * solid)}%, transparent)`
      );
    }
    // Ignore the scale, spot and label just written by this paint.
    colors?.takeRecords();
  }

  function unlight(): void {
    if (!stopLight) return;
    stopLight();
    stopLight = undefined;
    label = '';
    showTouchLight(element! as unknown as HTMLElement, null);
    giveBackColor();
  }

  function suspendColor(): string | undefined {
    const claim = applied.get('color');
    const style = element!.style;
    if (
      !claim ||
      style.getPropertyValue('color') !== claim.written ||
      style.getPropertyPriority('color')
    )
      return;
    const before = claim.baseline;
    if (before) style.setProperty('color', before, colorPriority);
    else style.removeProperty('color');
    return claim.written;
  }

  function unlitColor(): string | undefined {
    const written = suspendColor();
    if (written === undefined) return;
    try {
      // A theme or class change may precede delivery of the mutation observer.
      return view()?.getComputedStyle(element!).color;
    } finally {
      put('color', written);
    }
  }

  function giveBackColor(): void {
    suspendColor();
    applied.delete('color');
  }

  /** Reads the element's own values while ours are absent. */
  function readPlace(): void {
    const win = view();
    if (!win?.getComputedStyle) return;
    const style = element!.style;
    const ours = applied.get('translate');
    if (ours) put('translate', ours.baseline);
    const own = win.getComputedStyle(element!);
    const matrix = /^matrix(3d)?\((.+)\)$/.exec(own.transform ?? '');
    const parts = matrix?.[2]!.split(',').map(Number) ?? [];
    const at = matrix?.[1] ? 12 : 4;
    placement = { translate: own.translate || 'none', x: parts[at] ?? 0, y: parts[at + 1] ?? 0 };
    if (ours) style.setProperty('translate', ours.written);
  }

  function put(name: Owned, value: string): void {
    const style = element!.style;
    if (value) style.setProperty(name, value);
    else style.removeProperty(name);
  }

  function write(name: Owned, value: string): void {
    if (!element) return;
    const style = element.style;
    const claim = applied.get(name);
    const current = style.getPropertyValue(name);
    // Somebody else set the property: it stays theirs until the next attachment.
    if (claim && current !== claim.written) {
      applied.delete(name);
      return release();
    }
    style.setProperty(name, value);
    const written = style.getPropertyValue(name);
    if (name === 'scale') {
      if (Number(written) > 0) webMotionScales.set(element, written);
      else webMotionScales.delete(element);
    }
    if (claim) claim.written = written;
    else applied.set(name, { baseline: current, written });
  }

  /** A blur of nothing would still make the browser filter the root. */
  function giveBack(name: Owned): void {
    const claim = applied.get(name);
    if (!claim) return;
    if (element!.style.getPropertyValue(name) === claim.written) put(name, claim.baseline);
    applied.delete(name);
  }

  /** Hides a share of the height at the side away from the anchor, where the root is placed above or below it. */
  function foldTo(share: number): void {
    const root = element as unknown as HTMLElement;
    if (!share) {
      if (!foldable) return;
      foldable = 0;
      webFolds.delete(root);
      giveBack('height');
      return giveBack('margin-top');
    }
    foldable ||= root.clientHeight || 0;
    const css = view()!.getComputedStyle(root);
    const origin = parseFloat(css.transformOrigin.split(' ')[1] ?? '');
    // The origin is at the edge that stands at the anchor.
    const below = origin < 1;
    if (!foldable || !(below || origin > root.offsetHeight - 1)) return;
    const hidden = short(share * foldable);
    webFolds.set(root, hidden);
    const sum = (...names: string[]) =>
      names.reduce((all, name) => all + (parseFloat(css.getPropertyValue(name)) || 0), 0);
    const around =
      css.boxSizing === 'border-box'
        ? sum('border-top-width', 'border-bottom-width')
        : -sum('padding-top', 'padding-bottom');
    write('height', `${short(foldable - hidden + around)}px`);
    if (!below) write('margin-top', `${hidden}px`);
  }

  function restore(): void {
    if (element) {
      webMotionScales.delete(element);
      webFolds.delete(element);
      webMotionBoxes.delete(element);
      pulled.delete(element);
    }
    foldable = 0;
    for (const [name, { baseline, written }] of applied)
      if (element!.style.getPropertyValue(name) === written) put(name, baseline);
    applied.clear();
  }

  function release(): void {
    cancel();
    arrive();
    endMorph();
    unveil();
    activeContact = null;
    hoverAt = null;
    watchingHover = false;
    illuminated = 0;
    touchLight.clear();
    travel = 0;
    stretch = drag = pullX = pullY = STILL;
    if (element) {
      unlight();
      restore();
    }
    element = null;
    // 离界后卸载时仍需提交延后的输入，避免下次挂载沿用按住时的值。
    deferredSync?.();
  }
  return { attach, sync, settled };
}
