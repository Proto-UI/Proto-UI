import type { Prototype, TemplateChildren } from '@proto.ui/core';
import {
  normalizeRootSurfaceContract,
  ROOT_SURFACE_NON_NEUTRAL_TAGS,
  type RootSurfaceContract,
} from '@proto.ui/core/internal';

export type RuntimeDomTarget = 'react' | 'vue3' | 'vue2' | 'web-components';
export interface RuntimeRootSurface {
  readonly contract: RootSurfaceContract;
  readonly tag: string;
  readonly display: string;
  /** WC alone can bind the custom-element boundary itself as the surface. */
  readonly customElementIsSurface: boolean;
}
const TAG_LAYOUT: Readonly<Record<string, string>> = {
  div: 'block',
  section: 'block',
  main: 'block',
  nav: 'block',
  article: 'block',
  aside: 'block',
  header: 'block',
  footer: 'block',
  form: 'block',
  table: 'table',
  caption: 'table-caption',
  ul: 'block',
  ol: 'block',
  span: 'inline',
  i: 'inline',
  label: 'inline',
  a: 'inline',
  button: 'inline-block',
  input: 'inline-block',
  textarea: 'inline-block',
  img: 'inline-block',
  select: 'inline-block',
  tr: 'table-row',
  tbody: 'table-row-group',
  thead: 'table-row-group',
  tfoot: 'table-row-group',
  td: 'table-cell',
  th: 'table-cell',
  li: 'list-item',
  option: 'block',
};

/** 0.3 framework host roots are already embodied. Explicit materialized/declared
 * roots use that same renderer-owned carrier, not an additional competing shell. */
export function resolveRuntimeRootSurface(
  proto: Pick<Prototype, 'rootSurface'>,
  target: RuntimeDomTarget,
  options: { rootTag?: string; nativeTag?: string } = {}
): RuntimeRootSurface {
  if (proto.rootSurface === undefined)
    throw new TypeError(
      `[RootSurface] ${target}: standalone Prototype requires explicit rootSurface.`
    );
  const contract = normalizeRootSurfaceContract(proto.rootSurface);
  const { resolution, layout, contentModel } = contract;
  const customElementIsSurface = target === 'web-components' && resolution.kind === 'host';
  // The host/materialized surface owns the renderer's default carrier; only an
  // adapter-selected tag equal to that carrier (or the declared tag) may be
  // adopted. An explicit override — including an empty string — that differs
  // from the resolved tag is a conflict, never a silent fallback.
  const tag = resolution.kind === 'declared' ? resolution.tag : 'div';
  if (options.rootTag !== undefined && options.rootTag !== tag)
    throw new TypeError(
      `[RootSurface] ${target}: rootTag conflicts with ${resolution.kind}(${tag}).`
    );
  if (options.nativeTag && (resolution.kind !== 'declared' || options.nativeTag !== tag))
    throw new TypeError(
      `[RootSurface] ${target}: native capability requires declared(${options.nativeTag}).`
    );
  const models: Record<string, readonly string[]> = {
    'table-row': ['tr'],
    'table-cell': ['td', 'th'],
    'list-item': ['li'],
    'select-option': ['option'],
  };
  if (contentModel && (resolution.kind !== 'declared' || !models[contentModel]?.includes(tag)))
    throw new TypeError(
      `[RootSurface] ${target}: ${contentModel} requires its declared native tag.`
    );
  const display =
    layout.kind === 'neutral'
      ? 'contents'
      : (layout.targets[target] ?? (resolution.kind === 'declared' ? TAG_LAYOUT[tag] : undefined));
  // A declared custom element has no implicit profile display. An authored DOM
  // mapping supplies that layout while the browser preserves its element lifecycle.
  const explicitCustomElement =
    resolution.kind === 'declared' &&
    tag.includes('-') &&
    layout.kind === 'explicit' &&
    layout.targets[target] !== undefined;
  if (
    !display ||
    (!customElementIsSurface && !Object.hasOwn(TAG_LAYOUT, tag) && !explicitCustomElement)
  )
    throw new TypeError(`[RootSurface] ${target}: no faithful DOM mapping for ${tag}.`);
  if (
    layout.kind === 'explicit' &&
    display === 'contents' &&
    (options.nativeTag || contentModel || ROOT_SURFACE_NON_NEUTRAL_TAGS.has(tag))
  )
    throw new TypeError(`[RootSurface] ${target}: ${tag} cannot use display: contents.`);
  return Object.freeze({ contract, tag, display, customElementIsSurface });
}

/** Explicit template output can neither supply a control sentinel nor populate a
 * replaced native-control carrier. Validate before committing renderer nodes. */
export function validateRootSurfaceTemplate(
  surface: RuntimeRootSurface,
  children: TemplateChildren,
  nativeControl = false
): void {
  if (
    (nativeControl || ['input', 'img', 'textarea'].includes(surface.tag)) &&
    children !== null &&
    (!Array.isArray(children) || children.length)
  )
    throw new TypeError('[RootSurface] Native controls require empty TemplateChildren.');
  const visit = (child: unknown): void => {
    if (Array.isArray(child)) {
      child.forEach(visit);
      return;
    }
    if (!child || typeof child !== 'object') return;
    const node = child as { type?: unknown; children?: unknown };
    if (
      node.type &&
      typeof node.type === 'object' &&
      (node.type as { kind?: unknown }).kind === 'native-control'
    )
      throw new TypeError(
        '[RootSurface] renderer.nativeControl() cannot declare an explicit Root Surface.'
      );
    visit(node.children);
  };
  visit(children);
}
