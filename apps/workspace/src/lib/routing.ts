import type { SpecEntity } from '@proto.ui/spec-schema';

import { getEntityTypeSectionId } from './entities';

export function getEntityIdFromLocation(
  entities: readonly Pick<SpecEntity, 'id'>[],
  hash: string = window.location.hash
): string | null {
  const match = hash.match(/^#\/entities\/([^/?#]+)$/);
  if (!match) return null;

  let id: string;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }

  return entities.some((entity) => entity.id === id) ? id : null;
}

export function writeEntityRoute(id: string): void {
  const nextHash = `#/entities/${encodeURIComponent(id)}`;
  if (window.location.hash === nextHash) return;
  window.history.pushState(null, '', nextHash);
}

export function scrollEntityTypeIntoView(type: SpecEntity['type']): void {
  document.getElementById(getEntityTypeSectionId(type))?.scrollIntoView({
    block: 'start',
    behavior: 'smooth',
  });
}
