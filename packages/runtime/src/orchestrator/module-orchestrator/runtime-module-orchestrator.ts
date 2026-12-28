import type {
  CapEntries,
  CapsVaultView,
  InstancePhase,
  ModuleFacade,
  MountPhase,
  ProtoPhase,
  PrototypeModuleDeclaration,
} from '@proto.ui/core';
import { runAllSteps } from '@proto.ui/core/internal';
import { SYS_CAP, type SystemCaps, type ExecPhase, CapsVault } from '@proto.ui/module-base';

import type { ModuleDeps, ModuleDef } from '@proto.ui/module-base';
import type { AnyModule, ModuleOrchestrator, ModuleWiring } from './types';
import type { CapsController } from '../caps';
import { buildModuleGraph } from './graph';

export type ModuleDecl = ModuleDef;

type ModuleRecord = {
  vault: CapsVault;
  controller: CapsController;
  module: AnyModule;
};

const runRecords = (records: ModuleRecord[], fn: (r: ModuleRecord) => void) =>
  runAllSteps(records.map((r) => () => fn(r)));

export class RuntimeModuleOrchestrator implements ModuleOrchestrator {
  private readonly prototypeName: string;
  private readonly getExecPhase: () => ExecPhase;

  private protoPhase: ProtoPhase = 'setup';
  private instancePhase: InstancePhase = 'setup';
  private mountPhase: MountPhase = 'detached';
  private disposed = false;

  private records: ModuleRecord[] = [];
  private recordByName = new Map<string, ModuleRecord>();

  private facades: Record<string, ModuleFacade> = {};
  private ports: Record<string, any> = {};
  private wiring: ModuleWiring;

  // runtime-owned callback ctx (opaque)
  private callbackCtx: unknown = undefined;
  private depth = 0;
  private afterCallbackTasks: Array<() => void> = [];

  constructor(
    init: {
      prototypeName: string;
      declarations?: readonly PrototypeModuleDeclaration[];
      getPhase: () => ExecPhase;
    },
    modules: ModuleDecl[]
  ) {
    this.prototypeName = init.prototypeName;
    this.getExecPhase = init.getPhase;
    const declarations = Object.freeze((init.declarations ?? []).slice());

    const fail = (msg: string) => {
      throw new Error(`[Runtime] ${msg}`);
    };

    // --- sys caps implementation (runtime-owned object) ---
    const sys: SystemCaps = {
      execPhase: () => this.getExecPhase(),
      domain: () => (this.getExecPhase() === 'setup' ? 'setup' : 'runtime'),
      protoPhase: () => this.protoPhase,
      instancePhase: () => this.instancePhase,
      mountPhase: () => this.mountPhase,
      isDisposed: () => this.disposed,

      ensureNotDisposed: (op) => {
        if (this.disposed) fail(`${this.prototypeName} is disposed. op=${op}`);
      },

      ensureExecPhase: (op, expected) => {
        sys.ensureNotDisposed(op);

        const actual = this.getExecPhase();
        const ex = Array.isArray(expected) ? expected : [expected];
        if (!ex.includes(actual)) {
          fail(
            `exec-phase violation: ${this.prototypeName} op=${op} ` +
              `expected=${ex.join('|')} actual=${actual} protoPhase=${this.protoPhase}`
          );
        }
      },

      ensureSetup: (op) => {
        sys.ensureExecPhase(op, 'setup');
      },

      ensureRuntime: (op) => {
        sys.ensureNotDisposed(op);
        if (this.getExecPhase() === 'setup') {
          fail(
            `runtime-only violation: ${this.prototypeName} op=${op} ` +
              `actual=setup protoPhase=${this.protoPhase}`
          );
        }
      },

      ensureCallback: (op) => {
        sys.ensureExecPhase(op, 'callback');
      },

      getCallbackCtx: () => {
        return this.getExecPhase() === 'callback' ? this.callbackCtx : undefined;
      },

      deferAfterCallback: (task) => {
        if (this.disposed) return;
        this.afterCallbackTasks.push(task);
        this.__flushAfterCallbackTasks();
      },
    };

    // validate + sort modules
    const graph = buildModuleGraph(this.prototypeName, modules);

    // create modules
    for (const { def: m, allowed } of graph) {
      const vault = new CapsVault();

      // base layer: SYS_CAP must survive host reset
      vault.attachBase([[SYS_CAP, sys]]);

      // adapter-facing controller (with reserved enforcement)
      const controller = this.createController(m.name, vault);

      // create module (caps passed as view only)
      const deps = this.createDepsAccess(m.name, allowed);
      const module: AnyModule = m.create({
        init: { prototypeName: this.prototypeName, declarations },
        caps: vault as unknown as CapsVaultView,
        deps,
      });

      const rec: ModuleRecord = { vault, controller, module };

      // record
      this.records.push(rec);
      this.recordByName.set(m.name, rec);

      // expose facade/port
      this.facades[m.name] = module.facade;
      if ((module as any).port !== undefined) {
        this.ports[m.name] = (module as any).port;
      }
    }

    // wiring API (adapter-facing)
    this.wiring = {
      attach: (moduleName: string, entries: CapEntries) => {
        const rec = this.recordByName.get(moduleName);
        if (!rec) return false;
        rec.controller.attach(entries);
        return true;
      },

      reset: (moduleName?: string) => {
        if (!moduleName) {
          runRecords(this.records, (r) => r.controller.reset());
          return;
        }

        this.recordByName.get(moduleName)?.controller.reset();
      },
    };
  }

  private createDepsAccess(moduleName: string, allowed: ReadonlySet<string>): ModuleDeps {
    const read = <T>(name: string, kind: 'facade' | 'port', required: boolean): T => {
      if (!allowed.has(name)) {
        throw new Error(
          `[Runtime] ${this.prototypeName}/${moduleName} tried to access undeclared dep: ${name}`
        );
      }
      const value = kind === 'facade' ? this.facades[name] : this.ports[name];
      if (required && !value)
        throw new Error(
          `[Runtime] ${this.prototypeName}/${moduleName} missing dep ${kind}: ${name}`
        );
      return value as T;
    };
    return {
      requireFacade: (name) => read(name, 'facade', true),
      requirePort: (name) => read(name, 'port', true),
      tryFacade: (name) => read(name, 'facade', false),
      tryPort: (name) => read(name, 'port', false),
    };
  }

  // adapter-facing controller

  private createController(moduleName: string, vault: CapsVault): CapsController {
    const prototypeName = this.prototypeName;

    return {
      attach: (entries: CapEntries) => {
        for (const [token] of entries) {
          if (token.id === SYS_CAP.id)
            throw new Error(
              `[Wiring] ${prototypeName}/${moduleName} attempted to provide reserved cap: ${token.id}`
            );
        }
        vault.attach(entries);
      },

      reset: () => {
        // clear ONLY host layer
        vault.resetAttached();
      },
    };
  }

  // runtime -> modules

  setProtoPhase(phase: ProtoPhase): void {
    this.protoPhase = phase;
    runRecords(this.records, (r) => r.module.hooks.onProtoPhase?.(phase));
  }

  setInstancePhase(phase: InstancePhase): void {
    this.instancePhase = phase;
    runRecords(this.records, (r) => r.module.hooks.onInstancePhase?.(phase));
  }

  setMountPhase(phase: MountPhase, epoch: number): void {
    this.mountPhase = phase;
    runRecords(this.records, (r) => r.module.hooks.onMountPhase?.(phase, epoch));
  }

  afterRenderCommit(): void {
    for (const r of this.records) {
      r.module.hooks.afterRenderCommit?.();
    }
  }

  // runtime -> handles

  getFacades(): Record<string, ModuleFacade> {
    return this.facades;
  }

  getPorts(): Record<string, unknown> {
    return this.ports;
  }

  // runtime -> ports

  getPort<T>(moduleName: string): T | undefined {
    return this.ports[moduleName] as T | undefined;
  }

  // runtime -> adapter

  getCapsController(moduleName: string): CapsController | undefined {
    return this.recordByName.get(moduleName)?.controller;
  }

  getWiring(): ModuleWiring {
    return this.wiring;
  }

  // runtime internal: callback ctx

  __setCallbackCtx(ctx: unknown, depthDelta = 0): void {
    this.callbackCtx = ctx;
    this.depth = Math.max(0, this.depth + depthDelta);
  }

  __getCallbackCtx(): unknown {
    return this.callbackCtx;
  }

  __flushAfterCallbackTasks(): void {
    if (this.disposed || this.depth > 0 || !this.afterCallbackTasks.length) return;
    this.depth += 1;
    try {
      const drain = (): void => {
        const tasks = this.afterCallbackTasks;
        this.afterCallbackTasks = [];
        runAllSteps([
          ...tasks.map((task) => () => {
            if (!this.disposed) task();
          }),
          () => {
            if (!this.disposed && this.afterCallbackTasks.length) drain();
          },
        ]);
      };
      drain();
    } finally {
      this.depth -= 1;
    }
  }

  // lifecycle

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    // best-effort clear callback ctx
    this.callbackCtx = undefined;
    this.afterCallbackTasks = [];

    // Every module retires while capabilities remain readable, even if an earlier hook fails.
    try {
      runRecords(this.records, (r) => r.module.hooks.dispose?.());
    } finally {
      // invalidate host-attached caps only (sys remains)
      for (const r of this.records) {
        try {
          r.vault.resetAttached();
        } catch {
          // ignore in v0
        }
      }
    }
  }
}
