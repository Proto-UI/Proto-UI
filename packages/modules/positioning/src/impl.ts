import { runAllSteps } from '@proto.ui/core/internal';
import type {
  AvailableLayoutFrame,
  AvailableSpaceConnection,
  AvailableSpaceHandle,
  AnchoredPositionConfig,
  AnchoredPositionConnection,
  AnchoredPositionHandle,
  AnchoredPositionSnapshot,
  CapsVaultView,
  ProtoPhase,
} from '@proto.ui/core';
import { ModuleBase } from '@proto.ui/module-base';
import {
  AVAILABLE_SPACE_HOST_CAP,
  type AvailableSpaceHostLease,
  ANCHORED_POSITION_HOST_CAP,
  type AnchoredPositionHost,
  type AnchoredPositionHostLease,
} from './caps';

export class PositioningModuleImpl extends ModuleBase {
  private connection: AnchoredPositionConnection | null = null;
  private lease: AnchoredPositionHostLease | null = null;
  private snapshot: AnchoredPositionSnapshot | null = null;

  private availableConnection: AvailableSpaceConnection | null = null;
  private availableLease: AvailableSpaceHostLease | null = null;
  private availableEpoch = 0;
  private availableVersion = 0;
  private terminal = false;
  private connectionVersion = 0;
  private dispatchCallback: (callback: () => void) => void = (callback) => callback();

  setCallbackDispatcher(dispatch: (callback: () => void) => void): void {
    if (!this.terminal) this.dispatchCallback = dispatch;
  }
  private layoutFrame: AvailableLayoutFrame | undefined;

  protected override onCapsEpoch(): void {
    if (this.terminal) return;
    if (this.connection) this.attach(this.connection);
    if (this.availableConnection) this.attachAvailable(this.availableConnection);
  }

  private attachAvailable(connection: AvailableSpaceConnection): void {
    const version = ++this.availableVersion;
    const isCurrent = () =>
      !this.terminal &&
      version === this.availableVersion &&
      this.availableConnection === connection;
    const previous = this.availableLease;
    this.availableLease = null;
    previous?.dispose();
    if (!isCurrent()) return;
    const viewEpoch = ++this.availableEpoch;
    if (!this.caps.has(AVAILABLE_SPACE_HOST_CAP)) return;
    const host = this.caps.get(AVAILABLE_SPACE_HOST_CAP);
    if (!host) return;
    const layout = this.layoutFrame;
    if (layout && !host.supportsLayout) {
      throw new Error('[Positioning] Host does not support constrained available layout.');
    }
    const lease = host.attach({ ...connection, viewEpoch, layout });
    if (layout && !lease.updateLayout) {
      lease.dispose();
      throw new Error('[Positioning] Host lease does not support constrained available layout.');
    }
    if (!isCurrent()) lease.dispose();
    else this.availableLease = lease;
  }

  readonly availableHandle: AvailableSpaceHandle = {
    setLayout: (frame) => {
      if (this.terminal) return;
      this.layoutFrame = frame;
      this.availableLease?.updateLayout?.(frame);
    },
    connect: (connection) => {
      if (this.terminal) return;
      const same =
        this.availableConnection !== null &&
        this.availableConnection.target === connection.target &&
        this.availableConnection.boundary === connection.boundary;
      this.availableConnection = connection;
      if (same && this.availableLease) {
        this.availableLease.requestUpdate();
        return;
      }
      this.attachAvailable(connection);
    },
    requestUpdate: () => {
      if (!this.terminal) this.availableLease?.requestUpdate();
    },
    disconnect: () => {
      this.availableVersion++;
      this.availableEpoch++;
      const previous = this.availableLease;
      this.availableLease = null;
      this.availableConnection = null;
      previous?.dispose();
    },
  };

  override onProtoPhase(phase: ProtoPhase): void {
    super.onProtoPhase(phase);
    if (phase === 'updated') this.availableHandle.requestUpdate();
    if (phase === 'unmounted') {
      this.terminal = true;
      runAllSteps([() => this.disconnect(), () => this.availableHandle.disconnect()]);
    }
  }

  private getHost(): AnchoredPositionHost | null {
    return this.caps.has(ANCHORED_POSITION_HOST_CAP)
      ? this.caps.get(ANCHORED_POSITION_HOST_CAP)
      : null;
  }

  private bridge(
    connection: AnchoredPositionConnection,
    version: number
  ): AnchoredPositionConnection {
    const current = () =>
      !this.terminal && version === this.connectionVersion && this.connection === connection;
    const forward =
      <T extends object>(cb?: (value: T) => void) =>
      (value: T) => {
        if (!current()) return;
        const resolved = Object.freeze({ ...value });
        this.dispatchCallback(() => {
          if (current()) cb?.(resolved);
        });
      };
    return {
      ...connection,
      onSizeMatch: forward(connection.onSizeMatch),
      onAlignment: forward(connection.onAlignment),
      onResolved: (snapshot) => {
        if (!current() || connection.targetAlignment) return;
        const resolved = Object.freeze({ ...snapshot });
        this.dispatchCallback(() => {
          if (!current()) return;
          this.snapshot = resolved;
          connection.onResolved?.(resolved);
        });
      },
    };
  }

  private attach(connection: AnchoredPositionConnection): void {
    const version = ++this.connectionVersion;
    const previous = this.lease;
    this.lease = null;
    this.snapshot = null;
    previous?.dispose();
    if (this.terminal || version !== this.connectionVersion || this.connection !== connection)
      return;
    const host = this.getHost();
    if (connection.sizeMatch && !host?.supportsSizeMatch) {
      this.bridge(connection, version).onSizeMatch?.({
        status: 'unavailable',
        reason: 'unsupported-host',
      });
      return;
    }
    if (connection.targetAlignment && !host?.supportsTargetAlignment) {
      this.bridge(connection, version).onAlignment?.({
        status: 'unavailable',
        reason: 'unsupported-host',
      });
      return;
    }
    if (!host) return;
    const lease = host.attach(this.bridge(connection, version));
    if (this.terminal || version !== this.connectionVersion || this.connection !== connection)
      lease.dispose();
    else this.lease = lease;
  }

  readonly handle: AnchoredPositionHandle = {
    connect: (connection) => {
      if (this.terminal) return;
      const sameTargets =
        this.connection &&
        Object.is(this.connection.anchor, connection.anchor) &&
        Object.is(this.connection.floating, connection.floating) &&
        Boolean(this.connection.sizeMatch) === Boolean(connection.sizeMatch) &&
        Boolean(this.connection.targetAlignment) === Boolean(connection.targetAlignment);
      this.connection = connection;
      if (connection.targetAlignment) this.snapshot = null;
      if (sameTargets && this.lease) {
        this.lease.update(this.bridge(connection, ++this.connectionVersion));
        return;
      }
      this.snapshot = null;
      this.attach(connection);
    },
    update: (config: AnchoredPositionConfig) => {
      if (this.terminal || !this.connection) return;
      this.connection = { ...this.connection, config };
      if (this.lease) {
        this.lease.update(this.bridge(this.connection, ++this.connectionVersion));
        return;
      }
      this.attach(this.connection);
    },
    requestUpdate: () => {
      if (!this.terminal) this.lease?.requestUpdate();
    },
    disconnect: () => this.disconnect(),
    getSnapshot: () => this.snapshot,
  };

  disconnect(): void {
    this.connectionVersion++;
    const previous = this.lease;
    this.lease = null;
    this.connection = null;
    this.snapshot = null;
    previous?.dispose();
  }

  dispose(): void {
    this.terminal = true;
    this.dispatchCallback = () => {};
    runAllSteps([() => this.disconnect(), () => this.availableHandle.disconnect()]);
  }
}

export { resolveAvailableExtent } from './available-layout';
