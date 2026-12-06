import {
  illegalPhase,
  type CapsVaultView,
  type InstancePhase,
  type MountPhase,
  type ProtoPhase,
} from '@proto.ui/core';
import { SYS_CAP } from './system-caps';

export function mergeMeta(
  prev: Readonly<Record<string, unknown>> | undefined,
  next: Readonly<Record<string, unknown>> | undefined
): Readonly<Record<string, unknown>> | undefined {
  if (!next) return prev;
  return Object.freeze({
    ...(prev ?? {}),
    ...next,
  });
}

export function pushOverrideWarning(
  warnings: string[],
  scope: string,
  field: string,
  prev: unknown,
  next: unknown
): void {
  if (typeof prev === 'undefined' || Object.is(prev, next)) return;
  warnings.push(`[${scope}] ${field} overridden: ${String(prev)} -> ${String(next)}`);
}

export abstract class ModuleBase {
  protected protoPhase: ProtoPhase = 'setup';
  protected instancePhase: InstancePhase = 'setup';
  protected mountPhase: MountPhase = 'detached';
  protected readonly caps: CapsVaultView;

  private readonly modulePrototypeName?: string;
  private pending: Array<() => void> = [];

  constructor(caps: CapsVaultView, prototypeName?: string) {
    this.caps = caps;
    this.modulePrototypeName = prototypeName;
    this.caps.onChange((epoch) => {
      this.onCapsEpoch(epoch);
      this.flushPending();
    });
  }

  protected get sys() {
    return this.caps.get(SYS_CAP);
  }

  protected ensureSetup(op: string, details?: { hint?: string }): void {
    const sys = this.sys;
    if (sys) {
      sys.ensureSetup(op);
      return;
    }
    if (this.protoPhase !== 'setup') {
      throw illegalPhase(op, this.protoPhase, {
        ...(this.modulePrototypeName !== undefined
          ? { prototypeName: this.modulePrototypeName }
          : {}),
        ...details,
      });
    }
  }

  onProtoPhase(phase: ProtoPhase): void {
    this.protoPhase = phase;
  }

  onInstancePhase(phase: InstancePhase): void {
    this.instancePhase = phase;
  }

  onMountPhase(phase: MountPhase, _epoch: number): void {
    this.mountPhase = phase;
  }

  protected onCapsEpoch(_epoch: number): void {}

  protected defer(fn: () => void): void {
    this.pending.push(fn);
  }

  protected flushPending(): void {
    if (this.pending.length === 0) return;
    const tasks = this.pending;
    this.pending = [];
    for (const t of tasks) t();
  }
}
