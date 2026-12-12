import { illegalPhase, type CapsVaultView } from '@proto.ui/core';
import { ModuleBase, type ModuleDeps } from '@proto.ui/module-base';
import { isExposeEventDeclaration, type ExposePort } from '@proto.ui/module-expose';
import type { ExposeEventSpec } from '@proto.ui/types';

import { EXPOSE_EVENT_SINK_CAP } from './caps';
import { exposeEventInvalidArgument } from './error';
import type { ExposeEventFacade } from './types';

export class ExposeEventModuleImpl extends ModuleBase {
  private readonly expose: ExposePort;
  private readonly prototypeName: string;
  private readonly propagate = new Set<string>();

  constructor(caps: CapsVaultView, deps: ModuleDeps, prototypeName: string) {
    super(caps, prototypeName);
    this.expose = deps.requirePort<ExposePort>('expose');
    this.prototypeName = prototypeName;
  }

  registerExposeEvent(key: string, spec?: ExposeEventSpec): void {
    this.ensureSetup('def.expose.event');
    this.ensureDeclaration(
      key,
      'def.expose.event',
      `[ExposeEvent] key is not registered as an expose.event declaration: ${key}`
    );
    if (spec?.options?.delivery === 'propagate') this.propagate.add(key);
  }

  emit(key: string, payload?: any, options?: Record<string, unknown>): void {
    const sys = this.trySys();
    if (sys) sys.ensureRuntime('rt.expose.emit');
    else if (this.protoPhase === 'setup') {
      throw illegalPhase('rt.expose.emit', this.protoPhase, {
        prototypeName: this.prototypeName,
      });
    }
    this.ensureDeclaration(
      key,
      'rt.expose.emit',
      `[ExposeEvent] emit for unregistered expose.event key: ${key}`
    );

    const sink = this.caps.has(EXPOSE_EVENT_SINK_CAP)
      ? this.caps.get(EXPOSE_EVENT_SINK_CAP)
      : undefined;
    if (!sink) return;
    // Authoring transactions collect propagated dispatch failures and still
    // deliver later effects. Legacy registrations keep the v0 host boundary.
    if (this.propagate.has(key)) {
      sink(key, payload, options);
      return;
    }

    try {
      sink(key, payload, options);
    } catch {
      // v0: host sink failures do not re-enter prototype execution.
    }
  }

  dispose(): void {
    this.detachCaps();
  }

  readonly facade: ExposeEventFacade = {
    registerExposeEvent: (key, spec) => this.registerExposeEvent(key, spec),
    emit: (key, payload, options) => this.emit(key, payload, options),
  };

  private ensureDeclaration(key: string, op: string, missingMessage: string): void {
    if (typeof key !== 'string' || key.length === 0) {
      throw exposeEventInvalidArgument(`[ExposeEvent] ${op} requires a non-empty string key.`, {
        prototypeName: this.prototypeName,
        key,
      });
    }
    if (!isExposeEventDeclaration(this.expose.get(key))) {
      throw exposeEventInvalidArgument(missingMessage, {
        prototypeName: this.prototypeName,
        key,
      });
    }
  }
}
