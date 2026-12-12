import {
  collectWebOwnedDecorationTargets,
  createWebMaterialPaintReservationRef,
  type WebOwnedDecorationStage,
} from '@proto.ui/adapter-base';
import {
  mergeTwTokensV0,
  type Prototype,
  type TemplateChildren,
  type TemplateChild,
  type TemplateNode,
  type TemplateType,
  type ReservedType,
  type SvgTemplateNode,
  isSvgTemplateNode,
} from '@proto.ui/core';

export const ERR_TEMPLATE_PROTOTYPE_REF_V0 =
  '[Template] PrototypeRef is not allowed in Template v0.';

export type ReactRuntime = {
  createElement: (type: any, props: any, ...children: any[]) => any;
};

export type RenderTemplateOptions = {
  authoredChild?: (prototype: Prototype) => unknown;
  slot?: any;
  decoration?: WebOwnedDecorationStage;
  paintRefs?: Map<object, (el: HTMLElement | null) => void> | null;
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

const targetKeys = new WeakMap<object, string>();
let nextTargetKey = 0;

function getTargetKey(prefix: string, target: object): string {
  let key = targetKeys.get(target);
  if (!key) {
    key = `${prefix}${++nextTargetKey}`;
    targetKeys.set(target, key);
  }
  return key;
}

function svgTagAllowsChildren(tag: SvgTemplateNode['tag']): boolean {
  return tag === 'svg' || tag === 'g';
}

function buildSvgProps(node: SvgTemplateNode): Record<string, unknown> {
  return { ...node.props };
}

function renderChild(
  runtime: ReactRuntime,
  child: TemplateChild,
  opt: RenderTemplateOptions,
  ctx: { slotUsed: boolean }
): any {
  if (child === null) return null;

  if (typeof child === 'string' || typeof child === 'number') {
    return child;
  }

  if (isSvgTemplateNode(child)) {
    const kids = toArray(child.children ?? null).map((k) => renderChild(runtime, k, opt, ctx));
    if (!svgTagAllowsChildren(child.tag) && kids.length > 0) {
      throw new Error(`[React Adapter] svg node <${child.tag}> must not have children.`);
    }
    return runtime.createElement(child.tag, buildSvgProps(child), ...kids);
  }

  if (!isTemplateNode(child)) {
    return String(child);
  }

  const t = child.type;
  if (t && typeof t === 'object' && t.kind === 'paint-reservation') {
    let ref: ((el: HTMLElement | null) => void) | undefined;
    if (opt.paintRefs) {
      ref = opt.paintRefs.get(t.target);
      if (!ref) {
        ref = createWebMaterialPaintReservationRef(t.target);
        opt.paintRefs.set(t.target, ref);
      }
    } else if (opt.paintRefs === undefined) {
      ref = createWebMaterialPaintReservationRef(t.target);
    }
    const kids = toArray(child.children ?? null).map((k) => renderChild(runtime, k, opt, ctx));
    return runtime.createElement(
      'div',
      { key: getTargetKey('__pui_pr_', t.target), ref, 'data-pui-material-reservation': '' },
      ...kids
    );
  }
  if (t && typeof t === 'object' && t.kind === 'decoration') {
    if (!opt.decoration) throw new Error('[Template] owned-decoration unsupported');
    const ref = opt.decoration.ref(t.target);
    return runtime.createElement('span', {
      key: getTargetKey('__pui_dec_', t.target),
      ref,
      'data-pui-owned-decoration': '',
      'aria-hidden': 'true',
      style: { pointerEvents: 'none' },
    });
  }

  if (isReservedType(t) && t.kind === 'slot') {
    if ((child as any).children != null) {
      throw new Error('[React Adapter] slot node must not have children in v0.');
    }
    if ((child as any).style != null) {
      throw new Error('[React Adapter] slot node must not have style in v0.');
    }
    if ((t as any).name) {
      throw new Error('[React Adapter] named slot is not supported in v0.');
    }
    if (ctx.slotUsed) {
      throw new Error('[React Adapter] multiple slot is not supported in v0.');
    }
    ctx.slotUsed = true;
    return opt.slot ?? null;
  }

  if (isPrototypeRef(t)) {
    if (opt.authoredChild && 'invocation' in t && t.invocation && t.ref) {
      const { key, props } = t.invocation as { key: string | number; props: object };
      return runtime.createElement(opt.authoredChild(t.ref as Prototype), {
        ...props,
        key: `${typeof key}:${key}`,
      });
    }
    throw new Error(ERR_TEMPLATE_PROTOTYPE_REF_V0);
  }

  if (typeof t !== 'string') return null;

  const kids = toArray(child.children ?? null).map((k) => renderChild(runtime, k, opt, ctx));

  let className: string | undefined;
  if (child.style && child.style.kind === 'tw') {
    const merged = mergeTwTokensV0(child.style.tokens).tokens;
    if (merged.length > 0) className = merged.join(' ');
  }

  const props: Record<string, any> = {};
  if (className) {
    props.className = className;
    // Only this newly materialized ordinary Template element owns the carrier.
    props['data-pui-style'] = className;
  }

  return runtime.createElement(t, props, ...kids);
}

export function renderTemplateToReact(
  runtime: ReactRuntime,
  children: TemplateChildren,
  opt: RenderTemplateOptions = {}
): any {
  collectWebOwnedDecorationTargets(children);
  const arr = toArray(children);
  const ctx = { slotUsed: false };
  const out = arr.map((c) => renderChild(runtime, c, opt, ctx));
  if (out.length === 0) return null;
  if (out.length === 1) return out[0];
  return out;
}
