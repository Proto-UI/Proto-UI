export type ProjectionPartManifest = Readonly<{
  /**
   * The cataloged Base identity represented by this part. Layout-only
   * anatomy helpers that have no Base Prototype declare `null` explicitly.
   */
  basePrototypeId: string | null;
  prototypeId: string;
}>;

export type ProjectionComponentFamilyManifest = Readonly<{
  baseFamilyId: string | null;
  recipeId: string;
  recipePrototypeIds: readonly string[];
  auxiliaryPrototypes?: readonly ProjectionPartManifest[];
  parts: Readonly<Record<string, ProjectionPartManifest>>;
}>;

export type ProjectionFamilyManifest = Readonly<{
  projectionFamilyId: string;
  themeArtifactId: string;
  themeInputId: string;
  families: Readonly<Record<string, ProjectionComponentFamilyManifest>>;
}>;

export type ProjectionFamilyManifestRegistry = Readonly<Record<string, ProjectionFamilyManifest>>;

export function part(basePrototypeId: string | null, prototypeId: string): ProjectionPartManifest {
  return { basePrototypeId, prototypeId };
}

export function familyEntry(input: {
  baseFamilyId: string | null;
  recipeId: string;
  parts: Readonly<Record<string, ProjectionPartManifest>>;
  auxiliaryPrototypes?: readonly ProjectionPartManifest[];
  recipePrototypeIds?: readonly string[];
}): ProjectionComponentFamilyManifest {
  const aux = input.auxiliaryPrototypes;
  const recipePrototypeIds = input.recipePrototypeIds ?? [
    ...(aux
      ?.filter((item) => item.prototypeId.endsWith('-style-scope'))
      .map((item) => item.prototypeId) ?? []),
    ...Object.values(input.parts).map((item) => item.prototypeId),
    ...(aux
      ?.filter((item) => !item.prototypeId.endsWith('-style-scope'))
      .map((item) => item.prototypeId) ?? []),
  ];
  if (aux !== undefined) {
    return {
      baseFamilyId: input.baseFamilyId,
      recipeId: input.recipeId,
      recipePrototypeIds,
      auxiliaryPrototypes: aux,
      parts: input.parts,
    };
  }
  return {
    baseFamilyId: input.baseFamilyId,
    recipeId: input.recipeId,
    recipePrototypeIds,
    parts: input.parts,
  };
}
