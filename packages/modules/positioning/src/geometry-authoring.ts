import { HOST_ELEMENT_CAP } from '@proto.ui/core';
import type { GeometrySample } from '@proto.ui/core/authoring';
import { ModuleBase, type ModuleFactoryArgs } from '@proto.ui/module-base';
import { ViewGeometry } from './web/view-geometry';

export type GeometryAuthoringMode = 'exact' | 'at-least';

export type GeometryAuthoringOptions = Readonly<{
  mode?: GeometryAuthoringMode;
  report?: (sample: GeometrySample) => void;
}>;

export type GeometryAuthoringRequest = Readonly<{ revision: number; request: number }>;

export type GeometryAuthoringHandle = Readonly<{
  sync(request: GeometryAuthoringRequest): void;
  beginRender(): void;
}>;

/** Runs the web ViewGeometry for one authored view, attached to the host element. */
export class GeometryAuthoringModuleImpl extends ModuleBase {
  private declared = false;
  private geometry: ViewGeometry | undefined;
  private report: ((sample: GeometrySample) => void) | undefined;
  private latestRevision: number | undefined;
  private latestRequest: number | undefined;
  private renderRevision: number | undefined;
  private publishedRevision: number | undefined;
  private unavailableRequest: number | undefined;
  private controller: AbortController | undefined;
  private attached: HTMLElement | null = null;
  private terminal = false;
  private dispatchCallback: (callback: () => void) => void = (callback) => callback();

  constructor(caps: ModuleFactoryArgs['caps']) {
    super(caps);
  }

  setCallbackDispatcher(dispatch: (callback: () => void) => void): void {
    if (!this.terminal) this.dispatchCallback = dispatch;
  }

  declare(options: GeometryAuthoringOptions = {}): GeometryAuthoringHandle {
    this.sys.ensureSetup('geometry.declare');
    if (this.declared)
      throw new Error('[Positioning] One geometry view may be declared per instance.');
    if (options.mode !== undefined && options.mode !== 'exact' && options.mode !== 'at-least')
      throw new TypeError('[Positioning] Geometry mode must be exact or at-least.');
    this.declared = true;
    this.report = options.report;
    this.geometry = new ViewGeometry(options.mode);
    return Object.freeze({
      sync: (request) => {
        if (this.terminal || !this.geometry) return;
        const { revision, request: requested } = request;
        if (
          !Number.isSafeInteger(revision) ||
          !Number.isSafeInteger(requested) ||
          revision < 0 ||
          requested < 0
        )
          throw new RangeError('Invalid view revision');
        if (this.publishedRevision !== undefined && revision < this.publishedRevision) return;
        this.publishedRevision = revision;
        this.latestRevision = revision;
        this.latestRequest = requested;
        if (!this.caps.has(HOST_ELEMENT_CAP)) {
          if (requested !== this.unavailableRequest) {
            this.unavailableRequest = requested;
            this.report?.({
              generation: 1,
              revision: 0,
              requested,
              status: 'host-unavailable',
              measurable: false,
              width: 0,
              height: 0,
            });
          }
          return;
        }
        this.geometry.publish(revision, requested);
      },
      beginRender: () => {
        if (this.terminal || !this.geometry) return;
        this.renderRevision = this.latestRevision;
      },
    });
  }

  private attachable(): boolean {
    return this.mountPhase === 'mounting' || this.mountPhase === 'mounted';
  }

  private attachIfReady(): void {
    if (this.terminal || !this.geometry) return;
    const element =
      this.attachable() && this.caps.has(HOST_ELEMENT_CAP) ? this.caps.get(HOST_ELEMENT_CAP) : null;
    if (!element) {
      this.detach();
      return;
    }
    if (this.controller && this.attached === element) return;
    this.detach();
    const controller = new AbortController();
    this.controller = controller;
    this.attached = element;
    this.geometry.attach(element, controller.signal, (sample) => {
      if (this.terminal) return;
      this.dispatchCallback(() => {
        if (this.terminal) return;
        this.report?.(sample);
      });
    });
    this.replayLatest();
  }

  private replayLatest(): void {
    if (this.terminal || !this.geometry || this.latestRevision === undefined) return;
    this.geometry.publish(this.latestRevision, this.latestRequest ?? this.latestRevision);
  }

  private detach(): void {
    const controller = this.controller;
    this.controller = undefined;
    this.attached = null;
    this.renderRevision = undefined;
    controller?.abort();
  }

  private commitLatest(): void {
    if (this.terminal || !this.geometry) return;
    const revision = this.renderRevision ?? this.latestRevision;
    if (revision === undefined) return;
    this.geometry.commit(revision);
  }

  protected override onCapsEpoch(): void {
    if (this.terminal) return;
    this.attachIfReady();
    if (this.attachable()) this.commitLatest();
  }

  override onMountPhase(phase: Parameters<ModuleBase['onMountPhase']>[0], epoch: number): void {
    super.onMountPhase(phase, epoch);
    if (this.terminal) return;
    if (phase === 'mounting') this.attachIfReady();
    else if (phase === 'mounted') {
      this.attachIfReady();
      this.commitLatest();
    } else if (phase === 'detached' || phase === 'unmounting') this.detach();
  }

  override onProtoPhase(phase: Parameters<ModuleBase['onProtoPhase']>[0]): void {
    super.onProtoPhase(phase);
    if (phase === 'unmounted') this.dispose();
  }

  override onInstancePhase(phase: Parameters<ModuleBase['onInstancePhase']>[0]): void {
    super.onInstancePhase(phase);
    if (phase === 'disposed') this.dispose();
  }

  afterRenderCommit(): void {
    if (this.terminal) return;
    this.attachIfReady();
    if (this.geometry && this.renderRevision !== undefined)
      this.geometry.commit(this.renderRevision);
  }

  dispose(): void {
    if (this.terminal) return;
    this.terminal = true;
    this.dispatchCallback = (callback) => callback();
    this.detach();
    const geometry = this.geometry;
    this.geometry = undefined;
    geometry?.dispose();
  }
}
