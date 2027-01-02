import { adapterTrigger } from './preview-trigger';
import { completeSelectGroup, selectLegacyBoundary, selectPart } from './select-composition';
import {
  collectPrototypeIds,
  type DemoChild,
  type DemoNode,
  type DemoSurfaceStyle,
} from './demo-types';
import type { RuntimeId } from './runtimes/ids';
import { normalizeVueSurfaceStyle } from './renderers/shared';
import { getPreviewWcName } from './wc-name';
import {
  compiledPreviewWc,
  deferredPreviewWc,
} from '../../generated/compiled/wc/previewer-registry.generated';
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

import {
  bindCheckedStyleSlotElement,
  clearCheckedStyleSlotElement,
  type CheckedStyleSlotRegistration,
} from './checked-style-manifest';

type CompiledWcRegistration = {
  readonly tagName?: string;
  readonly ctor?: CustomElementConstructor;
  readonly load?: () => Promise<CustomElementConstructor>;
  readonly trigger?: boolean;
  readonly propKeys: readonly string[];
  readonly checkedStyleSlot?: CheckedStyleSlotRegistration;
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
  ...deferredPreviewWc,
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

const loadedCtors = new Map<string, CustomElementConstructor>();

export async function prepareCompiledPreviewWc(id: string) {
  const load = COMPILED_PREVIEW_WC[id]?.load;
  if (load && !loadedCtors.has(id)) loadedCtors.set(id, await load());
}

export function getCompiledPreviewWcCtor(
  prototypeId: string
): CustomElementConstructor | undefined {
  return COMPILED_PREVIEW_WC[prototypeId]?.ctor ?? loadedCtors.get(prototypeId);
}

export function isShadcnPreviewProvider(id: string): boolean {
  return id === 'shadcn-style-scope' || id === 'shadcn-card-root' || id === 'shadcn-input-shell';
}

export type WcComposition = Readonly<{
  material: boolean;
  /** The reader chose the Adapter, so no part of the demo uses compiler output. */
  adapter?: boolean;
  dynamic?: boolean;
  parentTrigger?: boolean;
  readouts?: Readonly<Record<string, boolean>>;
  resizableOwner?: string;
  selectOwner?: string;
  selectLegacyBoundary?: boolean;
  checkboxOwner?: 'compiled' | 'adapter';
  /** Adapter-owned Field/Fieldset contexts are not shared with compiled editors. */
  adapterFieldContext?: boolean;
  compiledTabs?: boolean;
  commandPaint?: boolean;
  shellControlSlot?: boolean;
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
  }
  return node.children?.some((child) => needsTabsAdapter(child, prefix, material)) ?? false;
}

function trigger(id: string) {
  return COMPILED_PREVIEW_WC[id]?.trigger ?? adapterTrigger(id) === true;
}

function directlyTriggers(child: DemoChild): boolean {
  if (typeof child === 'string' || child.kind === 'text') return false;
  if (child.kind === 'proto') return trigger(child.prototypeId);
  return (
    child.dynamicChildren?.prototypeIds.some(trigger) || !!child.children?.some(directlyTriggers)
  );
}

const readout = /-(progress|meter)-(root|track|label|indicator|value)$/;
const numberFieldPart = /-(number-field)-([a-z][a-z-]*)$/;
const resizable = /-(resizable)-(root|panel|handle)$/;
// These parts subscribe to their owner's compiled context. Never cross into an Adapter root.
function ownedPart(id: string) {
  return readout.exec(id) ?? resizable.exec(id) ?? numberFieldPart.exec(id);
}

function hasUnlinkedPart(child: DemoChild, kind: string, owner?: string): boolean {
  if (typeof child === 'string' || child.kind === 'text') return false;
  if (child.kind === 'proto') {
    const match = ownedPart(child.prototypeId);
    if (match?.[1] === kind) {
      if (match[2] === 'root') return false;
      if (
        !isCompiledPreviewWc(child.prototypeId) ||
        (owner && !child.prototypeId.startsWith(owner))
      )
        return true;
    }
  } else if (child.dynamicChildren?.prototypeIds.some((id) => ownedPart(id)?.[1] === kind))
    return true;
  return child.children?.some((part) => hasUnlinkedPart(part, kind, owner)) ?? false;
}

/** 同一私有协议的两端必须使用同一个所有者。 */
export function usesCompiledWc(
  node: Extract<DemoNode, { kind: 'proto' }>,
  scope: WcComposition
): boolean {
  const id = node.prototypeId;
  if (scope.adapter || !isCompiledPreviewWc(id)) return false;
  const select = selectPart(id);
  if (select) {
    if (scope.selectLegacyBoundary || scope.dynamic) return false;
    return select.role === 'root'
      ? !scope.parentTrigger &&
          completeSelectGroup(
            node,
            (part) => isCompiledPreviewWc(part) && !COMPILED_PREVIEW_WC[part]?.staticMaterial
          )
      : scope.selectOwner === select.owner;
  }
  const staticMaterial = COMPILED_PREVIEW_WC[id]?.staticMaterial;
  if (staticMaterial) {
    // Refs and retained keyed subtrees can change material after registration.
    if (scope.dynamic || node.ref !== undefined || !node.props) return false;
    if (!Object.hasOwn(node.props, 'material') || node.props.material !== staticMaterial)
      return false;
  }
  if (id.endsWith('-tabs-root')) {
    if (scope.dynamic && scope.material && id === 'liquid-glass-tabs-root') return false;
    const prefix = id.slice(0, -'root'.length);
    return !node.children?.some((child) => needsTabsAdapter(child, prefix, scope.material));
  }
  if (tabsPart.test(id)) return scope.compiledTabs === true;
  if (id === 'liquid-glass-number-field-root' && scope.adapterFieldContext) return false;
  const part = ownedPart(id);
  if (part?.[1] === 'resizable') {
    const prefix = id.slice(0, id.lastIndexOf('-') + 1);
    return part[2] === 'root'
      ? !node.children?.some((child) => hasUnlinkedPart(child, 'resizable', prefix))
      : scope.resizableOwner === prefix;
  }
  if (part)
    return part[2] === 'root'
      ? !node.children?.some((child) => hasUnlinkedPart(child, part[1]!))
      : scope.readouts?.[part[1]!] === true;
  if (scope.material && id === 'liquid-glass-input-root') {
    // ref 和动态插槽允许首次挂载后切回 auto。只有固定 opaque 不会申请光学采样。
    if (node.props?.material !== 'opaque' || node.ref !== undefined || scope.dynamic) return false;
  }
  if (trigger(id) && (scope.parentTrigger || node.children?.some(directlyTriggers))) return false;
  // FieldCheckbox 和 CheckboxGroup 的控制端通过 Adapter CHECKBOX_CONTEXT 发布状态。
  if (id.endsWith('-checkbox-indicator') && scope.checkboxOwner === 'adapter') return false;
  // Command Wrapper 在 Adapter 内提供 COMMAND_INPUT_PAINT_04，普通 Shell 不依赖它。
  if (id === 'shadcn-input-shell' && scope.commandPaint) return false;
  // bindInputShellControl 在插槽替换后仍需订阅 disabled/focusVisible，编译 WC 仅暴露 getter。
  // demo-renderer.public-instance.test.ts 验证替换、重绑定和卸载。
  if (scope.shellControlSlot && /-(?:input|textarea)-root$/.test(id)) return false;
  return !isShadcnPreviewProvider(id) || !node.children?.some(hasAdapterConsumer);
}

export function wcChildComposition(
  node: Exclude<DemoNode, { kind: 'text' }>,
  scope: WcComposition,
  compiled: boolean
): WcComposition {
  if (node.kind === 'box') {
    return node.dynamicChildren
      ? {
          ...scope,
          dynamic: true,
          shellControlSlot: node.dynamicChildren.prototypeIds.includes(
            'shadcn-input-shell-control'
          ),
        }
      : scope;
  }
  const id = node.prototypeId;
  const next = partChildComposition(id, scope, compiled);
  const select = selectPart(id);
  if (select?.role === 'root') return { ...next, selectOwner: compiled ? select.owner : undefined };
  if (selectLegacyBoundary(id)) return { ...next, selectLegacyBoundary: true };
  return next;
}

function partChildComposition(id: string, scope: WcComposition, compiled: boolean): WcComposition {
  const next = { ...scope, parentTrigger: trigger(id) };
  if (
    !compiled &&
    (/^(?:base|shadcn|brutalist|duostrap|liquid-glass)-(?:field-root|form-field)$/.test(id) ||
      id === 'liquid-glass-fieldset-rows')
  )
    return { ...next, adapterFieldContext: true };
  if (id.endsWith('-tabs-root')) return { ...next, compiledTabs: compiled };
  const part = ownedPart(id);
  if (part?.[1] === 'resizable' && part[2] === 'root') {
    return { ...next, resizableOwner: compiled ? id.slice(0, -'root'.length) : undefined };
  }
  if (part?.[2] === 'root')
    return { ...next, readouts: { ...scope.readouts, [part[1]!]: compiled } };
  if (id.endsWith('-checkbox-root'))
    return { ...next, checkboxOwner: compiled ? 'compiled' : 'adapter' };
  if (/-(field-checkbox|checkbox-group-(item|all))$/.test(id))
    return { ...next, checkboxOwner: 'adapter' };
  if (id === 'shadcn-command-input-wrapper' || id === 'shadcn-command-root')
    return { ...next, commandPaint: !compiled };
  return next;
}

// 开放插槽可以任意排列其声明的后代。先合并所有可能的 Adapter 所有者，
// 再判断各项是否需要源码。普通原型只隔断实际树中的命令链，不能抹掉其他排列。
function collectSlotAdapters(
  slot: Extract<DemoNode, { kind: 'box' }>,
  scope: WcComposition,
  ids: Set<string>
) {
  const declared = slot.dynamicChildren?.prototypeIds;
  if (!declared?.length) return;
  let possible = wcChildComposition(slot, scope, false);
  let firstTrigger: string | undefined;
  let parentTrigger = scope.parentTrigger === true;
  for (const id of declared) {
    possible = partChildComposition(id, possible, false);
    // 只有 Trigger 会读取 parentTrigger。两个不同的 Trigger 才能在插槽内互为父子。
    if (possible.parentTrigger) {
      firstTrigger ??= id;
      if (id !== firstTrigger) parentTrigger = true;
    }
  }
  const slotScope = { ...possible, parentTrigger };
  const slotChildren = [slot];
  for (const id of declared) {
    const children = trigger(id) ? undefined : slotChildren;
    if (!usesCompiledWc({ kind: 'proto', prototypeId: id, children }, slotScope)) ids.add(id);
  }
}

export function planPreviewWc(root: DemoChild, material: boolean, adapter = false) {
  const ids = new Set<string>();
  const deferred = new Set<string>();
  function visit(node: DemoChild, scope: WcComposition) {
    if (typeof node === 'string' || node.kind === 'text') return;
    const compiled = node.kind === 'proto' && usesCompiledWc(node, scope);
    if (node.kind === 'proto') {
      if (!compiled) ids.add(node.prototypeId);
      else if (Object.hasOwn(deferredPreviewWc, node.prototypeId)) deferred.add(node.prototypeId);
    } else {
      collectSlotAdapters(node, scope, ids);
      for (const id of node.dynamicChildren?.prototypeIds ?? []) {
        if (!selectPart(id) && Object.hasOwn(deferredPreviewWc, id)) deferred.add(id);
      }
    }
    if (!node.children?.length) return;
    const next = wcChildComposition(node, scope, compiled);
    for (const child of node.children) visit(child, next);
  }
  visit(root, { material, adapter });
  return { ids, deferred };
}

export function previewPrototypeIds(
  root: DemoChild,
  runtime: RuntimeId,
  adapter = false
): Set<string> {
  // The caller can claim or inherit a material scene after module acquisition.
  if (runtime === 'wc') return planPreviewWc(root, true, adapter).ids;
  const ids = new Set<string>();
  collectPrototypeIds(root, ids);
  return ids;
}

// 编译与 Adapter 实例可以共存。Shadcn provider 的编译标签已由生成器单独命名。
export function getPreviewAdapterWcName(prototypeId: string) {
  const separate = isCompiledPreviewWc(prototypeId) && !isShadcnPreviewProvider(prototypeId);
  return getPreviewWcName(separate ? `adapter-${prototypeId}` : prototypeId);
}

export function ensurePreviewWcRegistered(prototypeId: string): string {
  const ctor = getCompiledPreviewWcCtor(prototypeId);
  if (!ctor) throw new Error(`[PrototypePreviewer] missing compiled host for ${prototypeId}`);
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
  // Keep the ordinary renderer graph independent from the checked editor.
  // Only an actual registered constructor with the generated prop may own a slot.
  const slot = entry?.checkedStyleSlot;
  const ctor = slot && getCompiledPreviewWcCtor(prototypeId);
  bindCheckedStyleSlotElement(
    element,
    prototypeId,
    slot && entry?.propKeys.includes('puiCheckedStyleToken') && ctor && element instanceof ctor
      ? slot
      : undefined
  );
  if (!entry) return;

  const target = element as unknown as Record<string, unknown>;
  const nextProps: Record<string, unknown> = {};
  for (const key of entry.propKeys) {
    if (Object.hasOwn(rawProps, key)) nextProps[key] = rawProps[key];
  }
  if (entry.supportsAssociations && instanceAssociations !== undefined) {
    nextProps.instanceAssociations = instanceAssociations;
  }
  const className =
    typeof surfaceProps.surfaceClassName === 'string' ? surfaceProps.surfaceClassName.trim() : '';
  // An element that draws its root as a child takes the classes of that root as an input.
  const surfaceClass = 'surfaceClass' in element;
  if (surfaceClass && className) nextProps.surfaceClass = className;
  // The stage gave the element its glass. New props of the demo do not take it away.
  if (target.materialProvider) nextProps.materialProvider = target.materialProvider;
  if (typeof target.setProps === 'function') {
    (target.setProps as (props: Record<string, unknown>) => void)(nextProps);
  } else {
    for (const key of entry.propKeys) {
      target[key] = Object.hasOwn(rawProps, key) ? rawProps[key] : undefined;
    }
    if (entry.supportsAssociations) {
      target.instanceAssociations = instanceAssociations;
    }
    if (surfaceClass) target.surfaceClass = nextProps.surfaceClass;
  }

  const prevClasses = appliedSurfaceClasses.get(element) ?? [];
  const nextClasses = surfaceClass ? [] : className.split(/\s+/).filter(Boolean);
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
  clearCheckedStyleSlotElement(element);
  appliedSurfaceClasses.delete(element);
  appliedSurfaceStyleKeys.delete(element);
}
