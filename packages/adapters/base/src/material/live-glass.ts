import type {
  MaterialHostProvider,
  MaterialRealizationFrame,
  Rgba,
} from '@proto.ui/module-feedback/web';
import { createLiveGlassFilter } from './live-glass-filter';

type Scheme = 'light' | 'dark';

export type LiveGlassOptions = Readonly<{
  window: Window;
  /** The scheme as the theme or the app states it. It is never read from a colour. */
  scheme(): Scheme | undefined;
  /** Calls back when `scheme` gives another answer. */
  subscribeScheme?(invalidate: () => void, signal?: AbortSignal): () => void;
}>;

const MARK = 'data-pui-live-glass';
let marks = 0;

/** Safari and Firefox accept `url()` in `backdrop-filter` and paint nothing, so the syntax proves little. */
function paintsUrlBackdrop(window: Window): boolean {
  const { userAgent } = window.navigator;
  const css = (window as Window & { CSS?: { supports(property: string, value: string): boolean } })
    .CSS;
  return (
    /\bChrom(?:e|ium)\/\d/.test(userAgent) && css?.supports('backdrop-filter', 'url(#f)') === true
  );
}

/** Leaves the part opaque, with this code as the reported reason. */
function refuse(refusal: string): never {
  throw Object.assign(new Error(`Live glass refused: ${refusal}`), { refusal });
}

type Layer = { mark: string; tree: Document | ShadowRoot; sheet: CSSStyleSheet; key: string };

/**
 * Provisional: regular glass at rest over the live page, in Chromium. An app has to choose it.
 *
 * The glass is one SVG filter on the `::before` layer of the part. The layer lies below the content,
 * takes no pointer events and adds no element, so no framework sees it. When the engine loses the
 * backdrop, for example under a fading ancestor, the same filter paints the opaque fallback.
 */
export function createLiveGlassProvider(options: LiveGlassOptions): MaterialHostProvider {
  const { window } = options;
  const supported = paintsUrlBackdrop(window);
  const layers = new Map<HTMLElement, Layer>();

  const release = (root: HTMLElement) => {
    const layer = layers.get(root);
    if (!layer) return;
    layers.delete(root);
    layer.tree.adoptedStyleSheets = layer.tree.adoptedStyleSheets.filter(
      (sheet) => sheet !== layer.sheet
    );
    if (root.getAttribute(MARK) === layer.mark) root.removeAttribute(MARK);
  };

  const commit = ({ root, geometry, fallback }: MaterialRealizationFrame) => {
    const scheme = options.scheme();
    if (!scheme) refuse('scheme-missing');
    const tree = root.getRootNode() as Document | ShadowRoot;
    let layer = layers.get(root);
    if (layer && layer.tree !== tree) {
      release(root);
      layer = undefined;
    }
    const style = window.getComputedStyle(root);
    if (!layer && window.getComputedStyle(root, '::before').content !== 'none')
      refuse('layer-occupied');
    const corners = [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ];
    // Two values are an ellipse, and a percentage depends on the side.
    if (corners.some((corner) => corner !== corners[0] || !/^[\d.]+px$/.test(corner)))
      refuse('corners-unequal');
    const fill = (fallback.fill as Rgba).slice(0, 3) as [number, number, number];
    const input = {
      width: geometry.width,
      height: geometry.height,
      radius: parseFloat(corners[0]!),
      scale: geometry.dpr,
      scheme,
      fallback: fill,
    };
    const border = [style.borderTopWidth, style.borderLeftWidth].map(parseFloat);
    const key = JSON.stringify([input, border, style.position === 'static']);
    if (layer?.key === key) return;
    const { filter, outset } = createLiveGlassFilter(root.ownerDocument, input);
    if (!layer) {
      const Sheet = (root.ownerDocument.defaultView as (Window & typeof globalThis) | null)
        ?.CSSStyleSheet;
      if (!Sheet) refuse('engine-unsupported');
      layer = { mark: String(++marks), tree, sheet: new Sheet(), key };
      layers.set(root, layer);
      tree.adoptedStyleSheets = [...tree.adoptedStyleSheets, layer.sheet];
      root.setAttribute(MARK, layer.mark);
    }
    const place = style.position === 'static' ? 'position:relative;' : '';
    const own = `[${MARK}="${layer.mark}"]`;
    layer.key = key;
    layer.sheet.replaceSync(
      `${own}{${place}isolation:isolate}
${own}::before{content:"";display:block;position:absolute;z-index:-1;pointer-events:none;margin:0;padding:0;border:0;background:none;top:${-outset - border[0]!}px;left:${-outset - border[1]!}px;width:${input.width + 2 * outset}px;height:${input.height + 2 * outset}px;backdrop-filter:${filter}}`
    );
  };

  return {
    get facts() {
      const refusal = !supported
        ? ('engine-unsupported' as const)
        : options.scheme()
          ? undefined
          : ('scheme-missing' as const);
      return {
        backend: 'self-optical' as const,
        profile: 'live-glass-provisional',
        ready: !refusal,
        ...(refusal ? { refusal } : {}),
        sourceKind: 'in-app-backdrop' as const,
        staticSupported: true,
        pressDeformationSupported: false,
        variants: ['regular'] as const,
        tones: [],
        maxSurfacePixels: 1_048_576,
      };
    },
    sourceFacts: (slot) => ({
      kind: slot.kind,
      current: slot.kind === 'in-app-backdrop',
      sameScope: true,
      excludesOwnOutput: true,
    }),
    commit(frame) {
      try {
        commit(frame);
      } catch (error) {
        release(frame.root);
        throw error;
      }
    },
    release,
    subscribe: (invalidate, signal) => options.subscribeScheme?.(invalidate, signal) ?? (() => {}),
  };
}
