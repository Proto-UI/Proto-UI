import type { Prototype } from '@proto.ui/core';
import type { AuthoringHost } from '@proto.ui/core/authoring';
import { bindUnboundAuthoring } from '@proto.ui/core/internal';

/** Task externs and error handlers for an unbound 0.4 prototype and its authored children. */
export type AdapterAuthoringOptions = Omit<AuthoringHost, 'target'>;

/** The adapter owns the target. An explicit bindAuthoring host takes precedence as a whole. */
export function resolveAdapterAuthoringPrototype<T extends Prototype<any, any>>(
  proto: T,
  target: NonNullable<AuthoringHost['target']>,
  authoring?: AdapterAuthoringOptions
): T {
  return bindUnboundAuthoring(proto, { ...authoring, target });
}
