import type { CapToken, CapsVaultView, MountPhase } from '@proto.ui/core';
import { ModuleBase } from '@proto.ui/module-base';
import type { ModuleDeps } from '@proto.ui/module-base';
import type { StateSpec } from '@proto.ui/types';

import type { ExposeStatePort } from '@proto.ui/module-expose-state';
import {
  isExposeStateExternalHandle,
  type ExposeStateExternalHandle,
} from '@proto.ui/module-expose-state';

import {
  EXPOSE_STATE_WEB_MAP_CAP,
  EXPOSE_STATE_WEB_MIRROR_TARGETS_CAP,
  EXPOSE_STATE_WEB_MODE_CAP,
  HOST_ELEMENT_CAP,
  type ExposeStateWebMode,
  type ExposeStateWebNameMap,
} from './caps';
import { createExposeStateWebNameMap } from './utils';

type Binding = {
  source: ExposeStateExternalHandle<unknown>;
  off?: () => void;
  attr?: string;
  cssVar?: string;
  kind?: StateSpec['kind'];
};

type ProjectionValue = { value: string | null; priority: string };
type ProjectionLease = {
  kind: 'attribute' | 'style';
  name: string;
  source: ExposeStateExternalHandle<unknown>;
  baseline: ProjectionValue;
  last: ProjectionValue;
};

const getCap = <T>(caps: CapsVaultView, token: CapToken<T>): T | undefined =>
  caps.has(token) ? caps.get(token) : undefined;

function readProjection(
  target: HTMLElement,
  kind: ProjectionLease['kind'],
  name: string
): ProjectionValue {
  return kind === 'attribute'
    ? { value: target.getAttribute(name), priority: '' }
    : {
        value: target.style.getPropertyValue(name),
        priority: target.style.getPropertyPriority(name),
      };
}

function sameProjection(a: ProjectionValue, b: ProjectionValue): boolean {
  return a.value === b.value && a.priority === b.priority;
}

function applyDomValue(
  target: HTMLElement,
  kind: ProjectionLease['kind'],
  name: string,
  value: string | null,
  priority = ''
): void {
  if (kind === 'attribute') {
    if (value === null) target.removeAttribute(name);
    else target.setAttribute(name, value);
  } else if (!value) target.style.removeProperty(name);
  else target.style.setProperty(name, value, priority);
}

const isInactiveMountPhase = (phase: MountPhase): boolean =>
  phase === 'detached' || phase === 'unmounting';

export class ExposeStateWebModuleImpl extends ModuleBase {
  private readonly exposeState: ExposeStatePort;
  private disposed = false;

  private bindings: Binding[] = [];
  private active = false;
  private bindingGeneration = 0;
  // View suspension retains snapshots and their original baselines. Only terminal
  // disposal releases artifacts still equal to this module's most recent write.
  private projections = new Map<HTMLElement, Map<string, ProjectionLease>>();
  private exposedByStateId = new Map<
    string,
    {
      stateId: string;
      key: string;
      semantic: string;
      kind: StateSpec['kind'];
      attr?: string;
      cssVar?: string;
    }
  >();

  constructor(caps: CapsVaultView, deps: ModuleDeps) {
    super(caps);
    this.exposeState = deps.requirePort<ExposeStatePort>('expose-state');
  }

  override onMountPhase(phase: MountPhase, epoch: number): void {
    super.onMountPhase(phase, epoch);
    if (!isInactiveMountPhase(phase)) return;
    this.active = false;
    this.clearBindings();
  }

  afterRenderCommit(): void {
    this.refresh();
  }

  protected override onCapsEpoch(_epoch: number): void {
    this.refresh();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachCaps();
    this.clearBindings();
    const projections = this.projections;
    this.projections = new Map();
    for (const [target, leases] of projections) {
      for (const lease of leases.values()) {
        try {
          if (!sameProjection(readProjection(target, lease.kind, lease.name), lease.last)) continue;
          applyDomValue(
            target,
            lease.kind,
            lease.name,
            lease.baseline.value,
            lease.baseline.priority
          );
        } catch {
          // One unavailable target must not prevent release of the remaining targets.
        }
      }
    }
  }

  // core

  private writeProjection(
    target: HTMLElement,
    kind: ProjectionLease['kind'],
    name: string,
    value: string | null,
    source: ExposeStateExternalHandle<unknown>
  ): void {
    const current = readProjection(target, kind, name);
    let leases = this.projections.get(target);
    if (!leases) this.projections.set(target, (leases = new Map()));
    const key = `${kind}:${name}`;
    const next = { value: kind === 'style' ? (value ?? '') : value, priority: '' };
    const lease = leases.get(key);
    if (!lease) {
      leases.set(key, { kind, name, source, baseline: current, last: next });
    } else {
      // A consumer write between projections becomes the next restoration
      // baseline instead of being silently replaced by the original baseline.
      if (!sameProjection(current, lease.last)) lease.baseline = current;
      lease.source = source;
      lease.last = next;
    }
    if (sameProjection(current, next)) return;
    // Publish ownership before the DOM write: custom-element reactions may
    // synchronously dispose this module while setAttribute is still on stack.
    applyDomValue(target, kind, name, value);
  }

  private applyBinding(
    host: HTMLElement,
    v: any,
    binding: Binding,
    isCurrent: () => boolean
  ): void {
    const kind = binding.kind;
    if (!kind || kind === 'number.list') return;
    const write = (
      projKind: ProjectionLease['kind'],
      name: string | undefined,
      val: string | null
    ) => {
      if (!name) return;
      const mirrors = getCap(this.caps, EXPOSE_STATE_WEB_MIRROR_TARGETS_CAP);
      const targets = new Set<HTMLElement>([host]);
      if (mirrors) for (const target of mirrors()) if (target) targets.add(target);
      for (const target of targets) {
        if (!isCurrent()) return;
        this.writeProjection(target, projKind, name, val, binding.source);
      }
    };
    if (kind === 'bool') {
      write('attribute', binding.attr, v ? '' : null);
      return;
    }
    const str = v == null ? '' : String(v);
    write('attribute', binding.attr, str);
    write('style', binding.cssVar, str);
  }

  private refresh(): void {
    if (this.disposed || isInactiveMountPhase(this.mountPhase)) return;

    const host = getCap(this.caps, HOST_ELEMENT_CAP);
    if (!host) {
      this.clearBindings();
      return;
    }
    const nameMap = getCap(this.caps, EXPOSE_STATE_WEB_MAP_CAP) ?? createExposeStateWebNameMap;
    const mode: ExposeStateWebMode = getCap(this.caps, EXPOSE_STATE_WEB_MODE_CAP) ?? {};

    const all = this.exposeState.getAll();

    const generation = this.clearBindings();
    const isCurrent = () => this.isCurrent(generation);
    if (!isCurrent()) return;
    this.active = true;

    for (const [key, value] of Object.entries(all)) {
      if (!isCurrent()) return;
      if (!isExposeStateExternalHandle(value)) continue;

      const kind = (value.spec as StateSpec).kind;
      const semantic = (value as any).__stateSemantic || key;
      const stateId = String((value as any).__stateId ?? '');
      const mapping = nameMap(semantic);
      if (!isCurrent()) return;

      const isStrOrEnum = kind === 'string' || kind === 'enum';
      const binding: Binding = {
        source: value,
        kind,
        attr:
          kind === 'bool' ||
          isStrOrEnum ||
          kind === 'number.discrete' ||
          (kind === 'number.range' && !!mode.allowContinuousAttr)
            ? mapping.dataAttr
            : undefined,
        cssVar:
          kind === 'number.discrete' ||
          kind === 'number.range' ||
          (isStrOrEnum && !!mode.allowStringVar)
            ? mapping.cssVar
            : undefined,
      };

      if (stateId) {
        this.exposedByStateId.set(stateId, {
          stateId,
          key,
          semantic,
          kind,
          attr: binding.attr,
          cssVar: kind === 'number.list' ? undefined : mapping.cssVar,
        });
      }

      this.applyBinding(host, value.get(), binding, isCurrent);
      if (!isCurrent()) return;
      this.bindings.push(binding);

      const off = value.subscribe((e) => {
        // Unsubscription cannot retract a callback already queued by its source.
        if (!isCurrent() || e.type === 'disconnect') return;
        this.applyBinding(host, e.next as any, binding, isCurrent);
      });

      binding.off = () => value.unsubscribe(off);
      // subscribe may synchronously invoke a callback that disposes or rebinds.
      if (!isCurrent()) {
        binding.off();
        return;
      }
    }
  }

  private isCurrent(generation: number): boolean {
    return (
      !this.disposed &&
      generation === this.bindingGeneration &&
      !isInactiveMountPhase(this.mountPhase)
    );
  }

  private clearBindings(): number {
    const generation = ++this.bindingGeneration;
    const bindings = this.bindings;
    // Clear before callbacks so a reentrant refresh owns its new subscriptions.
    this.bindings = [];
    this.active = false;
    this.exposedByStateId.clear();
    for (const b of bindings) {
      try {
        b.off?.();
      } catch {}
    }
    return generation;
  }

  readonly port = {
    isActive: () => this.active,
    getExposedStateMap: () => this.exposedByStateId,
    isCurrentCssVarProjection: (
      source: ExposeStateExternalHandle<unknown>,
      target: HTMLElement,
      name: string
    ): boolean => {
      const generation = this.bindingGeneration;
      const validTarget = () =>
        this.active && this.isCurrent(generation) && getCap(this.caps, HOST_ELEMENT_CAP) === target;
      if (!validTarget()) return false;
      const candidates = this.bindings.filter((binding) => binding.cssVar === name);
      if (candidates.length !== 1 || candidates[0]!.source !== source) return false;
      const lease = this.projections.get(target)?.get(`style:${name}`);
      if (!lease || lease.source !== source) return false;
      try {
        const value = source.get();
        const expected = { value: value == null ? '' : String(value), priority: '' };
        return (
          sameProjection(lease.last, expected) &&
          sameProjection(readProjection(target, 'style', name), expected) &&
          validTarget() &&
          this.bindings.includes(candidates[0]!)
        );
      } catch {
        return false;
      }
    },
  };
}
