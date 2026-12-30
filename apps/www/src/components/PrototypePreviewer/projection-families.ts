import { BRUTALIST_MANIFEST } from './projection-manifests/brutalist';
import { DUOSTRAP_MANIFEST } from './projection-manifests/duostrap';
import type {
  ProjectionComponentFamilyManifest,
  ProjectionFamilyManifest,
  ProjectionFamilyManifestRegistry,
  ProjectionPartManifest,
} from './projection-manifests/helpers';
import { LIQUID_GLASS_MANIFEST } from './projection-manifests/liquid-glass';
import { SHADCN_MANIFEST } from './projection-manifests/shadcn';

export type {
  ProjectionComponentFamilyManifest,
  ProjectionFamilyManifest,
  ProjectionFamilyManifestRegistry,
  ProjectionPartManifest,
};

export const SHARED_BASE_FAMILY_IDS = [
  'button',
  'toggle',
  'switch',
  'tabs',
  'hover-card',
  'dropdown-menu',
  'select',
  'dialog',
  'separator',
  'textarea',
] as const;

export type SharedBaseFamilyId = (typeof SHARED_BASE_FAMILY_IDS)[number];
export type ProjectionComponentId =
  | SharedBaseFamilyId
  | 'collapsible'
  | 'accordion'
  | 'field'
  | 'label'
  | 'text'
  | 'surface'
  | 'checkbox'
  | 'input'
  | 'radio-group'
  | 'live-region'
  | 'async-region'
  | 'badge'
  | 'image'
  | 'card'
  | 'skeleton'
  | 'spinner'
  | 'scroll-area'
  | 'tooltip'
  | 'transition'
  | 'popover';
export type ProjectionFamilyId = 'shadcn' | 'brutalist' | 'duostrap' | 'liquid-glass';

const REQUIRED_PART_IDS: Readonly<Record<ProjectionComponentId, readonly string[]>> = {
  collapsible: ['root', 'trigger', 'content'],
  accordion: ['root', 'item', 'heading', 'trigger', 'content'],
  field: ['root', 'label', 'control', 'description', 'error', 'validity'],
  label: ['root'],
  text: ['root'],
  surface: ['root'],
  button: ['root'],
  toggle: ['root'],
  switch: ['root', 'thumb'],
  tabs: ['root', 'list', 'trigger', 'content'],
  'hover-card': ['root', 'trigger', 'content'],
  'dropdown-menu': [
    'root',
    'trigger',
    'content',
    'item',
    'group',
    'label',
    'separator',
    'shortcut',
  ],
  select: ['root', 'trigger', 'value', 'content', 'item'],
  dialog: ['root', 'trigger', 'mask', 'content', 'title', 'description', 'close'],
  popover: ['root', 'trigger', 'content', 'title', 'description', 'close'],
  separator: ['root'],
  textarea: ['root'],
  input: ['root'],
  checkbox: ['root', 'indicator'],
  'radio-group': ['root', 'item', 'indicator'],
  'live-region': ['root'],
  'async-region': ['root'],
  badge: ['root'],
  image: ['root'],
  card: ['root', 'header', 'content', 'footer'],
  skeleton: ['root'],
  spinner: ['root'],
  'scroll-area': ['root', 'viewport', 'scrollbar', 'thumb'],
  tooltip: ['group', 'root', 'trigger', 'content'],
  transition: ['root'],
};

export const PROJECTION_FAMILY_MANIFESTS = Object.freeze({
  shadcn: SHADCN_MANIFEST,
  brutalist: BRUTALIST_MANIFEST,
  duostrap: DUOSTRAP_MANIFEST,
  'liquid-glass': LIQUID_GLASS_MANIFEST,
}) satisfies ProjectionFamilyManifestRegistry;

const hasOwn = (value: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

function assertExactKeys(
  actual: Readonly<Record<string, unknown>>,
  expected: readonly string[],
  context: string
): void {
  for (const key of expected) {
    if (!hasOwn(actual, key)) {
      throw new Error(`[PrototypePreviewer] ${context} is missing required ${key}.`);
    }
  }

  for (const key of Object.keys(actual)) {
    if (!expected.includes(key)) {
      throw new Error(`[PrototypePreviewer] ${context} declares unsupported ${key}.`);
    }
  }
}

function canonicalManifest(projectionFamilyId: string): ProjectionFamilyManifest {
  const manifest = (PROJECTION_FAMILY_MANIFESTS as ProjectionFamilyManifestRegistry)[
    projectionFamilyId
  ];
  if (!manifest) {
    throw new Error(
      `[PrototypePreviewer] unknown projection family "${projectionFamilyId}"; no name inference or cross-family fallback is allowed.`
    );
  }
  return manifest;
}

export function validateProjectionFamilyManifest(manifest: ProjectionFamilyManifest): void {
  const projectionFamilyId = manifest?.projectionFamilyId;
  const canonical = canonicalManifest(projectionFamilyId);

  if (manifest.themeArtifactId !== canonical.themeArtifactId) {
    throw new Error(
      `[PrototypePreviewer] projection family ${projectionFamilyId} has an invalid or missing theme artifact.`
    );
  }
  if (manifest.themeInputId !== canonical.themeInputId) {
    throw new Error(
      `[PrototypePreviewer] projection family ${projectionFamilyId} has an invalid or missing theme input.`
    );
  }

  const canonicalFamilies = canonical.families as Readonly<
    Record<string, ProjectionComponentFamilyManifest>
  >;
  assertExactKeys(
    manifest.families,
    Object.keys(canonicalFamilies),
    `projection family ${projectionFamilyId}`
  );

  for (const familyId of Object.keys(canonicalFamilies)) {
    const family = manifest.families[familyId];
    const expectedFamily = canonicalFamilies[familyId];
    if (!family || !expectedFamily) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} is missing family ${familyId}.`
      );
    }
    if (family.baseFamilyId !== expectedFamily.baseFamilyId) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has an invalid Base lineage.`
      );
    }
    if (family.recipeId !== expectedFamily.recipeId) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has an invalid recipe.`
      );
    }
    if (!Array.isArray(family.recipePrototypeIds)) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has an invalid recipe Prototype set.`
      );
    }
    const actualRecipePrototypeIds = [...family.recipePrototypeIds];
    const expectedRecipePrototypeIds = [...expectedFamily.recipePrototypeIds];
    if (
      new Set(actualRecipePrototypeIds).size !== actualRecipePrototypeIds.length ||
      actualRecipePrototypeIds.length !== expectedRecipePrototypeIds.length ||
      expectedRecipePrototypeIds.some(
        (prototypeId) => !actualRecipePrototypeIds.includes(prototypeId)
      )
    ) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has an invalid recipe Prototype set.`
      );
    }

    const commonPartIds = REQUIRED_PART_IDS[familyId as ProjectionComponentId];
    const requiredPartIds = commonPartIds && [
      ...commonPartIds,
      ...(projectionFamilyId !== 'brutalist' && familyId === 'select'
        ? ['surface', 'viewport', 'itemText', 'group', 'label', 'separator']
        : []),
      ...(projectionFamilyId !== 'brutalist' && familyId === 'tabs' ? ['indicator'] : []),
      ...(projectionFamilyId !== 'liquid-glass' && familyId === 'dialog'
        ? ['closeIcon', 'header', 'footer']
        : []),
      ...(projectionFamilyId !== 'brutalist' && familyId === 'field'
        ? ['textarea', 'selectTrigger', 'switch']
        : []),
    ];
    if (!requiredPartIds) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has no declared part contract.`
      );
    }
    assertExactKeys(
      family.parts,
      requiredPartIds,
      `projection family ${projectionFamilyId} family ${familyId}`
    );

    for (const partId of requiredPartIds) {
      const part = family.parts[partId];
      const expectedPart = expectedFamily.parts[partId];
      if (!part || !expectedPart) {
        throw new Error(
          `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} is missing part ${partId}.`
        );
      }
      if (
        part.basePrototypeId !== expectedPart.basePrototypeId ||
        part.prototypeId !== expectedPart.prototypeId
      ) {
        throw new Error(
          `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} part ${partId} does not match its explicit Prototype identity.`
        );
      }
    }
    const auxiliaryPrototypes = family.auxiliaryPrototypes ?? [];
    const expectedAuxiliaryPrototypes = expectedFamily.auxiliaryPrototypes ?? [];
    const partPrototypeIds = new Set(Object.values(family.parts).map((part) => part.prototypeId));
    if (
      !Array.isArray(auxiliaryPrototypes) ||
      new Set(auxiliaryPrototypes.map((prototype) => prototype.prototypeId)).size !==
        auxiliaryPrototypes.length ||
      auxiliaryPrototypes.some(
        (prototype) =>
          !prototype ||
          typeof prototype !== 'object' ||
          typeof prototype.prototypeId !== 'string' ||
          !hasOwn(prototype, 'basePrototypeId') ||
          (prototype.basePrototypeId !== null && typeof prototype.basePrototypeId !== 'string') ||
          partPrototypeIds.has(prototype.prototypeId)
      ) ||
      auxiliaryPrototypes.length !== expectedAuxiliaryPrototypes.length ||
      expectedAuxiliaryPrototypes.some(
        (expected, index) =>
          auxiliaryPrototypes[index]?.prototypeId !== expected.prototypeId ||
          auxiliaryPrototypes[index]?.basePrototypeId !== expected.basePrototypeId
      )
    ) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has invalid auxiliary Prototype lineage.`
      );
    }
    const classifiedPrototypeIds = new Set([
      ...partPrototypeIds,
      ...auxiliaryPrototypes.map((prototype) => prototype.prototypeId),
    ]);
    if (
      classifiedPrototypeIds.size !== actualRecipePrototypeIds.length ||
      actualRecipePrototypeIds.some((prototypeId) => !classifiedPrototypeIds.has(prototypeId))
    ) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has invalid auxiliary Prototype lineage.`
      );
    }
  }
}

export function resolveProjectionPart(
  projectionFamilyId: string,
  familyId: string,
  partId: string,
  registry: ProjectionFamilyManifestRegistry = PROJECTION_FAMILY_MANIFESTS
): ProjectionPartManifest {
  const manifest = registry[projectionFamilyId];
  if (!manifest) {
    throw new Error(
      `[PrototypePreviewer] unknown projection family "${projectionFamilyId}"; no name inference or cross-family fallback is allowed.`
    );
  }
  validateProjectionFamilyManifest(manifest);

  const family = manifest.families[familyId];
  if (!family) {
    throw new Error(
      `[PrototypePreviewer] projection family ${projectionFamilyId} has no family ${familyId}; cross-family fallback is forbidden.`
    );
  }
  const part = family.parts[partId];
  if (!part) {
    throw new Error(
      `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has no part ${partId}; cross-family fallback is forbidden.`
    );
  }
  return part;
}

export type ProjectionRecipeResolution = Readonly<{
  projectionFamilyId: string;
  familyId: ProjectionComponentId;
}>;

/** Try only exact manifest recipe IDs; names and prefixes carry no meaning. */
export function tryResolveProjectionRecipe(
  recipeId: string,
  registry: ProjectionFamilyManifestRegistry = PROJECTION_FAMILY_MANIFESTS
): ProjectionRecipeResolution | null {
  let match: ProjectionRecipeResolution | undefined;

  for (const [projectionFamilyId, manifest] of Object.entries(registry)) {
    validateProjectionFamilyManifest(manifest);
    for (const [familyId, family] of Object.entries(manifest.families)) {
      if (family.recipeId !== recipeId) continue;
      if (match) {
        throw new Error(`[PrototypePreviewer] projection recipe "${recipeId}" is ambiguous.`);
      }
      match = { projectionFamilyId, familyId: familyId as ProjectionComponentId };
    }
  }

  return match ?? null;
}

/** Resolve only exact manifest recipe IDs; names and prefixes carry no meaning. */
export function resolveProjectionRecipe(
  recipeId: string,
  registry: ProjectionFamilyManifestRegistry = PROJECTION_FAMILY_MANIFESTS
): ProjectionRecipeResolution {
  const match = tryResolveProjectionRecipe(recipeId, registry);

  if (!match) {
    throw new Error(
      `[PrototypePreviewer] unknown projection recipe "${recipeId}"; name inference is forbidden.`
    );
  }
  return match;
}

/** Complete public Select composition where the family declares it. */
export type ProjectionSelectParts = Readonly<
  Record<'root' | 'trigger' | 'value' | 'content' | 'item', string> &
    Partial<Record<'surface' | 'viewport' | 'itemText' | 'group' | 'label' | 'separator', string>>
>;

export function resolveProjectionSelectParts(family: ProjectionFamilyId): ProjectionSelectParts {
  const partIds = [
    'root',
    'trigger',
    'value',
    'content',
    'item',
    ...(family !== 'brutalist'
      ? ['surface', 'viewport', 'itemText', 'group', 'label', 'separator']
      : []),
  ];
  return Object.fromEntries(
    partIds.map((id) => [id, resolveProjectionPart(family, 'select', id).prototypeId])
  ) as ProjectionSelectParts;
}
