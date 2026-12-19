import { createWebMaterialPaintReservationRef } from '@proto.ui/adapter-base';
import {
  captureWebComponentCallerFocus,
  withWebComponentCallerDomMove,
  isWebComponentOwnedRelocating,
  withWebComponentOwnedRelocation,
} from './owned-relocation';

import { applyTemplateStyle } from './style';
import { stageOwnedDecoration } from './owned-decoration';
import type { OwnedDecorationBinding } from '@proto.ui/module-feedback';
import type {
  TemplateChildren,
  TemplateChild,
  TemplateNode,
  TemplateType,
  ReservedType,
  SvgTemplateNode,
} from '@proto.ui/core';
import { isSvgTemplateNode } from '@proto.ui/core';

export type CommitOptions = {
  mode?: 'light' | 'shadow';
  bindDecorations?: (bindings: readonly OwnedDecorationBinding[]) => void;
  recordStagedNode?: (parent: Node, node: ChildNode) => void;
  slotPool?: Node[];
  owned?: WeakSet<Node>; // Tracks template-created nodes separately from caller nodes.
};

type CommitConfig = Required<Omit<CommitOptions, 'recordStagedNode'>> &
  Pick<CommitOptions, 'recordStagedNode'>;

export type CommitResult = {
  hasSlot: boolean;
  slotStart?: Text; // light mode only
  slotEnd?: Text; // light mode only
};

function isTemplateNode(x: any): x is TemplateNode {
  return x && typeof x === 'object' && 'type' in x;
}

function toArray(children: TemplateChildren): TemplateChild[] {
  if (children === null) return [];
  return Array.isArray(children) ? (children as any[]) : [children as any];
}

function isReservedType(t: any): t is ReservedType {
  return t && typeof t === 'object' && t.kind === 'slot';
}

function isPrototypeRef(t: any): t is { kind: 'prototype'; name: string; ref?: any } {
  return t && typeof t === 'object' && t.kind === 'prototype' && typeof t.name === 'string';
}

export const ERR_TEMPLATE_PROTOTYPE_REF_V0 = `[Template] PrototypeRef is not allowed in Template v0.`;
const SVG_NS = 'http://www.w3.org/2000/svg';

const SVG_ATTR_NAMES: Record<string, string> = {
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  fillRule: 'fill-rule',
  clipRule: 'clip-rule',
};

function createElementForType(type: TemplateType, doc: Document): Element | null {
  if (typeof type === 'string') return doc.createElement(type);

  if (isReservedType(type)) return null; // slot handled elsewhere

  if (isPrototypeRef(type)) {
    throw new Error(ERR_TEMPLATE_PROTOTYPE_REF_V0);
  }

  return null;
}

function appendCommittedChild(
  parent: Node,
  child: TemplateChild,
  doc: Document,
  opt: CommitConfig,
  ctx: {
    slotUsed: boolean;
    slotStart?: Text;
    slotEnd?: Text;
    decorations: OwnedDecorationBinding[];
    reservations: Array<{ node: HTMLElement; ref: (node: HTMLElement | null) => void }>;
  }
) {
  if (child === null) return;

  if (isSvgTemplateNode(child)) {
    appendSvgChild(parent, child, doc, opt, ctx);
    return;
  }

  if (!isTemplateNode(child)) {
    const text = doc.createTextNode(String(child));
    opt.owned.add(text);
    opt.recordStagedNode?.(parent, text);
    parent.appendChild(text);
    return;
  }

  const t = child.type;
  if (t && typeof t === 'object' && t.kind === 'paint-reservation') {
    const node = doc.createElement('div');
    node.setAttribute('data-pui-material-reservation', '');
    opt.owned.add(node);
    opt.recordStagedNode?.(parent, node);
    for (const nested of toArray(child.children ?? null))
      appendCommittedChild(node, nested, doc, opt, ctx);
    parent.appendChild(node);
    ctx.reservations.push({ node, ref: createWebMaterialPaintReservationRef(t.target) });
    return;
  }
  if (t && typeof t === 'object' && t.kind === 'decoration') {
    if (
      Object.keys(child).some((k) => k !== 'type') ||
      Object.keys(t).some((k) => k !== 'kind' && k !== 'target')
    )
      throw new Error('[Template] decoration must be an empty owned leaf');
    const staged = stageOwnedDecoration(doc, t.target);
    opt.owned.add(staged.node);
    ctx.decorations.push(staged.binding);
    opt.recordStagedNode?.(parent, staged.node);
    parent.appendChild(staged.node);
    return;
  }

  if (t && typeof t === 'object' && t.kind === 'native-control') {
    if (
      child.children != null ||
      child.style != null ||
      child.disabled !== undefined ||
      child.tabIndex !== undefined
    ) {
      throw new Error(
        '[WC Adapter] nativeControl node must not have children, style, disabled, or tabIndex.'
      );
    }
    throw new Error('[WC Adapter] renderer.nativeControl() requires a native control capability.');
  }

  if (isReservedType(t) && t.kind === 'slot') {
    if ((child as any).children != null) {
      throw new Error('slot:children');
    }
    if ((child as any).style != null) {
      throw new Error('slot:style');
    }
    if (child.disabled !== undefined || child.tabIndex !== undefined) {
      throw new Error('slot:props');
    }
    if ((t as any).name) {
      throw new Error('slot:named');
    }
    if (ctx.slotUsed) {
      throw new Error('slot:multiple');
    }
    ctx.slotUsed = true;

    if (opt.mode === 'shadow') {
      const el = doc.createElement('slot');
      opt.owned?.add(el);
      opt.recordStagedNode?.(parent, el);
      parent.appendChild(el);
      return;
    }

    // Light mode uses empty text anchors instead of a native <slot> element.
    const start = doc.createTextNode('');
    const end = doc.createTextNode('');
    opt.owned?.add(start);
    opt.owned?.add(end);

    ctx.slotStart = start;
    ctx.slotEnd = end;

    parent.appendChild(start);
    parent.appendChild(end);
    return;
  }

  // normal element / prototype
  const node = createElementForType(t, doc);
  if (!node) return;

  opt.owned?.add(node);

  if ((node as any).nodeType === 1) {
    const el = node as Element;

    applyTemplateStyle(el, child.style);
    if (typeof child.disabled === 'boolean') {
      if ('disabled' in el) (el as HTMLButtonElement).disabled = child.disabled;
      else if (child.disabled) el.setAttribute('disabled', '');
      else el.removeAttribute('disabled');
    }
    if (typeof child.tabIndex === 'number') {
      el.setAttribute('tabindex', String(child.tabIndex));
    }
    opt.recordStagedNode?.(parent, el);

    const kids = toArray(child.children ?? null);
    for (const k of kids) appendCommittedChild(el, k, doc, opt, ctx);
  }

  parent.appendChild(node);
}

function svgTagAllowsChildren(tag: SvgTemplateNode['tag']): boolean {
  return tag === 'svg' || tag === 'g';
}

function setSvgAttribute(el: Element, key: string, value: unknown): void {
  if (value === undefined || value === null) return;
  const name = Object.hasOwn(SVG_ATTR_NAMES, key) ? SVG_ATTR_NAMES[key] : key;
  el.setAttribute(name, String(value));
}

function appendSvgChild(
  parent: Node,
  child: SvgTemplateNode,
  doc: Document,
  opt: CommitConfig,
  ctx: {
    slotUsed: boolean;
    slotStart?: Text;
    slotEnd?: Text;
    decorations: OwnedDecorationBinding[];
    reservations: Array<{ node: HTMLElement; ref: (node: HTMLElement | null) => void }>;
  }
): void {
  const el = doc.createElementNS(SVG_NS, child.tag);
  opt.owned?.add(el);

  for (const [key, value] of Object.entries(child.props as Record<string, unknown>)) {
    setSvgAttribute(el, key, value);
  }

  opt.recordStagedNode?.(parent, el);
  const kids = toArray(child.children ?? null);
  if (!svgTagAllowsChildren(child.tag) && kids.length > 0) {
    throw new Error(`svg <${child.tag}>:children unsupported`);
  }

  for (const kid of kids) {
    appendCommittedChild(el, kid, doc, opt, ctx);
  }

  parent.appendChild(el);
}

export function commitChildren(
  hostRoot: Element | DocumentFragment,
  children: TemplateChildren,
  opt: CommitOptions = {}
): CommitResult {
  const doc = hostRoot.ownerDocument ?? document;
  const container = doc.createDocumentFragment();

  const recordStagedNode = opt.recordStagedNode;
  const cfg: CommitConfig = {
    recordStagedNode: recordStagedNode
      ? (parent, node) => recordStagedNode(parent === container ? hostRoot : parent, node)
      : undefined,
    mode: opt.mode ?? 'light',
    slotPool: opt.slotPool ?? [],
    owned: opt.owned ?? new WeakSet<Node>(),
    bindDecorations:
      opt.bindDecorations ??
      ((bindings) => {
        if (bindings.length) throw new Error('[Template] owned-decoration unsupported');
      }),
  };

  const ctx: {
    slotUsed: boolean;
    slotStart?: Text;
    slotEnd?: Text;
    decorations: OwnedDecorationBinding[];
    reservations: Array<{ node: HTMLElement; ref: (node: HTMLElement | null) => void }>;
  } = {
    slotUsed: false,
    decorations: [],
    reservations: [],
  };

  const arr = toArray(children);
  for (const c of arr) appendCommittedChild(container, c, doc, cfg, ctx);

  cfg.bindDecorations(ctx.decorations);

  // Stage and validate the WHOLE blueprint before moving any caller-owned
  // slot content. A later invalid node must not detach children from the live
  // tree just because an earlier slot was encountered in the traversal.
  const focus = captureWebComponentCallerFocus(cfg.slotPool);
  try {
    if (cfg.mode === 'light' && ctx.slotEnd) {
      const slotParent = ctx.slotEnd.parentNode!;
      withWebComponentOwnedRelocation(cfg.slotPool, slotParent, () => {
        for (const node of cfg.slotPool)
          withWebComponentCallerDomMove([node], () => slotParent.insertBefore(node, ctx.slotEnd!));
      });
    }
    withWebComponentOwnedRelocation(
      cfg.slotPool,
      hostRoot,
      () => {
        withWebComponentCallerDomMove(cfg.slotPool, () =>
          hostRoot.replaceChildren(...Array.from(container.childNodes))
        );
        focus.restore(isWebComponentOwnedRelocating);
      },
      container
    );
  } finally {
    focus.dispose();
  }

  // Only a successful physical commit may supersede a live reservation ref.
  // A later staging/replace failure never binds a discarded fragment.
  const activated: typeof ctx.reservations = [];
  try {
    for (const staged of ctx.reservations) {
      activated.push(staged);
      staged.ref(staged.node);
    }
  } catch (error) {
    for (const staged of activated.reverse()) {
      try {
        staged.ref(null);
      } catch {}
    }
    throw error;
  }

  return {
    hasSlot: ctx.slotUsed,
    slotStart: ctx.slotStart,
    slotEnd: ctx.slotEnd,
  };
}
