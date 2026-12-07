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

function allowAttrForKind(kind: StateSpec['kind'], mode: ExposeStateWebMode): boolean {
  return (
    kind === 'bool' ||
    kind === 'enum' ||
    kind === 'string' ||
    kind === 'number.discrete' ||
    (kind === 'number.range' && !!mode.allowContinuousAttr)
  );
}

function allowCssVarForKind(kind: StateSpec['kind'], mode: ExposeStateWebMode): boolean {
  return (
    kind === 'number.discrete' ||
    kind === 'number.range' ||
    ((kind === 'string' || kind === 'enum') && !!mode.allowStringVar)
  );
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

function writeProjectionEntry(
  projections: Map<HTMLElement, Map<string, ProjectionLease>>,
  target: HTMLElement,
  kind: ProjectionLease['kind'],
  name: string,
  value: string | null,
  source: ExposeStateExternalHandle<unknown>
): void {
  const current = readProjection(target, kind, name);
  let leases = projections.get(target);
  if (!leases) projections.set(target, (leases = new Map()));
  const key = `${kind}:${name}`;
  const next = { value: kind === 'style' ? (value ?? '') : value, priority: '' };
  let lease = leases.get(key);
  if (!lease) {
    lease = { kind, name, source, baseline: current, last: next };
    leases.set(key, lease);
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

function releaseAllProjections(projections: Map<HTMLElement, Map<string, ProjectionLease>>): void {
  for (const [target, leases] of projections) {
    for (const lease of leases.values()) {
      try {
        const current = readProjection(target, lease.kind, lease.name);
        if (!sameProjection(current, lease.last)) continue;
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

function resolveTargets(caps: CapsVaultView, host: HTMLElement): HTMLElement[] {
  const targets = [host];
  const seen = new Set<HTMLElement>(targets);
  const mirrors = getCap(caps, EXPOSE_STATE_WEB_MIRROR_TARGETS_CAP);
  if (!mirrors) return targets;
  for (const target of mirrors()) {
    if (!target || seen.has(target)) continue;
    seen.add(target);
    targets.push(target);
  }
  return targets;
}

function applyBindingValue(
  caps: CapsVaultView,
  projections: Map<HTMLElement, Map<string, ProjectionLease>>,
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
    for (const target of resolveTargets(caps, host)) {
      if (!isCurrent()) return;
      writeProjectionEntry(projections, target, projKind, name, val, binding.source);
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
    if (phase !== 'detached' && phase !== 'unmounting') return;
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
    releaseAllProjections(projections);
  }

  // core

  private refresh(): void {
    if (this.disposed) return;
    if (this.mountPhase === 'detached' || this.mountPhase === 'unmounting') return;

    const host = getCap(this.caps, HOST_ELEMENT_CAP);
    if (!host) {
      this.clearBindings();
      return;
    }
    const nameMap = getCap(this.caps, EXPOSE_STATE_WEB_MAP_CAP) ?? createExposeStateWebNameMap;
    const mode: ExposeStateWebMode = getCap(this.caps, EXPOSE_STATE_WEB_MODE_CAP) ?? {};

    const all = this.exposeState.getAll();

    const generation = this.clearBindings();
    if (!this.isCurrent(generation)) return;
    this.active = true;

    for (const [key, value] of Object.entries(all)) {
      if (!this.isCurrent(generation)) return;
      if (!isExposeStateExternalHandle(value)) continue;

      const spec = value.spec as StateSpec;
      const semantic = (value as any).__stateSemantic || key;
      const stateId = String((value as any).__stateId ?? '');
      const mapping = nameMap(semantic);
      if (!this.isCurrent(generation)) return;

      const binding: Binding = {
        source: value,
        kind: spec.kind,
        attr: allowAttrForKind(spec.kind, mode) ? mapping.dataAttr : undefined,
        cssVar: allowCssVarForKind(spec.kind, mode) ? mapping.cssVar : undefined,
      };

      if (stateId) {
        this.exposedByStateId.set(stateId, {
          stateId,
          key,
          semantic,
          kind: spec.kind,
          attr: binding.attr,
          cssVar: spec.kind === 'number.list' ? undefined : mapping.cssVar,
        });
      }

      applyBindingValue(this.caps, this.projections, host, value.get(), binding, () =>
        this.isCurrent(generation)
      );
      if (!this.isCurrent(generation)) return;
      this.bindings.push(binding);

      const off = value.subscribe((e) => {
        // Unsubscription cannot retract a callback already queued by its source.
        if (!this.isCurrent(generation)) return;
        if (e.type === 'disconnect') return;
        applyBindingValue(this.caps, this.projections, host, e.next as any, binding, () =>
          this.isCurrent(generation)
        );
      });

      binding.off = () => value.unsubscribe(off);
      // subscribe may synchronously invoke a callback that disposes or rebinds.
      if (!this.isCurrent(generation)) {
        binding.off();
        return;
      }
    }
  }

  private isCurrent(generation: number): boolean {
    return (
      !this.disposed &&
      generation === this.bindingGeneration &&
      this.mountPhase !== 'detached' &&
      this.mountPhase !== 'unmounting'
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
      if (!this.active || !this.isCurrent(generation)) return false;
      if (getCap(this.caps, HOST_ELEMENT_CAP) !== target) return false;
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
          this.active &&
          this.isCurrent(generation) &&
          this.bindings.includes(candidates[0]!) &&
          getCap(this.caps, HOST_ELEMENT_CAP) === target
        );
      } catch {
        return false;
      }
    },
  };
}
