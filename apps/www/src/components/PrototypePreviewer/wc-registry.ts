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
import { BaseTabsRoot } from '../../generated/compiled/wc/base-tabs-root';
import { BaseTabsList } from '../../generated/compiled/wc/base-tabs-list';
import { BaseTabsTrigger } from '../../generated/compiled/wc/base-tabs-trigger';
import { BaseTabsContent } from 'virtual:proto-ui/wc/base-tabs-content';
import { BaseTabsIndicator } from '../../generated/compiled/wc/base-tabs-indicator';
import { BrutalistTabsRoot } from '../../generated/compiled/wc/brutalist-tabs-root';
import { BrutalistTabsList } from '../../generated/compiled/wc/brutalist-tabs-list';
import { BrutalistTabsTrigger } from '../../generated/compiled/wc/brutalist-tabs-trigger';
import { BrutalistTabsContent } from 'virtual:proto-ui/wc/brutalist-tabs-content';
import { DuostrapTabsRoot } from '../../generated/compiled/wc/duostrap-tabs-root';
import { DuostrapTabsList } from '../../generated/compiled/wc/duostrap-tabs-list';
import { DuostrapTabsTrigger } from '../../generated/compiled/wc/duostrap-tabs-trigger';
import { DuostrapTabsContent } from 'virtual:proto-ui/wc/duostrap-tabs-content';
import { DuostrapTabsIndicator } from '../../generated/compiled/wc/duostrap-tabs-indicator';
import { LiquidGlassSurfaceRoot } from 'virtual:proto-ui/wc/liquid-glass-surface-root';
import { LiquidGlassTabsRoot } from '../../generated/compiled/wc/liquid-glass-tabs-root';
import { LiquidGlassTabsList } from '../../generated/compiled/wc/liquid-glass-tabs-list';
import { LiquidGlassTabsTrigger } from '../../generated/compiled/wc/liquid-glass-tabs-trigger';
import { LiquidGlassTabsContent } from 'virtual:proto-ui/wc/liquid-glass-tabs-content';
import { LiquidGlassTabsIndicator } from '../../generated/compiled/wc/liquid-glass-tabs-indicator';

type CompiledWcRegistration = {
  readonly tagName?: string;
  readonly ctor: CustomElementConstructor;
  readonly propKeys: readonly string[];
  /** This host can only serve a fixed material choice for its entire lifetime. */
  readonly staticMaterial?: 'opaque';
  /** Only for an element that draws its root as a child, and so has no display of its own. */
  readonly defaultDisplay?: 'block' | 'inline-block' | 'contents';
  readonly supportsAssociations?: boolean;
  readonly exposeReadKeys?: readonly string[];
  readonly exposeMethods?: readonly string[];
};

const TABS_ROOT_KEYS = [
  'value',
  'defaultValue',
  'orientation',
  'activationMode',
  'styleProjection',
] as const;
const TABS_ROOT_PUBLIC = {
  exposeReadKeys: ['value', 'activeValue', 'orientation', 'activationMode'],
  exposeMethods: ['requestValue', 'setActiveValue', 'validateSelection'],
} as const;
const BASE_TABS_LIST_KEYS = ['orientation', 'loop', 'a11yLabel', 'styleProjection'] as const;
const TABS_LIST_KEYS = ['appearance', 'variant', ...BASE_TABS_LIST_KEYS] as const;
const TABS_LIST_PUBLIC = {
  exposeReadKeys: ['orientation', 'a11yLabel'],
  exposeMethods: ['focusFirst', 'focusLast', 'focusNext', 'focusPrev', 'focusSelected'],
} as const;
const BASE_TABS_TRIGGER_KEYS = ['value', 'disabled', 'styleProjection'] as const;
const TABS_TRIGGER_KEYS = [...BASE_TABS_TRIGGER_KEYS, 'appearance'] as const;
const TABS_TRIGGER_PUBLIC = {
  exposeReadKeys: [
    'value',
    'disabled',
    'selected',
    'focused',
    'hovered',
    'pressed',
    'focusVisible',
  ],
  exposeMethods: ['activate', 'focusSelf'],
} as const;
const TABS_CONTENT_KEYS = ['value', 'keepMounted', 'styleProjection'] as const;
// Presence owns an inner panel. Its outer element must not leave a flex item
// behind when the panel detaches or stays mounted with its hidden style.
const TABS_CONTENT_PUBLIC = {
  defaultDisplay: 'contents',
  exposeReadKeys: ['value', 'current', 'hidden'],
} as const;
const TABS_INDICATOR_PUBLIC = {
  exposeReadKeys: ['value', 'activeValue', 'orientation'],
} as const;

// Virtual products have no standalone registry entry. Check their public inputs
// and exposes against the generated constructors.
function linkedPart<T extends HTMLElement & { setProps(props: never): void }>(
  ctor: new () => T,
  propKeys: readonly (keyof Parameters<NoInfer<T>['setProps']>[0] & string)[],
  surface?: Pick<CompiledWcRegistration, 'defaultDisplay' | 'staticMaterial'> & {
    exposeReadKeys?: readonly (keyof NoInfer<T> & string)[];
    exposeMethods?: readonly (keyof NoInfer<T> & string)[];
  }
): CompiledWcRegistration {
  return { ctor, propKeys, ...surface };
}

const COMPILED_PREVIEW_WC: Readonly<Record<string, CompiledWcRegistration>> = {
  ...compiledPreviewWc,
  'liquid-glass-surface-root': linkedPart(
    LiquidGlassSurfaceRoot,
    [...compiledPreviewWc['base-surface-root'].propKeys, 'material'],
    { staticMaterial: 'opaque' }
  ),
  'base-tabs-root': linkedPart(BaseTabsRoot, TABS_ROOT_KEYS, TABS_ROOT_PUBLIC),
  'base-tabs-list': linkedPart(BaseTabsList, BASE_TABS_LIST_KEYS, TABS_LIST_PUBLIC),
  'base-tabs-trigger': linkedPart(BaseTabsTrigger, BASE_TABS_TRIGGER_KEYS, TABS_TRIGGER_PUBLIC),
  'base-tabs-content': linkedPart(BaseTabsContent, TABS_CONTENT_KEYS, TABS_CONTENT_PUBLIC),
  'base-tabs-indicator': linkedPart(BaseTabsIndicator, ['styleProjection'], TABS_INDICATOR_PUBLIC),
  'brutalist-tabs-root': linkedPart(BrutalistTabsRoot, TABS_ROOT_KEYS, TABS_ROOT_PUBLIC),
  'brutalist-tabs-list': linkedPart(BrutalistTabsList, TABS_LIST_KEYS, TABS_LIST_PUBLIC),
  'brutalist-tabs-trigger': linkedPart(
    BrutalistTabsTrigger,
    TABS_TRIGGER_KEYS,
    TABS_TRIGGER_PUBLIC
  ),
  'brutalist-tabs-content': linkedPart(
    BrutalistTabsContent,
    TABS_CONTENT_KEYS,
    TABS_CONTENT_PUBLIC
  ),
  'duostrap-tabs-root': linkedPart(DuostrapTabsRoot, TABS_ROOT_KEYS, TABS_ROOT_PUBLIC),
  'duostrap-tabs-list': linkedPart(DuostrapTabsList, TABS_LIST_KEYS, TABS_LIST_PUBLIC),
  'duostrap-tabs-trigger': linkedPart(DuostrapTabsTrigger, TABS_TRIGGER_KEYS, TABS_TRIGGER_PUBLIC),
  'duostrap-tabs-content': linkedPart(DuostrapTabsContent, TABS_CONTENT_KEYS, TABS_CONTENT_PUBLIC),
  'duostrap-tabs-indicator': linkedPart(
    DuostrapTabsIndicator,
    ['styleProjection'],
    TABS_INDICATOR_PUBLIC
  ),
  'liquid-glass-tabs-root': linkedPart(LiquidGlassTabsRoot, TABS_ROOT_KEYS, TABS_ROOT_PUBLIC),
  'liquid-glass-tabs-list': linkedPart(
    LiquidGlassTabsList,
    [...TABS_LIST_KEYS, 'material', 'prominence'],
    { ...TABS_LIST_PUBLIC, exposeMethods: [...TABS_LIST_PUBLIC.exposeMethods, 'hold'] }
  ),
  'liquid-glass-tabs-trigger': linkedPart(
    LiquidGlassTabsTrigger,
    TABS_TRIGGER_KEYS,
    TABS_TRIGGER_PUBLIC
  ),
  'liquid-glass-tabs-content': linkedPart(
    LiquidGlassTabsContent,
    TABS_CONTENT_KEYS,
    TABS_CONTENT_PUBLIC
  ),
  'liquid-glass-tabs-indicator': linkedPart(
    LiquidGlassTabsIndicator,
    ['styleProjection'],
    TABS_INDICATOR_PUBLIC
  ),
};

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
  dynamic?: boolean;
  trigger?: boolean;
  adapterCheckbox?: boolean;
  compiledTabs?: boolean;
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

const tabsPart = /-tabs-(?:list|trigger|content|indicator)$/;

// The nearest Tabs root owns the entire anatomy, including parts inside layout
// boxes. A nested Tabs demo in a runtime panel starts its own independent group.
function needsTabsAdapter(node: DemoChild, prefix: string, material: boolean): boolean {
  if (typeof node === 'string' || node.kind === 'text') return false;
  if (node.kind === 'proto') {
    const id = node.prototypeId;
    if (id.endsWith('-tabs-root')) return false;
    if (tabsPart.test(id) && (!id.startsWith(prefix) || !isCompiledPreviewWc(id))) return true;
    // Only the List can sample a backdrop. A ref allows setup to change even
    // an initially opaque or line List into a glass bar after registration.
    if (material && id === 'liquid-glass-tabs-list') {
      const props = node.props;
      if (
        node.ref !== undefined ||
        (props?.variant !== 'line' &&
          props?.appearance !== 'underline' &&
          props?.material !== 'opaque')
      )
        return true;
    }
  } else {
    // An open slot can change which parts share the current owner after mount.
    if (node.dynamicChildren?.prototypeIds.some((id) => tabsPart.test(id))) return true;
    // A stage may wrap just the List, with the owning Root outside its scope.
    material ||= !!node.materialStage;
  }
  return node.children?.some((child) => needsTabsAdapter(child, prefix, material)) ?? false;
}

/** Keep each end of a private Adapter protocol in the same composition. */
export function usesCompiledWc(
  node: Extract<DemoNode, { kind: 'proto' }>,
  scope: WcComposition
): boolean {
  // Refs allow imperative patches. A retained keyed subtree can replace props
  // even on a descendant without a ref.
  const fixedProps = node.ref === undefined && !scope.dynamic ? node.props : undefined;
  return usesCompiledPart(node.prototypeId, scope, node.children, fixedProps);
}

function usesCompiledPart(
  id: string,
  scope: WcComposition,
  children?: readonly DemoChild[],
  fixedProps?: Record<string, unknown>
): boolean {
  if (!isCompiledPreviewWc(id)) return false;
  const staticMaterial = COMPILED_PREVIEW_WC[id]?.staticMaterial;
  if (staticMaterial) {
    if (!fixedProps || !Object.hasOwn(fixedProps, 'material')) return false;
    if (fixedProps.material !== staticMaterial) return false;
  }
  if (id.endsWith('-tabs-root')) {
    // A keyed update can replace List props without a ref or a new Root.
    if (scope.dynamic && scope.material && id === 'liquid-glass-tabs-root') return false;
    const prefix = id.slice(0, -'root'.length);
    return !children?.some((child) => needsTabsAdapter(child, prefix, scope.material));
  }
  if (tabsPart.test(id)) return scope.compiledTabs === true;
  if (scope.material && (id === 'liquid-glass-button' || id === 'liquid-glass-toggle'))
    return false;
  if (scope.trigger && /-(button|toggle|checkbox-root)$/.test(id)) return false;
  if (scope.adapterCheckbox && id.endsWith('-checkbox-indicator')) return false;
  if (scope.commandInput && id === 'shadcn-input-shell') return false;
  return !isShadcnPreviewProvider(id) || !children?.some(hasAdapterConsumer);
}

export function wcChildComposition(
  node: Exclude<DemoNode, { kind: 'text' }>,
  scope: WcComposition,
  compiled: boolean
): WcComposition {
  if (node.kind === 'box') {
    if (node.dynamicChildren) return { ...scope, dynamic: true };
    return node.materialStage ? { ...scope, material: true } : scope;
  }
  return partChildComposition(node.prototypeId, scope, compiled);
}

function partChildComposition(id: string, scope: WcComposition, compiled: boolean): WcComposition {
  if (id.endsWith('-tabs-root')) return { ...scope, compiledTabs: compiled };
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

/** The slot's declaration covers every future descendant, in any nesting order.
 * Accumulate every possible Adapter boundary before deciding which definitions
 * can be skipped. A provider must also accept the slot's full set of children. */
function collectSlotAdapters(
  slot: Extract<DemoNode, { kind: 'box' }>,
  scope: WcComposition,
  ids: Set<string>
) {
  const declared = slot.dynamicChildren?.prototypeIds;
  if (!declared?.length) return;
  let possible = wcChildComposition(slot, scope, false);
  for (const id of declared) possible = partChildComposition(id, possible, false);
  const children = [slot];
  for (const id of declared) {
    if (!usesCompiledPart(id, possible, children)) ids.add(id);
  }
}

/** Framework samples still need all prototypes. WC needs definitions only for
 * members that can render through the Adapter. */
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
    if (node.kind === 'box' && node.dynamicChildren) collectSlotAdapters(node, scope, ids);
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
  const wcName = COMPILED_PREVIEW_WC[prototypeId]!.tagName ?? getPreviewWcName(prototypeId);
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
