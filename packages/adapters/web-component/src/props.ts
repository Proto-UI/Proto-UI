import { validateInstanceAssociations, type InstanceAssociations } from '@proto.ui/core';
import type { RuntimeController } from '@proto.ui/runtime';
import type { HostSurfaceProjection } from '@proto.ui/adapter-base';

const associationsMap = new WeakMap<HTMLElement, InstanceAssociations>();
const rawMap = new WeakMap<HTMLElement, Record<string, any>>();
const ctrlMap = new WeakMap<HTMLElement, RuntimeController>();
const classTokenMap = new WeakMap<HTMLElement, Set<string>>();
const surfacePropsMap = new WeakMap<
  HTMLElement,
  Readonly<{ className: unknown; style: unknown }>
>();

type OwnedStyleValue = Readonly<{
  previousValue: string;
  previousPriority: string;
  appliedValue: string;
  appliedPriority: string;
}>;

type SurfaceBinding = {
  projection: HostSurfaceProjection<HTMLElement>;
  unsubscribe: () => void;
  classTarget: HTMLElement | null;
  ownedClasses: Set<string>;
  styleTarget: HTMLElement | null;
  ownedStyles: Map<string, OwnedStyleValue>;
};

const surfaceBindingMap = new WeakMap<HTMLElement, SurfaceBinding>();

/** Separate host-instance association input, not a portable Props value. */
export function setElementAssociations(el: HTMLElement, input: InstanceAssociations): void {
  const associations = validateInstanceAssociations(input);
  const previous = associationsMap.get(el);
  associationsMap.set(el, associations);
  try {
    ctrlMap.get(el)?.applyInstanceAssociations(associations);
  } catch (error) {
    if (associationsMap.get(el) === associations) {
      if (previous) associationsMap.set(el, previous);
      else associationsMap.delete(el);
    }
    throw error;
  }
}
export function getElementAssociations(el: HTMLElement): InstanceAssociations {
  return associationsMap.get(el) ?? {};
}

export function setElementProps(el: HTMLElement, nextRaw: Record<string, any>) {
  if (nextRaw && Object.hasOwn(nextRaw, 'instanceAssociations'))
    throw new TypeError(
      '[Web Component] instance associations use setElementAssociations, not setElementProps'
    );
  // 先按原顺序读取可枚举自有属性，再剥离展示字段，避免 delete 使热路径对象退化。
  const {
    className,
    class: hostClass,
    surfaceClassName,
    surfaceClass,
    surfaceStyle,
    ...raw
  } = { ...nextRaw };
  syncClassProps(el, className ?? hostClass);
  surfacePropsMap.set(el, { className: surfaceClassName ?? surfaceClass, style: surfaceStyle });
  syncSurfaceProps(el);

  rawMap.set(el, raw);
  ctrlMap.get(el)?.applyRawProps(raw);
}

export function bindElementSurfaceProjection(
  el: HTMLElement,
  projection: HostSurfaceProjection<HTMLElement>
) {
  const previous = surfaceBindingMap.get(el);
  if (previous) {
    previous.unsubscribe();
    clearOwnedSurfaceClasses(previous);
    clearOwnedSurfaceStyles(previous);
  }

  const binding: SurfaceBinding = {
    projection,
    unsubscribe: () => {},
    classTarget: null,
    ownedClasses: new Set(),
    styleTarget: null,
    ownedStyles: new Map(),
  };
  binding.unsubscribe = projection.subscribeSurfaceTarget(() => {
    clearOwnedSurfaceClasses(binding);
    clearOwnedSurfaceStyles(binding);
    syncSurfaceProps(el);
  });
  surfaceBindingMap.set(el, binding);
  syncSurfaceProps(el);

  return () => {
    if (surfaceBindingMap.get(el) !== binding) return;
    binding.unsubscribe();
    clearOwnedSurfaceClasses(binding);
    clearOwnedSurfaceStyles(binding);
    surfaceBindingMap.delete(el);
  };
}

export function getElementProps(el: HTMLElement) {
  return rawMap.get(el);
}

export function bindController(el: HTMLElement, ctrl: RuntimeController) {
  ctrlMap.set(el, ctrl);
  ctrl.applyInstanceAssociations(getElementAssociations(el));

  // if props already set before connected, apply once now
  const raw = rawMap.get(el);
  if (raw) ctrl.applyRawProps(raw);
}

export function unbindController(el: HTMLElement) {
  ctrlMap.delete(el);
}

function syncClassProps(el: HTMLElement, value: unknown) {
  const prev = classTokenMap.get(el);
  if (!value && !prev) return;
  const owned = reconcileClasses(el, normalizeClassTokens(value), {
    ownedClasses: prev ?? new Set(),
  });
  if (owned.size > 0) {
    classTokenMap.set(el, owned);
  } else {
    classTokenMap.delete(el);
  }
}

function syncSurfaceProps(el: HTMLElement) {
  const binding = surfaceBindingMap.get(el);
  if (!binding) return;
  const props = surfacePropsMap.get(el);
  syncOwnedSurfaceClasses(binding, props?.className);
  syncOwnedSurfaceStyles(binding, props?.style);
}

function syncOwnedSurfaceClasses(binding: SurfaceBinding, value: unknown) {
  const target = binding.projection.getSurfaceTarget();
  if (binding.classTarget !== target) clearOwnedSurfaceClasses(binding);
  binding.classTarget = target;
  if (!target) return;

  if (!value && !binding.ownedClasses.size) return;
  binding.ownedClasses = reconcileClasses(target, normalizeClassTokens(value), binding);
}

function reconcileClasses(
  el: HTMLElement,
  next: Set<string>,
  owner: Pick<SurfaceBinding, 'ownedClasses'>
) {
  for (const token of owner.ownedClasses) {
    if (!next.has(token)) el.classList.remove(token);
  }
  for (const token of next) {
    if (!el.classList.contains(token)) el.classList.add(token);
    else if (!owner.ownedClasses.has(token)) next.delete(token);
  }
  return next;
}

function clearOwnedSurfaceClasses(binding: SurfaceBinding) {
  if (binding.classTarget) {
    for (const token of binding.ownedClasses) binding.classTarget.classList.remove(token);
  }
  binding.classTarget = null;
  binding.ownedClasses = new Set();
}

function syncOwnedSurfaceStyles(binding: SurfaceBinding, value: unknown) {
  const target = binding.projection.getSurfaceTarget();
  if (binding.styleTarget !== target) clearOwnedSurfaceStyles(binding);
  binding.styleTarget = target;
  if (!target) return;

  if (!value && !binding.ownedStyles.size) return;
  const next = normalizeSurfaceStyle(value, target.ownerDocument);
  for (const [property, owned] of Array.from(binding.ownedStyles)) {
    if (next.has(property)) continue;
    restoreOwnedStyle(target, property, owned);
    binding.ownedStyles.delete(property);
  }

  for (const [property, style] of next) {
    const owned = binding.ownedStyles.get(property);
    const currentValue = target.style.getPropertyValue(property);
    const currentPriority = target.style.getPropertyPriority(property);
    const previousValue = owned?.previousValue ?? currentValue;
    const previousPriority = owned?.previousPriority ?? currentPriority;
    // Only nonempty custom properties can skip an equal live declaration. Standard CSS
    // setters may remove shorthand longhands or reorder logical/physical declarations.
    const unchangedCustomProperty =
      property.startsWith('--') &&
      style.value !== '' &&
      currentValue === style.value &&
      currentPriority === style.priority;
    if (
      unchangedCustomProperty &&
      owned?.appliedValue === currentValue &&
      owned.appliedPriority === currentPriority
    )
      continue;
    if (!unchangedCustomProperty) {
      target.style.setProperty(property, style.value, style.priority);
    }
    binding.ownedStyles.set(property, {
      previousValue,
      previousPriority,
      appliedValue: target.style.getPropertyValue(property),
      appliedPriority: target.style.getPropertyPriority(property),
    });
  }
}

function clearOwnedSurfaceStyles(binding: SurfaceBinding) {
  if (binding.styleTarget) {
    for (const [property, owned] of binding.ownedStyles) {
      restoreOwnedStyle(binding.styleTarget, property, owned);
    }
  }
  binding.styleTarget = null;
  binding.ownedStyles = new Map();
}

function restoreOwnedStyle(target: HTMLElement, property: string, owned: OwnedStyleValue) {
  if (
    target.style.getPropertyValue(property) !== owned.appliedValue ||
    target.style.getPropertyPriority(property) !== owned.appliedPriority
  ) {
    return;
  }
  if (owned.previousValue) {
    target.style.setProperty(property, owned.previousValue, owned.previousPriority);
  } else {
    target.style.removeProperty(property);
  }
}

function normalizeSurfaceStyle(
  value: unknown,
  doc: Document,
  out = new Map<string, Readonly<{ value: string; priority: string }>>()
) {
  if (!value) return out;

  if (typeof value === 'string') {
    const probe = doc.createElement('span');
    probe.style.cssText = value;
    for (let index = 0; index < probe.style.length; index += 1) {
      const property = probe.style.item(index);
      out.set(property, {
        value: probe.style.getPropertyValue(property),
        priority: probe.style.getPropertyPriority(property),
      });
    }
    return out;
  }

  if (Array.isArray(value)) {
    for (const item of value) normalizeSurfaceStyle(item, doc, out);
    return out;
  }

  if (typeof value === 'object') {
    for (const [rawProperty, rawValue] of Object.entries(value as Record<string, unknown>)) {
      if (rawValue == null || rawValue === false) continue;
      const property = normalizeCssProperty(rawProperty);
      const text = String(rawValue);
      const clean = text.replace(/\s*!important\s*$/i, '');
      out.set(property, {
        value: clean,
        priority: clean === text ? '' : 'important',
      });
    }
  }
  return out;
}

function normalizeCssProperty(property: string): string {
  if (property.startsWith('--')) return property;
  return property.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`);
}

function normalizeClassTokens(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    for (const token of value.match(/\S+/g) ?? []) out.add(token);
  } else if (Array.isArray(value)) {
    for (const item of value) normalizeClassTokens(item, out);
  } else if (value && typeof value === 'object') {
    for (const [token, enabled] of Object.entries(value)) {
      if (enabled) normalizeClassTokens(token, out);
    }
  }
  return out;
}
