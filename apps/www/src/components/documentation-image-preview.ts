import type { FocusRequestOptions } from '@proto.ui/core';
import type { BaseButton } from '../generated/compiled/wc/base-button';
import { isPreviewCandidate, readPreviewSource } from './documentation-image-source';
import { imageContainRect, imageOriginTransform } from './documentation-image-geometry';
import {
  IMAGE_ZOOM_DURATION,
  bindPreviewSurface,
  setPreviewSurfaceDuration,
  makePreviewControl,
  previewFamily,
  registerPreviewControls,
  setPreviewProps,
  themePreviewControl,
  type PreviewControl,
  type PreviewFamily,
} from './documentation-image-controls';

type Enhancement = {
  trigger: BaseButton;
  original: Element;
  surface: PreviewControl;
  mediaSurface: PreviewControl;
  dispose: () => void;
  label: HTMLElement;
  media: HTMLImageElement | SVGSVGElement;
};

const PREVIEW_MEDIA = 'img, svg';
const PREVIEW_SOURCE = 'img, svg, picture, source, figcaption';
const INVENTORY_OWNER = '[data-doc-flow], [data-docs-image-trigger]';
const PREVIEW_BOUNDARY = '[data-doc-flow], [data-previewer-id], [data-prototype-previewer]';
const PREVIEW_ADMISSION_ATTRIBUTES = new Set([
  'aria-hidden',
  'hidden',
  'inert',
  'contenteditable',
  'role',
  'tabindex',
  'data-doc-flow',
  'data-image-preview',
  'data-docs-image-trigger',
  'data-diagram-open',
  'data-previewer-id',
  'data-prototype-previewer',
]);

function affectsPreviewInventory(record: MutationRecord): boolean {
  const target = record.target as Element;
  if (target.closest('svg')) return true;
  if (record.type === 'childList') {
    return (
      !!target.closest('picture, figcaption, button[data-diagram-open]') ||
      [...record.addedNodes, ...record.removedNodes].some(
        (node) =>
          node.nodeType === 1 &&
          ((node as Element).matches(PREVIEW_SOURCE) ||
            !!(node as Element).querySelector(PREVIEW_SOURCE))
      )
    );
  }
  const attribute = record.attributeName;
  // HTML inline paint can change active geometry without changing admission.
  if (!attribute || attribute === 'style') return false;
  return (
    target.matches(PREVIEW_SOURCE) ||
    ((PREVIEW_ADMISSION_ATTRIBUTES.has(attribute) || /^on/i.test(attribute)) &&
      !!target.querySelector(PREVIEW_MEDIA))
  );
}

function isExcludedPreviewMutation(record: MutationRecord): boolean {
  const attribute = record.attributeName;
  if (
    attribute === 'data-doc-flow' ||
    attribute === 'data-docs-image-trigger' ||
    attribute === 'data-previewer-id' ||
    attribute === 'data-prototype-previewer'
  )
    return false;
  const target = record.target as Element;
  const boundary = target.closest(PREVIEW_BOUNDARY);
  if (!boundary || boundary.hasAttribute('data-doc-flow')) return false;

  // A nested article may still admit its own images. Retain scans for it and
  // for owned triggers that may need cleanup after removal or relocation.
  if (target.matches(INVENTORY_OWNER) || target.querySelector(INVENTORY_OWNER)) return false;
  for (const node of record.removedNodes) {
    if (
      node.nodeType === 1 &&
      ((node as Element).matches(INVENTORY_OWNER) ||
        (node as Element).querySelector(INVENTORY_OWNER))
    )
      return false;
  }
  return true;
}

/** Media selection/loading is application data. PUI owns modal presence,
 * dismissal, keyboard activation, the focus scope and transition clocks.
 */
export function mountDocumentationImagePreview(host: HTMLElement): () => void {
  registerPreviewControls();
  const doc = host.ownerDocument;
  const abort = new AbortController();
  const options = { signal: abort.signal };
  let renderAbort = new AbortController();
  let renderOptions = { signal: renderAbort.signal };
  let generation = 0;
  let openRequest = 0;
  let mediaAbort = new AbortController();
  const zh = doc.documentElement.lang.toLowerCase().startsWith('zh');
  const labels = zh
    ? {
        title: '插图预览',
        open: '放大查看',
        close: '关闭预览',
        error: '图片暂时无法加载',
        hint: '按 Escape 或点击图片外的背景关闭',
      }
    : {
        title: 'Image preview',
        open: 'Enlarge image',
        close: 'Close preview',
        error: 'This image could not be loaded',
        hint: 'Press Escape or press the background outside the image to close',
      };
  let family: PreviewFamily = previewFamily(doc);
  let enhancements: Enhancement[] = [];
  let ownedUrl: string | null = null;
  let disposed = false;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  let root: PreviewControl;
  let mask: PreviewControl;
  let content: PreviewControl;
  let maskSurface: PreviewControl;
  let contentSurface: PreviewControl;
  let title: PreviewControl;
  let description: PreviewControl;
  let image: HTMLImageElement;
  let status: HTMLElement;
  let activeItem: Enhancement | null = null;
  let openedFromFocus = false;
  let sourceSize = { width: 0, height: 0 };
  let originWasUnavailable = false;

  const releaseSource = () => {
    if (ownedUrl) URL.revokeObjectURL(ownedUrl);
    ownedUrl = null;
  };
  const theme = () => {
    const dark = doc.documentElement.dataset.theme === 'dark';
    for (const control of [
      root,
      mask,
      content,
      maskSurface,
      contentSurface,
      ...enhancements.flatMap((item) => [item.trigger, item.surface]),
    ])
      themePreviewControl(control, family, dark);
  };
  const motion = () => {
    const duration = reduced.matches ? 0 : IMAGE_ZOOM_DURATION;
    for (const control of [mask, content]) {
      setPreviewProps(control, {
        enterDuration: duration,
        leaveDuration: duration,
        interrupt: 'reverse',
      });
      control.style.setProperty('--docs-image-duration', `${duration}ms`);
    }
    for (const surface of [maskSurface, contentSurface])
      setPreviewSurfaceDuration(surface, duration);
  };
  const restoreOrigin = () => {
    if (!activeItem) return;
    activeItem.trigger.removeAttribute('data-docs-image-origin-hidden');
    setPreviewProps(activeItem.mediaSurface, { fade: false, transitionState: 'entered' });
    // Commit the visible endpoint while source transitions are disabled, then
    // restore the author's rules. No timeout or secondary modal clock is used.
    const sourceSurface = activeItem.media.closest('picture') ?? activeItem.media;
    void doc.defaultView?.getComputedStyle(sourceSurface).opacity;
    activeItem.trigger.removeAttribute('data-docs-image-source-instant');
  };
  const geometry = () => {
    if (!activeItem) return;
    const visual = window.visualViewport;
    const viewport = {
      x: visual?.offsetLeft ?? 0,
      y: visual?.offsetTop ?? 0,
      width: visual?.width ?? window.innerWidth,
      height: visual?.height ?? window.innerHeight,
    };
    const target = imageContainRect(
      image.naturalWidth || sourceSize.width,
      image.naturalHeight || sourceSize.height,
      viewport
    );
    const origin =
      activeItem.media.isConnected && activeItem.trigger.contains(activeItem.media)
        ? activeItem.media.getBoundingClientRect()
        : null;
    const measuredTransform = imageOriginTransform(origin, target, viewport);
    // A later focus-restoration scroll must not silently revive a destination
    // that disappeared while this image was presented. Reset for the next open.
    if (!measuredTransform) originWasUnavailable = true;
    // Every admitted source, including whitepaper figures, uses the same
    // measured image flight. Authored classes do not select another viewer.
    const transform = originWasUnavailable ? null : measuredTransform;
    const values = {
      '--docs-image-left': `${target.x}px`,
      '--docs-image-top': `${target.y}px`,
      '--docs-image-width': `${target.width}px`,
      '--docs-image-height': `${target.height}px`,
      '--docs-image-origin-transform': transform ?? 'none',
    };
    for (const [name, value] of Object.entries(values))
      if (content.style.getPropertyValue(name) !== value) content.style.setProperty(name, value);
    setPreviewProps(contentSurface, { fade: !transform });
    content.dataset.docsImageReturn = transform ? 'origin' : 'fade';
  };
  const createImage = () => {
    mediaAbort.abort();
    mediaAbort = new AbortController();
    const mediaOptions = { signal: mediaAbort.signal };
    const nextImage = doc.createElement('img');
    nextImage.className = 'docs-image-full';
    nextImage.alt = '';
    nextImage.addEventListener(
      'load',
      () => {
        if (nextImage !== image || !nextImage.hasAttribute('src')) return;
        status.hidden = true;
        nextImage.hidden = false;
        geometry();
      },
      mediaOptions
    );
    nextImage.addEventListener(
      'error',
      () => {
        if (nextImage !== image || !nextImage.hasAttribute('src')) return;
        status.hidden = false;
        nextImage.hidden = true;
      },
      mediaOptions
    );
    return nextImage;
  };
  const createDialog = () => {
    const epoch = ++generation;
    root = makePreviewControl(family, 'dialogRoot', { a11yLabel: labels.title });
    root.dataset.docsImageDialog = '';
    mask = makePreviewControl(family, 'dialogMask');
    mask.dataset.docsImageMask = '';
    content = makePreviewControl(family, 'dialogContent', { focusEntry: 'content' });
    content.dataset.docsImageContent = '';
    maskSurface = makePreviewControl(family, 'surface', {
      variant: 'scrim',
      radius: 'none',
      border: 'none',
      fade: true,
      transitionState: 'closed',
    });
    maskSurface.dataset.docsImageScrim = '';
    maskSurface.style.pointerEvents = 'none';
    mask.append(maskSurface);
    contentSurface = makePreviewControl(family, 'surface', {
      variant: 'outline',
      radius: 'none',
      border: 'none',
      fade: false,
      transitionState: 'closed',
    });
    contentSurface.dataset.docsImageCanvas = '';
    content.append(contentSurface);
    title = makePreviewControl(family, 'dialogTitle');
    title.textContent = labels.title;
    title.className = 'docs-image-accessible';
    description = makePreviewControl(family, 'dialogDescription');
    description.textContent = labels.hint;
    description.className = 'docs-image-accessible docs-image-accessible-description';
    const close = makePreviewControl(family, 'dialogClose');
    close.className = 'docs-image-close';
    const closeButton = makePreviewControl(family, 'button', {
      variant: family === 'brutalist' ? 'surface' : 'secondary',
      size: 'sm',
    });
    closeButton.textContent = labels.close;
    closeButton.dataset.docsImageClose = '';
    closeButton.className = 'docs-image-keyboard-close';
    close.append(closeButton);
    image = createImage();
    status = doc.createElement('p');
    status.className = 'docs-image-status';
    status.hidden = true;
    const statusRegion = makePreviewControl(family, 'liveRegion', {
      politeness: 'polite',
      atomic: true,
    });
    const statusText = makePreviewControl(family, 'text', { size: 'base', tone: 'inherit' });
    statusText.dataset.docsImageStatusText = '';
    statusText.textContent = labels.error;
    statusRegion.append(statusText);
    status.append(statusRegion);
    contentSurface.append(title, description, image, status, close);
    root.append(mask, content);
    host.append(root);
    bindPreviewSurface(mask, maskSurface, 'transitionState', renderOptions.signal);
    bindPreviewSurface(content, contentSurface, 'transitionState', renderOptions.signal);
    motion();
    theme();
    // The compiled thumbnail is outside the adapter's logical focus registry.
    // Use Dialog's accepted dismissal reason, including Escape and outside press.
    let returnReason: FocusRequestOptions['reason'];
    root.addEventListener(
      'openChange',
      (event) => {
        if (event.target !== root || !(event instanceof CustomEvent)) return;
        returnReason = event.detail.open ? undefined : (event.detail.focusReason ?? 'programmatic');
      },
      renderOptions
    );
    content.addEventListener(
      'beforeLeave',
      (event) => {
        if (event.target !== content) return;
        const request = ++openRequest;
        geometry();
        if (!openedFromFocus || !activeItem) return;
        const { trigger, media } = activeItem;
        // Dialog deactivates its trap after starting the leave. Hand focus back
        // after that dispatch, independently of the visual transition duration.
        queueMicrotask(() => {
          if (
            epoch !== generation ||
            request !== openRequest ||
            !returnReason ||
            root.getExposes?.().open?.get?.() ||
            !trigger.isConnected ||
            !trigger.contains(media)
          )
            return;
          const focused = doc.activeElement;
          if (!focused || focused === doc.body || content.contains(focused))
            trigger.focusSelf({ reason: returnReason, preventScroll: true });
        });
      },
      renderOptions
    );
    content.addEventListener(
      'afterLeave',
      (event) => {
        if (event.target !== content || epoch !== generation || root.getExposes?.().open?.get?.())
          return;
        restoreOrigin();
        activeItem = null;
        image.removeAttribute('src');
        releaseSource();
      },
      renderOptions
    );
  };
  const open = async (item: Enhancement) => {
    const request = ++openRequest;
    const epoch = generation;
    const isCurrent = () => {
      const body = item.media.closest('[data-doc-flow]');
      return (
        !disposed &&
        request === openRequest &&
        epoch === generation &&
        item.trigger.isConnected &&
        item.trigger.contains(item.media) &&
        enhancements.includes(item) &&
        !!body &&
        isPreviewCandidate(item.media, body, item.trigger, [item.surface, item.mediaSurface])
      );
    };
    if (!isCurrent()) return;
    if (item.media instanceof HTMLImageElement && !item.media.currentSrc) {
      // A lazy <picture> may be activated before the browser selects its source.
      // Let the image request settle; never substitute the desktop src fallback
      // for an as-yet unselected responsive candidate or parse srcset ourselves.
      const declaration = item.media.closest('picture') ?? item.media;
      const requestedDeclaration = declaration.outerHTML;
      try {
        await item.media.decode();
      } catch {
        // Failed media still uses the existing img error presentation.
      }
      if (
        (item.media.closest('picture') ?? item.media) !== declaration ||
        declaration.outerHTML !== requestedDeclaration
      )
        return;
    }
    if (!isCurrent()) return;
    const source = readPreviewSource(item.media);
    if (!source) return;
    releaseSource();
    restoreOrigin();
    activeItem = item;
    openedFromFocus = doc.activeElement === item.trigger;
    sourceSize = { width: source.width, height: source.height };
    originWasUnavailable = false;
    const previousImage = image;
    image = createImage();
    previousImage.replaceWith(image);
    status.hidden = true;
    image.hidden = false;
    image.alt = source.alt;
    image.dataset.sourceUrl = source.sourceUrl;
    description.textContent = [labels.hint, source.caption].filter(Boolean).join('. ');
    geometry();
    item.trigger.setAttribute('data-docs-image-source-instant', '');
    item.trigger.setAttribute('data-docs-image-origin-hidden', '');
    setPreviewProps(item.mediaSurface, { fade: true, transitionState: 'closed' });
    // Never innerHTML, object/embed, source-document navigation or SVG fetch.
    if (source.svgText)
      ownedUrl = URL.createObjectURL(new Blob([source.svgText], { type: 'image/svg+xml' }));
    // Preserve the source request's credentials/referrer policy before src can initiate a request.
    if (source.crossOrigin != null) image.crossOrigin = source.crossOrigin;
    if (source.referrerPolicy) image.referrerPolicy = source.referrerPolicy;
    image.src = ownedUrl ?? source.sourceUrl;
    root.getExposes?.().openDialog?.('image.preview');
  };
  const restoreTrigger = ({
    trigger,
    original,
    label,
    surface,
    mediaSurface,
    dispose,
  }: Enhancement) => {
    dispose();
    const slotHost =
      surface.parentElement && trigger.contains(surface.parentElement)
        ? surface.parentElement
        : trigger;
    mediaSurface.replaceWith(...Array.from(mediaSurface.childNodes));
    surface.replaceWith(...Array.from(surface.childNodes));
    label.remove();
    const restored = Array.from(slotHost.childNodes);
    if (original.localName === 'button') {
      original.append(...restored);
      if (trigger.parentNode) trigger.replaceWith(original);
    } else if (trigger.parentNode) {
      // Preserve later-authored descendants (for example a newly added link).
      trigger.replaceWith(...restored);
    }
  };
  const restoreTriggers = () => {
    enhancements.forEach(restoreTrigger);
    enhancements = [];
  };
  const scan = () => {
    if (disposed) return;
    enhancements = enhancements.filter((item) => {
      const body = item.media.closest('[data-doc-flow]');
      if (
        body &&
        isPreviewCandidate(item.media, body, item.trigger, [item.surface, item.mediaSurface]) &&
        readPreviewSource(item.media)
      )
        return true;
      restoreTrigger(item);
      return false;
    });
    for (const body of doc.querySelectorAll<HTMLElement>('[data-doc-flow]')) {
      for (const media of body.querySelectorAll<HTMLImageElement | SVGSVGElement>(PREVIEW_MEDIA)) {
        if (
          !(media instanceof HTMLImageElement || media instanceof SVGSVGElement) ||
          !isPreviewCandidate(media, body)
        )
          continue;
        const source = readPreviewSource(media);
        if (!source) continue;
        const legacy = media.closest('button[data-diagram-open]');
        const original = legacy ?? media.closest('picture') ?? media;
        // Only migrate the known one-image legacy trigger, never unrelated actions.
        if (
          legacy &&
          (legacy.querySelectorAll('img, svg').length !== 1 ||
            legacy.querySelector('a,button,input,select,textarea'))
        )
          continue;
        const trigger = makePreviewControl(family, 'imageTrigger') as BaseButton;
        const surface = makePreviewControl(family, 'surface', {
          variant: 'transparent',
          radius: 'sm',
          border: 'none',
        });
        const mediaSurface = makePreviewControl(family, 'surface', {
          variant: 'transparent',
          radius: 'none',
          border: 'none',
        });
        mediaSurface.dataset.docsImageSourceSurface = '';
        surface.dataset.docsImageTriggerSurface = '';
        surface.style.pointerEvents = 'none';
        const binding = new AbortController();
        trigger.dataset.docsImageTrigger = '';
        const name = `${labels.open}: ${source.alt}`;
        trigger.title = name;
        // Button owns nameFromContent. Supply real label content instead of
        // writing an aria-label that its accessibility projection clears.
        const label = doc.createElement('span');
        label.className = 'docs-image-trigger-label';
        label.textContent = `${labels.open}: `;
        original.replaceWith(trigger);
        if (legacy) mediaSurface.append(...Array.from(legacy.childNodes));
        else mediaSurface.append(original);
        surface.append(mediaSurface);
        trigger.append(label, surface);
        bindPreviewSurface(trigger, surface, 'focusVisible', binding.signal);
        const item = {
          trigger,
          original,
          media,
          label,
          surface,
          mediaSurface,
          dispose: () => binding.abort(),
        };
        enhancements.push(item);
        themePreviewControl(trigger, family, doc.documentElement.dataset.theme === 'dark');
        trigger.addEventListener(
          'click',
          (event) => {
            if (event.target === trigger && event instanceof CustomEvent) void open(item);
          },
          { signal: binding.signal }
        );
      }
    }
  };
  createDialog();
  scan();
  const contentObserver = new MutationObserver((records) => {
    if (
      records.some(
        (record) => affectsPreviewInventory(record) && !isExcludedPreviewMutation(record)
      )
    )
      scan();
    geometry();
  });
  for (const body of doc.querySelectorAll('[data-doc-flow]'))
    contentObserver.observe(body, { childList: true, subtree: true, attributes: true });
  const themeObserver = new MutationObserver(() => {
    const nextFamily = previewFamily(doc);
    if (nextFamily !== family) {
      // Close using the protocol before replacing actual family projections.
      root.getExposes?.().close?.('image.family-change');
      restoreOrigin();
      activeItem = null;
      renderAbort.abort();
      mediaAbort.abort();
      renderAbort = new AbortController();
      renderOptions = { signal: renderAbort.signal };
      mask.remove();
      content.remove();
      root.remove();
      releaseSource();
      restoreTriggers();
      family = nextFamily;
      createDialog();
      scan();
    } else theme();
  });
  themeObserver.observe(doc.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-site-library-family'],
  });
  reduced.addEventListener('change', motion, options);
  window.addEventListener('resize', geometry, options);
  window.visualViewport?.addEventListener('resize', geometry, options);
  window.visualViewport?.addEventListener('scroll', geometry, options);
  // Source geometry follows the document's native scroll owners. Geometry
  // updates only changed CSS values and never writes a scroller's position.
  doc.addEventListener('scroll', geometry, { ...options, capture: true });
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    generation++;
    renderAbort.abort();
    mediaAbort.abort();
    contentObserver.disconnect();
    themeObserver.disconnect();
    abort.abort();
    restoreOrigin();
    activeItem = null;
    root.getExposes?.().close?.('image.dispose');
    mask.remove();
    content.remove();
    root.remove();
    releaseSource();
    restoreTriggers();
  };
  doc.addEventListener('astro:before-swap', cleanup, options);
  return cleanup;
}
