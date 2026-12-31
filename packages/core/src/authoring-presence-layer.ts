import type { AuthoringLayer, AuthoringLayerInput } from './authoring-layer.ts';
import {
  createFallbackPresenceOwner,
  createFeedbackPresenceOwner,
  createPresence,
  followPath,
  whenSettled,
  type PresencePhase,
  type PresenceScheduler,
} from './authoring-presence-runtime.ts';
import type {
  ActionHandle,
  PresenceConfigurePatch,
  PresenceInterrupt,
  PresenceOwnerHandle,
  PresencePath,
  PresenceSample,
  PreferenceHandle,
  PreferenceKey,
  ReadContext,
  ViewDefinition,
} from './authoring-types.ts';
import { createPresencePathEnds } from './authoring-presence-path.ts';
import { snapshotPresencePresentation } from './presence-presentation.ts';
import type { DefHandle, RunHandle } from './handles.ts';
import type { PropsBaseType } from '@proto.ui/types';

export type CorePresenceLayerHost = {
  def: DefHandle<PropsBaseType>;
  run(): RunHandle<PropsBaseType> | undefined;
  read(): ReadContext;
  resolve<T>(read: ReadContext, input: AuthoringLayerInput<T>): T;
  sync(compute: (read: ReadContext) => unknown, apply: (value: unknown) => void): void;
  preference<K extends PreferenceKey>(key: K): PreferenceHandle<K> | undefined;
  motionSettled(done: () => void): () => void;
  deliver<T extends PresenceSample>(action: ActionHandle<[T], void>, value: T): void;
  schedule: PresenceScheduler;
};

/** The layer `view.presence` uses when no overlay module runs the layer. */
export function createCorePresenceLayer(host: CorePresenceLayerHost): AuthoringLayer {
  let presence: ReturnType<typeof createPresence> | undefined;
  let presenceOwner: PresenceOwnerHandle | undefined;
  let disposed = false;
  let lifecycleOwned = false;
  let styleDispose: (() => void) | undefined;
  let presenceConfig: {
    duration?: Parameters<ViewDefinition['presence']>[0]['duration'];
    enterDuration?: Parameters<ViewDefinition['presence']>[0]['duration'];
    leaveDuration?: Parameters<ViewDefinition['presence']>[0]['duration'];
    interrupt?: Parameters<ViewDefinition['presence']>[0]['interrupt'];
  } & Partial<PresencePath> = {};
  const requirePresence = (op: string) => {
    if (!presence) throw new TypeError(`[Authoring] presence.${op} requires view.presence`);
    return presence;
  };
  const declaration = host.def.feedback?.presence?.owner?.();
  const pathEnds = createPresencePathEnds(host);
  const applyStylePresence = () => {
    const style = host.def.feedback?.style?.presence;
    if (!declaration || !style) return;
    const { closed, entered } = presenceConfig;
    if (!closed || !entered) return;
    styleDispose?.();
    styleDispose = style(
      snapshotPresencePresentation({
        owner: declaration.ref,
        ...pathEnds({ closed, entered }),
        easing: presenceConfig.easing ?? [0.2, 0, 0, 1],
        ...(presenceConfig.channelEasing ? { channelEasing: presenceConfig.channelEasing } : {}),
      })
    );
  };
  const show = (shown: boolean) => {
    if (lifecycleOwned) return;
    host.run()?.lifecycle?.setPresent?.(shown);
  };

  return {
    overlay() {
      throw new TypeError('[Authoring] view.overlay needs the overlay module');
    },
    positioning() {
      throw new TypeError('[Authoring] view.positioning needs the overlay module');
    },
    boundary() {
      throw new TypeError('[Authoring] view.boundary needs the overlay module');
    },
    focusScope() {
      throw new TypeError('[Authoring] view.focusScope needs the overlay module');
    },
    presence(options: Parameters<ViewDefinition['presence']>[0]) {
      presenceOwner = declaration
        ? createFeedbackPresenceOwner(declaration, host.run)
        : createFallbackPresenceOwner();
      presenceConfig = {
        ...(options.duration !== undefined ? { duration: options.duration } : {}),
        ...(options.interrupt !== undefined ? { interrupt: options.interrupt } : {}),
        ...(options.easing !== undefined ? { easing: options.easing } : {}),
        ...(options.closed !== undefined ? { closed: options.closed } : {}),
        ...(options.entered !== undefined ? { entered: options.entered } : {}),
        ...(options.channelEasing !== undefined ? { channelEasing: options.channelEasing } : {}),
      };
      applyStylePresence();
      const reducedMotion = host.preference?.('preference.reducedMotion');
      const path =
        options.closed && options.entered ? followPath(presenceOwner, host.schedule) : undefined;
      const { motionSettled } = host;
      const report = (phase: PresencePhase, durationMs: number) => {
        path?.enter(phase, durationMs);
        if (options.onSample) host.deliver(options.onSample, { generation: 0, revision: 0, phase });
      };
      const current = (presence = createPresence(
        options.mode === 'immediate',
        show,
        report,
        options.until === 'motion' && motionSettled
          ? (end) => whenSettled(motionSettled, end, host.schedule)
          : path?.until,
        host.schedule
      ));
      host.def.lifecycle.onMounted?.(() => current.mounted(true));
      host.def.lifecycle.onUnmounted(() => current.mounted(false));
      host.sync(
        (read) => {
          const reduced =
            reducedMotion !== undefined && host.resolve(read, reducedMotion) === 'reduce';
          const durationOf = (
            input: Parameters<ViewDefinition['presence']>[0]['duration'] | undefined
          ) => {
            if (input === undefined) return 0;
            const raw = host.resolve(read, input);
            return raw < 0 ? raw : reduced ? 0 : raw;
          };
          const enterDuration = durationOf(presenceConfig.enterDuration ?? presenceConfig.duration);
          const leaveDuration = durationOf(presenceConfig.leaveDuration ?? presenceConfig.duration);
          const interrupt = (
            presenceConfig.interrupt === undefined
              ? 'reverse'
              : host.resolve(read, presenceConfig.interrupt)
          ) as PresenceInterrupt;
          return {
            present: Boolean(host.resolve(read, options.present)),
            enterDuration,
            leaveDuration,
            interrupt,
          };
        },
        (next) => {
          const { present, enterDuration, leaveDuration, interrupt } = next as {
            present: boolean;
            enterDuration: number;
            leaveDuration: number;
            interrupt: PresenceInterrupt;
          };
          current.configure({ enterDuration, leaveDuration, interrupt });
          current.set(present, present ? enterDuration : leaveDuration);
        }
      );
      host.def.lifecycle.onBeforeDispose(() => {
        disposed = true;
        current.dispose();
      });
    },
    capturePreparation() {
      return requirePresence('capturePreparation').capturePreparation();
    },
    presenceControl(action) {
      const current = requirePresence(action);
      if (action === 'enter') current.setTarget(true);
      else if (action === 'leave') current.setTarget(false);
      else current.complete();
    },
    presenceConfigure(patch: PresenceConfigurePatch) {
      if (disposed) throw new Error('[Authoring] view.presence configure after dispose');
      const current = requirePresence('configure');
      if (patch.coldEntryPreparation !== undefined)
        current.configure({ coldEntryPreparation: patch.coldEntryPreparation });
      if (patch.duration !== undefined) presenceConfig.duration = patch.duration;
      if (patch.enterDuration !== undefined) presenceConfig.enterDuration = patch.enterDuration;
      if (patch.leaveDuration !== undefined) presenceConfig.leaveDuration = patch.leaveDuration;
      if (patch.interrupt !== undefined) presenceConfig.interrupt = patch.interrupt;
      if (patch.easing !== undefined) presenceConfig.easing = patch.easing;
      if (patch.closed !== undefined) presenceConfig.closed = patch.closed;
      if (patch.entered !== undefined) presenceConfig.entered = patch.entered;
      if (patch.channelEasing !== undefined) presenceConfig.channelEasing = patch.channelEasing;
      if (!host.run()) applyStylePresence();
      if (
        typeof patch.duration === 'number' ||
        typeof patch.enterDuration === 'number' ||
        typeof patch.leaveDuration === 'number'
      )
        current.configure({
          ...(typeof patch.duration === 'number'
            ? { enterDuration: patch.duration, leaveDuration: patch.duration }
            : {}),
          ...(typeof patch.enterDuration === 'number'
            ? { enterDuration: patch.enterDuration }
            : {}),
          ...(typeof patch.leaveDuration === 'number'
            ? { leaveDuration: patch.leaveDuration }
            : {}),
        });
      if (typeof patch.interrupt === 'string') current.configure({ interrupt: patch.interrupt });
    },
    presenceInterrupt(mode) {
      const current = requirePresence('interrupt');
      presenceConfig.interrupt = mode;
      if (typeof mode === 'string') current.configure({ interrupt: mode });
    },
    presenceSetPresent(shown) {
      lifecycleOwned = true;
      host.run()?.lifecycle?.setPresent?.(shown);
    },
    presenceOwner() {
      return presenceOwner;
    },
  };
}
