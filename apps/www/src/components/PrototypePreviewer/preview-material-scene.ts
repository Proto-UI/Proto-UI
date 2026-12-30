import './preview-material-scene.css';
import { registerWebPortalDestination } from '@proto.ui/adapter-base';
import {
  createCanvasBackdropLease,
  createWebMaterialSink,
  createWebMaterialPreferences,
  type MaterialPaletteSnapshot,
} from '@proto.ui/adapter-base/web-material';
import { THEME } from '../../../../../packages/prototypes/liquid-glass/src/theme';
import { registerPreviewMaterialProvider } from './preview-material-provider';
import { paintWallpaper } from './preview-wallpaper';

/**
 * The stage of a glass demo: a small screen of its own. Its canvas is the wallpaper that the reader
 * sees and the only picture that glass reads. The demo lies on it, and so do its menus, dialogs and
 * sheets: the stage contains fixed boxes and cuts at its edge, so an anchored panel flips, moves and
 * shrinks to stay inside. Nothing the demo does changes the size of the stage.
 */
export function createPreviewMaterialScene(parent: HTMLElement) {
  const doc = parent.ownerDocument;
  const win = doc.defaultView!;
  const scope = doc.createElement('div');
  const canvas = doc.createElement('canvas');
  const mount = doc.createElement('div');
  const overlayMount = doc.createElement('div');
  scope.dataset.materialScene = 'visible-app-canvas';
  canvas.dataset.materialBackdrop = '';
  canvas.setAttribute('aria-hidden', 'true');
  mount.dataset.materialMount = '';
  overlayMount.dataset.materialOverlayMount = '';
  scope.append(canvas, mount, overlayMount);

  const releases: Array<() => void> = [];
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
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

  try {
    parent.append(scope);
    releases.push(() => scope.remove());
    releases.push(registerWebPortalDestination(scope, overlayMount, { screen: true }));
    const lease = createCanvasBackdropLease(scope, canvas);
    releases.push(() => lease.dispose());
    const preferences = createWebMaterialPreferences(win);

    const scheme = win.matchMedia?.('(prefers-color-scheme: dark)');
    // The nearest answer wins: a preview may have another appearance than its page.
    const isDark = () => {
      for (let node: Element | null = scope; node; node = node.parentElement) {
        const theme = node.getAttribute('data-theme');
        if (node.classList.contains('dark') || theme === 'dark') return true;
        if (node.classList.contains('light') || theme === 'light') return false;
      }
      return scheme?.matches === true;
    };
    let palette: MaterialPaletteSnapshot = { revision: 0, colors: THEME.light };
    const paletteListeners = new Set<() => void>();
    releases.push(() => paletteListeners.clear());

    let available = true;
    let near = true;
    let drawn = '';
    function draw(force = false) {
      if (disposed || !available || !near) return;
      const dark = isDark();
      if (!palette.revision || (palette.scheme === 'dark') !== dark) {
        lease.revoke();
        palette = Object.freeze({
          revision: palette.revision + 1,
          colors: dark ? THEME.dark : THEME.light,
          scheme: dark ? 'dark' : 'light',
        });
        for (const listener of [...paletteListeners]) listener();
      }
      const { width, height } = canvas.getBoundingClientRect();
      const signature = [width, height, win.devicePixelRatio, dark].join('/');
      if (!force && signature === drawn) return;
      drawn = signature;
      lease.draw((ctx, w, h) => paintWallpaper(ctx, w, h, dark));
    }

    releases.push(
      registerPreviewMaterialProvider(scope, (host, effects) =>
        createWebMaterialSink(host, effects, {
          source: lease,
          preferences,
          palette: {
            current: () => palette,
            subscribe(listener) {
              paletteListeners.add(listener);
              return () => void paletteListeners.delete(listener);
            },
          },
        })
      )
    );

    // One frame gathers a change of size, zoom and appearance.
    let frame: number | null = null;
    const schedule = () => {
      if (disposed || frame !== null) return;
      frame = win.requestAnimationFrame(() => {
        frame = null;
        watchZoom();
        draw();
      });
    };
    releases.push(() => {
      if (frame !== null) win.cancelAnimationFrame(frame);
    });
    // A new zoom can keep every CSS size.
    let zoom: MediaQueryList | undefined;
    let ratio: number | undefined;
    function watchZoom() {
      if (ratio === win.devicePixelRatio) return;
      ratio = win.devicePixelRatio;
      zoom?.removeEventListener('change', schedule);
      zoom = win.matchMedia?.(`(resolution: ${ratio}dppx)`);
      zoom?.addEventListener('change', schedule);
    }
    releases.push(() => zoom?.removeEventListener('change', schedule));
    watchZoom();
    if (win.ResizeObserver) {
      const resize = new win.ResizeObserver(schedule);
      try {
        resize.observe(canvas, { box: 'device-pixel-content-box' });
      } catch {
        resize.observe(canvas);
      }
      releases.push(() => resize.disconnect());
    }
    if (win.IntersectionObserver) {
      const visibility = new win.IntersectionObserver(
        (entries) => {
          near = entries.at(-1)?.isIntersecting ?? false;
          draw();
        },
        // The stage follows a new theme while it is still out of sight.
        { rootMargin: '50% 0px' }
      );
      visibility.observe(scope);
      releases.push(() => visibility.disconnect());
    }
    const appearance = new win.MutationObserver(schedule);
    for (let node: Element | null = scope; node; node = node.parentElement)
      appearance.observe(node, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    releases.push(() => appearance.disconnect());
    scheme?.addEventListener('change', schedule);
    releases.push(() => scheme?.removeEventListener('change', schedule));

    draw();
    return {
      mount,
      scope,
      overlayMount,
      lease,
      sourceAvailable(value: boolean) {
        available = value;
        if (value) draw(true);
        else lease.revoke();
      },
      redraw: () => draw(true),
      dispose,
    };
  } catch (primary) {
    try {
      dispose();
    } catch (secondary) {
      throw new AggregateError(
        [primary, secondary],
        'Preview material scene startup and cleanup failed.'
      );
    }
    throw primary;
  }
}
