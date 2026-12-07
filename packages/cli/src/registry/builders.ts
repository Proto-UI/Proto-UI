import type {
  ComponentEntry,
  ComponentFamily,
  ComponentItem,
  ComponentPartInput,
  ComponentPreset,
  ComponentPresetRecipe,
} from './types.js';

interface FamilyMetadata {
  readonly packageName: string;
  readonly exportPrefix: string;
  readonly camelPrefix: string;
  readonly labelPrefix: string;
  readonly stylePreset: string | null;
}

export const ALL_FAMILIES: readonly ComponentFamily[] = [
  'base',
  'shadcn',
  'brutalist',
  'duostrap',
  'liquid-glass',
];

export const FAMILY_METADATA: Record<ComponentFamily, FamilyMetadata> = {
  base: {
    packageName: '@proto.ui/prototypes-base',
    exportPrefix: 'Base',
    camelPrefix: 'base',
    labelPrefix: 'Base',
    stylePreset: null,
  },
  shadcn: {
    packageName: '@proto.ui/prototypes-shadcn',
    exportPrefix: 'Shadcn',
    camelPrefix: 'shadcn',
    labelPrefix: 'Shadcn',
    stylePreset: 'shadcn',
  },
  brutalist: {
    packageName: '@proto.ui/prototypes-brutalist',
    exportPrefix: 'Brutalist',
    camelPrefix: 'brutalist',
    labelPrefix: 'Brutalist',
    stylePreset: 'brutalist',
  },
  duostrap: {
    packageName: '@proto.ui/prototypes-duostrap',
    exportPrefix: 'Duostrap',
    camelPrefix: 'duostrap',
    labelPrefix: 'Duostrap',
    stylePreset: 'duostrap',
  },
  'liquid-glass': {
    packageName: '@proto.ui/prototypes-liquid-glass',
    exportPrefix: 'LiquidGlass',
    camelPrefix: 'liquidGlass',
    labelPrefix: 'LiquidGlass',
    stylePreset: 'liquid-glass',
  },
};

function capitalize(value: string): string {
  return value.length > 0 ? `${value[0].toUpperCase()}${value.slice(1)}` : value;
}

function camelToKebab(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function slugToTitle(slug: string): string {
  return slug.split('-').map(capitalize).join(' ');
}

function stripFamilyCamelPrefix(family: ComponentFamily, prototypeImport: string): string {
  const { camelPrefix } = FAMILY_METADATA[family];
  if (
    prototypeImport.startsWith(camelPrefix) &&
    prototypeImport.length > camelPrefix.length &&
    /[A-Z]/.test(prototypeImport[camelPrefix.length])
  ) {
    return `${prototypeImport[camelPrefix.length].toLowerCase()}${prototypeImport.slice(camelPrefix.length + 1)}`;
  }
  return prototypeImport;
}

export function prefixedParts(prefix: string, ...suffixes: readonly string[]): string[] {
  return suffixes.map((suffix) => `${prefix}${suffix}`);
}

export function createItem({
  prototypeImport,
  exportBaseName,
  elementName,
}: {
  prototypeImport: string;
  exportBaseName: string;
  elementName: string;
}): ComponentItem {
  return {
    prototypeImport,
    reactExport: exportBaseName,
    vueExport: exportBaseName,
    wcExport: `${exportBaseName}Element`,
    elementName,
  };
}

export function resolveComponentPreset(
  items: ComponentItem[],
  recipe: ComponentPresetRecipe
): ComponentPreset {
  const root = items.find((item) => item.prototypeImport === recipe.rootPrototype);
  const defaultPart = items.find((item) => item.prototypeImport === recipe.defaultPartPrototype);
  if (!root || !defaultPart) {
    throw new Error(
      `[component-registry] preset ${recipe.exportName} references prototypes missing from its component entry.`
    );
  }
  return {
    kind: recipe.kind,
    placement: recipe.placement,
    exportName: recipe.exportName,
    rootExport: root.reactExport,
    defaultPartExport: defaultPart.reactExport,
    defaultPartElementName: defaultPart.elementName,
    inputName: recipe.inputName,
    elementName: recipe.elementName,
    omissionAttribute: recipe.omissionAttribute,
  };
}

export function defineSimple(
  id: string,
  label: string,
  packageName: string,
  importPath: string,
  prototypeImport: string,
  exportBaseName: string,
  options: { stylePreset?: string | null; elementName?: string } = {}
): ComponentEntry {
  return {
    id,
    label,
    packageName,
    importPath,
    stylePreset: options.stylePreset ?? null,
    items: [
      createItem({
        prototypeImport,
        exportBaseName,
        elementName: options.elementName ?? `proto-ui-${id}`,
      }),
    ],
  };
}

export function defineCompound(
  id: string,
  label: string,
  packageName: string,
  importPath: string,
  parts: { prototypeImport: string; exportBaseName: string; elementName: string }[],
  options: { stylePreset?: string | null; preset?: ComponentPresetRecipe } = {}
): ComponentEntry {
  const items = parts.map((part) =>
    createItem({
      prototypeImport: part.prototypeImport,
      exportBaseName: part.exportBaseName,
      elementName: part.elementName,
    })
  );
  return {
    id,
    label,
    packageName,
    importPath,
    stylePreset: options.stylePreset ?? null,
    items,
    preset: options.preset ? resolveComponentPreset(items, options.preset) : undefined,
  };
}

export function resolveFamilyPart(
  family: ComponentFamily,
  part: ComponentPartInput,
  stripPrefix = true
): { prototypeImport: string; exportBaseName: string; elementName: string } {
  const { exportPrefix } = FAMILY_METADATA[family];
  if (typeof part === 'string') {
    const base = stripPrefix ? stripFamilyCamelPrefix(family, part) : part;
    return {
      prototypeImport: part,
      exportBaseName: `${exportPrefix}${capitalize(base)}`,
      elementName: `proto-ui-${family}-${camelToKebab(base)}`,
    };
  }
  const base = stripPrefix
    ? stripFamilyCamelPrefix(family, part.prototypeImport)
    : part.prototypeImport;
  return {
    prototypeImport: part.prototypeImport,
    exportBaseName: part.exportBaseName ?? `${exportPrefix}${capitalize(base)}`,
    elementName: part.elementName ?? `proto-ui-${family}-${camelToKebab(base)}`,
  };
}

export function workspaceSource(entry: ComponentEntry): ComponentEntry {
  return {
    ...entry,
    sourceOnly: true,
  };
}

function createFamilyBuilders(family: ComponentFamily) {
  const { packageName, stylePreset } = FAMILY_METADATA[family];
  const prefix = `${family}-`;
  const subpath = (id: string) => `${packageName}/${id.slice(prefix.length)}`;

  return {
    simple(
      id: string,
      label: string,
      prototypeImport: string,
      exportBaseName?: string,
      options?: { stylePreset?: string | null; elementName?: string }
    ): ComponentEntry {
      const resolved = resolveFamilyPart(family, prototypeImport);
      return defineSimple(
        id,
        label,
        packageName,
        subpath(id),
        prototypeImport,
        exportBaseName ?? resolved.exportBaseName,
        {
          stylePreset: options && 'stylePreset' in options ? options.stylePreset : stylePreset,
          elementName: options?.elementName,
        }
      );
    },
    compound(
      id: string,
      label: string,
      parts: readonly ComponentPartInput[],
      preset?: ComponentPresetRecipe,
      options?: { stylePreset?: string | null }
    ): ComponentEntry {
      return defineCompound(
        id,
        label,
        packageName,
        subpath(id),
        parts.map((part) => resolveFamilyPart(family, part)),
        {
          stylePreset: options && 'stylePreset' in options ? options.stylePreset : stylePreset,
          preset,
        }
      );
    },
  };
}

const baseBuilders = createFamilyBuilders('base');
const shadcnBuilders = createFamilyBuilders('shadcn');
const brutalistBuilders = createFamilyBuilders('brutalist');
const duostrapBuilders = createFamilyBuilders('duostrap');
const liquidGlassBuilders = createFamilyBuilders('liquid-glass');

export const base = baseBuilders.simple;
export const baseCompound = baseBuilders.compound;
export const shadcn = shadcnBuilders.simple;
export const shadcnCompound = shadcnBuilders.compound;
export const brutalist = brutalistBuilders.simple;
export const brutalistCompound = brutalistBuilders.compound;
export const duostrap = duostrapBuilders.simple;
export const duostrapCompound = duostrapBuilders.compound;
export const liquidGlass = liquidGlassBuilders.simple;
export const liquidGlassCompound = liquidGlassBuilders.compound;

export interface WorkspaceComponentSpec {
  readonly slug: string;
  readonly items: readonly ComponentPartInput[];
  readonly title?: string;
  readonly importSubpath?: string;
  readonly importPath?: string;
  readonly stylePreset?: string | null;
  readonly sourceOnly?: boolean;
}

export interface MultiFamilyWorkspaceSpec extends WorkspaceComponentSpec {
  readonly families?: readonly ComponentFamily[];
  readonly overrides?: Partial<Record<ComponentFamily, Partial<WorkspaceComponentSpec>>>;
}

export function buildWorkspaceEntry(
  family: ComponentFamily,
  spec: WorkspaceComponentSpec
): [string, ComponentEntry] {
  const meta = FAMILY_METADATA[family];
  const id = `${family}-${spec.slug}`;
  const title = spec.title ?? slugToTitle(spec.slug);
  const entry: ComponentEntry = {
    id,
    label: `${meta.labelPrefix} ${title} (workspace source)`,
    packageName: meta.packageName,
    importPath: spec.importPath ?? `${meta.packageName}/${spec.importSubpath ?? spec.slug}`,
    stylePreset: 'stylePreset' in spec ? (spec.stylePreset ?? null) : meta.stylePreset,
    sourceOnly: spec.sourceOnly ?? true,
    items: spec.items.map((part) => createItem(resolveFamilyPart(family, part, false))),
  };
  return [id, entry];
}

export function expandWorkspaceSpecs(
  family: ComponentFamily,
  specs: readonly WorkspaceComponentSpec[]
): Record<string, ComponentEntry> {
  return Object.fromEntries(specs.map((spec) => buildWorkspaceEntry(family, spec)));
}

export function expandMultiFamilySpecs(
  specs: readonly MultiFamilyWorkspaceSpec[]
): Record<string, ComponentEntry> {
  const entries: [string, ComponentEntry][] = [];
  for (const spec of specs) {
    const families = spec.families ?? ALL_FAMILIES;
    for (const family of families) {
      const override = spec.overrides?.[family];
      const merged: WorkspaceComponentSpec = override ? { ...spec, ...override } : spec;
      entries.push(buildWorkspaceEntry(family, merged));
    }
  }
  return Object.fromEntries(entries);
}

export function expandPerFamilyBatch(
  families: readonly ComponentFamily[],
  specsForFamily: (family: ComponentFamily) => readonly WorkspaceComponentSpec[]
): Record<string, ComponentEntry> {
  const entries: [string, ComponentEntry][] = [];
  for (const family of families) {
    for (const spec of specsForFamily(family)) {
      entries.push(buildWorkspaceEntry(family, spec));
    }
  }
  return Object.fromEntries(entries);
}
