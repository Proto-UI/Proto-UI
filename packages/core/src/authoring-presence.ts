import { registerCorePresenceLayer } from './authoring-presence-registry.ts';
import { createCorePresenceLayer } from './authoring-presence-layer.ts';

export function installCorePresenceLayer(): void {
  registerCorePresenceLayer(createCorePresenceLayer);
}

installCorePresenceLayer();
