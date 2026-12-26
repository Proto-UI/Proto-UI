import './preview-material-scene.css';
import { registerWebPortalDestination } from '@proto.ui/adapter-base';
import {
  createCanvasBackdropLease,
  createWebMaterialSink,
  createWebMaterialPreferences,
  materialLayoutRect,
  type MaterialPaletteSnapshot,
} from '@proto.ui/adapter-base/web-material';
import { THEME } from '../../../../../packages/prototypes/liquid-glass/src/theme';
import {
  registerPreviewMaterialProvider,
  findPreviewMaterialProvider,
} from './preview-material-provider';
const attachedScopes = new WeakSet<HTMLElement>();
type ScenePresentation = 'preview' | 'diagnostic';
/** This canvas is the visible preview background and the ONLY sampled plane.
 * Ordinary DOM is never captured. Intervening paint and cross-scope portals
 * deliberately lose optical admission rather than sampling invented pixels. */
export function createPreviewMaterialScene(
  parent: HTMLElement,
  options: { presentation?: ScenePresentation } = {}
) {
  // Existing optical fixtures retain their diagnostic pixels and cadence. Real
  // documentation consumers explicitly choose the quiet presentation below.
  return createScene(parent, options.presentation ?? 'diagnostic');
}

/** Borrow framework boxes; never move/remove them or their existing children. */
export function attachPreviewMaterialScene(
  scope: HTMLElement,
  mount: HTMLElement,
  overlayMount: HTMLElement
) {
  if (attachedScopes.has(scope) || findPreviewMaterialProvider(scope))
    throw new Error('[PrototypePreviewer] material stage already has a provider.');
  if (
    scope === mount ||
    scope === overlayMount ||
    mount === overlayMount ||
    !scope.contains(mount) ||
    !scope.contains(overlayMount) ||
    mount.contains(overlayMount) ||
    overlayMount.contains(mount) ||
    overlayMount.childNodes.length
  )
    throw new Error('[PrototypePreviewer] invalid borrowed material scene targets.');
  return createScene(scope, 'preview', { scope, mount, overlayMount });
}

function createScene(
  parent: HTMLElement,
  presentation: ScenePresentation,
  borrowed?: { scope: HTMLElement; mount: HTMLElement; overlayMount: HTMLElement }
) {
  const doc = parent.ownerDocument,
    win = doc.defaultView!;
  const scope = borrowed?.scope ?? doc.createElement('div'),
    canvas = doc.createElement('canvas'),
    mount = borrowed?.mount ?? doc.createElement('div'),
    overlayMount = borrowed?.overlayMount ?? doc.createElement('div');
  const releases: Array<() => void> = [];
  let disposed = false;
  let retired = false;
  function disposeResources() {
    if (disposed) return;
    disposed = true;
    retired = true;
    const errors: unknown[] = [];
    for (const release of releases.reverse()) {
      try {
        release();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length) throw new AggregateError(errors, 'Preview material scene cleanup failed.');
  }
  // Restore only an unchanged value. Different later writes are preserved;
  // an equal-value later write is not distinguishable by CSSStyleDeclaration.
  function style(element: HTMLElement, name: string, value: string) {
    const hadStyle = element.hasAttribute('style');
    const previous = element.style.getPropertyValue(name),
      priority = element.style.getPropertyPriority(name);
    element.style.setProperty(name, value);
    const applied = element.style.getPropertyValue(name);
    releases.push(() => {
      if (
        element.style.getPropertyValue(name) !== applied ||
        element.style.getPropertyPriority(name)
      )
        return;
      if (previous) element.style.setProperty(name, previous, priority);
      else element.style.removeProperty(name);
      if (!hadStyle && element.style.length === 0) element.removeAttribute('style');
    });
  }
  function attribute(element: HTMLElement, name: string, value: string) {
    const previous = element.getAttribute(name);
    element.setAttribute(name, value);
    releases.push(() => {
      if (element.getAttribute(name) !== value) return;
      if (previous === null) element.removeAttribute(name);
      else element.setAttribute(name, previous);
    });
  }
  try {
    if (borrowed) {
      attachedScopes.add(scope);
      releases.push(() => attachedScopes.delete(scope));
    }
    attribute(scope, 'data-material-scene', 'visible-app-canvas');
    const runtimeBox = presentation === 'preview' && parent.closest('.pui-runtime-box');
    const previewRadius = THEME.light['radius-xl'];
    const scopeStyles = {
      position: 'relative',
      isolation: 'isolate',
      width: '100%',
      minWidth: '0',
      // A finite, responsive application stage. Its height is actual flow/popup
      // extent below, not a hidden full-page capture surface. Enlarged fonts or
      // DPR may exceed the source budget; the unchanged lease then fails closed.
      maxWidth: '32rem',
      boxSizing: 'border-box',
      paddingBlock: '2rem',
      paddingInline: 'min(2rem, 8%)',
    };
    for (const [name, value] of Object.entries(scopeStyles))
      style(
        scope,
        name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
        value
      );
    // This visible scene already owns preview padding and popup space. A nested
    // centered RuntimeBox reserve would leave real flow boxes behind the popup,
    // which cannot be omitted from the canvas source's foreground checks.
    style(scope, '--runtime-box-content-min', '0px');
    style(scope, '--runtime-box-content-padding', '0px');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.materialBackdrop = '';
    Object.assign(canvas.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '0',
    });
    for (const [name, value] of Object.entries({
      position: 'relative',
      'z-index': '1',
      'min-width': '0',
      width: '100%',
    }))
      style(mount, name, value);
    // The extended plane is visibly painted application layout, not a hidden
    // sampling texture. Overlay content remains above this same real canvas.
    attribute(overlayMount, 'data-material-overlay-mount', '');
    for (const [name, value] of Object.entries({
      position: 'relative',
      'z-index': '2',
      height: '0',
    }))
      style(overlayMount, name, value);
    if (borrowed) {
      scope.prepend(canvas);
      releases.push(() => canvas.remove());
    } else {
      scope.append(canvas, mount, overlayMount);
      parent.append(scope);
      releases.push(() => scope.remove());
    }
    const unregisterDestination = registerWebPortalDestination(scope, overlayMount);
    releases.push(unregisterDestination);
    const lease = createCanvasBackdropLease(scope, canvas);
    releases.push(() => lease.dispose());
    const preferences = createWebMaterialPreferences(win);
    // Content stays still while controls react to input. Dynamic background
    // evidence can explicitly opt in with pause(false); it is a separate load.
    let paused = presentation === 'preview',
      available = true,
      phase = 0,
      raf: number | null = null,
      previousTime = -Infinity,
      dark = false,
      intersecting = true,
      renderable = true;
    let layoutRaf: number | null = null;
    let resolution: MediaQueryList | undefined;
    let resolutionRatio: number | undefined;
    let lastSourceSignature = '';
    let roundedPaintAvailable: boolean | undefined;
    const originalMinHeight = scope.style.getPropertyValue('min-height');
    const originalMinPriority = scope.style.getPropertyPriority('min-height');
    let lastMinHeight: string | undefined;
    releases.push(() => {
      retired = true;
      if (raf !== null) win.cancelAnimationFrame(raf);
      if (layoutRaf !== null) win.cancelAnimationFrame(layoutRaf);
      if (
        lastMinHeight !== undefined &&
        scope.style.minHeight === lastMinHeight &&
        !scope.style.getPropertyPriority('min-height')
      ) {
        if (originalMinHeight)
          scope.style.setProperty('min-height', originalMinHeight, originalMinPriority);
        else scope.style.removeProperty('min-height');
      }
    });
    const observed = new Set<Element>();
    let palette: MaterialPaletteSnapshot = { revision: 0, colors: THEME.light };
    const paletteListeners = new Set<() => void>();
    const isDark = () => {
      // The scene may override its surrounding page's appearance. Resolve the
      // same scope-to-root chain watched by the appearance observer below.
      for (let node: Element | null = scope; node; node = node.parentElement) {
        if (node.classList.contains('dark') || node.getAttribute('data-theme') === 'dark')
          return true;
        if (node.classList.contains('light') || node.getAttribute('data-theme') === 'light')
          return false;
      }
      return win.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
    };
    // Fixed/absolute portals do not contribute to CSS flow. Reserve their real
    // visible footprint in this application scene. This observer only measures; the Adapter exclusively
    // owns projection. Left/top overflow and over-budget scenes still fail the
    // ordinary source checks rather than moving controls or inventing pixels.
    let viewport: HTMLCanvasElement | undefined;
    let viewportLease: ReturnType<typeof createCanvasBackdropLease> | undefined;
    let viewportSignature = '';
    let unregisterViewport: (() => void) | undefined;
    function releaseViewport() {
      unregisterViewport?.();
      unregisterViewport = undefined;
      viewportLease?.dispose();
      viewportLease = undefined;
      viewport?.remove();
      viewport = undefined;
      viewportSignature = '';
    }
    releases.push(releaseViewport);
    function layout() {
      const full = presentation === 'preview' && mount.querySelector('[data-viewport-backdrop]');
      if (!full && viewport) releaseViewport();
      if (full && !viewport) {
        viewport = doc.createElement('canvas');
        viewport.setAttribute('data-viewport-canvas', '');
        viewport.setAttribute('aria-hidden', 'true');
        Object.assign(viewport.style, {
          position: 'fixed',
          inset: '0',
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        });
        overlayMount.prepend(viewport);
        viewportLease = createCanvasBackdropLease(overlayMount, viewport);
        unregisterViewport = registerSource(overlayMount, viewportLease);
      }
      if (viewport) {
        const hidden = !full || !overlayMount.querySelector('[data-is-present]');
        if (hidden !== viewport.hidden) {
          viewport.hidden = hidden;
          viewportSignature = '';
          viewportLease?.revoke();
        }
        if (full) return;
      }
      const scene = scope.getBoundingClientRect();
      const flow = mount.getBoundingClientRect();
      // Rectangles are viewport pixels; reserve and padding use local CSS pixels.
      const css = win.getComputedStyle(scope);
      const scale = scene.width / parseFloat(css.width);
      if (!Number.isFinite(scale) || scale <= 0) return;
      const padding = parseFloat(css.paddingBottom) || 0;
      let bottom = (flow.bottom - scene.top) / scale + padding;
      for (const element of overlayMount.querySelectorAll<HTMLElement>('*')) {
        if (element.closest('[data-material-scene]') !== scope) continue;
        const css = win.getComputedStyle(element);
        const rect = materialLayoutRect(element, css, element.getBoundingClientRect());
        if (
          css.display === 'none' ||
          css.visibility === 'hidden' ||
          rect.width <= 0 ||
          rect.height <= 0
        )
          continue;
        bottom = Math.max(bottom, (rect.bottom - scene.top) / scale + padding);
      }
      const height = Math.max(0, Math.ceil(bottom));
      if (Number.isFinite(height) && scope.style.minHeight !== `${height}px`)
        scope.style.minHeight = lastMinHeight = `${height}px`;
    }
    function scheduleLayout() {
      if (retired || layoutRaf !== null) return;
      layoutRaf = win.requestAnimationFrame(() => {
        layoutRaf = null;
        if (retired) return;
        // A resize/resolution notification can precede the new readable DPR.
        // Refresh its exact query with the geometry at this frame, rather than
        // permanently rebinding the old ratio in the notification callback.
        bindResolution();
        layout();
        refresh();
      });
    }
    function draw(force = false) {
      if (retired || !available) return;
      if (presentation === 'preview' && (!intersecting || doc.visibilityState === 'hidden')) return;
      const nextDark = isDark();
      if (nextDark !== dark || palette.revision === 0) {
        lease.revoke();
        dark = nextDark;
        palette = Object.freeze({
          revision: palette.revision + 1,
          colors: dark ? THEME.dark : THEME.light,
          scheme: dark ? 'dark' : 'light',
        });
        for (const listener of [...paletteListeners]) listener();
      }
      if (viewport && !viewport.hidden && viewportLease) {
        const box = viewport.getBoundingClientRect();
        const key = [box.width, box.height, win.devicePixelRatio, dark].join('/');
        if (force || key !== viewportSignature) {
          viewportSignature = key;
          viewportLease.draw(paintSettings);
        }
      }
      drawLocalBackdrop(force);
    }
    function paintSettings(ctx: CanvasRenderingContext2D, width: number, height: number) {
      paintPreviewBackdrop(ctx, width, height, dark, 0);
      const rows = [
        ['#ec6032', '★', 'Focus', 'Personal'],
        ['#1577ec', '◉', 'Connections', 'Home network'],
        ['#26a967', '↗', 'Location', 'While in use'],
        ['#8652da', '♫', 'Audio', 'Studio Speakers'],
        ['#e79612', '☀', 'Display', 'Automatic'],
        ['#dc4268', '♡', 'Health', 'Activity summary'],
        ['#4d68d3', '☁', 'Storage', 'On this device'],
        ['#269baa', '◷', 'Screen Time', 'Daily average'],
        ['#cf5d46', '◎', 'Notifications', 'Scheduled delivery'],
        ['#8168c7', '◐', 'Appearance', 'System'],
      ] as const;
      const unit = Math.min(width / 402, win.devicePixelRatio);
      const left = Math.max(24 * unit, (width - 440 * unit) / 2);
      for (const [i, [color, icon, title, subtitle]] of rows.entries()) {
        const y = (48 + i * 82) * unit;
        ctx.fillStyle = dark ? '#121924bf' : '#ffffffbd';
        ctx.beginPath();
        ctx.roundRect(left, y, width - 2 * left, 68 * unit, 18 * unit);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(left + 12 * unit, y + 12 * unit, 44 * unit, 44 * unit, 12 * unit);
        ctx.fill();
        ctx.fillStyle = 'white';
        ctx.font = `600 ${22 * unit}px system-ui`;
        ctx.textAlign = 'center';
        ctx.fillText(icon, left + 34 * unit, y + 41 * unit);
        ctx.textAlign = 'left';
        ctx.fillStyle = dark ? '#e3effc' : '#223247';
        ctx.font = `600 ${16 * unit}px system-ui`;
        ctx.fillText(title, left + 72 * unit, y + 30 * unit);
        ctx.fillStyle = dark ? '#b0bdd1' : '#536479';
        ctx.font = `${13 * unit}px system-ui`;
        ctx.fillText(subtitle, left + 72 * unit, y + 49 * unit);
      }
    }
    function drawLocalBackdrop(force: boolean) {
      const rect = canvas.getBoundingClientRect();
      const matte = roundedPaintAvailable ? opaquePreviewMatte(scope, win) : null;
      const signature = JSON.stringify([
        rect.width,
        rect.height,
        win.devicePixelRatio,
        dark,
        phase,
        matte,
      ]);
      // Cache by source geometry/theme signature alone: an over-budget or
      // unavailable lease deliberately leaves `current()` null, and requiring a
      // frame here re-draws on every sink style notification (an unbounded loop).
      if (!force && signature === lastSourceSignature) return;
      lastSourceSignature = signature;
      lease.draw((ctx, width, height) => {
        if (presentation === 'preview') {
          const paintMatte =
            roundedPaintAvailable === undefined && runtimeBox && typeof ctx.roundRect === 'function'
              ? opaquePreviewMatte(scope, win)
              : matte;
          if (
            roundedPaintAvailable === undefined &&
            runtimeBox &&
            typeof ctx.roundRect === 'function'
          ) {
            // Describe the drawn stage; never clip its interactive subtree.
            style(scope, 'border-radius', previewRadius);
          }
          roundedPaintAvailable = Boolean(runtimeBox && typeof ctx.roundRect === 'function');
          if (paintMatte) {
            // Paint the area outside the rounded design in the same opaque page
            // color. This is still the visible sampled canvas: CSS-clipping the
            // finished canvas would leave invisible corner pixels in the lease.
            ctx.fillStyle = paintMatte;
            ctx.fillRect(0, 0, width, height);
            ctx.save();
            try {
              const radius = Math.min(
                parseFloat(previewRadius) * win.devicePixelRatio,
                width / 2,
                height / 2
              );
              ctx.beginPath();
              ctx.roundRect(0, 0, width, height, radius);
              ctx.clip();
              paintPreviewBackdrop(ctx, width, height, dark, phase);
            } finally {
              ctx.restore();
            }
          } else {
            paintPreviewBackdrop(ctx, width, height, dark, phase);
          }
          return;
        }
        ctx.fillStyle = dark ? '#182238' : '#e9eef8';
        ctx.fillRect(0, 0, width, height);
        const colors = dark ? ['#243b58', '#254b4c', '#493654'] : ['#a9c9f4', '#c9dfe8', '#f0bdca'];
        for (let i = -2; i < 18; i++) {
          ctx.fillStyle = colors[(i + 3) % colors.length];
          ctx.beginPath();
          ctx.moveTo((i * width) / 12 + phase, 0);
          ctx.lineTo(((i + 1) * width) / 12 + phase, 0);
          ctx.lineTo(((i + 1) * width) / 12 - height / 3 + phase, height);
          ctx.lineTo((i * width) / 12 - height / 3 + phase, height);
          ctx.fill();
        }
        ctx.fillStyle = dark ? '#59728d' : '#7386aa';
        ctx.font = `${Math.max(10, Math.round(12 * win.devicePixelRatio))}px system-ui`;
        for (let y = 25 * win.devicePixelRatio; y < height; y += 44 * win.devicePixelRatio)
          ctx.fillText(
            'PROTO UI  ·  VISIBLE APP BACKDROP  ·  LIVE CANVAS',
            15 * win.devicePixelRatio + phase / 3,
            y
          );
      });
    }
    function animate() {
      return (
        !retired &&
        available &&
        !paused &&
        intersecting &&
        doc.visibilityState !== 'hidden' &&
        preferences.current().reducedMotion === 'no-preference' &&
        renderable
      );
    }
    function refresh() {
      if (retired) return;
      renderable =
        scope.getBoundingClientRect().height > 0 &&
        win.getComputedStyle(scope).visibility !== 'hidden';
      draw();
      if (animate()) {
        if (raf === null) raf = win.requestAnimationFrame(tick);
      } else {
        if (raf !== null) win.cancelAnimationFrame(raf);
        raf = null;
        previousTime = -Infinity;
      }
    }
    function tick(time: number) {
      raf = null;
      if (!animate()) {
        previousTime = -Infinity;
        return;
      }
      if (presentation === 'preview') {
        const elapsed = Number.isFinite(previousTime) ? Math.max(0, time - previousTime) : 0;
        previousTime = time;
        if (elapsed > 0) {
          // Time-based motion follows the display's real cadence, including
          // 120Hz; resuming does not replay time spent hidden or paused.
          phase = (phase + Math.min(elapsed, 100) * 0.00016) % (Math.PI * 2);
          draw();
        }
      } else if (time - previousTime >= 120) {
        previousTime = time;
        phase = (phase + 1.5 * win.devicePixelRatio) % 80;
        draw();
      }
      if (animate() && raf === null) raf = win.requestAnimationFrame(tick);
    }
    function registerSource(owner: HTMLElement, source: typeof lease) {
      return registerPreviewMaterialProvider(owner, (host, effects) =>
        createWebMaterialSink(host, effects, {
          source,
          preferences,
          palette: {
            current: () => palette,
            subscribe(fn) {
              paletteListeners.add(fn);
              return () => {
                paletteListeners.delete(fn);
              };
            },
          },
        })
      );
    }
    releases.push(registerSource(scope, lease));
    releases.push(() => paletteListeners.clear());
    const resize = win.ResizeObserver ? new win.ResizeObserver(scheduleLayout) : null;
    releases.push(() => resize?.disconnect());
    resize?.observe(scope);
    resize?.observe(mount);
    // A DPR change can preserve both CSS boxes. Observe the visible source's
    // physical pixels too, so a quiet/paused scene can replace its stale lease
    // even when the resolution media event is delayed. Keep the existing media
    // subscription for engines without this ResizeObserver box option.
    if (resize) {
      try {
        resize.observe(canvas, { box: 'device-pixel-content-box' });
      } catch {
        resize.observe(canvas);
      }
    }
    // Subscribe to newly projected sizes and retire removed targets. Attribute
    // changes also cover placement updates, including an unchanged popup size.
    const overlayChanges = new win.MutationObserver((records) => {
      if (records.some((record) => record.type === 'childList')) {
        const current = new Set(overlayMount.querySelectorAll('*'));
        for (const element of observed) {
          if (current.has(element)) continue;
          resize?.unobserve(element);
          observed.delete(element);
        }
        for (const element of current) {
          if (observed.has(element)) continue;
          observed.add(element);
          resize?.observe(element);
        }
      }
      // 初次挂载和定位可能分几次写入，在绘制前只量最终位置。
      scheduleLayout();
    });
    releases.push(() => {
      overlayChanges.disconnect();
      observed.clear();
    });
    overlayChanges.observe(overlayMount, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'data-is-present'],
    });
    if (presentation === 'preview') {
      overlayChanges.observe(mount, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-viewport-backdrop'],
      });
    }
    const visibility = win.IntersectionObserver
      ? new win.IntersectionObserver(
          (entries) => {
            intersecting = entries.at(-1)?.isIntersecting ?? false;
            refresh();
          },
          // The scene follows a new theme or size while it is still out of sight.
          { rootMargin: '50% 0px' }
        )
      : null;
    releases.push(() => visibility?.disconnect());
    visibility?.observe(scope);
    const appearance = new win.MutationObserver(refresh);
    releases.push(() => appearance.disconnect());
    // The owned scope can be hidden independently of its parent. Include it
    // when refreshing cached renderability, as well as all original ancestors.
    for (let node: Element | null = scope; node; node = node.parentElement)
      appearance.observe(node, {
        attributes: true,
        attributeFilter: ['class', 'data-theme', 'hidden', 'style'],
      });
    function bindResolution() {
      const ratio = win.devicePixelRatio;
      if (resolution && Object.is(resolutionRatio, ratio)) return;
      resolution?.removeEventListener('change', scheduleLayout);
      resolution = win.matchMedia?.(`(resolution: ${ratio}dppx)`);
      resolutionRatio = ratio;
      resolution?.addEventListener('change', scheduleLayout);
    }
    releases.push(() => resolution?.removeEventListener('change', scheduleLayout));
    // First paint remains synchronous. Subsequent media, viewport and observer
    // notifications share one bounded layout frame, with no idle polling.
    bindResolution();
    layout();
    const scheme = win.matchMedia?.('(prefers-color-scheme: dark)');
    scheme?.addEventListener('change', refresh);
    releases.push(() => scheme?.removeEventListener('change', refresh));
    const offPreferences = preferences.subscribe(refresh);
    releases.push(offPreferences);
    doc.addEventListener('visibilitychange', refresh);
    releases.push(() => doc.removeEventListener('visibilitychange', refresh));
    win.addEventListener('resize', scheduleLayout);
    releases.push(() => win.removeEventListener('resize', scheduleLayout));
    refresh();
    return {
      mount,
      scope,
      overlayMount,
      lease,
      pause(value: boolean) {
        paused = value;
        refresh();
      },
      sourceAvailable(value: boolean) {
        available = value;
        if (value) draw(true);
        else {
          lease.revoke();
          viewportLease?.revoke();
        }
        refresh();
      },
      redraw() {
        draw(true);
      },
      dispose() {
        retired = true;
        disposeResources();
      },
    };
  } catch (primary) {
    try {
      disposeResources();
    } catch (secondary) {
      throw new AggregateError(
        [primary, secondary],
        'Preview material scene startup and cleanup failed.'
      );
    }
    throw primary;
  }
}

/** Only a provably flat opaque ancestor can supply the corners of this paint.
 * Keep the original rectangular source on unknown/blended page backgrounds. */
function opaquePreviewMatte(scope: HTMLElement, win: Window): string | null {
  for (let node = scope.parentElement; node; node = node.parentElement) {
    const css = win.getComputedStyle(node);
    if (
      (css.backgroundImage && css.backgroundImage !== 'none') ||
      (css.opacity && css.opacity !== '1') ||
      (css.mixBlendMode && css.mixBlendMode !== 'normal')
    )
      return null;
    const color = css.backgroundColor;
    if (!color || color === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test(color)) continue;
    // Accept common absolute opaque CSS colors; any explicit alpha is unknown.
    return /^(?:rgb|oklch|oklab|lab|lch|color)\([^/]+\)$/i.test(color) ? color : null;
  }
  return null;
}

/** Low-frequency landscape-like layers give refraction a real spatial signal
 * without diagnostic text competing with button labels. These are the visible
 * application pixels, never a replacement for an intervening DOM surface. */
function paintPreviewBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dark: boolean,
  phase: number
) {
  const drift = Math.sin(phase) * width * 0.035;
  const sky = ctx.createLinearGradient(0, 0, width, height);
  sky.addColorStop(0, dark ? '#182c42' : '#dbeaf5');
  sky.addColorStop(0.52, dark ? '#28394e' : '#e4e7f3');
  sky.addColorStop(1, dark ? '#3b3049' : '#f1dce4');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const light = ctx.createRadialGradient(
    width * 0.22 + drift,
    height * 0.08,
    0,
    width * 0.22 + drift,
    height * 0.08,
    Math.max(width * 0.7, height)
  );
  light.addColorStop(0, dark ? '#ffffff0c' : '#ffffffb3');
  light.addColorStop(1, '#ffffff00');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, width, height);

  const layers = dark
    ? [
        ['#3a5366', '#283c50'],
        ['#29495a', '#1d3044'],
        ['#253b4e', '#172b3f'],
      ]
    : [
        ['#c8dce9', '#b5cbdc'],
        ['#bfd8de', '#a9c5d4'],
        ['#b1cdd9', '#98b7cd'],
      ];
  layers.forEach(([top, bottom], index) => {
    const y = height * (0.38 + index * 0.18);
    const gradient = ctx.createLinearGradient(0, y, 0, height);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(0, y + height * 0.08);
    ctx.bezierCurveTo(
      width * 0.25 + drift * (index + 1),
      y - height * 0.32,
      width * 0.62 - drift,
      y + height * 0.28,
      width,
      y - height * 0.08
    );
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();
  });
}
