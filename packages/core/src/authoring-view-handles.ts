import type {
  ScrollSurfaceHandle,
  ScrollSurfaceRequest,
  ScrollSurfaceRequestOutcome,
} from './scroll.ts';
import type { AccessibleHandle } from './a11y.ts';
import type {
  FocusRoving,
  FocusRovingOptions,
  GeometrySample,
  ReadContext,
  ReadHandle,
  ScrollViewHandle,
  ViewDefinition,
} from './authoring-types.ts';
import type { FocusRovingConfigPatch, FocusRovingHandle } from './focus.ts';

export function createScrollViewHandle(
  surface: ScrollSurfaceHandle | undefined,
  mode?: 'horizontal' | 'vertical'
): ScrollViewHandle {
  if (surface && mode) surface.configure({ axes: mode });
  return Object.freeze({
    request(request: ScrollSurfaceRequest): ScrollSurfaceRequestOutcome {
      if (!surface) return { kind: 'rejected', reason: 'unavailable' };
      return surface.request(request);
    },
  });
}

export function createAccessibleId(
  a11y: AccessibleHandle | undefined,
  ensureSetup: (op: string) => void,
  isOwned: (value: unknown) => boolean,
  bridge: (value: string | ReadHandle<string>, prefix: string) => unknown,
  canBridge: boolean
): (value: string | ReadHandle<string>) => void {
  return (value) => {
    ensureSetup('asAccessible.id');
    if (typeof value === 'string') {
      a11y?.id(value);
      return;
    }
    if (!isOwned(value))
      throw new TypeError('[Authoring] asAccessible().id requires a string or owned read handle');
    if (a11y && canBridge) a11y.id(bridge(value, 'id') as never);
  };
}

export type GeometryRuntimeFacade = {
  declareGeometry(options: {
    mode?: 'exact' | 'at-least';
    report?: (sample: GeometrySample) => void;
  }): { sync(request: { revision: number; request: number }): void; beginRender?(): void };
};

type FocusRovingHost = {
  roving?: FocusRovingHandle;
  isCoreHandle(value: unknown): boolean;
  addSync(compute: (read: ReadContext) => unknown, apply: (value: unknown) => void): void;
  resolveInput<T>(read: ReadContext, input: T | ReadHandle<T>): T;
};

export function createFocusRoving(
  options: FocusRovingOptions = {},
  host: FocusRovingHost
): FocusRoving {
  const roving = host.roving;
  if (roving) {
    const { navigation, entry, orientation, loop, selectOnFocus } = options;
    const orientationHandle = host.isCoreHandle(orientation);
    const loopHandle = host.isCoreHandle(loop);
    const initial: { -readonly [K in keyof FocusRovingConfigPatch]: FocusRovingConfigPatch[K] } =
      {};
    if (navigation !== undefined) initial.navigation = navigation;
    if (entry !== undefined) initial.entry = entry;
    if (!orientationHandle && orientation !== undefined)
      initial.orientation = orientation as FocusRovingConfigPatch['orientation'];
    if (!loopHandle && loop !== undefined) initial.loop = Boolean(loop);
    if (selectOnFocus !== undefined && !host.isCoreHandle(selectOnFocus))
      initial.selectOnFocus = Boolean(selectOnFocus);
    roving.configure(initial);
    if (orientationHandle) {
      host.addSync(
        (read) => String(host.resolveInput(read, orientation as ReadHandle<unknown>)),
        (next) =>
          roving.setOrientation(next as Exclude<FocusRovingConfigPatch['orientation'], undefined>)
      );
    }
    if (loopHandle) {
      host.addSync(
        (read) => Boolean(host.resolveInput(read, loop as ReadHandle<unknown>)),
        (next) => roving.setLoop(Boolean(next))
      );
    }
  }
  return Object.freeze({
    focusFirst: () => roving?.focusFirst(),
    focusLast: () => roving?.focusLast(),
    focusNext: () => roving?.focusNext(),
    focusPrev: () => roving?.focusPrev(),
    focusSelected: () => roving?.focusSelected(),
    configure(next: FocusRovingOptions) {
      if (!next) throw new TypeError('[Authoring] focusRoving.configure requires options');
      roving?.configure(next as FocusRovingConfigPatch);
    },
  });
}

type GeometryOptions = Parameters<ViewDefinition['geometry']>[0];
type GeometryHandler = NonNullable<GeometryOptions['onSample']>;

export type ViewGeometryInstaller = {
  install(options: GeometryOptions): void;
  beginRender(): void;
  schedule(
    needsRender: boolean,
    runtime: { update?: () => void },
    notify: (effect: () => void) => void
  ): void;
};

export function createViewGeometryInstaller(
  claim: () => void,
  action: (handle: GeometryHandler) => void,
  positioning: GeometryRuntimeFacade | undefined,
  resolveInput: <T>(read: ReadContext, input: T | ReadHandle<T>) => T,
  addSync: (compute: (read: ReadContext) => unknown, apply: (value: unknown) => void) => void,
  deliver: (sample: GeometrySample, onSample: GeometryHandler) => void,
  isMounted: () => boolean
): ViewGeometryInstaller {
  let hasGeometry = false;
  let renderRequested = false;
  let activeGeometry:
    | { sync(request: { revision: number; request: number }): void; beginRender?(): void }
    | undefined;
  return {
    install(options) {
      claim();
      if (!options || options.revision === undefined)
        throw new TypeError('[Authoring] view.geometry requires revision');
      if (options.onSample !== undefined) action(options.onSample);
      if (options.mode !== undefined && options.mode !== 'exact' && options.mode !== 'at-least')
        throw new TypeError('[Authoring] view.geometry mode must be exact or at-least');
      const report =
        options.onSample === undefined
          ? undefined
          : (sample: GeometrySample) => deliver(sample, options.onSample!);
      const geometry =
        typeof positioning?.declareGeometry === 'function'
          ? positioning.declareGeometry({
              ...(options.mode !== undefined ? { mode: options.mode } : {}),
              ...(report ? { report } : {}),
            })
          : undefined;
      activeGeometry = geometry;
      hasGeometry = geometry !== undefined;
      let publishedRevision: number | undefined;
      let lastQueuedRequest: number | undefined;
      let lastGeometryInput: { revision: number; request: number } | undefined;
      addSync(
        (read) => ({
          revision: Number(resolveInput(read, options.revision)),
          request: Number(resolveInput(read, options.request ?? options.revision)),
        }),
        (next) => {
          const { revision, request } = next as { revision: number; request: number };
          if (geometry) {
            const changed =
              lastGeometryInput !== undefined &&
              (lastGeometryInput.revision !== revision || lastGeometryInput.request !== request);
            lastGeometryInput = { revision, request };
            geometry.sync({ revision, request });
            if (changed && isMounted()) renderRequested = true;
            return;
          }
          if (
            !Number.isSafeInteger(revision) ||
            !Number.isSafeInteger(request) ||
            revision < 0 ||
            request < 0
          )
            throw new RangeError('Invalid view revision');
          if (publishedRevision !== undefined && revision < publishedRevision) return;
          publishedRevision = revision;
          if (request === lastQueuedRequest) return;
          lastQueuedRequest = request;
          report?.({
            generation: 1,
            revision: 0,
            requested: request,
            status: 'host-unavailable',
            measurable: false,
            width: 0,
            height: 0,
          });
        }
      );
    },
    beginRender() {
      activeGeometry?.beginRender?.();
    },
    schedule(needsRender, runtime, notify) {
      if (!needsRender && !hasGeometry) return;
      notify(() => {
        if (!needsRender && !renderRequested) return;
        renderRequested = false;
        runtime.update?.();
      });
    },
  };
}
