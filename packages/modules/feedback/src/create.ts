import { runAllSteps as completeFeedbackCleanup } from '@proto.ui/core/internal';
import { createPresenceController } from './presence/controller';
import type { AnatomyPort } from '@proto.ui/module-anatomy';
import {
  MATERIAL_PAINT_RESERVATION_CAP,
  MaterialPaintReservationRegistry,
} from './material/paint-reservation';
import { OwnedDecorationRegistryModel } from './style/owned-decoration-registry';
import { OWNED_DECORATION_CAP, type OwnedDecorationBinding } from './style/owned-decoration-cap';
import type { OwnedDecorationTarget, DecorationStyleFrame } from '@proto.ui/core';
import { PRESENCE_PRESENTATION_SINK_CAP, PRESENCE_RUN_IN_CALLBACK_CAP } from './presence/sink';
import type { StatePort } from '@proto.ui/module-state';
import { snapshotResidentMotion, type ResidentMotionDeclaration } from '@proto.ui/core';
import {
  RESIDENT_MOTION_SINK_CAP,
  ROOT_MOTION_SINK_CAP,
  type ResidentMotionSink,
  type RootMotionSink,
  type RootMotionValues,
} from './motion/sink';
import { createMotionNumericSources } from './motion/numeric-sources';
import type { InstancePhase, MountPhase, ProtoPhase, StyleHandle } from '@proto.ui/core';
import {
  illegalPhase,
  snapshotMaterialCandidate,
  snapshotMaterialSlot,
  snapshotShaderPresentation,
  type ShaderPresentationDeclaration,
  type MaterialCandidate,
  type MaterialSlot,
  type MaterialIntentFrame,
} from '@proto.ui/core';
import { FeedbackStyleRecorder } from '@proto.ui/core';

import { createModule, defineModule, ModuleBase } from '@proto.ui/module-base';
import type { ModuleFactoryArgs } from '@proto.ui/module-base';

import type {
  FeedbackFacade,
  FeedbackModule,
  FeedbackPort,
  FeedbackRuntimeStyleDisposer,
} from './types';
import { EFFECTS_CAP } from './caps';
import { VISUAL_FEEDBACK_SINK_CAP, type VisualFeedbackSink } from './material/shared-sink';
import { OWNED_MATERIAL_ID } from './material/declaration-id';
import { SHADER_PRESENTATION_SINK_CAP, type ShaderPresentationSink } from './shader/sink';
import {
  MATERIAL_BINDING_FACTORY_CAP,
  type MaterialBinding,
  type MaterialBindingFactory,
} from './material/runtime-cap';
import {
  FINAL_STYLE_SINK_CAP,
  finalStyleFrame,
  snapshotFinalStyle,
  type FinalStyleSink,
} from './material/final-style-sink';

export function createFeedbackModule(ctx: ModuleFactoryArgs): FeedbackModule {
  const { init, caps, deps } = ctx;

  return createModule<'feedback', 'instance', FeedbackFacade, FeedbackPort>({
    name: 'feedback',
    scope: 'instance',
    init,
    caps,
    deps,
    build: ({ init, caps }) => {
      const cap = <T>(token: import('@proto.ui/core').CapToken<T>): T | null =>
        caps.has(token) ? caps.get(token) : null;
      let feedbackTransition = 0;
      const decoration = new OwnedDecorationRegistryModel();
      const decorationRules = new Map<OwnedDecorationTarget, object>();
      let decorationBound = false;
      let decorationTerminal = false;
      let decorationLease: object | null = null;
      const motionDeclarations = new Set<ResidentMotionDeclaration>();
      let motionSink: ResidentMotionSink | null = null;
      let motionView = 0;
      let recorder = new FeedbackStyleRecorder();
      let dirty = false;
      let disposed = false;
      let viewEpoch = 0;
      let visualRevision = 0;
      let visualSink: FinalStyleSink | VisualFeedbackSink | null = null;
      let visualSinkKind: 'visual' | 'final' | null = null;
      let visualSinkView = 0;
      let pendingProjection: StyleHandle | null = null;
      let material: MaterialBinding | null = null;
      let materialFactory: MaterialBindingFactory | null = null;
      let sharedSlot: MaterialSlot | null = null;
      const materialContributions = new Map<object, readonly MaterialCandidate[]>();
      let shaderDeclaration: ShaderPresentationDeclaration | null = null;
      let shaderSink: ShaderPresentationSink | null = null;
      // Physical shader bindings also change when a capability is replaced
      // within one mounted view. Never reuse a released binding generation.
      let shaderSinkView = 0;
      const markDirty = () => {
        dirty = true;
        pendingProjection = null;
      };
      const releaseMotionSink = () => {
        const sink = motionSink;
        motionSink = null;
        sink?.release(motionView);
      };
      const releaseShaderSink = () => {
        const sink = shaderSink;
        shaderSink = null;
        sink?.release(shaderSinkView);
      };
      const releaseVisualSink = () => {
        const sink = visualSink;
        const view = visualSinkView;
        visualSink = null;
        visualSinkKind = null;
        sink?.release(view);
      };
      const invalidate = () => {
        markDirty();
        const sys = (impl as any).sys;
        if (sys?.execPhase() === 'callback' && sys.deferAfterCallback)
          sys.deferAfterCallback(() => {
            if (!disposed) impl.flushIfPossible();
          });
        else impl.flushIfPossible();
      };
      class Impl extends ModuleBase {
        readonly paintReservations = new MaterialPaintReservationRegistry(
          () => deps.tryPort<AnatomyPort>('anatomy') ?? null
        );
        reserveMaterial(declaration: import('@proto.ui/core').MaterialPaintReservationDeclaration) {
          this.ensureSetup('def.feedback.material.reserve');
          if (!this.caps.has(MATERIAL_PAINT_RESERVATION_CAP))
            throw new Error(
              '[feedback.material] paint-reservation template unsupported by this target'
            );
          return this.paintReservations.declare(declaration);
        }
        hasDecorationTargets(): boolean {
          return decorationRules.size > 0;
        }
        captureDecorationLease(): object {
          if (!decorationLease || decorationTerminal)
            throw new Error('[feedback] decoration view is not active');
          return decorationLease;
        }
        declareDecoration(): OwnedDecorationTarget {
          this.ensureSetup('def.feedback.style.declareDecoration');
          if (!this.caps.has(OWNED_DECORATION_CAP))
            throw new Error('[feedback] owned-decoration unsupported by this adapter');
          const target = decoration.declareTarget() as OwnedDecorationTarget;
          decorationRules.set(target, decoration.declareContribution(target, 'rule'));
          return target;
        }
        useDecoration(target: OwnedDecorationTarget, handles: StyleHandle[]): () => void {
          this.ensureSetup('def.feedback.style.to.use');
          const owner = decoration.declareContribution(target, 'setup');
          decoration.replace(owner, ...handles);
          return () => {
            this.ensureSetup('def.feedback.style.to.use:dispose');
            decoration.withdraw(owner);
          };
        }
        validateDecorationTemplate(targets: readonly OwnedDecorationTarget[]): void {
          if (!targets.length && !decorationRules.size) return;
          this.ensureNotDisposed('decoration.template');
          if (!this.caps.has(OWNED_DECORATION_CAP))
            throw new Error('[feedback] owned-decoration unsupported by this adapter');
          if (decorationTerminal)
            throw new Error('[feedback] decoration structural rebind unsupported');
          const seen = new Set<OwnedDecorationTarget>();
          for (const target of targets) {
            decoration.snapshot(target);
            if (seen.has(target)) throw new Error('[feedback] duplicate decoration binding');
            seen.add(target);
          }
          if (seen.size !== decorationRules.size)
            throw new Error('[feedback] missing decoration binding');
        }
        bindDecorations(bindings: readonly OwnedDecorationBinding[], lease: object): void {
          if (!bindings.length && !decorationRules.size) return;
          const checkLease = () => {
            if (decorationBound)
              throw new Error('[feedback] decoration structural rebind unsupported');
            if (!lease || lease !== decorationLease || decorationTerminal)
              throw new Error('[feedback] stale decoration view lease');
          };
          checkLease();
          // Read hostile accessors only once, before any binding is published.
          const copied = bindings.map((binding) => ({
            target: binding.target,
            sink: binding.sink,
          }));
          for (const binding of copied)
            if (typeof binding.sink !== 'function')
              throw new Error('[feedback] invalid decoration sink');
          checkLease();
          this.validateDecorationTemplate(copied.map((binding) => binding.target));
          checkLease();
          decorationBound = true;
          decoration.bindAll(copied);
        }
        snapshotDecorationFrame(
          frames: readonly DecorationStyleFrame[]
        ): Map<OwnedDecorationTarget, StyleHandle[]> {
          const next = new Map<OwnedDecorationTarget, StyleHandle[]>();
          for (const frame of frames) {
            const target = frame.target;
            decoration.snapshot(target);
            if (next.has(target)) throw new Error('[feedback] duplicate decoration frame');
            const handles = frame.handles.map((h) => ({ kind: h.kind, tokens: [...h.tokens] }));
            const validator = new FeedbackStyleRecorder();
            validator.use(...handles);
            next.set(target, handles);
          }
          return next;
        }
        replaceDecorationFrame(next: Map<OwnedDecorationTarget, StyleHandle[]>): void {
          if (decorationTerminal) {
            if (next.size) throw new Error('[feedback] decoration lifetime ended');
            return;
          }
          for (const [target, owner] of decorationRules)
            decoration.replace(owner, ...(next.get(target) ?? []));
        }

        private presence = createPresenceController({
          setup: (op) => this.ensureSetup(op),
          runtime: (op) => {
            this.ensureRuntime(op);
            this.sys?.ensureCallback(op);
          },
          invalidate,
          callbackContext: () => this.sys?.getCallbackCtx(),
          dispatch: (callback) => {
            if (this.sys?.execPhase() === 'callback') callback();
            else {
              const run = cap(PRESENCE_RUN_IN_CALLBACK_CAP);
              if (!run)
                throw new Error('[feedback.presence] Callback scope capability unavailable');
              run(callback);
            }
          },
          watch: (source, callback) => {
            const state = deps.tryPort<StatePort>('state');
            if (!state) throw new Error('[feedback.presence] State registry unavailable');
            return state.watch(
              source as import('@proto.ui/core').OwnedStateHandle<string>,
              (_run, event) => {
                if (event.type === 'next') callback();
              }
            );
          },
          sink: () => cap(PRESENCE_PRESENTATION_SINK_CAP),
          fallback: (style) => {
            const effects = cap(EFFECTS_CAP);
            if (effects) {
              effects.queueStyle(style);
              effects.requestFlush();
            }
          },
        });
        presenceFacade() {
          return this.presence.facade;
        }
        declarePresence(value: import('@proto.ui/core').PresencePresentationDeclaration) {
          if (shaderDeclaration)
            throw new Error('[feedback.shader] Combined presence projection unavailable');
          if (motionDeclarations.size)
            throw new Error('[feedback.presence] Resident/presence channel ownership overlap');
          return this.presence.declare(value);
        }
        private motionNumbers = createMotionNumericSources({
          expose: (key) => deps.tryPort<{ get(key: string): unknown }>('expose')?.get(key),
          state: () => deps.tryPort<StatePort>('state'),
          invalidate,
        });
        registerMotionSource(source: object): void {
          this.ensureSetup('feedback.motion.registerSource');
          this.motionNumbers.register(source);
        }
        private rootMotionDeclared = false;
        private rootMotion: RootMotionValues | null = null;
        private rootMotionSink: RootMotionSink | null = null;
        declareRootMotion(): (values: RootMotionValues) => void {
          this.ensureSetup('def.view.motion');
          if (this.rootMotionDeclared)
            throw new Error('[feedback.motion] One root motion per instance');
          this.rootMotionDeclared = true;
          return (values) => {
            if (disposed) return;
            this.rootMotion = values;
            this.commitRootMotion();
          };
        }
        private commitRootMotion(): void {
          const sink = cap(ROOT_MOTION_SINK_CAP);
          if (this.rootMotionSink !== sink) this.releaseRootMotion();
          if (!this.rootMotion || !sink || !this.canProject()) return;
          this.rootMotionSink = sink;
          sink.commit(this.rootMotion);
        }
        rootMotionSettled(done: () => void): () => void {
          if (!this.rootMotionDeclared)
            throw new Error("[Authoring] presence until 'motion' requires def.view.motion");
          if (this.rootMotionSink) return this.rootMotionSink.settled(done);
          done();
          return () => {};
        }
        private releaseRootMotion(): void {
          const sink = this.rootMotionSink;
          this.rootMotionSink = null;
          sink?.release();
        }
        declareMotion(declaration: ResidentMotionDeclaration): () => void {
          this.ensureSetup('def.feedback.style.transition');
          if (shaderDeclaration)
            throw new Error('[feedback.shader] Combined resident motion projection unavailable');
          if (this.presence.declared)
            throw new Error('[feedback.presence] Resident/presence channel ownership overlap');
          const copy = snapshotResidentMotion(declaration);
          if (
            [...motionDeclarations].some((existing) =>
              existing.properties.some((p) => copy.properties.includes(p))
            )
          )
            throw new Error('[feedback.motion] Overlapping channel declarations');
          motionDeclarations.add(copy);
          markDirty();
          return () => {
            this.ensureSetup('def.feedback.style.transition:dispose');
            motionDeclarations.delete(copy);
            markDirty();
          };
        }

        declareShader(declaration: ShaderPresentationDeclaration): () => void {
          this.ensureSetup('def.feedback.material.shader');
          const available = () => {
            if (
              shaderDeclaration ||
              sharedSlot ||
              material ||
              init.declarations.some((item) => item.id === OWNED_MATERIAL_ID)
            )
              throw new Error('[feedback.shader] One material owner per instance');
            if (this.presence.declared || motionDeclarations.size)
              throw new Error('[feedback.shader] Combined motion projection unavailable');
          };
          available();
          const owned = snapshotShaderPresentation(declaration);
          available();
          shaderDeclaration = owned;
          markDirty();
          return () => {
            this.ensureSetup('def.feedback.material.shader:dispose');
            if (shaderDeclaration !== owned) return;
            shaderDeclaration = null;
            markDirty();
          };
        }

        shaderDiagnostics(): readonly string[] {
          if (!shaderDeclaration) return Object.freeze([]);
          return Object.freeze(
            this.caps.has(SHADER_PRESENTATION_SINK_CAP)
              ? [...(shaderSink?.diagnostics?.() ?? [])]
              : ['shader-host-unavailable']
          );
        }

        declareMaterial(slot: MaterialSlot): () => void {
          this.ensureSetup('def.feedback.material.declare');
          if (
            shaderDeclaration ||
            sharedSlot ||
            init.declarations.some((item) => item.id === OWNED_MATERIAL_ID)
          )
            throw new Error('One material slot per instance; private and shared slots cannot mix');
          const owned = snapshotMaterialSlot(slot);
          sharedSlot = owned;
          markDirty();
          return () => {
            this.ensureSetup('def.feedback.material.declare:dispose');
            if (sharedSlot !== owned) return;
            sharedSlot = null;
            materialContributions.clear();
            markDirty();
          };
        }

        useMaterial(candidate: MaterialCandidate): () => void {
          this.ensureSetup('def.feedback.material.use');
          if (!sharedSlot) throw new Error('Declare the material slot before contributing');
          const key = {};
          materialContributions.set(key, [snapshotMaterialCandidate(candidate)]);
          markDirty();
          return () => {
            this.ensureSetup('def.feedback.material.use:dispose');
            if (materialContributions.delete(key)) markDirty();
          };
        }

        exportMaterialFrame(): MaterialIntentFrame {
          return Object.freeze({
            slot: sharedSlot,
            candidates: Object.freeze(sharedSlot ? [...materialContributions.values()].flat() : []),
          });
        }

        motionDiagnostics(): readonly string[] {
          return Object.freeze(
            motionDeclarations.size && !this.caps.has(RESIDENT_MOTION_SINK_CAP)
              ? ['resident-motion-host-unavailable']
              : [...(motionSink?.diagnostics?.() ?? [])]
          );
        }

        materialDiagnostics(): readonly string[] {
          if (sharedSlot && this.presence.declared)
            return Object.freeze(['material-presence-host-unavailable']);
          return Object.freeze(
            sharedSlot && !this.caps.has(VISUAL_FEEDBACK_SINK_CAP)
              ? ['material-host-unavailable']
              : []
          );
        }

        replaceVisualRuntime(
          previous: FeedbackRuntimeStyleDisposer | null,
          handles: readonly StyleHandle[],
          candidates: readonly MaterialCandidate[],
          decorations: readonly DecorationStyleFrame[] = []
        ): FeedbackRuntimeStyleDisposer | null {
          this.ensureRuntime('rule.feedback.visual.replace');
          const decorationFrame = this.snapshotDecorationFrame(decorations);
          if (candidates.length && !sharedSlot)
            throw new Error('Material Rule requires a declared slot');
          // Validate complete replacements before retiring the previous owner.
          const copied = candidates.map(snapshotMaterialCandidate);
          const unUse = handles.length ? recorder.useRuntime(...handles) : null;
          const key = {};
          previous?.({ flush: false });
          if (copied.length) materialContributions.set(key, copied);
          this.replaceDecorationFrame(decorationFrame);
          markDirty();
          try {
            this.flushIfPossible();
          } catch (error) {
            if (this.mountPhase === 'mounting') {
              unUse?.();
              if (decorationFrame.size) this.replaceDecorationFrame(new Map());
              materialContributions.delete(key);
              markDirty();
              throw error;
            }
            queueMicrotask(() => {
              throw error;
            });
          }
          if (!unUse && !copied.length && !decorationFrame.size) return null;
          let removed = false;
          return (options = {}) => {
            if (disposed || removed) return;
            removed = true;
            unUse?.();
            if (options.flush !== false) this.replaceDecorationFrame(new Map());
            materialContributions.delete(key);
            markDirty();
            if (options.flush !== false) this.flushIfPossible();
          };
        }

        /** setup-only */
        useStyle(handles: StyleHandle[]): () => void {
          this.ensureSetup('def.feedback.style.use');

          const unUse = recorder.use(...handles);
          markDirty();

          return () => {
            this.ensureSetup('def.feedback.style.unUse');
            unUse();
            markDirty();
          };
        }

        /** internal runtime base style contribution, used by rule execution */
        useStyleRuntime(handles: StyleHandle[]): FeedbackRuntimeStyleDisposer {
          const op = 'rule.feedback.style.use';
          this.ensureNotDisposed(op);
          if (this.protoPhase === 'setup') {
            throw illegalPhase(op, this.protoPhase, {
              prototypeName: init.prototypeName,
              hint: `Use 'def' only during setup.`,
            });
          }
          const unUse = recorder.useRuntime(...handles);
          markDirty();
          this.flushIfPossible();
          return this.createRuntimeStyleDisposer(unUse);
        }

        replaceStyleRuntime(
          previous: FeedbackRuntimeStyleDisposer | null,
          handles: StyleHandle[]
        ): FeedbackRuntimeStyleDisposer | null {
          const op = 'rule.feedback.style.replace';
          this.ensureNotDisposed(op);
          if (this.protoPhase === 'setup') {
            throw illegalPhase(op, this.protoPhase, {
              prototypeName: init.prototypeName,
              hint: `Use 'def' only during setup.`,
            });
          }
          previous?.({ flush: false });
          const next = handles.length > 0 ? recorder.useRuntime(...handles) : null;
          markDirty();
          try {
            this.flushIfPossible();
          } catch (error) {
            if (this.mountPhase === 'mounting') {
              // The disposer cannot reach Rule while activation throws. Release
              // that contribution before the host rolls back this view epoch.
              next?.();
              markDirty();
              throw error;
            }
            // Rule's semantic replacement is complete even if the host fails.
            // Return its disposer so subsequent evaluations can remove it, and
            // let later semantic observers run. Projection remains retryable.
            queueMicrotask(() => {
              throw error;
            });
          }
          return next ? this.createRuntimeStyleDisposer(next) : null;
        }

        /** runtime-only public patch API */
        patchStyle(handles: StyleHandle[]): void {
          this.ensureRuntime('run.feedback.style.patch');
          recorder.patch(...handles);
          markDirty();
          this.flushIfPossible();
        }

        /** runtime-only public suppress API */
        suppressStyle(handles: StyleHandle[]): void {
          this.ensureRuntime('run.feedback.style.suppress');
          recorder.suppress(...handles);
          markDirty();
          this.flushIfPossible();
        }

        /** runtime-only public clear API */
        clearStylePatch(): void {
          this.ensureRuntime('run.feedback.style.clearPatch');
          recorder.clearPatch();
          markDirty();
          this.flushIfPossible();
        }

        /** internal: record tokens without v0 validation (setup or runtime) */
        useStyleUnsafe(handles: StyleHandle[]): () => void {
          this.ensureNotDisposed('feedback.style.useUnsafe');
          const unUse = recorder.useUnsafe(...handles);
          markDirty();
          this.flushIfPossible();

          return () => {
            if (disposed) return;
            unUse();
            markDirty();
            this.flushIfPossible();
          };
        }

        /** pure snapshot */
        shouldRetainStyleRule(tokens: readonly string[]): boolean {
          // Until the optimizer supplies complete final geometry/paint
          // provenance, shared material keeps every style Rule in the
          // evaluator. A token-prefix guess is not complete provenance.
          if (sharedSlot || shaderDeclaration || motionDeclarations.size) return true;
          return (
            material !== null &&
            tokens.some((token) => /^(bg-|backdrop-|shadow|rounded|text-)/.test(token))
          );
        }

        exportMerged(): StyleHandle {
          const { tokens } = recorder.export();
          return { kind: 'tw', tokens };
        }

        override onProtoPhase(phase: ProtoPhase): void {
          super.onProtoPhase(phase);
          if (phase === 'mounted') this.flushIfPossible();
        }

        override onInstancePhase(phase: InstancePhase): void {
          super.onInstancePhase(phase);
          if (phase === 'disposing' || phase === 'disposed') {
            feedbackTransition++;
            decorationTerminal = true;
            decorationLease = null;
            decorationBound = false;
            completeFeedbackCleanup([
              () => this.paintReservations.dispose(),
              () => decoration.dispose(),
            ]);
          }
        }

        override onMountPhase(phase: MountPhase, epoch: number): void {
          if (epoch < viewEpoch) return;
          const transition = ++feedbackTransition;
          const inTransition = (action: () => void) => () => {
            if (transition === feedbackTransition) action();
          };
          super.onMountPhase(phase, epoch);
          if (phase === 'unmounting' || phase === 'detached') decorationLease = null;
          else if (phase === 'mounting' && (epoch > viewEpoch || !decorationLease))
            decorationLease = Object.freeze({});
          // Temporary view detachment is not terminal instance disposal. Keep
          // logical targets/intent, but revoke every old physical sink first.
          if (
            decorationBound &&
            epoch >= viewEpoch &&
            (phase === 'unmounting' || phase === 'detached' || epoch > viewEpoch)
          ) {
            decorationBound = false;
            decoration.suspendBindings();
          }
          const oldEpoch = viewEpoch;
          viewEpoch = epoch;
          if (phase === 'unmounting' || phase === 'detached' || epoch !== oldEpoch) {
            markDirty();
            completeFeedbackCleanup([
              () => this.paintReservations.setActive(false),
              inTransition(releaseVisualSink),
              inTransition(releaseMotionSink),
              inTransition(() => this.releaseRootMotion()),
              inTransition(() => this.presence.release()),
              inTransition(releaseShaderSink),
            ]);
          }
          if (transition !== feedbackTransition) return;
          if (phase === 'mounting' || phase === 'mounted') this.paintReservations.setActive(true);
          if (transition !== feedbackTransition) return;
          if (phase === 'mounting') {
            this.ensureMaterialBinding();
            material?.connect();
            // A fresh view epoch owns a fresh EffectsPort. Replay the retained
            // instance style before the host commit so the first materialized
            // frame already carries its baseline tokens.
            this.afterRenderCommit();
          }
        }

        protected override onCapsEpoch(_epoch: number): void {
          if (disposed) return;
          const transition = ++feedbackTransition;
          markDirty();
          const shaderCap = cap(SHADER_PRESENTATION_SINK_CAP);
          const motionCap = cap(RESIDENT_MOTION_SINK_CAP);
          const styleSelected =
            !(shaderDeclaration && shaderCap) &&
            !this.presence.declared &&
            !(motionDeclarations.size && motionCap);
          const visualCap = styleSelected ? cap(VISUAL_FEEDBACK_SINK_CAP) : null;
          const finalCap = styleSelected && !visualCap ? cap(FINAL_STYLE_SINK_CAP) : null;
          const next = visualCap ?? finalCap;
          const nextKind = visualCap ? 'visual' : finalCap ? 'final' : null;
          completeFeedbackCleanup([
            () => shaderSink && shaderSink !== shaderCap && releaseShaderSink(),
            () => this.presence.release(true, true),
            () => this.ensureMaterialBinding(),
            () => motionSink && motionSink !== motionCap && releaseMotionSink(),
            () => this.commitRootMotion(),
            () =>
              visualSink &&
              (visualSink !== next || visualSinkKind !== nextKind) &&
              releaseVisualSink(),
          ]);
          if (disposed || transition !== feedbackTransition) return;
          // Capability replacement must replay the current logical result even
          // when the previous host had already consumed it.
          this.flushIfPossible();
        }

        private hasOutput(): boolean {
          return !!(
            (shaderDeclaration && cap(SHADER_PRESENTATION_SINK_CAP)) ||
            cap(PRESENCE_PRESENTATION_SINK_CAP) ||
            cap(RESIDENT_MOTION_SINK_CAP) ||
            cap(VISUAL_FEEDBACK_SINK_CAP) ||
            cap(FINAL_STYLE_SINK_CAP) ||
            cap(EFFECTS_CAP)
          );
        }

        private ensureMaterialBinding(): void {
          const factory = cap(MATERIAL_BINDING_FACTORY_CAP);
          if (!factory) return;
          if (materialFactory) {
            if (materialFactory !== factory)
              throw new Error('Material semantics cannot change within an instance');
            return;
          }
          const nextMaterial = factory(init.declarations, deps, () => {
            markDirty();
            this.flushIfPossible();
          });
          if (nextMaterial && shaderDeclaration) {
            nextMaterial.dispose();
            throw new Error('[feedback.shader] One material owner per instance');
          }
          material = nextMaterial;
          materialFactory = factory;
          if (this.canProject()) material?.connect();
        }

        private projectFinalStyle(handle: StyleHandle): void {
          const revision = ++visualRevision;
          const stale = () => disposed || revision !== visualRevision;
          const style = snapshotFinalStyle(handle);
          const pending = { ...style, tokens: [...style.tokens] };
          if (!cap(RESIDENT_MOTION_SINK_CAP)) this.motionNumbers.snapshot([]);
          try {
            const shaderCap = shaderDeclaration ? cap(SHADER_PRESENTATION_SINK_CAP) : null;
            const motionCap = motionDeclarations.size ? cap(RESIDENT_MOTION_SINK_CAP) : null;
            const visualCap = cap(VISUAL_FEEDBACK_SINK_CAP);
            const finalCap = cap(FINAL_STYLE_SINK_CAP);
            if (shaderCap) {
              // Retire a style-only fallback before handing its paint to the
              // shader host. Reentrant capability changes must win this attempt.
              releaseVisualSink();
              if (stale()) return;
              const sink = cap(SHADER_PRESENTATION_SINK_CAP);
              if (!sink) {
                markDirty();
                return;
              }
              if (shaderSink !== sink) {
                shaderSink = sink;
                shaderSinkView = Math.max(shaderSinkView + 1, viewEpoch);
              }
              sink.commit(
                Object.freeze({
                  view: shaderSinkView,
                  revision,
                  style,
                  declaration: shaderDeclaration!,
                })
              );
            } else if (this.presence.declared) {
              if (material)
                throw new Error('[feedback.presence] Combined material projection unavailable');
              releaseVisualSink();
              if (stale()) return;
              // Presence owns the style fallback until an atomic host can consume both frames.
              this.presence.commit(pending, viewEpoch, revision);
            } else if (motionCap) {
              // Optical material needs an atomic combined consumer; never let two
              // independently scheduled writers contend for paint ownership.
              if (sharedSlot || material)
                throw new Error('[feedback.motion] Combined material projection unavailable');
              releaseVisualSink();
              if (stale()) return;
              const sink = cap(RESIDENT_MOTION_SINK_CAP);
              if (!sink) {
                markDirty();
                return;
              }
              motionSink = sink;
              motionView = viewEpoch;
              sink.commit(
                Object.freeze({
                  view: viewEpoch,
                  revision,
                  style: pending,
                  declarations: Object.freeze([...motionDeclarations]),
                  ...this.motionNumbers.snapshot(
                    [...motionDeclarations].some((declaration) =>
                      declaration.properties.includes('width')
                    )
                      ? pending.tokens
                      : []
                  ),
                })
              );
            } else if (visualCap) {
              visualSink = visualCap;
              visualSinkKind = 'visual';
              visualSinkView = viewEpoch;
              visualCap.commit(
                Object.freeze({
                  view: viewEpoch,
                  revision,
                  style,
                  material: this.exportMaterialFrame(),
                })
              );
            } else if (finalCap) {
              visualSink = finalCap;
              visualSinkKind = 'final';
              visualSinkView = viewEpoch;
              finalCap.commit(
                finalStyleFrame(handle, viewEpoch, revision, material?.snapshot() ?? null)
              );
            } else {
              const effects = this.caps.get(EFFECTS_CAP);
              effects.queueStyle(handle);
              effects.requestFlush();
            }
            if (revision === visualRevision) pendingProjection = null;
          } catch (error) {
            // A newer reentrant publication supersedes this attempt. Otherwise
            // retain its exact post-patch input, including temporary Rule input.
            if (!disposed && revision === visualRevision) {
              dirty = true;
              pendingProjection = pending;
            }
            throw error;
          }
        }

        flushIfPossible(): void {
          if (this.protoPhase === 'setup') return;
          if (!this.canProject()) return;
          if (!dirty) return;

          if (!this.hasOutput()) {
            // onCapsEpoch retries the retained logical state.
            return;
          }

          const merged = pendingProjection ?? recorder.exportRootEffect();

          // mark clean before calling host
          dirty = false;

          this.projectFinalStyle(merged);
        }

        /** runtime: apply merged style directly (rule / adapter) */
        applyMergedStyle(handle: StyleHandle): void {
          if (this.protoPhase === 'setup' || !this.canProject()) return;
          if (!this.hasOutput()) {
            const epoch = viewEpoch;
            this.defer(() => {
              if (!disposed && epoch === viewEpoch) this.applyMergedStyle(handle);
            });
            return;
          }
          const merged = recorder.exportRootEffect(handle);
          this.projectFinalStyle(merged);
        }

        afterRenderCommit(): void {
          if (!this.canProject()) return;
          this.paintReservations.refresh();
          this.commitRootMotion();
          // A structural commit may replace the current materialized root.
          // Runtime ProtoPhase intentionally remains `setup` until the first
          // commit completes. Mounting is nevertheless after prototype setup,
          // so replay must not use flushIfPossible's setup-phase guard.
          if (!this.hasOutput()) return;
          this.projectFinalStyle(recorder.exportRootEffect());
        }

        /** optional: runtime/adapter can call this after flush tick */
        onEffectsFlushed(): void {
          if (!this.canProject()) return;
          if (
            dirty &&
            ((shaderDeclaration !== null && this.caps.has(SHADER_PRESENTATION_SINK_CAP)) ||
              this.caps.has(VISUAL_FEEDBACK_SINK_CAP) ||
              this.caps.has(FINAL_STYLE_SINK_CAP))
          ) {
            this.flushIfPossible();
            return;
          }
          if (dirty && this.caps.has(EFFECTS_CAP)) {
            this.caps.get(EFFECTS_CAP).requestFlush();
          }
        }

        dispose(): void {
          if (disposed) return;
          disposed = true;
          feedbackTransition++;
          decorationTerminal = true;
          decorationLease = null;
          completeFeedbackCleanup([
            () => this.paintReservations.dispose(),
            () => decoration.dispose(),
            () => this.motionNumbers.dispose(),
            () => this.presence.dispose(),
            releaseVisualSink,
            releaseMotionSink,
            () => this.releaseRootMotion(),
            releaseShaderSink,
            () => material?.dispose(),
            () => {
              recorder = new FeedbackStyleRecorder();
              sharedSlot = null;
              shaderDeclaration = null;
              materialContributions.clear();
              dirty = false;
              pendingProjection = null;
              // Discard deferred view work while its entry guards are terminal.
              this.flushPending();
            },
          ]);
        }

        private canProject(): boolean {
          return (
            !disposed &&
            this.instancePhase !== 'disposing' &&
            this.instancePhase !== 'disposed' &&
            (this.mountPhase === 'mounting' || this.mountPhase === 'mounted')
          );
        }

        private ensureNotDisposed(op: string): void {
          if (disposed) throw new Error(`[feedback] disposed. op=${op}`);
          this.sys?.ensureNotDisposed(op);
        }

        protected override ensureSetup(op: string): void {
          this.ensureNotDisposed(op);
          super.ensureSetup(op, {
            hint: `Use 'run' inside runtime callbacks, not 'def'.`,
          });
        }

        private ensureRuntime(op: string): void {
          this.ensureNotDisposed(op);
          this.sys?.ensureRuntime(op);
          if (!this.sys && this.protoPhase === 'setup') {
            throw illegalPhase(op, this.protoPhase, {
              prototypeName: init.prototypeName,
              hint: `Use 'run' only after setup.`,
            });
          }
        }

        private createRuntimeStyleDisposer(unUse: () => void): FeedbackRuntimeStyleDisposer {
          return (options = {}) => {
            if (disposed) return;
            unUse();
            markDirty();
            if (options.flush !== false) this.flushIfPossible();
          };
        }
      }

      const impl = new Impl(caps, init.prototypeName);

      const facade: FeedbackFacade = {
        presence: impl.presenceFacade(),
        motion: {
          registerSource: (source) => impl.registerMotionSource(source),
          declareRoot: () => impl.declareRootMotion(),
          settled: (done) => impl.rootMotionSettled(done),
        },
        material: {
          reserve: (declaration) => impl.reserveMaterial(declaration),
          hasReservations: () => impl.paintReservations.hasDeclarations,
          validateReservationTemplate: (targets) =>
            impl.paintReservations.validateTemplate(targets),
          shader: (declaration) => impl.declareShader(declaration),
          declare: (slot) => impl.declareMaterial(slot),
          use: (candidate) => impl.useMaterial(candidate),
        },
        style: {
          declareDecoration: () => impl.declareDecoration(),
          to: (target) => ({ use: (...handles) => impl.useDecoration(target, handles) }),
          hasDecorationTargets: () => impl.hasDecorationTargets(),
          captureDecorationLease: () => impl.captureDecorationLease(),
          validateDecorationTemplate: (targets) => impl.validateDecorationTemplate(targets),
          transition: (declaration) => impl.declareMotion(declaration),
          presence: (declaration) => impl.declarePresence(declaration),
          use: (...handles) => impl.useStyle(handles),
          patch: (...handles) => impl.patchStyle(handles),
          suppress: (...handles) => impl.suppressStyle(handles),
          clearPatch: () => impl.clearStylePatch(),
          exportMerged: () => impl.exportMerged(),
        },
      };

      return {
        facade,
        port: {
          supportsOwnedDecoration: true,
          hasDecorationTargets: () => impl.hasDecorationTargets(),
          captureDecorationLease: () => impl.captureDecorationLease(),
          bindDecorations: (bindings, lease) => impl.bindDecorations(bindings, lease),
          replaceVisualRuntime: (previous, handles, candidates, decorations) =>
            impl.replaceVisualRuntime(previous, handles, candidates, decorations),
          exportMaterialFrame: () => impl.exportMaterialFrame(),
          materialDiagnostics: () => impl.materialDiagnostics(),
          shaderDiagnostics: () => impl.shaderDiagnostics(),
          motionDiagnostics: () => impl.motionDiagnostics(),
          shouldRetainStyleRule: (tokens) => impl.shouldRetainStyleRule(tokens),
          applyMergedStyle: (h) => impl.applyMergedStyle(h),
          useStyleRuntime: (...handles) => impl.useStyleRuntime(handles),
          replaceStyleRuntime: (previous, ...handles) =>
            impl.replaceStyleRuntime(previous, handles),
          patchStyle: (...handles) => impl.patchStyle(handles),
          suppressStyle: (...handles) => impl.suppressStyle(handles),
          clearStylePatch: () => impl.clearStylePatch(),
          useStyleUnsafe: (...handles) => impl.useStyleUnsafe(handles),
        } satisfies FeedbackPort,
        hooks: {
          dispose: () => impl.dispose(),
          onInstancePhase: (p: InstancePhase) => impl.onInstancePhase(p),
          onMountPhase: (p: MountPhase, epoch: number) => impl.onMountPhase(p, epoch),
          onProtoPhase: (p: ProtoPhase) => impl.onProtoPhase(p),
          afterRenderCommit: () => impl.afterRenderCommit(),
          flushIfPossible: () => impl.flushIfPossible(),
          onEffectsFlushed: () => impl.onEffectsFlushed(),
        } as any,
      };
    },
  });
}

export const FeedbackModuleDef = defineModule({
  name: 'feedback',
  resourceOwnership: 'mixed',
  deps: [],
  optionalDeps: ['expose', 'state', 'anatomy'],
  create: createFeedbackModule,
});
