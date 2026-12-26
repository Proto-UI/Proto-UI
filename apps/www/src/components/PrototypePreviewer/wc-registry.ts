import { createCanonicalMotionPalette } from './canonical-motion-palette';
import { createPreviewMaterialSink } from './preview-material-provider';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { Prototype } from '@proto.ui/core';
import {
  collectPrototypeIds,
  type DemoChild,
  type DemoNode,
  type DemoSurfaceStyle,
} from './demo-types';
import type { RuntimeId } from './runtimes/ids';
import { normalizeVueSurfaceStyle } from './renderers/shared';
import { getPreviewWcName } from './wc-name';
import { compiledPreviewWc } from '../../generated/compiled/wc/previewer-registry.generated';

type CompiledWcRegistration = {
  readonly tagName: string;
  readonly ctor: CustomElementConstructor;
  readonly propKeys: readonly string[];
  /** Only for an element that draws its root as a child, and so has no display of its own. */
  readonly defaultDisplay?: 'block' | 'inline-block';
  readonly supportsAssociations?: boolean;
  readonly exposeReadKeys?: readonly string[];
  readonly exposeMethods?: readonly string[];
};

const COMPILED_PREVIEW_WC: Readonly<Record<string, CompiledWcRegistration>> = compiledPreviewWc;

const DISPLAY_CLASS_RE =
  /^(?:block|inline-block|inline|flex|inline-flex|grid|inline-grid|contents|hidden|table|inline-table|flow-root)$/;

const appliedSurfaceClasses = new WeakMap<HTMLElement, string[]>();
const appliedSurfaceStyleKeys = new WeakMap<HTMLElement, string[]>();
const compiledExposes = new WeakMap<HTMLElement, Record<string, unknown>>();

export function isCompiledPreviewWc(prototypeId: string): boolean {
  return Object.hasOwn(COMPILED_PREVIEW_WC, prototypeId);
}

export function getCompiledPreviewWcCtor(
  prototypeId: string
): CustomElementConstructor | undefined {
  return COMPILED_PREVIEW_WC[prototypeId]?.ctor;
}

export function isShadcnPreviewProvider(id: string): boolean {
  return id === 'shadcn-style-scope' || id === 'shadcn-card-root' || id === 'shadcn-input-shell';
}

export type WcComposition = Readonly<{
  material: boolean;
  trigger?: boolean;
  adapterCheckbox?: boolean;
  commandInput?: boolean;
}>;

function isShadcnAdapter(id: string): boolean {
  return id.startsWith('shadcn-') && !isCompiledPreviewWc(id);
}

function hasAdapterConsumer(node: DemoChild): boolean {
  if (typeof node === 'string' || node.kind === 'text') return false;
  if (node.kind === 'proto' && isShadcnAdapter(node.prototypeId)) return true;
  if (node.kind === 'box' && node.dynamicChildren?.prototypeIds.some(isShadcnAdapter)) return true;
  return node.children?.some(hasAdapterConsumer) ?? false;
}

/** Keep each end of a private Adapter protocol in the same composition. */
export function usesCompiledWc(
  node: Extract<DemoNode, { kind: 'proto' }>,
  scope: WcComposition
): boolean {
  const id = node.prototypeId;
  if (!isCompiledPreviewWc(id)) return false;
  if (scope.material && (id === 'liquid-glass-button' || id === 'liquid-glass-toggle'))
    return false;
  if (scope.trigger && /-(button|toggle|checkbox-root)$/.test(id)) return false;
  if (scope.adapterCheckbox && id.endsWith('-checkbox-indicator')) return false;
  if (scope.commandInput && id === 'shadcn-input-shell') return false;
  return !isShadcnPreviewProvider(id) || !node.children?.some(hasAdapterConsumer);
}

export function wcChildComposition(
  node: Exclude<DemoNode, { kind: 'text' }>,
  scope: WcComposition,
  compiled: boolean
): WcComposition {
  if (node.kind === 'box') return node.materialStage ? { ...scope, material: true } : scope;
  const id = node.prototypeId;
  // FieldCheckbox and CheckboxGroup use their own Adapter control as the root.
  // A real CheckboxRoot starts a new domain even inside another composition.
  if (id.endsWith('-checkbox-root')) return { ...scope, adapterCheckbox: !compiled };
  if (/-(field-checkbox|checkbox-group-(item|all))$/.test(id))
    return { ...scope, adapterCheckbox: true };
  if (id === 'shadcn-command-input-wrapper') return { ...scope, commandInput: true };
  if (/-(trigger|close|alert-dialog-action|alert-dialog-cancel|toast-action)$/.test(id))
    return { ...scope, trigger: true };
  return scope;
}

/** Framework samples still need all prototypes. WC needs definitions only for
 * the Adapter-owned members and open-ended dynamic composition declarations. */
export function previewPrototypeIds(root: DemoChild, runtime: RuntimeId): Set<string> {
  const ids = new Set<string>();
  if (runtime !== 'wc') {
    collectPrototypeIds(root, ids);
    return ids;
  }
  function visit(node: DemoChild, scope: WcComposition) {
    if (typeof node === 'string' || node.kind === 'text') return;
    const compiled = node.kind === 'proto' && usesCompiledWc(node, scope);
    if (node.kind === 'proto' && !compiled) ids.add(node.prototypeId);
    if (node.kind === 'box') {
      for (const id of node.dynamicChildren?.prototypeIds ?? []) ids.add(id);
    }
    if (!node.children?.length) return;
    const next = wcChildComposition(node, scope, compiled);
    for (const child of node.children) visit(child, next);
  }
  // The caller can claim or inherit a material scene after module acquisition.
  visit(root, { material: true });
  return ids;
}

// A composed Adapter trigger, material scene or Context provider and a standalone
// product may coexist in one document. The first mounted instance cannot select
// the implementation of later ones. Keep existing tags on mixed provider trees.
export function ensurePreviewAdapterRegistered(
  prototypeId: string,
  proto: Prototype<any, any>
): string {
  const separate = isCompiledPreviewWc(prototypeId) && !isShadcnPreviewProvider(prototypeId);
  const wcName = getPreviewWcName(separate ? `adapter-${prototypeId}` : prototypeId);
  if (!customElements.get(wcName)) {
    const Ctor = AdaptToWebComponent(proto, {
      register: false,
      createVisualSink: createPreviewMaterialSink,
      residentMotion: { palette: createCanonicalMotionPalette },
      registerAs: wcName,
    });
    customElements.define(wcName, Ctor);
  }
  return wcName;
}

export function ensurePreviewWcRegistered(
  prototypeId: string,
  proto?: Prototype<any, any>
): string {
  const ctor = getCompiledPreviewWcCtor(prototypeId);
  if (!ctor) {
    if (!proto)
      throw new Error(`[PrototypePreviewer] missing prototype definition for ${prototypeId}`);
    return ensurePreviewAdapterRegistered(prototypeId, proto);
  }
  const wcName = COMPILED_PREVIEW_WC[prototypeId]!.tagName;
  const registered = customElements.get(wcName);
  if (!registered) customElements.define(wcName, ctor);
  else if (registered !== ctor)
    throw new Error(`[PrototypePreviewer] conflicting WC registration for ${wcName}`);
  return wcName;
}

function setHostStyleProperty(element: HTMLElement, key: string, value: string): void {
  const important = /\s*!important\s*$/i;
  if (important.test(value)) {
    const property = key.startsWith('--')
      ? key
      : key === 'cssFloat'
        ? 'float'
        : key
            .replace(/^ms(?=[A-Z])/, '-ms')
            .replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
    element.style.setProperty(property, value.replace(important, ''), 'important');
  } else if (key.startsWith('--') || key.includes('-')) {
    element.style.setProperty(key, value);
  } else {
    (element.style as unknown as Record<string, string>)[key] = value;
  }
}

function clearHostStyleProperty(element: HTMLElement, key: string): void {
  if (key.startsWith('--') || key.includes('-')) {
    element.style.removeProperty(key);
  } else {
    (element.style as unknown as Record<string, string>)[key] = '';
  }
}

/**
 * Apply native JS properties and host surfaceClassName/surfaceStyle to a
 * compiler-generated Web Component instance.
 */
export function applyCompiledPreviewWcProps(
  element: HTMLElement,
  prototypeId: string,
  rawProps: Record<string, unknown>,
  surfaceProps: {
    surfaceClassName?: unknown;
    surfaceStyle?: unknown;
  },
  instanceAssociations?: unknown
): void {
  const entry = COMPILED_PREVIEW_WC[prototypeId];
  if (!entry) return;

  const target = element as unknown as Record<string, unknown>;
  const nextProps: Record<string, unknown> = {};
  for (const key of entry.propKeys) {
    if (Object.hasOwn(rawProps, key)) nextProps[key] = rawProps[key];
  }
  if (entry.supportsAssociations && instanceAssociations !== undefined) {
    nextProps.instanceAssociations = instanceAssociations;
  }
  if (typeof target.setProps === 'function') {
    (target.setProps as (props: Record<string, unknown>) => void)(nextProps);
  } else {
    for (const key of entry.propKeys) {
      target[key] = Object.hasOwn(rawProps, key) ? rawProps[key] : undefined;
    }
    if (entry.supportsAssociations) {
      target.instanceAssociations = instanceAssociations;
    }
  }

  const prevClasses = appliedSurfaceClasses.get(element) ?? [];
  const nextClasses = (
    typeof surfaceProps.surfaceClassName === 'string' ? surfaceProps.surfaceClassName : ''
  )
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
  for (const token of prevClasses) {
    if (!nextClasses.includes(token)) element.classList.remove(token);
  }
  for (const token of nextClasses) {
    element.classList.add(token);
  }
  appliedSurfaceClasses.set(element, nextClasses);

  const hasExplicitDisplayClass = nextClasses.some((token) => {
    const base = token.includes(':') ? token.slice(token.lastIndexOf(':') + 1) : token;
    return DISPLAY_CLASS_RE.test(base);
  });

  const nextStyleEntries: Record<string, string> = surfaceProps.surfaceStyle
    ? normalizeVueSurfaceStyle(surfaceProps.surfaceStyle as DemoSurfaceStyle, element.ownerDocument)
    : {};
  if (
    entry.defaultDisplay &&
    !hasExplicitDisplayClass &&
    !Object.hasOwn(nextStyleEntries, 'display')
  ) {
    nextStyleEntries.display = entry.defaultDisplay;
  }

  const prevStyleKeys = appliedSurfaceStyleKeys.get(element) ?? [];
  for (const key of prevStyleKeys) {
    if (!Object.hasOwn(nextStyleEntries, key)) {
      clearHostStyleProperty(element, key);
    }
  }
  for (const [key, value] of Object.entries(nextStyleEntries)) {
    setHostStyleProperty(element, key, value);
  }
  appliedSurfaceStyleKeys.set(element, Object.keys(nextStyleEntries));
}

export function getCompiledPreviewWcExposes(
  element: HTMLElement,
  prototypeId: string
): Record<string, unknown> | undefined {
  const entry = COMPILED_PREVIEW_WC[prototypeId];
  if (!entry) return undefined;
  const existing = compiledExposes.get(element);
  if (existing) return existing;
  const target = element as unknown as Record<string, unknown>;
  const exposes: Record<string, unknown> = {};
  for (const key of entry.exposeReadKeys ?? []) {
    exposes[key] = { get: () => target[key] };
  }
  for (const method of entry.exposeMethods ?? []) {
    exposes[method] = (...args: unknown[]) => {
      const fn = target[method];
      return typeof fn === 'function' ? fn.apply(element, args) : undefined;
    };
  }
  compiledExposes.set(element, exposes);
  return exposes;
}

export function clearCompiledPreviewWcSurface(element: HTMLElement): void {
  appliedSurfaceClasses.delete(element);
  appliedSurfaceStyleKeys.delete(element);
}

/** Seed properties before this or another caller connects a projected host. */
export function seedPreviewWcProps(element: HTMLElement, props: Record<string, unknown>): void {
  setElementProps(element, props);
}
