import {
  collectWebOwnedDecorationTargets,
  createWebMaterialPaintReservationRef,
  type WebOwnedDecorationStage,
} from '@proto.ui/adapter-base';
import {
  mergeTwTokensV0,
  type Prototype,
  type PrototypeRef,
  type TemplateChildren,
  type TemplateChild,
  type TemplateNode,
  type ReservedType,
  type SvgTemplateNode,
  isSvgTemplateNode,
} from '@proto.ui/core';

export const ERR_TEMPLATE_PROTOTYPE_REF_V0 =
  '[Template] PrototypeRef is not allowed in Template v0.';

export type Vue2TemplateRuntime = {
  h: (type: any, props?: any, children?: any) => any;
};

export type RenderVue2TemplateOptions = {
  authoredChild?: (prototype: Prototype) => unknown;
  slot?: any;
  decoration?: WebOwnedDecorationStage;
  paintRefs?: Map<object, (el: HTMLElement | null) => void> | null;
  nativeControl?: boolean;
};

function isTemplateNode(x: any): x is TemplateNode {
  return x && typeof x === 'object' && 'type' in x;
}

function toArray(children: TemplateChildren): TemplateChild[] {
  if (children === null) return [];
  return Array.isArray(children) ? (children as any[]) : [children as any];
}

function pushRendered(out: any[], rendered: any) {
  if (rendered == null) return;
  if (Array.isArray(rendered)) {
    out.push(...rendered);
    return;
  }
  out.push(rendered);
}

function isReservedType(t: any): t is ReservedType {
  return t && typeof t === 'object' && t.kind === 'slot';
}

function isAuthoredChild(t: PrototypeRef): t is PrototypeRef & {
  ref: Prototype;
  invocation: { key: unknown; props: object };
} {
  const { ref } = t;
  if (typeof t.name !== 'string' || !ref || typeof ref !== 'object' || !('invocation' in t))
    return false;
  const { invocation } = t;
  return (
    'setup' in ref &&
    typeof ref.setup === 'function' &&
    invocation !== null &&
    typeof invocation === 'object' &&
    'props' in invocation &&
    invocation.props !== null &&
    typeof invocation.props === 'object'
  );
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

const SVG_ATTR_NAMES: Record<string, string> = {
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  fillRule: 'fill-rule',
  clipRule: 'clip-rule',
};

function svgTagAllowsChildren(tag: SvgTemplateNode['tag']): boolean {
  return tag === 'svg' || tag === 'g';
}

function buildSvgProps(node: SvgTemplateNode): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node.props as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    out[Object.hasOwn(SVG_ATTR_NAMES, key) ? SVG_ATTR_NAMES[key] : key] = value;
  }
  return out;
}

function renderChild(
  runtime: Vue2TemplateRuntime,
  child: TemplateChild,
  opt: RenderVue2TemplateOptions,
  ctx: { slotUsed: boolean },
  depth: number,
  siblingCount: number
): any {
  if (child === null) return null;

  if (typeof child === 'string' || typeof child === 'number') {
    return child;
  }

  if (isSvgTemplateNode(child)) {
    const svgKids = toArray(child.children ?? null);
    const kids: any[] = [];
    for (const k of svgKids)
      pushRendered(kids, renderChild(runtime, k, opt, ctx, depth + 1, svgKids.length));
    if (!svgTagAllowsChildren(child.tag) && kids.length > 0) {
      throw new Error(`[Vue2 Adapter] svg node <${child.tag}> must not have children.`);
    }
    return runtime.h(child.tag, { attrs: buildSvgProps(child) }, kids as any);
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
    const prKids = toArray(child.children ?? null);
    const kids: any[] = [];
    for (const k of prKids)
      pushRendered(kids, renderChild(runtime, k, opt, ctx, depth + 1, prKids.length));
    return runtime.h(
      'div',
      {
        key: getTargetKey('__pui_pr_', t.target),
        attrs: { 'data-pui-material-reservation': '' },
        ...(ref
          ? {
              hook: {
                insert: (vnode: any) => ref(vnode.elm),
                postpatch: (_old: any, vnode: any) => ref(vnode.elm),
                destroy: () => ref(null),
              },
            }
          : {}),
      },
      kids
    );
  }
  if (t && typeof t === 'object' && t.kind === 'decoration') {
    if (!opt.decoration) throw new Error('[Template] owned-decoration unsupported');
    const ref = opt.decoration.ref(t.target);
    return runtime.h('span', {
      key: getTargetKey('__pui_dec_', t.target),
      attrs: { 'data-pui-owned-decoration': '', 'aria-hidden': 'true', inert: '' },
      style: { pointerEvents: 'none' },
      hook: {
        insert: (vnode: any) => ref(vnode.elm),
        postpatch: (_old: any, vnode: any) => ref(vnode.elm),
        destroy: () => ref(null),
      },
    });
  }

  if (t && typeof t === 'object' && t.kind === 'native-control') {
    if (
      child.children != null ||
      child.style != null ||
      child.disabled !== undefined ||
      child.tabIndex !== undefined
    ) {
      throw new Error(
        '[Vue2 Adapter] nativeControl node must not have children, style, disabled, or tabIndex.'
      );
    }
    if (!opt.nativeControl) {
      throw new Error(
        '[Vue2 Adapter] renderer.nativeControl() requires a native control capability.'
      );
    }
    if (depth !== 0 || siblingCount !== 1) {
      throw new Error('[Vue2 Adapter] renderer.nativeControl() must be the sole root node.');
    }
    return null;
  }

  if (isReservedType(t) && t.kind === 'slot') {
    if ((child as any).children != null) {
      throw new Error('[Vue2 Adapter] slot node must not have children in v0.');
    }
    if ((child as any).style != null) {
      throw new Error('[Vue2 Adapter] slot node must not have style in v0.');
    }
    if (child.disabled !== undefined || child.tabIndex !== undefined) {
      throw new Error('[Vue2 Adapter] slot node must not have disabled or tabIndex.');
    }
    if ((t as any).name) {
      throw new Error('[Vue2 Adapter] named slot is not supported in v0.');
    }
    if (ctx.slotUsed) {
      throw new Error('[Vue2 Adapter] multiple slot is not supported in v0.');
    }
    ctx.slotUsed = true;
    return opt.slot ?? null;
  }

  if (t && typeof t === 'object' && t.kind === 'prototype') {
    if (!opt.authoredChild || !isAuthoredChild(t)) {
      throw new Error(ERR_TEMPLATE_PROTOTYPE_REF_V0);
    }
    const { key, props } = t.invocation;
    if (typeof key !== 'string' && typeof key !== 'number') {
      throw new TypeError('[Vue2 Adapter] child key must be a string or number.');
    }
    return runtime.h(opt.authoredChild(t.ref), {
      key: `${typeof key}:${key}`,
      attrs: { ...props },
    });
  }

  if (typeof t !== 'string') return null;

  const childList = toArray(child.children ?? null);
  const kids: any[] = [];
  for (const k of childList) {
    pushRendered(kids, renderChild(runtime, k, opt, ctx, depth + 1, childList.length));
  }

  let className: string | undefined;
  if (child.style && child.style.kind === 'tw') {
    const merged = mergeTwTokensV0(child.style.tokens).tokens;
    if (merged.length > 0) className = merged.join(' ');
  }

  const props: Record<string, any> = {};
  const attrs: Record<string, any> = {};
  if (className) {
    props.class = className;
    // Only this newly materialized ordinary Template element owns the carrier.
    attrs['data-pui-style'] = className;
  }
  if (typeof child.disabled === 'boolean') attrs.disabled = child.disabled;
  if (typeof child.tabIndex === 'number') attrs.tabindex = String(child.tabIndex);
  if (Object.keys(attrs).length > 0) props.attrs = attrs;

  return runtime.h(t, props, kids as any);
}

export function renderTemplateToVue2(
  runtime: Vue2TemplateRuntime,
  children: TemplateChildren,
  opt: RenderVue2TemplateOptions = {}
): any {
  collectWebOwnedDecorationTargets(children);
  const arr = toArray(children);
  const ctx = { slotUsed: false };
  const out: any[] = [];
  for (const c of arr) {
    pushRendered(out, renderChild(runtime, c, opt, ctx, 0, arr.length));
  }
  if (out.length === 0) return null;
  if (out.length === 1) return out[0];
  return out;
}
