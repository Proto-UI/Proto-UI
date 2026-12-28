import type { HitParticipationHandle, HitParticipationRegionOptions } from './hit-participation.ts';
import { isCoreHandle } from './handle.ts';
import { snapshot } from './authoring-values.ts';
import { AUTHORING_HIT_PARTICIPATION_MODES } from './authoring-contract.ts';
import type { Effect } from './authoring-publication.ts';
import type {
  HitParticipationMode,
  HitParticipationViewHandle,
  ReadContext,
  ViewDefinition,
} from './authoring-types.ts';

export type HitParticipationHost = {
  readonly options: Parameters<ViewDefinition['hitParticipation']>[0];
  readonly hit: HitParticipationHandle | undefined;
  readonly disposers: Effect[];
  readonly addSync: (
    compute: (read: ReadContext) => unknown,
    apply: (value: unknown) => void
  ) => void;
  readonly ensureSetup: (op: string) => void;
  readonly onMounted: (callback: () => void) => void;
  readonly onUnmounted: (callback: () => void) => void;
  readonly isAlive: () => boolean;
};

type HitParticipationInstallerInput = Omit<
  HitParticipationHost,
  'options' | 'hit' | 'onMounted' | 'onUnmounted'
> & {
  readonly claim: () => void;
  readonly getHit: () => HitParticipationHandle | undefined;
  readonly lifecycle: {
    onMounted(callback: () => void): void;
    onUnmounted(callback: () => void): void;
  };
};

export function createHitParticipationInstaller(
  input: HitParticipationInstallerInput
): (options: Parameters<ViewDefinition['hitParticipation']>[0]) => HitParticipationViewHandle {
  return (options) => {
    input.claim();
    return createHitParticipationView({
      options,
      hit: input.getHit(),
      disposers: input.disposers,
      addSync: input.addSync,
      ensureSetup: input.ensureSetup,
      onMounted: (callback) => input.lifecycle.onMounted(callback),
      onUnmounted: (callback) => input.lifecycle.onUnmounted(callback),
      isAlive: input.isAlive,
    });
  };
}

export function createHitParticipationView(host: HitParticipationHost): HitParticipationViewHandle {
  const { options, hit, disposers, addSync, ensureSetup, onMounted, onUnmounted, isAlive } = host;
  if (!options || options.mode === undefined)
    throw new TypeError('[Authoring] view.hitParticipation requires mode');
  const validateMode = (value: unknown): HitParticipationMode => {
    if (
      typeof value !== 'string' ||
      !(AUTHORING_HIT_PARTICIPATION_MODES as readonly string[]).includes(value)
    ) {
      throw new TypeError(`[Authoring] invalid view.hitParticipation mode: ${String(value)}`);
    }
    return value as HitParticipationMode;
  };
  if (typeof options.mode === 'string') validateMode(options.mode);
  else if (!isCoreHandle(options.mode))
    throw new TypeError(`[Authoring] invalid view.hitParticipation mode: ${String(options.mode)}`);
  const validateMeta = (value: unknown): Record<string, unknown> | undefined => {
    if (value === undefined) return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value) || isCoreHandle(value))
      throw new TypeError('[Authoring] hitParticipation.meta requires a plain JSON object');
    const plain = snapshot(value);
    if (!plain || typeof plain !== 'object' || Array.isArray(plain))
      throw new TypeError('[Authoring] hitParticipation.meta requires a plain JSON object');
    return plain as Record<string, unknown>;
  };
  let role = options.role;
  if (role !== undefined && typeof role !== 'string')
    throw new TypeError('[Authoring] hitParticipation.role requires a string');
  let meta = validateMeta(options.meta);
  let staticHitInset = options.staticHitInset;
  let debugLabel = options.debugLabel;
  if (debugLabel !== undefined && typeof debugLabel !== 'string')
    throw new TypeError('[Authoring] hitParticipation.debugLabel requires a string');
  if (debugLabel !== undefined || meta !== undefined || staticHitInset !== undefined)
    hit?.configure({
      ...(debugLabel !== undefined ? { debugLabel } : {}),
      ...(meta !== undefined ? { meta } : {}),
      ...(staticHitInset !== undefined ? { staticHitInset } : {}),
    });
  let releaseRegion: (() => void) | undefined;
  let lastMode: HitParticipationMode | undefined;
  let modeOverride: HitParticipationMode | undefined;
  let mounted = false;
  const release = () => {
    const current = releaseRegion;
    releaseRegion = undefined;
    current?.();
  };
  const regionOptions = (mode: HitParticipationMode): HitParticipationRegionOptions => ({
    mode,
    ...(role !== undefined ? { role } : {}),
    ...(meta !== undefined ? { meta } : {}),
    ...(staticHitInset !== undefined && staticHitInset !== null ? { staticHitInset } : {}),
  });
  const register = (mode: HitParticipationMode) => {
    if (!hit) return;
    release();
    releaseRegion = hit.registerSelfRegion(regionOptions(mode));
  };
  disposers.push(release);
  addSync(
    (read) => modeOverride ?? validateMode(read.get(options.mode as never)),
    (mode) => {
      lastMode = mode as HitParticipationMode;
      if (mounted) register(lastMode);
    }
  );
  onMounted(() => {
    if (!isAlive()) return;
    mounted = true;
    if (lastMode !== undefined) register(lastMode);
  });
  onUnmounted(() => {
    mounted = false;
    release();
  });
  return Object.freeze({
    configure(patch) {
      ensureSetup('hitParticipation.configure');
      if (!patch || typeof patch !== 'object')
        throw new TypeError('[Authoring] hitParticipation.configure requires a patch');
      if (patch.mode !== undefined) modeOverride = validateMode(patch.mode);
      const nextMeta = validateMeta(patch.meta);
      if (patch.staticHitInset !== undefined) staticHitInset = patch.staticHitInset;
      if (nextMeta !== undefined) meta = { ...(meta ?? {}), ...nextMeta };
      if (patch.debugLabel !== undefined) {
        if (typeof patch.debugLabel !== 'string')
          throw new TypeError('[Authoring] hitParticipation.debugLabel requires a string');
        debugLabel = patch.debugLabel;
      }
      hit?.configure({
        ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
        ...(patch.staticHitInset !== undefined ? { staticHitInset: patch.staticHitInset } : {}),
        ...(patch.debugLabel !== undefined ? { debugLabel: patch.debugLabel } : {}),
        ...(nextMeta !== undefined ? { meta: nextMeta } : {}),
      });
    },
    registerSelfRegion(regionOptionsInput) {
      const region = regionOptionsInput ?? {};
      if (region.mode !== undefined) validateMode(region.mode);
      if (region.role !== undefined && typeof region.role !== 'string')
        throw new TypeError('[Authoring] hitParticipation.role requires a string');
      const regionMeta = validateMeta(region.meta);
      if (!hit) return () => undefined;
      let done = false;
      const dispose = hit.registerSelfRegion({
        ...(region.mode !== undefined ? { mode: region.mode } : {}),
        ...(region.role !== undefined ? { role: region.role } : {}),
        ...(regionMeta !== undefined ? { meta: regionMeta } : {}),
        ...(region.staticHitInset !== undefined ? { staticHitInset: region.staticHitInset } : {}),
      });
      return () => {
        if (done) return;
        done = true;
        dispose();
      };
    },
  });
}
