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
  type PrototypeRef,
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

function isTemplateNode(x: unknown): x is TemplateNode {
  return x !== null && typeof x === 'object' && 'type' in x;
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

function svgTagAllowsChildren(tag: SvgTemplateNode['tag']): boolean {
  return tag === 'svg' || tag === 'g';
}

export function renderTemplateToReact(
  runtime: ReactRuntime,
  children: TemplateChildren,
  opt: RenderTemplateOptions = {}
): any {
  collectWebOwnedDecorationTargets(children);
  let slotUsed = false;
  const out = renderChildren(children);
  if (out.length === 0) return null;
  if (out.length === 1) return out[0];
  return out;

  function renderChildren(nodes: TemplateChildren): unknown[] {
    if (nodes === null) return [];
    return Array.isArray(nodes) ? nodes.map(renderChild) : [renderChild(nodes)];
  }

  function renderChild(child: TemplateChild): unknown {
    if (child === null || typeof child === 'string' || typeof child === 'number') return child;

    if (isSvgTemplateNode(child)) {
      const kids = renderChildren(child.children ?? null);
      if (!svgTagAllowsChildren(child.tag) && kids.length > 0) {
        throw new Error(`[React Adapter] svg node <${child.tag}> must not have children.`);
      }
      return runtime.createElement(child.tag, { ...child.props }, ...kids);
    }

    if (!isTemplateNode(child)) return String(child);

    const t = child.type;
    if (t && typeof t === 'object') {
      if (t.kind === 'paint-reservation') {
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
        const kids = renderChildren(child.children ?? null);
        return runtime.createElement(
          'div',
          { key: getTargetKey('__pui_pr_', t.target), ref, 'data-pui-material-reservation': '' },
          ...kids
        );
      }
      if (t.kind === 'decoration') {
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
      if (t.kind === 'slot') {
        if (child.children != null) {
          throw new Error('[React Adapter] slot node must not have children in v0.');
        }
        if (child.style != null) {
          throw new Error('[React Adapter] slot node must not have style in v0.');
        }
        const slot: typeof t & { name?: unknown } = t;
        if (slot.name) {
          throw new Error('[React Adapter] named slot is not supported in v0.');
        }
        if (slotUsed) {
          throw new Error('[React Adapter] multiple slot is not supported in v0.');
        }
        slotUsed = true;
        return opt.slot ?? null;
      }
      if (t.kind === 'prototype') {
        if (!opt.authoredChild || !isAuthoredChild(t))
          throw new Error(ERR_TEMPLATE_PROTOTYPE_REF_V0);
        const { key, props } = t.invocation;
        if (typeof key !== 'string' && typeof key !== 'number')
          throw new TypeError('[React Adapter] child key must be a string or number.');
        return runtime.createElement(opt.authoredChild(t.ref), {
          ...props,
          key: `${typeof key}:${key}`,
        });
      }
    }

    if (typeof t !== 'string') return null;

    const kids = renderChildren(child.children ?? null);
    const props: Record<string, string> = {};
    if (child.style && child.style.kind === 'tw') {
      const { tokens } = mergeTwTokensV0(child.style.tokens);
      const className = tokens.length > 0 && tokens.join(' ');
      if (className) {
        // Only this newly materialized ordinary Template element owns the carrier.
        props.className = className;
        props['data-pui-style'] = className;
      }
    }

    return runtime.createElement(t, props, ...kids);
  }
}
