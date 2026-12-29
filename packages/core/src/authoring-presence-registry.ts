import type { AuthoringLayer } from './authoring-layer.ts';
import type { CorePresenceLayerHost } from './authoring-presence-layer.ts';

type CorePresenceLayerFactory = (host: CorePresenceLayerHost) => AuthoringLayer;

let factory: CorePresenceLayerFactory | undefined;

export function registerCorePresenceLayer(next: CorePresenceLayerFactory): void {
  factory = next;
}

export function createRegisteredCorePresenceLayer(
  host: CorePresenceLayerHost
): AuthoringLayer | undefined {
  return factory?.(host);
}
