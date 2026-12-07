import {
  SPEC_ENTITY_PREFIXES,
  type SpecEntity,
  type SpecTestImplementation,
} from '@proto.ui/spec-schema';

export { SPEC_ENTITY_PREFIXES };

const ENTITY_TYPE_ORDER: Record<SpecEntity['type'], number> = {
  contract: 0,
  prototype: 1,
  test: 2,
  module: 3,
  knowledge: 4,
  decision: 5,
  'host-cap': 6,
  adapter: 7,
  version: 8,
};

export function getEntityTypeOrder(type: SpecEntity['type']): number {
  return ENTITY_TYPE_ORDER[type] ?? 99;
}

export function groupEntitiesByType(
  entities: readonly SpecEntity[]
): Partial<Record<SpecEntity['type'], SpecEntity[]>> {
  const groups: Partial<Record<SpecEntity['type'], SpecEntity[]>> = {};

  for (const entity of entities) {
    const list = groups[entity.type] ?? [];
    list.push(entity);
    groups[entity.type] = list;
  }

  return groups;
}

export function getOrderedEntityTypes(
  groups: Partial<Record<SpecEntity['type'], SpecEntity[]>>
): Array<SpecEntity['type']> {
  return (Object.keys(groups) as Array<SpecEntity['type']>).sort(
    (a, b) => getEntityTypeOrder(a) - getEntityTypeOrder(b)
  );
}

export function getSpecScope(id: string): string {
  const parts = id.split('-');
  if (parts.length <= 2) return id;
  return parts.slice(0, -1).join('-');
}

export function getScopeKey(type: SpecEntity['type'], scope: string): string {
  return `${type}:${scope}`;
}

export function getEntityScopeKey(entity: Pick<SpecEntity, 'id' | 'type'>): string {
  return getScopeKey(entity.type, getSpecScope(entity.id));
}

export function getEntityTypeSectionId(type: SpecEntity['type']): string {
  return `entity-section-${type}`;
}

export function groupEntitiesByScope(
  entities: readonly SpecEntity[]
): Array<{ name: string; entities: SpecEntity[] }> {
  const groups: Record<string, SpecEntity[]> = {};

  for (const entity of entities) {
    const scope = getSpecScope(entity.id);
    groups[scope] ??= [];
    groups[scope].push(entity);
  }

  return Object.entries(groups)
    .map(([name, scopeEntities]) => ({
      name,
      entities: [...scopeEntities].sort((a, b) => a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function sortImplementations(
  implementations: readonly SpecTestImplementation[]
): SpecTestImplementation[] {
  return [...implementations].sort((a, b) => {
    if (a.required !== b.required) return a.required ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}

export function getCaseImplementations(
  entity: Pick<SpecEntity, 'implementations'>
): Map<string, SpecTestImplementation[]> {
  const caseImplementations = new Map<string, SpecTestImplementation[]>();

  for (const implementation of entity.implementations) {
    for (const caseId of implementation.consumesCases) {
      const implementations = caseImplementations.get(caseId) ?? [];
      implementations.push(implementation);
      caseImplementations.set(caseId, implementations);
    }
  }

  for (const [caseId, implementations] of caseImplementations) {
    caseImplementations.set(caseId, sortImplementations(implementations));
  }

  return caseImplementations;
}
