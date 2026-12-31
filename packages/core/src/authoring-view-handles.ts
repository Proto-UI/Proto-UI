import { resolveScrollPart } from './authoring-capabilities.ts';
import type { ScrollSurfaceHandle, ScrollSurfaceRequestOutcome } from './scroll.ts';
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
    request(request: Parameters<ScrollViewHandle['request']>[0]): ScrollSurfaceRequestOutcome {
      if (!surface) return { kind: 'rejected', reason: 'unavailable' };
      return surface.request(
        request.kind === 'reveal' ? { ...request, part: resolveScrollPart(request.part) } : request
      );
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

const ROVING_NAVIGATION = ['none', 'tab', 'arrow', 'tab+arrow'] as const;
const ROVING_ORIENTATION = ['vertical', 'horizontal', 'both'] as const;
const ROVING_ENTRY = ['first', 'selected', 'active', 'manual'] as const;
const ROVING_OPTION_KEYS = new Set(['navigation', 'orientation', 'entry', 'loop', 'selectOnFocus']);

function rovingDomain(name: string, value: unknown, choices: readonly string[], op: string): void {
  if (typeof value !== 'string' || !choices.includes(value))
    throw new TypeError(`[Authoring] ${op} ${name} must be one of: ${choices.join(', ')}`);
}

function rovingBool(name: string, value: unknown, isHandle: boolean, op: string): void {
  if (!isHandle && typeof value !== 'boolean')
    throw new TypeError(`[Authoring] ${op} ${name} must be a boolean or read handle`);
}

function validateFocusRovingOptions(
  options: FocusRovingOptions,
  host: FocusRovingHost,
  op: string
): void {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new TypeError(`[Authoring] ${op} requires options`);
  for (const key of Object.keys(options))
    if (!ROVING_OPTION_KEYS.has(key))
      throw new TypeError(`[Authoring] ${op} has unknown option ${key}`);
  const { navigation, orientation, entry, loop, selectOnFocus } = options;
  if (navigation !== undefined) rovingDomain('navigation', navigation, ROVING_NAVIGATION, op);
  if (entry !== undefined) rovingDomain('entry', entry, ROVING_ENTRY, op);
  if (orientation !== undefined && !host.isCoreHandle(orientation))
    rovingDomain('orientation', orientation, ROVING_ORIENTATION, op);
  if (loop !== undefined) rovingBool('loop', loop, host.isCoreHandle(loop), op);
  if (selectOnFocus !== undefined)
    rovingBool('selectOnFocus', selectOnFocus, host.isCoreHandle(selectOnFocus), op);
}

export function createFocusRoving(
  options: FocusRovingOptions = {},
  host: FocusRovingHost
): FocusRoving {
  validateFocusRovingOptions(options, host, 'view.focusRoving');
  const roving = host.roving;
  if (roving) {
    const { navigation, entry, orientation, loop, selectOnFocus } = options;
    const orientationHandle = host.isCoreHandle(orientation);
    const loopHandle = host.isCoreHandle(loop);
    const selectHandle = host.isCoreHandle(selectOnFocus);
    const initial: { -readonly [K in keyof FocusRovingConfigPatch]: FocusRovingConfigPatch[K] } =
      {};
    if (navigation !== undefined) initial.navigation = navigation;
    if (entry !== undefined) initial.entry = entry;
    if (!orientationHandle && orientation !== undefined)
      initial.orientation = orientation as FocusRovingConfigPatch['orientation'];
    if (!loopHandle && loop !== undefined) initial.loop = Boolean(loop);
    if (!selectHandle && selectOnFocus !== undefined)
      initial.selectOnFocus = Boolean(selectOnFocus);
    roving.configure(initial);
    if (orientationHandle) {
      host.addSync(
        (read) => String(host.resolveInput(read, orientation as ReadHandle<unknown>)),
        (next) => {
          rovingDomain('orientation', next, ROVING_ORIENTATION, 'focusRoving.orientation');
          roving.setOrientation(next as Exclude<FocusRovingConfigPatch['orientation'], undefined>);
        }
      );
    }
    if (loopHandle) {
      host.addSync(
        (read) => Boolean(host.resolveInput(read, loop as ReadHandle<unknown>)),
        (next) => roving.setLoop(Boolean(next))
      );
    }
    if (selectHandle) {
      host.addSync(
        (read) => Boolean(host.resolveInput(read, selectOnFocus as ReadHandle<unknown>)),
        (next) => roving.setSelectOnFocus(Boolean(next))
      );
    }
  }
  return Object.freeze({
    focusFirst: (options?: Parameters<FocusRoving['focusFirst']>[0]) => roving?.focusFirst(options),
    focusLast: (options?: Parameters<FocusRoving['focusLast']>[0]) => roving?.focusLast(options),
    focusNext: () => roving?.focusNext(),
    focusPrev: () => roving?.focusPrev(),
    focusSelected: () => roving?.focusSelected(),
    configure(next: FocusRovingOptions) {
      validateFocusRovingOptions(next, host, 'focusRoving.configure');
      const patch: { -readonly [K in keyof FocusRovingConfigPatch]: FocusRovingConfigPatch[K] } =
        {};
      if (next.navigation !== undefined) patch.navigation = next.navigation;
      if (next.entry !== undefined) patch.entry = next.entry;
      if (next.orientation !== undefined && !host.isCoreHandle(next.orientation))
        patch.orientation = next.orientation as Exclude<
          FocusRovingConfigPatch['orientation'],
          undefined
        >;
      if (next.loop !== undefined && !host.isCoreHandle(next.loop)) patch.loop = Boolean(next.loop);
      if (next.selectOnFocus !== undefined && !host.isCoreHandle(next.selectOnFocus))
        patch.selectOnFocus = Boolean(next.selectOnFocus);
      roving?.configure(patch);
      if (next.orientation !== undefined && host.isCoreHandle(next.orientation)) {
        host.addSync(
          (read) => String(host.resolveInput(read, next.orientation as ReadHandle<unknown>)),
          (value) => {
            rovingDomain('orientation', value, ROVING_ORIENTATION, 'focusRoving.orientation');
            roving?.setOrientation(
              value as Exclude<FocusRovingConfigPatch['orientation'], undefined>
            );
          }
        );
      }
      if (next.loop !== undefined && host.isCoreHandle(next.loop)) {
        host.addSync(
          (read) => Boolean(host.resolveInput(read, next.loop as ReadHandle<unknown>)),
          (value) => roving?.setLoop(Boolean(value))
        );
      }
      if (next.selectOnFocus !== undefined && host.isCoreHandle(next.selectOnFocus)) {
        host.addSync(
          (read) => Boolean(host.resolveInput(read, next.selectOnFocus as ReadHandle<unknown>)),
          (value) => roving?.setSelectOnFocus(Boolean(value))
        );
      }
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
