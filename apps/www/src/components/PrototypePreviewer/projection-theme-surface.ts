import type {
  DemoBoxAttrs,
  DemoChild,
  DemoNode,
  DemoSetupContext,
  DemoSurfaceStyle,
  DemoSurfaceStyleEntry,
} from './demo-types';
import {
  RENDERER_THEME_CLASS,
  coordinateMarkerClasses,
  markerClass,
  mergeClassName,
} from './projection-surface-markers';
import type { ProjectionThemeSurfaceStyle } from './projection-theme';

type DemoProtoNode = Extract<DemoNode, { kind: 'proto' }>;

// Construction owns the merged renderer object; token names and later nesting
// cannot identify it. A Tabs wrapper may contain several independently owned copies.
const rendererThemeEntries = new WeakMap<DemoProtoNode, Record<string, string>>();

export function cloneJsonLike<Value>(value: Value): Value {
  if (Array.isArray(value)) {
    return value.map((entry) => cloneJsonLike(entry)) as Value;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        cloneJsonLike(entry),
      ])
    ) as Value;
  }
  return value;
}

export function styleEntries(style: DemoSurfaceStyle | undefined): DemoSurfaceStyleEntry[] {
  if (style === undefined) return [];
  const entries = Array.isArray(style) ? style : [style];
  return entries.map((entry) =>
    typeof entry === 'string' ? entry : { ...entry }
  ) as DemoSurfaceStyleEntry[];
}

export function mergeSurfaceStyle(
  existing: DemoSurfaceStyle | undefined,
  consumerTheme: DemoSurfaceStyle | undefined
): DemoSurfaceStyle | undefined {
  const entries = [...styleEntries(existing), ...styleEntries(consumerTheme)];
  if (entries.length === 0) return undefined;
  if (entries.every((entry) => typeof entry === 'object' && !Array.isArray(entry))) {
    // React's physical `style` surface requires one object; an array of style
    // records is accepted by Vue but becomes indexed CSSStyleDeclaration
    // writes in React. Later consumer theme entries intentionally win.
    return Object.assign({}, ...(entries as Array<Record<string, string>>));
  }
  return entries.length === 1 ? entries[0] : entries;
}

export function updateRendererThemeSurfaceStyles(
  node: DemoChild,
  theme: ProjectionThemeSurfaceStyle,
  inheritTheme = false
): void {
  if (typeof node === 'string' || node.kind === 'text') return;
  if (node.kind === 'proto') {
    const style = node.surfaceStyle;
    const themeEntry = rendererThemeEntries.get(node);
    if (
      themeEntry &&
      (style === themeEntry || (Array.isArray(style) && style.includes(themeEntry)))
    ) {
      Object.assign(themeEntry, theme);
    } else if (themeEntry || !inheritTheme) {
      throw new Error(
        '[PrototypePreviewer] projected Proto surface is missing renderer-owned theme state.'
      );
    }
  }
  const nested = inheritTheme || node.kind === 'proto';
  for (const child of node.children ?? []) updateRendererThemeSurfaceStyles(child, theme, nested);
}

// An outer Proto owns the generation, so stamp inherits through it and does not
// rewrite nested copies. Those copies still have to travel with a portal, so
// the normalized surface channel must receive the updated theme explicitly.
export function pushNestedOwnedThemeSurfaces(
  node: DemoChild,
  api: DemoSetupContext['api'],
  theme: ProjectionThemeSurfaceStyle,
  inheritTheme = false
): void {
  if (typeof node === 'string' || node.kind === 'text') return;
  if (node.kind === 'proto' && inheritTheme && node.ref && api.setSurfaceStyle) {
    const style = node.surfaceStyle;
    const themeEntry = rendererThemeEntries.get(node);
    if (
      themeEntry &&
      (style === themeEntry || (Array.isArray(style) && style.includes(themeEntry)))
    ) {
      // Only construction grants this lease. An authored --pui-* value is not
      // an owned theme block, including inside frozen dynamic child snapshots.
      // Rebuild the owned trailing block for the normalized renderer channel.
      const pushed = Array.isArray(style)
        ? [...style.slice(0, -1), { ...themeEntry, ...theme }]
        : { ...themeEntry, ...theme };
      api.setSurfaceStyle(node.ref, pushed as DemoSurfaceStyle);
    }
  }
  const nested = inheritTheme || node.kind === 'proto';
  for (const child of node.children ?? []) pushNestedOwnedThemeSurfaces(child, api, theme, nested);
}

export function copyThemeSurfaceStyle(
  theme: ProjectionThemeSurfaceStyle,
  previous?: ProjectionThemeSurfaceStyle
): ProjectionThemeSurfaceStyle {
  const entries = Object.entries(theme);
  if (entries.length === 0) {
    throw new Error('[PrototypePreviewer] projection theme copy must not be empty.');
  }
  for (const [property, value] of entries) {
    if (!/^--pui-[a-z0-9-]+$/.test(property) || typeof value !== 'string' || !value.trim()) {
      throw new Error(
        `[PrototypePreviewer] projection theme copy has invalid property "${property}".`
      );
    }
  }
  if (previous) {
    const previousProperties = new Set(Object.keys(previous));
    if (
      previousProperties.size !== entries.length ||
      entries.some(([property]) => !previousProperties.has(property))
    ) {
      throw new Error(
        '[PrototypePreviewer] projection theme update must preserve the complete token shape.'
      );
    }
  }
  return Object.freeze(Object.fromEntries(entries)) as ProjectionThemeSurfaceStyle;
}

export function sameThemeSurfaceStyle(
  first: ProjectionThemeSurfaceStyle | undefined,
  second: ProjectionThemeSurfaceStyle | undefined
): boolean {
  if (first === second) return true;
  const entries = Object.entries(first ?? {});
  const current = new Map(Object.entries(second ?? {}));
  return (
    entries.length === current.size && entries.every(([key, value]) => current.get(key) === value)
  );
}

export function createProjectedProto(
  prototypeId: string,
  coordinateAttrs: DemoBoxAttrs,
  themeSurfaceStyle: ProjectionThemeSurfaceStyle | undefined,
  input: Omit<DemoProtoNode, 'kind' | 'prototypeId'> = {}
): DemoProtoNode {
  // An authored class cannot claim the private renderer role. Only the exact
  // object registered below may emit this marker into the physical surface.
  const authoredClassName = input.className
    ?.split(/\s+/)
    .filter((name) => name !== RENDERER_THEME_CLASS)
    .join(' ');
  const node: DemoProtoNode = {
    ...input,
    kind: 'proto',
    prototypeId,
    className: mergeClassName(
      authoredClassName,
      'pui-projection-prototype',
      ...coordinateMarkerClasses(coordinateAttrs),
      markerClass('prototype', prototypeId)
    ),
    props: { ...(input.props ?? {}) },
    surfaceStyle: mergeSurfaceStyle(input.surfaceStyle, themeSurfaceStyle) ?? {},
  };
  // An omitted initial palette still supplies a private empty renderer slot.
  // Register that slot now so the first palette update has the same owner;
  // undefined is reserved for nested authored surfaces that only inherit it.
  if (themeSurfaceStyle !== undefined) {
    const style = node.surfaceStyle;
    const entry = Array.isArray(style) ? style.at(-1) : style;
    if (!entry || typeof entry === 'string') {
      throw new Error(
        '[PrototypePreviewer] projected Proto surface is missing renderer-owned theme state.'
      );
    }
    rendererThemeEntries.set(node, entry);
    node.className = mergeClassName(node.className, RENDERER_THEME_CLASS);
  }
  return node;
}

export function cloneProjectedChild(
  node: DemoChild,
  coordinateAttrs: DemoBoxAttrs,
  themeSurfaceStyle: ProjectionThemeSurfaceStyle | undefined,
  allowedPrototypeIds: ReadonlySet<string>,
  componentRootPrototypeId: string | null,
  inheritTheme = false
): DemoChild {
  if (typeof node === 'string') return node;
  if (node.kind === 'text') return { ...node };

  const nested = inheritTheme || node.kind === 'proto';
  const children = node.children?.map((child) =>
    cloneProjectedChild(
      child,
      coordinateAttrs,
      themeSurfaceStyle,
      allowedPrototypeIds,
      componentRootPrototypeId,
      nested
    )
  );
  if (node.kind === 'box') {
    for (const prototypeId of node.dynamicChildren?.prototypeIds ?? []) {
      if (!allowedPrototypeIds.has(prototypeId))
        throw new Error(
          `[PrototypePreviewer] dynamic Prototype "${prototypeId}" is not declared by the selected projection family.`
        );
    }
    return {
      ...node,
      // Preserve absence: static material-stage admission distinguishes an
      // authored dynamic slot from a box without that optional declaration.
      ...(node.dynamicChildren
        ? { dynamicChildren: { prototypeIds: [...node.dynamicChildren.prototypeIds] } }
        : {}),
      attrs: { ...(node.attrs ?? {}), ...coordinateAttrs },
      className: mergeClassName(node.className, 'pui-projection-box'),
      children,
    };
  }

  if (!allowedPrototypeIds.has(node.prototypeId)) {
    throw new Error(
      `[PrototypePreviewer] component demo Prototype "${node.prototypeId}" is not declared by the selected projection family.`
    );
  }
  return createProjectedProto(
    node.prototypeId,
    coordinateAttrs,
    inheritTheme ? undefined : themeSurfaceStyle,
    {
      ...node,
      props: cloneJsonLike(node.props ?? {}),
      // Constrain only the declared component root through the Adapter's
      // normalized surface channel. The Website wrapper no longer reaches into
      // arbitrary demo children with CSS selectors.
      surfaceStyle: mergeSurfaceStyle(
        cloneJsonLike(node.surfaceStyle),
        node.prototypeId === componentRootPrototypeId ? { maxWidth: '100%' } : undefined
      ),
      children,
    }
  );
}
