import type {
  ImageViewFit,
  ImageViewPatch,
  ImageViewSnapshot,
  ImageViewStatus,
} from '@proto.ui/core';
import type { ImageViewHost, ImageViewHostConnection, ImageViewHostLease } from './caps';

const OBJECT_FIT: Record<ImageViewFit, string> = {
  contain: 'contain',
  cover: 'cover',
  fill: 'fill',
};

export type WebImageViewLocalName = 'img';

/**
 * A plain image presentation requirement always resolves to one `HTMLImageElement`
 * on the Web profile. There is no line-mode split; the resolver exists so Adapter
 * target selection stays explicit rather than hard-coding a tag in each Adapter.
 */
export function resolveWebImageLocalName(): WebImageViewLocalName {
  return 'img';
}

export function createWebImageViewHost(
  getTarget: () => HTMLImageElement | null,
  options: Readonly<{ stopPropagation?: boolean }> = {}
): ImageViewHost {
  return {
    attach(connection) {
      const target = getTarget();
      if (!target) throw new Error('[ImageView] physical web image target is unavailable.');
      return attachImageTarget(target, connection, options);
    },
  };
}

function decodeWebImage(
  img: HTMLImageElement,
  onResult: (status: 'loaded' | 'error') => void
): void {
  void img.decode().then(
    () => onResult('loaded'),
    () => onResult('error')
  );
}

const FITS = ['contain', 'cover', 'fill'] as const;

export interface WebImageInputs {
  readonly src: string;
  readonly decorative?: boolean;
  readonly alt?: string;
  readonly fit?: string;
}

export function createWebImageView(
  checkEnum: <const K extends string>(v: unknown, opts: readonly K[], origin: string) => K = (v) =>
    v as never
) {
  let refresh: ((next: WebImageInputs) => void) | undefined;
  let detachActive: (() => void) | undefined;
  let inputs: WebImageInputs | undefined;
  return Object.freeze({
    update(next: WebImageInputs) {
      inputs = next;
      refresh?.(next);
    },
    attach(root: HTMLElement, signal: AbortSignal, publish?: (status: ImageViewStatus) => void) {
      if (signal.aborted) return;
      detachActive?.();
      const img = root as HTMLImageElement;
      let source: string | undefined;
      let generation = 0;
      let prevIssue: string | undefined;
      let active = true;
      const emitStatus = (status: ImageViewStatus) => {
        if (active && !signal.aborted) publish?.(status);
      };
      const lease = createWebImageViewHost(() => img).attach({
        generation: 0,
        patch: {},
        onStatusChange({ generation: g, status }) {
          if (active && !signal.aborted && g === generation) publish?.(status);
        },
      });
      const sync = (next: WebImageInputs) => {
        if (!active || signal.aborted) return;
        const alt = next.alt ?? '';
        const decorative = next.decorative === true;
        const valid = decorative ? !alt.trim() : !!alt.trim();
        const uri = valid ? next.src : '';
        const issue =
          next.src && !valid
            ? decorative
              ? 'A decorative image requires empty alt text.'
              : 'An informative image requires nonempty alt text.'
            : undefined;
        if (issue && issue !== prevIssue) console.warn(issue);
        prevIssue = issue;
        const fit = checkEnum(next.fit ?? 'contain', FITS, 'image-view.fit');
        const patch: ImageViewPatch = {
          source: uri,
          a11yMode: decorative ? 'decorative' : 'informative',
          alternativeText: decorative ? '' : alt,
          fit,
        };
        if (source === uri) {
          lease.update({ generation, patch });
          return;
        }
        source = uri;
        const req = ++generation;
        if (!uri) {
          lease.update({ generation: req, patch });
          emitStatus('idle');
          return;
        }
        emitStatus('loading');
        if (active && !signal.aborted && req === generation)
          lease.update({ generation: req, patch });
      };
      const detach = () => {
        if (!active) return;
        active = false;
        generation++;
        signal.removeEventListener('abort', detach);
        if (refresh === sync) refresh = undefined;
        if (detachActive === detach) detachActive = undefined;
        lease.dispose();
      };
      refresh = sync;
      detachActive = detach;
      signal.addEventListener('abort', detach, { once: true });
      try {
        if (inputs) sync(inputs);
      } catch (error) {
        detach();
        throw error;
      }
    },
  });
}

function attachImageTarget(
  img: HTMLImageElement,
  connection: ImageViewHostConnection,
  options: Readonly<{ stopPropagation?: boolean }>
): ImageViewHostLease {
  let generation = connection.generation;
  let patch: ImageViewPatch = Object.freeze({});
  let status: ImageViewStatus = 'idle';
  let source = '';
  let fit: ImageViewFit = 'contain';
  let disposed = false;
  let activeRequest: {
    readonly generation: number;
    retired: boolean;
    terminal: boolean;
    started: boolean;
  } | null = null;

  const containNativeEvent = (event: Event) => {
    if (options.stopPropagation) event.stopPropagation();
  };

  const retireRequest = () => {
    if (!activeRequest) return;
    activeRequest.retired = true;
    activeRequest = null;
  };

  const complete = (request: NonNullable<typeof activeRequest>, nextStatus: 'loaded' | 'error') => {
    if (
      disposed ||
      activeRequest !== request ||
      request.retired ||
      request.terminal ||
      !source ||
      status === 'loaded' ||
      status === 'error'
    ) {
      return;
    }
    request.terminal = true;
    status = nextStatus;
    connection.onStatusChange({ generation: request.generation, status: nextStatus });
  };

  const beginCompletion = (request: NonNullable<typeof activeRequest>) => {
    if (request.started || status !== 'loading') return;
    request.started = true;
    if (img.complete && img.naturalWidth > 0) {
      complete(request, 'loaded');
      return;
    }
    // A raw load/error Event on a reused img has no originating-request
    // identity. The decode promise is bound to this img request, so its closed-
    // over token keeps an old completion from being relabeled as the next
    // generation without issuing a second source assignment or fetch.
    decodeWebImage(img, (next) => complete(request, next));
  };

  const apply = (next: ImageViewPatch) => {
    const previousSource = source;
    patch = Object.freeze({ ...patch, ...next });
    let requestToBegin: NonNullable<typeof activeRequest> | null = null;
    if (typeof patch.source === 'string' && patch.source !== previousSource) {
      retireRequest();
      source = patch.source;
      status = source ? 'loading' : 'idle';
      if (source) {
        requestToBegin = { generation, retired: false, terminal: false, started: false };
        activeRequest = requestToBegin;
        if (previousSource) img.removeAttribute('src');
        img.src = source;
      } else {
        img.removeAttribute('src');
      }
    }
    if (!source) img.removeAttribute('src');
    if (next.loadingStatus) status = next.loadingStatus;
    // The module empties alternativeText before a decorative patch reaches the
    // host, so an informative target keeps a name and a decorative target is
    // explicitly removed from the semantic tree via empty alt.
    img.alt = patch.a11yMode === 'decorative' ? '' : (patch.alternativeText ?? '');
    fit = patch.fit ?? 'contain';
    img.style.objectFit = OBJECT_FIT[fit];
    if (requestToBegin) beginCompletion(requestToBegin);
  };

  const teardown = () => {
    if (disposed) return;
    disposed = true;
    retireRequest();
    img.removeEventListener('load', containNativeEvent);
    img.removeEventListener('error', containNativeEvent);
  };

  img.addEventListener('load', containNativeEvent);
  img.addEventListener('error', containNativeEvent);
  try {
    apply(connection.patch);
  } catch (error) {
    teardown();
    throw error;
  }

  return {
    update(update) {
      if (disposed) return;
      generation = update.generation;
      apply(update.patch);
      if (activeRequest) beginCompletion(activeRequest);
    },
    snapshot(): ImageViewSnapshot {
      return Object.freeze({
        source,
        loadingStatus: status,
        fit,
      });
    },
    dispose: teardown,
  };
}
